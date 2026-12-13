import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

// Starts the real server with its own HOME and an event log that already has lines.
async function startServer(t, initialLines) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'office-events-'));
  const log = path.join(home, 'events.jsonl');
  fs.writeFileSync(log, initialLines.map(l => l + '\n').join(''));
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, HOME: home, PORT: '0', OFFICE_HOST: '', OFFICE_EVENTS: log },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    child.kill();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const port = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', chunk => {
      out += chunk;
      const match = out.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) resolve(Number(match[1]));
    });
    child.once('exit', code => reject(new Error(`server exited with ${code}`)));
    setTimeout(() => reject(new Error(`server did not start: ${out}`)), 5000).unref();
  });
  return { port, log };
}

// Opens /events and collects the data of each message until closed.
function subscribe(t, port) {
  const events = [];
  const req = http.get({ host: '127.0.0.1', port, path: '/events' }, res => {
    let buffer = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = block.match(/^data: (.*)$/m);
        if (/^event: /m.test(block) || !data) continue;
        events.push(data[1]);
      }
    });
  });
  req.on('error', () => {});
  t.after(() => req.destroy());
  return { events };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const line = n => JSON.stringify({ event: 'Probe', detail: `line ${n}` });

test('a client that connects between watcher polls gets each line once', async t => {
  const { port, log } = await startServer(t, [line(1), line(2), line(3)]);
  const first = subscribe(t, port);
  await wait(500);

  // Append, then connect before the 300 ms watcher has read the new lines.
  fs.appendFileSync(log, line(4) + '\n' + line(5) + '\n');
  const second = subscribe(t, port);
  await wait(1000);
  fs.appendFileSync(log, line(6) + '\n');
  await wait(1000);

  assert.deepEqual(second.events, [1, 2, 3, 4, 5, 6].map(line));
  assert.deepEqual(first.events, [1, 2, 3, 4, 5, 6].map(line));
});

test('a line still being written is sent only once it is complete', async t => {
  const { port, log } = await startServer(t, [line(1)]);
  fs.appendFileSync(log, '{"event":"Pro');
  const client = subscribe(t, port);
  await wait(800);
  fs.appendFileSync(log, 'be","detail":"line 2"}\n');
  await wait(800);
  assert.deepEqual(client.events, [line(1), line(2)]);
});
