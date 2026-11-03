import { arrived } from './director.js';
import { createRooms, dispatch, sweep } from './rooms.js';
import { bakeCharacter, bakeTiles, THEMES } from './sprites.js';
import { updateMeters } from './meter.js';

const config = await (await fetch('./config.json', { cache: 'no-cache' })).json();
const D = { idleAfterSec: 90, maxEvents: 10, fps: 30, theme: 'day', maxRooms: 4, roomQuietMin: 30, ...(config.display || {}) };
const theme = THEMES[new URLSearchParams(location.search).get('theme') || D.theme] || THEMES.day;
const TILE = 16, COLS = 22, ROWS = 16, AISLE = 8, GAP = 1; // GAP 은 방 사이 타일 수

// 맵: 문자 하나가 타일 하나. W 벽 위  F 벽 면  N 창문  . 바닥  r 러그(u 윗단, b 아랫단)  | 유리벽  D 문  P 화분
const MAP = [
  'WWWWWWWWWWWWWWWWWWWWWW',
  'FFNFFFFNFFFFFFFFNFFFNF',
  '..............|.......',
  '..............|.......',
  '..............|.......',
  '..............|..uuu..',
  '..............|..rrr..',
  '..............|..bbb..',
  '..............D.......',
  '..............|.......',
  '..............|.......',
  '..............|.......',
  '..............|.......',
  '..............|.......',
  '.P............|.....P.',
  '......................',
];

const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay'); const view = document.getElementById('view');
const tiles = bakeTiles(theme);
const sprites = Object.fromEntries(Object.entries(config.characters).map(([id, c]) => [id, bakeCharacter(c)]));

// 방 배경은 한 번만 그려 두고 방마다 복사한다
const bg = document.createElement('canvas'); bg.width = COLS * TILE; bg.height = ROWS * TILE;
{
  const c = bg.getContext('2d');
  const pick = { W: 'wallTop', F: 'wallFace', N: 'window', '.': 'floor', r: 'rug', u: 'rugEdgeT', b: 'rugEdgeB', '|': 'glassV', D: 'door' };
  MAP.forEach((row, y) => [...row].forEach((ch, x) => {
    const base = ch === 'P' ? 'floor' : (pick[ch] || 'floor');
    c.drawImage(tiles[base === 'floor' && y % 2 === 1 ? 'floor2' : base], x * TILE, y * TILE);
    if (ch === 'P') c.drawImage(tiles.plant, x * TILE, y * TILE);
  }));
  c.drawImage(tiles.projector, 10 * TILE, 1 * TILE);
  c.drawImage(tiles.clock, 13 * TILE, 1 * TILE);
  c.drawImage(tiles.shelfTop, 20 * TILE, 2 * TILE); c.drawImage(tiles.shelfBottom, 20 * TILE, 3 * TILE);
  c.drawImage(tiles.cooler, 12 * TILE, 14 * TILE);
  c.fillStyle = theme.tableEdge; c.fillRect(8 * TILE + 1, 11 * TILE + 2, 46, 30);
  c.fillStyle = theme.table; c.fillRect(8 * TILE + 2, 11 * TILE + 3, 44, 28);
  c.fillStyle = theme.tableHi; c.fillRect(8 * TILE + 2, 11 * TILE + 3, 44, 3);
  c.fillStyle = theme.tableEdge; c.fillRect(8 * TILE + 2, 11 * TILE + 29, 44, 2);
  c.drawImage(tiles.chair, 7 * TILE - 4, 11 * TILE + 6); c.drawImage(tiles.chair, 11 * TILE + 4, 11 * TILE + 6);
}

// 방 하나의 화면 상태: 캐릭터 위치, 경로, 이름표 DOM
function makeView(room) {
  const chars = Object.entries(config.characters).map(([id, cfg]) => {
    const [dx, dy] = cfg.desk;
    const name = document.createElement('div'); name.className = 'name'; name.style.color = cfg.color; name.textContent = cfg.name;
    const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.style.display = 'none';
    overlay.append(name, bubble);
    return { id, cfg, home: { x: dx, y: dy - 1 }, pos: { x: dx, y: dy - 1 }, dir: 'down', path: [], frame: 0, walkT: 0, walking: null, name, bubble };
  });
  const title = document.createElement('div'); title.className = 'room-title'; overlay.append(title);
  return { room, chars, byId: Object.fromEntries(chars.map(c => [c.id, c])), title, origin: { x: 0, y: 0 } };
}
function dropView(v) { for (const c of v.chars) { c.name.remove(); c.bubble.remove(); } v.title.remove(); }

const isHome = (v, p) => v.chars.some(c => c.home.x === Math.round(p.x) && c.home.y === Math.round(p.y));
function destFor(v, c, going) {
  if (going === c.id) return { ...c.home };
  const host = v.room.state.chars[going]; const hostAt = host.going || host.at || going;
  const h = v.byId[hostAt].home; return { x: h.x + 2, y: h.y };
}
function route(v, from, to) {
  const sx = Math.round(from.x) + (isHome(v, from) ? 2 : 0), tx = to.x + (isHome(v, to) ? 2 : 0);
  const pts = [{ x: sx, y: Math.round(from.y) }, { x: sx, y: AISLE }, { x: tx, y: AISLE }, { x: tx, y: to.y }, { x: to.x, y: to.y }];
  return pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
}
function startWalks(v) {
  for (const c of v.chars) {
    const s = v.room.state.chars[c.id];
    if (s.going && !c.walking) { c.path = route(v, c.pos, destFor(v, c, s.going)); c.walking = s.going; }
  }
}

// 방 목록과 화면 배치
const rooms = createRooms(config, { max: D.maxRooms, quietMs: D.roomQuietMin * 60 * 1000 });
let views = [];
let scale = 3;
function layout() {
  const ids = rooms.list.map(r => r.id);
  for (const v of views) if (!ids.includes(v.room.id)) dropView(v);
  views = rooms.list.map(r => views.find(v => v.room.id === r.id) || makeView(r));
  const n = Math.max(1, views.length); const cols = n <= 1 ? 1 : 2; const rowsN = Math.ceil(n / cols);
  canvas.width = cols * COLS * TILE + (cols - 1) * GAP * TILE; canvas.height = rowsN * ROWS * TILE + (rowsN - 1) * GAP * TILE;
  ctx.imageSmoothingEnabled = false;
  views.forEach((v, i) => { v.origin = { x: (i % cols) * (COLS + GAP), y: Math.floor(i / cols) * (ROWS + GAP) }; });
  resize();
  updateMeters(views, scale);
}
setInterval(() => updateMeters(views, scale), 15000);
function resize() {
  const stage = document.getElementById('stage');
  const fit = Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height);
  scale = fit >= 2 ? Math.floor(fit) : Math.max(1, Math.round(fit * 4) / 4);
  canvas.style.width = canvas.width * scale + 'px'; canvas.style.height = canvas.height * scale + 'px';
  view.style.width = canvas.style.width; view.style.height = canvas.style.height;
}
addEventListener('resize', resize);

// 보드와 이벤트 목록
const tasksEl = document.getElementById('tasks'); const evEl = document.getElementById('events'); const hud = document.getElementById('hud');
document.getElementById('legend').innerHTML = Object.values(config.characters).map(c => `<span style="--c:${c.color}">${c.name}</span>`).join('');
const esc = s => String(s ?? '').replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
let lastEventAt = performance.now();
function renderBoard() {
  const items = rooms.list.flatMap(r => r.state.tasks.map(t => ({ ...t, room: r.label, many: rooms.list.length > 1 }))).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, D.maxTasks || 8);
  tasksEl.innerHTML = items.length ? items.map(t => `<div class="task"><b class="${t.state === '결재 대기' ? 'wait' : ''}">${t.state}</b>${t.many ? `<small>${esc(t.room)}</small>` : ''}<span>${esc(t.title)}</span></div>`).join('') : '<div class="ev">아직 접수된 업무가 없습니다.</div>';
}
function pushEvent(ev) {
  const before = rooms.list.map(r => r.id).join();
  const r = dispatch(rooms, ev);
  if (rooms.list.map(r => r.id).join() !== before) layout();
  lastEventAt = performance.now();
  const v = r && views.find(v => v.room === r); if (v) startWalks(v);
  renderBoard();
  const row = document.createElement('div'); row.className = 'ev';
  row.innerHTML = `<i>${esc(ev.event)}${ev.tool ? ' · ' + esc(ev.tool) : ''}</i><em>${esc(ev.detail || '')}</em>`;
  evEl.prepend(row); while (evEl.children.length > D.maxEvents) evEl.lastChild.remove();
}
setInterval(() => { const before = rooms.list.length; sweep(rooms); if (rooms.list.length !== before) { layout(); renderBoard(); } }, 60000);

// 이벤트 소스: SSE 또는 ?demo=1 시나리오(?demo=2 는 방 두 개)
const params = new URLSearchParams(location.search);
if (params.has('app')) document.body.classList.add('app');
if (params.has('demo')) {
  const S = params.get('demo') === '2' ? ['demo-a', 'demo-b'] : ['demo-a'];
  const script = [
    [0, { event: 'SessionStart', cwd: '/Users/me/dev/agent-office' }],
    [0, { event: 'UserPromptSubmit', detail: '업무 이력 문서의 해시·경로 가림 처리' }],
    [1500, { event: 'PreToolUse', tool: 'Write', detail: '.pm/spec-001.md' }],
    [3000, { event: 'PreToolUse', tool: 'Agent', detail: 'SWE: 가림 규칙 구현' }],
    [6500, { event: 'SubagentStart' }],
    [7500, { event: 'PreToolUse', tool: 'Edit', agent_id: 'a1', detail: 'web/js/mask.js' }],
    [9500, { event: 'PreToolUse', tool: 'Bash', engine: 'codex', detail: 'swe-run codex --spec .pm/spec-001.md' }],
    [12500, { src: 'codex', event: 'CodexTool', tool: 'command_execution', detail: 'npm test' }],
    [14000, { src: 'codex', event: 'CodexDone' }],
    [17500, { event: 'SubagentStop' }],
    [21000, { event: 'Stop', detail: '결재 올립니다' }],
  ];
  hud.classList.add('live'); document.getElementById('hudtext').textContent = '데모 시나리오 재생 중';
  const t0 = performance.now(); let i = 0;
  const tick = () => {
    while (i < script.length && performance.now() - t0 >= script[i][0]) { const [, e] = script[i++]; S.forEach((sid, k) => pushEvent({ ts: Date.now() / 1000, session: sid, ...e, cwd: k ? '/Users/me/dev/starply' : e.cwd })); }
    if (i < script.length) setTimeout(tick, 100);
  };
  tick();
} else {
  const es = new EventSource('/events');
  es.onmessage = e => { try { pushEvent(JSON.parse(e.data)); } catch {} };
  es.addEventListener('live', () => { hud.classList.add('live'); document.getElementById('hudtext').textContent = '훅 이벤트 수신 중'; });
  es.onerror = () => { hud.classList.remove('live'); document.getElementById('hudtext').textContent = '서버 연결 끊김, 재시도 중'; };
}
layout();

// 애니메이션
const SPEED = 4; // 타일/초
const frameMs = 1000 / D.fps; let lastFrame = 0; let last = performance.now();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); requestAnimationFrame(loop); } });

function step(v, c, dt) {
  if (!c.path.length) return;
  const target = c.path[0]; const dx = target.x - c.pos.x, dy = target.y - c.pos.y; const dist = Math.hypot(dx, dy);
  if (dist < 0.02) {
    c.pos = { ...target }; c.path.shift();
    if (!c.path.length) {
      arrived(v.room.state, c.id); c.walking = null;
      const s = v.room.state.chars[c.id]; c.dir = s.at === c.id ? 'down' : 'left';
      if (s.going) { c.path = route(v, c.pos, destFor(v, c, s.going)); c.walking = s.going; }
    }
    return;
  }
  const mv = Math.min(dist, SPEED * dt);
  c.pos.x += dx / dist * mv; c.pos.y += dy / dist * mv;
  c.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  c.walkT += dt; c.frame = Math.floor(c.walkT * 8) % 4;
}

function drawRoom(v, now) {
  const ox = v.origin.x * TILE, oy = v.origin.y * TILE;
  ctx.drawImage(bg, ox, oy);
  const st = v.room.state;
  const drawables = [];
  for (const c of v.chars) {
    const [dx, dy] = c.cfg.desk; const on = ['working', 'typing', 'thinking'].includes(st.chars[c.id].status);
    drawables.push({ y: dy + 0.5, draw: () => { ctx.drawImage(tiles.deskL, ox + dx * TILE, oy + dy * TILE); ctx.drawImage(on ? tiles.deskROn : tiles.deskR, ox + (dx + 1) * TILE, oy + dy * TILE); } });
    drawables.push({ y: dy - 1.1, draw: () => ctx.drawImage(tiles.chair, ox + dx * TILE, oy + (dy - 1) * TILE) });
  }
  for (const c of v.chars) {
    const s = st.chars[c.id];
    const typing = ['typing', 'working'].includes(s.status) && !c.path.length;
    const bob = typing ? (Math.floor(now / 180) % 2) : 0;
    const frame = c.path.length ? c.frame : 0;
    const px = ox + Math.round(c.pos.x * TILE), py = oy + Math.round(c.pos.y * TILE);
    drawables.push({ y: c.pos.y + 0.01, draw: () => { ctx.drawImage(tiles.shadow, px, py); ctx.drawImage(sprites[c.id][c.dir][frame], px, py - 6 - bob); } });
    if (s.status === 'approval') drawables.push({ y: 99, draw: () => ctx.drawImage(tiles.stamp, px + 13, py - 12 + Math.round(Math.sin(now / 200))) });
  }
  drawables.sort((a, b) => a.y - b.y).forEach(d => d.draw());
  for (const c of v.chars) {
    const s = st.chars[c.id];
    const px = (v.origin.x + c.pos.x + 0.5) * TILE * scale, py = (v.origin.y + c.pos.y) * TILE * scale;
    c.name.style.transform = `translate(${px}px, ${py - 17 * scale}px) translateX(-50%)`;
    if (s.bubble) { c.bubble.style.display = ''; c.bubble.textContent = s.bubble.length > 28 ? s.bubble.slice(0, 27) + '…' : s.bubble; c.bubble.style.transform = `translate(${px}px, ${py - 18 * scale}px) translate(-50%, -100%)`; }
    else c.bubble.style.display = 'none';
  }
  v.title.textContent = v.room.label; v.title.style.display = views.length > 1 ? '' : 'none';
  v.title.style.transform = `translate(${(v.origin.x + 1) * TILE * scale}px, ${(v.origin.y + 0.3) * TILE * scale}px)`;
}

function loop(now) {
  if (document.hidden) return;
  requestAnimationFrame(loop);
  if (now - lastFrame < frameMs) return;
  const dt = Math.min((now - last) / 1000, 0.05); last = now; lastFrame = now;
  if (performance.now() - lastEventAt > D.idleAfterSec * 1000) for (const r of rooms.list) for (const s of Object.values(r.state.chars)) if (['working', 'typing', 'thinking'].includes(s.status)) { s.status = 'idle'; s.bubble = ''; }
  ctx.fillStyle = '#20242b'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const v of views) { for (const c of v.chars) step(v, c, dt); drawRoom(v, now); }
}
requestAnimationFrame(loop);
