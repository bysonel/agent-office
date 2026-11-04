import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';

// Append status snapshots so a CLI request cannot be lost during an update.
export function createApprovals({
  file = path.join(os.homedir(), '.claude/office/approvals.jsonl'),
  events = (process.env.OFFICE_EVENTS || '~/.claude/office/events.jsonl').replace(/^~/, os.homedir()),
  verify = path.join(os.homedir(), '.codex/hooks/verify.py'),
  run = (command, args, options) => new Promise((resolve, reject) => {
    execFile(command, args, { ...options, timeout: 120000 }, (error, stdout, stderr) => {
      if (error) { error.stdout = stdout; error.message = stderr?.trim() || error.message; reject(error); }
      else resolve({ stdout, stderr });
    });
  }),
} = {}) {
  let approving = false;
  const active = new Set();
  function read() {
    if (!fs.existsSync(file)) return [];
    const records = new Map();
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const record = JSON.parse(line);
        if (record.id) records.set(record.id, record);
      } catch { /* Ignore incomplete or malformed log lines. */ }
    }
    return [...records.values()];
  }
  function append(target, record) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.appendFileSync(target, JSON.stringify(record) + '\n');
  }
  function update(record, status, extra = {}) {
    const next = { ...record, ...extra, status };
    append(file, next);
    return next;
  }
  async function gate(record) {
    if (!fs.existsSync(path.join(record.repo, '.evidence/REQUIRED'))) return { status: 'none', message: '게이트 없음' };
    try {
      await run('python3', [verify, 'status'], { cwd: record.repo });
      return { status: 'passed', message: '통과' };
    } catch (error) {
      const last = String(error.stdout || '').trim().split('\n').pop();
      return { status: last && last.includes('재검증') ? 'stale' : 'failed', message: last || error.message };
    }
  }
  function send(res, code, body) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(body));
  }
  async function list(req, res) {
    try {
      const records = await Promise.all(read().slice(-20).reverse().map(async record => ({ ...record, gate: await gate(record) })));
      send(res, 200, records);
    } catch (error) { send(res, 500, { error: error.message }); }
  }
  async function decide(req, res, id, action) {
    const record = read().find(item => item.id === id);
    if (!record) return send(res, 404, { error: '결재를 찾을 수 없습니다.' });
    if (record.status !== 'pending' || active.has(id) || (action === 'approve' && approving)) {
      return send(res, 409, { error: '이미 처리되었거나 승인 작업이 진행 중입니다.' });
    }
    active.add(id);
    if (action === 'approve') approving = true;
    let result;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 16384) return send(res, 413, { error: '본문이 너무 큽니다.' });
      }
      let note;
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed || typeof parsed !== 'object' || (parsed.note !== undefined && typeof parsed.note !== 'string')) throw new Error();
        note = parsed.note || '';
      } catch { return send(res, 400, { error: '올바른 JSON note가 필요합니다.' }); }
      if (action === 'reject') {
        result = update(record, 'rejected', { decisionNote: note });
      } else {
        update(record, 'approving', { decisionNote: note });
        const evidence = await gate(record);
        if (evidence.status === 'failed') {
          result = update(record, 'failed', { gate: evidence, error: `증거 게이트 실패: ${evidence.message}`, decisionNote: note });
          return send(res, 422, result);
        }
        try {
          await run('gh', ['pr', 'merge', record.pr, '--merge'], { cwd: record.repo });
          result = update(record, 'merged', { gate: evidence, decisionNote: note });
        } catch (error) {
          result = update(record, 'failed', { gate: evidence, error: error.message, decisionNote: note });
          return send(res, 502, result);
        }
      }
      append(events, { src: 'office', event: action === 'approve' ? 'Approved' : 'Rejected', session: record.session, detail: record.title });
      send(res, 200, result);
    } catch (error) { send(res, 500, { error: error.message }); }
    finally {
      active.delete(id);
      if (action === 'approve') approving = false;
    }
  }
  return { list, approve: (req, res, id) => decide(req, res, id, 'approve'), reject: (req, res, id) => decide(req, res, id, 'reject') };
}

export const approvals = createApprovals();
