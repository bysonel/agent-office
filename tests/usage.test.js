import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getUsage, resetUsageCache } from '../server/usage.js';

function assistantLine(usage, model = 'claude-sonnet-5') {
  return JSON.stringify({ type: 'assistant', message: { model, usage } });
}

function makeProject(projectsDir, sessionId, lines) {
  const dir = path.join(projectsDir, '-fake-project');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}.jsonl`);
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

test('작은 jsonl 에서 현재 컨텍스트와 누적값을 계산한다', () => {
  resetUsageCache();
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-usage-'));
  const sessionId = 'aaaa1111-small';
  makeProject(projectsDir, sessionId, [
    assistantLine({ input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 5, output_tokens: 20 }),
    assistantLine({ input_tokens: 4, cache_read_input_tokens: 200, cache_creation_input_tokens: 0, output_tokens: 30 }),
  ]);

  const out = getUsage(['aaaa1111'], { projectsDir });
  const u = out['aaaa1111'];
  assert.ok(u, '세션 사용량이 있어야 한다');
  assert.equal(u.context, 4 + 200 + 0); // 마지막 줄 기준
  assert.equal(u.outputTotal, 20 + 30);
  assert.equal(u.inputFreshTotal, (10 + 5) + (4 + 0));
  assert.equal(u.contextLimit, 1000000);
  assert.equal(u.model, 'claude-sonnet-5');

  fs.rmSync(projectsDir, { recursive: true, force: true });
});

test('존재하지 않는 세션은 결과에서 빠진다', () => {
  resetUsageCache();
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-usage-'));
  const out = getUsage(['zzzz9999'], { projectsDir });
  assert.equal('zzzz9999' in out, false);
  fs.rmSync(projectsDir, { recursive: true, force: true });
});

test('20MB 넘는 jsonl 에서도 맞게 계산하고, 두 번째 호출은 전체를 다시 읽지 않는다', () => {
  resetUsageCache();
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-usage-'));
  const sessionId = 'bbbb2222-big';
  const dir = path.join(projectsDir, '-fake-project-big');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}.jsonl`);

  // 20MB 를 넘기기 위한 패딩 줄(파싱은 되지만 assistant 가 아님) + 중간중간 진짜 usage 줄
  const filler = JSON.stringify({ type: 'other', pad: 'x'.repeat(4500) });
  const lines = [];
  for (let i = 0; i < 5000; i++) {
    lines.push(filler);
    if (i % 1000 === 999) lines.push(assistantLine({ input_tokens: 1, cache_read_input_tokens: 1000, cache_creation_input_tokens: 1, output_tokens: 100 }));
  }
  fs.writeFileSync(file, lines.join('\n') + '\n');
  const sizeBefore = fs.statSync(file).size;
  assert.ok(sizeBefore > 20 * 1024 * 1024, `테스트 파일이 20MB 를 넘어야 한다 (현재 ${sizeBefore})`);

  let firstReadBytes = 0;
  const out1 = getUsage(['bbbb2222'], { projectsDir, onRead: n => { firstReadBytes += n; } });
  const u1 = out1['bbbb2222'];
  assert.ok(u1);
  assert.equal(u1.outputTotal, 5 * 100);
  assert.equal(u1.inputFreshTotal, 5 * (1 + 1));
  assert.equal(u1.context, 1 + 1000 + 1);

  // 파일에 새 줄을 조금 덧붙인다
  fs.appendFileSync(file, assistantLine({ input_tokens: 2, cache_read_input_tokens: 2000, cache_creation_input_tokens: 2, output_tokens: 7 }) + '\n');
  const sizeAfter = fs.statSync(file).size;
  const appendedBytes = sizeAfter - sizeBefore;

  let secondReadBytes = 0;
  const out2 = getUsage(['bbbb2222'], { projectsDir, onRead: n => { secondReadBytes += n; } });
  const u2 = out2['bbbb2222'];
  assert.equal(u2.outputTotal, 5 * 100 + 7);
  assert.equal(u2.inputFreshTotal, 5 * (1 + 1) + (2 + 2));
  assert.equal(u2.context, 2 + 2000 + 2);

  // 두 번째 호출은 덧붙인 만큼(과 256KB 꼬리 읽기)만 읽지, 파일 전체(20MB+)를 다시 읽지 않는다.
  assert.ok(secondReadBytes < sizeBefore, `두 번째 호출이 전체를 다시 읽으면 안 된다 (읽음: ${secondReadBytes}, 파일: ${sizeBefore})`);
  assert.ok(secondReadBytes < appendedBytes + 300 * 1024, `두 번째 호출은 덧붙인 만큼만 이어 읽어야 한다 (읽음: ${secondReadBytes})`);

  fs.rmSync(projectsDir, { recursive: true, force: true });
});
