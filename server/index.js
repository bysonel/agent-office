// 이벤트 로그를 tail 해서 SSE 로 흘리고 web/ 을 정적으로 서빙한다. 외부 의존성 없음.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { getUsage } from './usage.js';
import { approvals } from './approvals.js';
import { loadFurniture } from './furniture.js';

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
let offset = fs.statSync(LOG).size;
let carry = '';

function readNew() {
  const size = fs.statSync(LOG).size;
  if (size < offset) { offset = 0; carry = ''; }
  if (size === offset) return;
  const buf = Buffer.alloc(size - offset);
  const fd = fs.openSync(LOG, 'r');
  fs.readSync(fd, buf, 0, buf.length, offset);
  fs.closeSync(fd);
  offset = size;
  const text = carry + buf.toString('utf8');
  const lines = text.split('\n');
  carry = lines.pop();
  for (const line of lines) if (line.trim()) broadcast(line);
}
function broadcast(line) {
  for (const res of clients) res.write(`data: ${line}\n\n`);
}
fs.watchFile(LOG, { interval: 300 }, readNew);

function lastLines(n) {
  const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean);
  return lines.slice(-n);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    for (const l of lastLines(REPLAY)) res.write(`data: ${l}\n\n`);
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
  if (url.pathname.startsWith('/assets/')) {
    const afile = path.join(ASSETS, decodeURIComponent(url.pathname.slice('/assets/'.length)));
    if (!afile.startsWith(ASSETS) || !fs.existsSync(afile) || fs.statSync(afile).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(afile)] || 'application/octet-stream' });
    fs.createReadStream(afile).pipe(res);
    return;
  }
  const pathname = decodeURIComponent(url.pathname);
  let file = path.join(WEB, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`agent-office http://localhost:${PORT}  log=${LOG}`));
