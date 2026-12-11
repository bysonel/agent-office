import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { createApprovals } from '../server/approvals.js';

async function fixture(t, run = async () => ({})) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-approvals-')));
  const dir = path.join(home, '.claude/office');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'events.jsonl'), '{"event":"Stop","session":"last-stop"}\n{"event":"Other","session":"other"}\n');
  const file = path.join(dir, 'approvals.jsonl');
  const events = path.join(dir, 'events.jsonl');
  // Tests may run inside a Claude Code session, whose id must not leak in.
  const { CLAUDE_CODE_SESSION_ID: _, ...baseEnv } = process.env;
  const request = (title = '시험', { args = [], env = {} } = {}) => execFileSync(path.resolve('bin/office'), ['approval-request', '--repo', home, '--pr', 'https://example.com/pr/1', '--title', title, '--note', '검토', ...args], { env: { ...baseEnv, HOME: home, ...env }, encoding: 'utf8' }).trim();
  const handlers = createApprovals({ file, events, run });
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const call = async (route = '/', body = {}) => {
    const req = Readable.from([JSON.stringify(body)]);
    let code;
    let data;
    const res = {
      writeHead(status) { code = status; },
      end(text) { data = JSON.parse(text); },
    };
    if (route === '/') await handlers.list(req, res);
    else {
      const [, id, action] = route.split('/');
      await handlers[action](req, res, id);
    }
    return { code, body: data };
  };
  return { home, file, events, request, call };
}

test('CLI adds a request with the last Stop session; no gate; merge updates status and emits event', async t => {
  const calls = [];
  const f = await fixture(t, async (...args) => calls.push(args));
  const id = f.request();
  const { body: records } = await f.call();
  assert.equal(records[0].id, id);
  assert.equal(records[0].session, 'last-stop');
  assert.equal(records[0].status, 'pending');
  assert.equal(records[0].gate.status, 'none');
  const merged = await f.call(`/${id}/approve`);
  assert.equal(merged.code, 200);
  assert.equal(merged.body.status, 'merged');
  assert.deepEqual(calls, [['gh', ['pr', 'merge', 'https://example.com/pr/1', '--merge'], { cwd: f.home }]]);
  assert.equal((await f.call(`/${id}/approve`)).code, 409);
  assert.equal((await f.call()).body[0].status, 'merged');
  assert.equal(JSON.parse(fs.readFileSync(f.events, 'utf8').trim().split('\n').at(-1)).event, 'Approved');
});

test('reject stores note and event; missing session defaults to empty; lists latest 20', async t => {
  const f = await fixture(t);
  fs.writeFileSync(f.events, '');
  const id = f.request();
  const rejected = await f.call(`/${id}/reject`, { note: '수정 필요' });
  assert.equal(rejected.body.status, 'rejected');
  assert.equal(rejected.body.decisionNote, '수정 필요');
  assert.equal(rejected.body.session, '');
  assert.equal((await f.call(`/${id}/approve`)).code, 409);
  assert.equal(JSON.parse(fs.readFileSync(f.events, 'utf8').trim()).event, 'Rejected');
  assert.equal((await f.call('/missing/reject')).code, 404);
  const pending = Array.from({ length: 21 }, (_, i) => JSON.stringify({ id: `extra-${i}`, repo: f.home, status: 'pending' })).join('\n');
  fs.appendFileSync(f.file, pending + '\n');
  const list = (await f.call()).body;
  assert.equal(list.length, 20);
  assert.equal(list[0].id, 'extra-20');
});

test('failed evidence gate prevents gh; failed merge is persisted', async t => {
  let failGate = true;
  const calls = [];
  const f = await fixture(t, async (command, args, options) => {
    calls.push({ command, args, options });
    if (command === 'python3' && failGate) throw new Error('evidence missing');
    if (command === 'gh') throw new Error('merge denied');
  });
  fs.mkdirSync(path.join(f.home, '.evidence'));
  fs.writeFileSync(path.join(f.home, '.evidence/REQUIRED'), 'required');
  const id = f.request();
  assert.equal((await f.call()).body[0].gate.status, 'failed');
  assert.equal((await f.call(`/${id}/approve`)).code, 422);
  assert.ok(calls.every(call => call.command === 'python3'));
  assert.equal(calls[0].args[1], 'status');
  assert.equal(calls[0].options.cwd, f.home);
  assert.equal((await f.call(`/${id}/approve`)).code, 409);
  failGate = false;
  const second = f.request('두 번째');
  assert.equal((await f.call()).body[0].gate.status, 'passed');
  const result = await f.call(`/${second}/approve`);
  assert.equal(result.code, 502);
  assert.equal(result.body.status, 'failed');
  assert.match(result.body.error, /merge denied/);
  assert.doesNotMatch(fs.readFileSync(f.events, 'utf8'), /Approved/);
});

test('only one approval runs; duplicate and competing approvals return 409', async t => {
  let release;
  let started;
  const running = new Promise(resolve => { started = resolve; });
  const f = await fixture(t, async () => {
    started();
    await new Promise(resolve => { release = resolve; });
  });
  const first = f.request();
  const second = f.request('다음');
  const result = f.call(`/${first}/approve`);
  await running;
  try {
    assert.equal((await f.call(`/${first}/approve`)).code, 409);
    assert.equal((await f.call(`/${first}/reject`)).code, 409);
    assert.equal((await f.call(`/${second}/approve`)).code, 409);
    const added = f.request('처리 중 추가');
    assert.ok((await f.call()).body.some(item => item.id === added));
  } finally { release(); }
  assert.equal((await result).body.status, 'merged');
  assert.equal((await f.call(`/${second}/reject`, { note: 1 })).code, 400);
  assert.equal((await f.call(`/${second}/reject`)).code, 200);
});

test('the session comes from --session, then Claude Code, then the last Stop event', async t => {
  const f = await fixture(t);
  const given = f.request('지정', { args: ['--session', '0123456789abcdef'], env: { CLAUDE_CODE_SESSION_ID: 'fedcba98-7654' } });
  const fromClaude = f.request('환경', { env: { CLAUDE_CODE_SESSION_ID: 'fedcba98-7654' } });
  const guessed = f.request('추정', { env: { CLAUDE_CODE_SESSION_ID: '' } });
  const { body: records } = await f.call();
  const session = id => records.find(record => record.id === id).session;
  // Hook events carry the first eight characters, so the request does too.
  assert.equal(session(given), '01234567');
  assert.equal(session(fromClaude), 'fedcba98');
  assert.equal(session(guessed), 'last-stop');
});
