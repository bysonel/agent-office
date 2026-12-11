import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { lastLines } from '../server/tail.js';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-eventlog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('lastLines reads the end of a long log, across chunk borders and multibyte text', t => {
  const file = path.join(tempDir(t), 'events.jsonl');
  const lines = Array.from({ length: 5000 }, (_, i) => JSON.stringify({ i, detail: '사무실 이벤트 '.repeat(i % 7) }));
  fs.writeFileSync(file, lines.join('\n') + '\n\n');
  assert.deepEqual(lastLines(file, 3), lines.slice(-3));
  assert.deepEqual(lastLines(file, 1000), lines.slice(-1000));
  assert.deepEqual(lastLines(file, 9000), lines);
  assert.deepEqual(lastLines(file, 0), []);
  assert.deepEqual(lastLines(path.join(path.dirname(file), 'missing'), 3), []);
  fs.writeFileSync(file, '');
  assert.deepEqual(lastLines(file, 3), []);
});

function hook(log, env, input) {
  execFileSync('python3', ['hooks/office_event.py'], {
    input: JSON.stringify(input),
    env: { ...process.env, OFFICE_EVENTS: log, ...env },
  });
}

test('the hook moves a full log aside and starts a new one', t => {
  const log = path.join(tempDir(t), 'events.jsonl');
  const env = { OFFICE_EVENTS_MAX_BYTES: '400' };
  const ids = Array.from({ length: 10 }, (_, i) => String(i).padStart(8, '0'));
  for (const id of ids) hook(log, env, { hook_event_name: 'Stop', session_id: id });

  const read = file => fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line).session);
  const current = read(log);
  const previous = read(`${log}.1`);
  assert.ok(fs.statSync(`${log}.1`).size >= 400, 'the moved log was full');
  // The write that crosses the limit still lands, so the log can pass it by one line.
  assert.ok(fs.statSync(log).size < 400 + 200, 'the new log stays near the limit');
  // Nothing written since the last move is lost, and the order is kept.
  assert.deepEqual([...previous, ...current], ids.slice(-(previous.length + current.length)));
  assert.equal(current.at(-1), ids.at(-1));
});


test('the hook keeps working with a size setting it cannot read', t => {
  const log = path.join(tempDir(t), 'events.jsonl');
  hook(log, { OFFICE_EVENTS_MAX_BYTES: 'lots' }, { hook_event_name: 'Stop', session_id: 'abc' });
  assert.equal(JSON.parse(fs.readFileSync(log, 'utf8')).event, 'Stop');
  assert.equal(fs.existsSync(`${log}.1`), false);
});
