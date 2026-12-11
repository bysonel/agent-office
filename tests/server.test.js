import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

// Starts the real server on a free port with its own HOME, so the approval and
// event files of the person running the tests are never touched.
async function startServer(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'office-server-'));
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, HOME: home, PORT: '0', OFFICE_HOST: '', OFFICE_EVENTS: path.join(home, 'events.jsonl') },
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
    setTimeout(() => reject(new Error(`server did not report a 127.0.0.1 address: ${out}`)), 5000).unref();
  });
  return { child, port };
}

function request(port, { method = 'GET', path: target = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('a malformed path is refused and the server keeps running', async t => {
  const { child, port } = await startServer(t);
  assert.equal(await request(port, { path: '/%' }), 400);
  assert.equal(await request(port, { path: '/assets/%E0%A4%A' }), 400);
  assert.equal(child.exitCode, null);
  assert.equal(await request(port), 200);
});

test('a path that only shares a prefix with web/ or assets/ is not served', async t => {
  const siblings = [`web-prefix-${process.pid}`, `assets-prefix-${process.pid}`];
  for (const dir of siblings) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'outside the served folders');
  }
  t.after(() => { for (const dir of siblings) fs.rmSync(dir, { recursive: true, force: true }); });
  const { port } = await startServer(t);
  assert.equal(await request(port, { path: `/..%2F${siblings[0]}%2Fsecret.txt` }), 404);
  assert.equal(await request(port, { path: `/assets/..%2F${siblings[1]}%2Fsecret.txt` }), 404);
  assert.equal(await request(port, { path: '/..%2Fpackage.json' }), 404);
});

test('a request addressed to another host name is refused', async t => {
  const { port } = await startServer(t);
  assert.equal(await request(port, { headers: { Host: `localhost:${port}` } }), 200);
  assert.equal(await request(port, { headers: { Host: `[::1]:${port}` } }), 200);
  assert.equal(await request(port, { path: '/api/approvals', headers: { Host: `rebind.example:${port}` } }), 403);
});

test('an approval can only be sent as JSON from the page itself', async t => {
  const { port } = await startServer(t);
  const route = '/api/approvals/some-id/approve';
  const json = { 'Content-Type': 'application/json' };
  assert.equal(await request(port, { method: 'POST', path: route, headers: { 'Content-Type': 'text/plain' }, body: '{}' }), 415);
  assert.equal(await request(port, { method: 'POST', path: route, headers: { ...json, Origin: 'https://attacker.example' }, body: '{}' }), 403);
  // Accepted checks reach the handler, which reports the unknown id.
  assert.equal(await request(port, { method: 'POST', path: route, headers: { ...json, Origin: `http://localhost:${port}` }, body: '{}' }), 404);
  assert.equal(await request(port, { method: 'POST', path: route, headers: json, body: '{}' }), 404);
});
