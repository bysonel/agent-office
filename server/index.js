// 이벤트 로그를 tail 해서 SSE 로 흘리고 web/ 을 정적으로 서빙한다. 외부 의존성 없음.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { getUsage } from './usage.js';
import { approvals } from './approvals.js';
import { loadFurniture } from './furniture.js';
import { lastLines as tailLines } from './tail.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(ROOT, '..', 'web');
const ASSETS = path.join(ROOT, '..', 'assets');
const LOG = (process.env.OFFICE_EVENTS || '~/.claude/office/events.jsonl').replace(/^~/, os.homedir());
const PORT = Number(process.env.PORT || 8765);
const REPLAY = 40;
const CONFIG = path.join(ROOT, '..', 'office.config.json');

fs.mkdirSync(path.dirname(LOG), { recursive: true });
if (!fs.existsSync(LOG)) fs.writeFileSync(LOG, '');

const clients = new Set();
// Byte position just after the last complete line read so far. Lines before it
// have been broadcast; a new client gets its replay from the same position, so
// no line reaches it twice and a line still being written is never sent cut off.
let offset = lineEnd(fs.statSync(LOG).size);

function lineEnd(size) {
  const fd = fs.openSync(LOG, 'r');
  try {
    let position = size;
    while (position > 0) {
      const length = Math.min(64 * 1024, position);
      position -= length;
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, position);
      const newline = buf.lastIndexOf(0x0a);
      if (newline >= 0) return position + newline + 1;
    }
    return 0;
  } finally {
    fs.closeSync(fd);
  }
}
function readNew() {
  const size = fs.statSync(LOG).size;
  if (size < offset) offset = 0;
  if (size === offset) return;
  const buf = Buffer.alloc(size - offset);
  const fd = fs.openSync(LOG, 'r');
  try { fs.readSync(fd, buf, 0, buf.length, offset); } finally { fs.closeSync(fd); }
  const end = buf.lastIndexOf(0x0a);
  if (end < 0) return; // The last line is still being written.
  offset += end + 1;
  for (const line of buf.subarray(0, end).toString('utf8').split('\n')) if (line.trim()) broadcast(line);
}
function broadcast(line) {
  for (const res of clients) res.write(`data: ${line}\n\n`);
}
fs.watchFile(LOG, { interval: 300 }, readNew);

const MAX_LINES = 1000;
function lastLines(n) {
  return tailLines(LOG, Math.min(Number.isInteger(n) && n > 0 ? n : 200, MAX_LINES));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

const HOST = process.env.OFFICE_HOST || '127.0.0.1';
// Only names that point back at this machine, plus OFFICE_HOST if it was changed.
// Checking the Host header stops a page on another site from reaching the
// server through a DNS name that resolves to 127.0.0.1.
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', HOST.includes(':') ? `[${HOST}]` : HOST]);

function hostName(value) {
  try { return new URL(`http://${value}`).hostname; } catch { return null; }
}
function originHost(value) {
  try { return new URL(value).hostname; } catch { return null; }
}
// Serves file under dir, or answers 404 when the path leaves dir.
function serveFile(res, dir, relative) {
  const file = path.join(dir, relative);
  if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}
function refuse(res, code, message) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

const server = http.createServer((req, res) => {
  try { route(req, res); } catch (error) {
    // A malformed escape such as /% must not take the server down.
    if (res.headersSent) res.destroy();
    else refuse(res, error instanceof URIError ? 400 : 500, error instanceof URIError ? 'bad request' : 'internal error');
  }
});

function route(req, res) {
  if (!ALLOWED_HOSTS.has(hostName(req.headers.host))) return refuse(res, 403, 'forbidden host');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // Browsers send a cross-site form or text/plain POST without asking first,
    // so a change is accepted only as JSON and only from this server's page.
    if (req.headers.origin !== undefined && !ALLOWED_HOSTS.has(originHost(req.headers.origin))) return refuse(res, 403, 'forbidden origin');
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return refuse(res, 415, 'JSON required');
  }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    // Send lines the watcher has not read yet to the other clients first, then
    // replay up to the same position, so the watcher does not send them here again.
    readNew();
    for (const l of tailLines(LOG, REPLAY, offset)) res.write(`data: ${l}\n\n`);
    res.write('event: live\ndata: {}\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/config.json') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    fs.createReadStream(CONFIG).pipe(res);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/approvals') return approvals.list(req, res);
  const decision = url.pathname.match(/^\/api\/approvals\/([^/]+)\/(approve|reject)$/);
  if (req.method === 'POST' && decision) return approvals[decision[2]](req, res, decision[1]);
  if (url.pathname === '/api/usage') {
    const sessions = (url.searchParams.get('sessions') || '').split(',').map(s => s.trim()).filter(Boolean);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(getUsage(sessions)));
    return;
  }
  if (url.pathname === '/api/furniture') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(loadFurniture(path.join(ASSETS, 'furniture'))));
    return;
  }
  if (url.pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[' + lastLines(Number(url.searchParams.get('n') || 200)).join(',') + ']');
    return;
  }
  if (url.pathname.startsWith('/assets/')) return serveFile(res, ASSETS, decodeURIComponent(url.pathname.slice('/assets/'.length)));
  const pathname = decodeURIComponent(url.pathname);
  serveFile(res, WEB, pathname === '/' ? 'index.html' : pathname);
}
server.listen(PORT, HOST, () => console.log(`agent-office http://${HOST}:${server.address().port}  log=${LOG}`));
