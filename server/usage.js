// 세션 id 접두사(8자) 목록을 받아 ~/.claude/projects/*/<id로 시작하는>.jsonl 사용량을 계산한다.
// 모델 호출 없이 세션 기록 파일(JSONL)만 읽는다. 큰 파일을 반복해서 전체 읽지 않도록
// 마지막 값은 파일 끝 256KB 만, 누적값은 세션별 offset 을 캐시해 이어서 읽는다.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');
const TAIL_BYTES = 256 * 1024;
const CONTEXT_LIMIT = Number(process.env.OFFICE_CONTEXT_LIMIT || 1000000); // Claude Code 세션 창. 200k 모델이면 환경변수로 낮춘다

// 세션(파일 경로)별 누적 캐시: offset, 누적 출력, 누적 새 입력, 이어 읽다 남은 줄 조각
const cumulative = new Map();

function findSessionFile(prefix, projectsDir = PROJECTS_DIR) {
  if (!fs.existsSync(projectsDir)) return null;
  let dirs;
  try { dirs = fs.readdirSync(projectsDir); } catch { return null; }
  for (const dir of dirs) {
    const full = path.join(projectsDir, dir);
    let entries;
    try { entries = fs.readdirSync(full); } catch { continue; }
    const match = entries.find(f => f.startsWith(prefix) && f.endsWith('.jsonl'));
    if (match) return path.join(full, match);
  }
  return null;
}

function parseUsageLine(line) {
  if (!line || !line.trim()) return null;
  let d;
  try { d = JSON.parse(line); } catch { return null; }
  if (d.type !== 'assistant') return null;
  const u = d.message && d.message.usage;
  if (!u) return null;
  return {
    input: u.input_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheCreate: u.cache_creation_input_tokens || 0,
    output: u.output_tokens || 0,
    model: d.message.model,
  };
}

function readRange(filePath, start, len) {
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(filePath, 'r');
  fs.readSync(fd, buf, 0, len, start);
  fs.closeSync(fd);
  return buf;
}

// 파일 끝 TAIL_BYTES 만 읽어 가장 마지막 assistant 사용량을 구한다.
function readLast(filePath, size, onRead) {
  const start = Math.max(0, size - TAIL_BYTES);
  const len = size - start;
  if (len <= 0) return null;
  const buf = readRange(filePath, start, len);
  if (onRead) onRead(len);
  const lines = buf.toString('utf8').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const parsed = parseUsageLine(lines[i]);
    if (parsed) return parsed;
  }
  return null;
}

// 파일 크기가 바뀐 만큼만 이어서 읽어 누적값을 캐시에 더한다.
function readIncremental(filePath, size, onRead) {
  let entry = cumulative.get(filePath);
  if (!entry || size < entry.offset) entry = { offset: 0, outputTotal: 0, inputFreshTotal: 0, carry: '' };
  if (size > entry.offset) {
    const len = size - entry.offset;
    const buf = readRange(filePath, entry.offset, len);
    if (onRead) onRead(len);
    const text = entry.carry + buf.toString('utf8');
    const lines = text.split('\n');
    entry.carry = lines.pop();
    for (const line of lines) {
      const parsed = parseUsageLine(line);
      if (parsed) {
        entry.outputTotal += parsed.output;
        entry.inputFreshTotal += parsed.input + parsed.cacheCreate;
      }
    }
    entry.offset = size;
  }
  cumulative.set(filePath, entry);
  return entry;
}

// sessionPrefixes: 8자 접두사 배열. projectsDir 과 onRead 는 테스트용 훅.
export function getUsage(sessionPrefixes, { projectsDir = PROJECTS_DIR, onRead } = {}) {
  const result = {};
  for (const prefix of sessionPrefixes) {
    const filePath = findSessionFile(prefix, projectsDir);
    if (!filePath) continue;
    let stat;
    try { stat = fs.statSync(filePath); } catch { continue; }
    const last = readLast(filePath, stat.size, onRead);
    const incr = readIncremental(filePath, stat.size, onRead);
    if (!last) continue;
    result[prefix] = {
      context: last.input + last.cacheRead + last.cacheCreate,
      contextLimit: CONTEXT_LIMIT,
      outputTotal: incr.outputTotal,
      inputFreshTotal: incr.inputFreshTotal,
      model: last.model,
      updatedAt: stat.mtimeMs,
    };
  }
  return result;
}

// 테스트에서 캐시를 리셋할 때 사용.
export function resetUsageCache() { cumulative.clear(); }
