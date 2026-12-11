import { arrived } from './director.js';
import { createRooms, dispatch, sweep } from './rooms.js';
import { bakeCharacter, bakeCharacterFromSheet, bakeTiles, THEMES } from './sprites.js';
import { updateMeters } from './meter.js';
import { isDemoMode } from './view-mode.js';
import { furnitureDrawable, loadPlacedFurniture } from './furniture.js';

const params = new URLSearchParams(location.search);
const demo = isDemoMode(params);

const config = await (await fetch('./config.json', { cache: 'no-cache' })).json();
const D = { idleAfterSec: 90, maxEvents: 10, fps: 30, theme: 'day', maxRooms: 4, roomQuietMin: 30, ...(config.display || {}) };
const theme = THEMES[new URLSearchParams(location.search).get('theme') || D.theme] || THEMES.day;
const TILE = 16, COLS = 36, ROWS = 18;

// 큰 사무실 지도 한 장. 문자 하나가 타일 하나.
// W 벽 위  F 벽 면  N 창문  . 바닥  | 유리 세로  - 유리 가로  + 유리 모서리  D 문  P 화분
// C 정수기  K 시계(벽 면 위)  B 빔프로젝터(벽 면 위)  u/r/b 러그 위/중/아래단
const MAP = [
  'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
  'FFNFFFFNFFFFBFFFNFFFFNFFFKFFFNFFFFNF',
  '..........................|.........',
  '..........................|...uuu...',
  '..........................|...rrr...',
  '..........................D...bbb...',
  '..........................|.........',
  '..........................|.........',
  '..........................+---------',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '.P..........................C......P',
  '....................................',
];

// 부서 원점(타일). 빈 부서도 책상과 의자는 늘 그린다.
const DEPT_ORIGINS = [{ x: 2, y: 3 }, { x: 14, y: 3 }, { x: 2, y: 11 }, { x: 14, y: 11 }];
const nonFixedChars = Object.entries(config.characters).filter(([, c]) => !c.fixed);
const ceoId = Object.keys(config.characters).find(id => config.characters[id].fixed);
const ceoCfg = config.characters[ceoId];

const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay'); const view = document.getElementById('view');
const tiles = bakeTiles(theme);
// characterStyle 이 metrocity 면 레이어 시트를 합성해 쓰고, 실패하거나 code 면 기존 코드 캐릭터로 돌아간다.
// 시작 시 전부 구워질 때까지 기다린 뒤에야 아래 화면 로직이 돈다(모듈 최상위 await).
const CHAR_STYLE = D.characterStyle === 'metrocity' ? 'metrocity' : 'code';
const sprites = Object.fromEntries(await Promise.all(Object.entries(config.characters).map(async ([id, c]) => {
  if (CHAR_STYLE !== 'metrocity') return [id, bakeCharacter(c)];
  try { return [id, await bakeCharacterFromSheet(c.sprite)]; }
  catch (e) { console.warn(`metrocity 캐릭터(${id}) 로딩 실패, 코드 캐릭터로 대체:`, e); return [id, bakeCharacter(c)]; }
})));

// 걸을 수 있는 칸: ., D, 러그. 그 외(벽, 유리, 화분, 정수기)는 지도에서 바로 막힌다.
const WALK_CHARS = new Set(['.', 'D', 'u', 'r', 'b']);
const blocked = MAP.map(row => [...row].map(ch => !WALK_CHARS.has(ch)));
function block(x, y) { if (blocked[y]) blocked[y][x] = true; }
block(ceoCfg.desk[0], ceoCfg.desk[1]); block(ceoCfg.desk[0] + 1, ceoCfg.desk[1]); // 대표 책상
block(35, 2); block(35, 3); // 책장
for (let x = 28; x <= 30; x++) for (let y = 12; y <= 13; y++) block(x, y); // 회의 테이블
for (const o of DEPT_ORIGINS) for (const [, cfg] of nonFixedChars) { const [dx, dy] = cfg.desk; block(o.x + dx, o.y + dy); block(o.x + dx + 1, o.y + dy); }
// office.config.json 의 furniture 에 배치한 pixel-agents 형식 가구. 발밑 칸은 막는다.
const furniture = await loadPlacedFurniture(config.furniture, COLS, ROWS);
for (const item of furniture) for (const [x, y] of item.blocks) block(x, y);

// 4방향 BFS. 시작과 목적지가 같으면 그 자리 한 점만 돌려줘 arrived 가 바로 불리게 한다.
function bfsPath(from, to) {
  const start = { x: Math.round(from.x), y: Math.round(from.y) };
  if (start.x === to.x && start.y === to.y) return [{ ...to }];
  const key = (x, y) => y * COLS + x;
  const visited = new Set([key(start.x, start.y)]);
  const prev = new Map();
  const queue = [start];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let found = false;
  while (queue.length) {
    const cur = queue.shift();
    if (cur.x === to.x && cur.y === to.y) { found = true; break; }
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || blocked[ny][nx]) continue;
      const k = key(nx, ny);
      if (visited.has(k)) continue;
      visited.add(k); prev.set(k, cur); queue.push({ x: nx, y: ny });
    }
  }
  if (!found) return [{ ...to }];
  const full = [{ x: to.x, y: to.y }];
  let ck = key(to.x, to.y);
  while (ck !== key(start.x, start.y)) { const p = prev.get(ck); full.push(p); ck = key(p.x, p.y); }
  full.reverse();
  // 방향이 바뀌는 지점만 남겨 직선 구간을 하나의 이동으로 만든다
  const pts = [];
  for (let i = 1; i < full.length; i++) {
    if (i === full.length - 1) { pts.push(full[i]); continue; }
    const dx = full[i].x - full[i - 1].x, dy = full[i].y - full[i - 1].y;
    const dx2 = full[i + 1].x - full[i].x, dy2 = full[i + 1].y - full[i].y;
    if (dx !== dx2 || dy !== dy2) pts.push(full[i]);
  }
  return pts;
}

// 부서 배경은 한 번만 그려 둔다. 책상·의자는 입주 여부에 따라 매 프레임 다시 그린다.
const bg = document.createElement('canvas'); bg.width = COLS * TILE; bg.height = ROWS * TILE;
{
  const c = bg.getContext('2d');
  const pick = { W: 'wallTop', F: 'wallFace', N: 'window', '.': 'floor', '|': 'glassV', '-': 'glassH', '+': 'glassCorner', D: 'door', K: 'clock', u: 'rugEdgeT', r: 'rug', b: 'rugEdgeB' };
  MAP.forEach((row, y) => [...row].forEach((ch, x) => {
    let base = (ch === 'P' || ch === 'C') ? 'floor' : (ch === 'B' ? 'wallFace' : (pick[ch] || 'floor'));
    if (base === 'floor' && y % 2 === 1) base = 'floor2';
    c.drawImage(tiles[base], x * TILE, y * TILE);
    if (ch === 'P') c.drawImage(tiles.plant, x * TILE, y * TILE);
    if (ch === 'C') c.drawImage(tiles.cooler, x * TILE, y * TILE);
    if (ch === 'B') c.drawImage(tiles.projector, x * TILE, y * TILE);
  }));
  c.drawImage(tiles.shelfTop, 35 * TILE, 2 * TILE); c.drawImage(tiles.shelfBottom, 35 * TILE, 3 * TILE);
  c.fillStyle = theme.tableEdge; c.fillRect(28 * TILE + 1, 12 * TILE + 2, 46, 30);
  c.fillStyle = theme.table; c.fillRect(28 * TILE + 2, 12 * TILE + 3, 44, 28);
  c.fillStyle = theme.tableHi; c.fillRect(28 * TILE + 2, 12 * TILE + 3, 44, 3);
  c.fillStyle = theme.tableEdge; c.fillRect(28 * TILE + 2, 12 * TILE + 29, 44, 2);
  c.drawImage(tiles.chair, 27 * TILE - 4, 12 * TILE + 6); c.drawImage(tiles.chair, 31 * TILE + 4, 12 * TILE + 6);
}

canvas.width = COLS * TILE; canvas.height = ROWS * TILE;
ctx.imageSmoothingEnabled = false;

// 대표는 사무실 공통 캐릭터 한 명. 제자리에서 상태만 바뀌고 걸어 다니지 않는다.
const ceoHome = { x: ceoCfg.desk[0], y: ceoCfg.desk[1] - 1 };
function makeNameBubble(cfg) {
  const name = document.createElement('div'); name.className = 'name'; name.style.color = cfg.color; name.textContent = cfg.name;
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.style.display = 'none';
  overlay.append(name, bubble);
  return { name, bubble };
}
const { name: ceoName, bubble: ceoBubble } = makeNameBubble(ceoCfg);
const ceoChar = { id: ceoId, cfg: ceoCfg, home: ceoHome, pos: { ...ceoHome }, dir: 'down', frame: 0, path: [], name: ceoName, bubble: ceoBubble };
let latestRoomId = null; // 가장 최근 이벤트가 온 부서. 대표 상태가 이를 따른다.
const ceoQueue = []; // 결재 받으러 온 순서. 같은 자리에 둘이 오면 뒤에 온 쪽이 한 칸 아래에 선다.

// 부서 하나의 화면 상태: 캐릭터 위치, 경로, 이름표 DOM
function makeView(slot, room) {
  const origin = DEPT_ORIGINS[slot];
  const chars = nonFixedChars.map(([id, cfg]) => {
    const [dx, dy] = cfg.desk;
    const deskAbs = { x: origin.x + dx, y: origin.y + dy };
    const home = { x: deskAbs.x, y: deskAbs.y - 1 };
    const { name, bubble } = makeNameBubble(cfg);
    return { id, cfg, deskAbs, home, pos: { ...home }, dir: 'down', path: [], frame: 0, walkT: 0, walking: null, name, bubble };
  });
  const title = document.createElement('div'); title.className = 'room-title'; overlay.append(title);
  return { slot, origin, room, chars, byId: Object.fromEntries(chars.map(c => [c.id, c])), title };
}
function dropView(d) { for (const c of d.chars) { c.name.remove(); c.bubble.remove(); } if (d.title) d.title.remove(); d.chars = []; d.byId = {}; d.title = null; d.room = null; }

const depts = DEPT_ORIGINS.map((origin, slot) => ({ slot, origin, room: null, chars: [], byId: {}, title: null }));

function pruneCeoQueue() {
  for (let i = ceoQueue.length - 1; i >= 0; i--) {
    const d = depts.find(dd => dd.room && dd.room.id === ceoQueue[i]);
    const pm = d && d.room.state.chars.pm;
    if (!pm || !(pm.going === ceoId || pm.at === ceoId)) ceoQueue.splice(i, 1);
  }
}
function ceoSlot(roomId) {
  if (!ceoQueue.includes(roomId)) ceoQueue.push(roomId);
  return { x: ceoHome.x + 2, y: ceoHome.y + ceoQueue.indexOf(roomId) };
}
// 목적지가 사람이면 그 사람이 지금 있는(또는 가고 있는) 자리의 방문자 칸으로 간다.
function destFor(d, c, going) {
  if (going === c.id) return { ...c.home };
  if (going === ceoId) return ceoSlot(d.room.id);
  const host = d.room.state.chars[going]; const hostAt = host.going || host.at || going;
  const h = d.byId[hostAt].home; return { x: h.x + 2, y: h.y };
}
function route(d, from, to) { return bfsPath(from, to); }
function startWalks(d) {
  pruneCeoQueue();
  for (const c of d.chars) {
    const s = d.room.state.chars[c.id];
    if (s.going && !c.walking) { c.path = route(d, c.pos, destFor(d, c, s.going)); c.walking = s.going; }
  }
}

// 세션과 부서의 대응: 빈 부서 중 번호가 가장 낮은 곳에 들어간다
function assignDepts() {
  const activeIds = new Set(rooms.list.map(r => r.id));
  for (const d of depts) if (d.room && !activeIds.has(d.room.id)) dropView(d);
  for (const r of rooms.list) {
    if (depts.some(d => d.room && d.room.id === r.id)) continue;
    const free = depts.find(d => !d.room);
    if (!free) continue;
    Object.assign(free, makeView(free.slot, r));
  }
}
let scale = 3;
function updateLiveMeters() {
  if (!demo) return updateMeters(depts.filter(d => d.room), scale);
}
function layout() { assignDepts(); resize(); updateLiveMeters(); }
if (!demo) setInterval(updateLiveMeters, 15000);
function resize() {
  const stage = document.getElementById('stage');
  const fit = Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height);
  scale = fit >= 2 ? Math.floor(fit) : Math.max(1, Math.floor(fit * 4) / 4); // 내림이라 캔버스가 무대를 넘지 않는다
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
  if (r) latestRoomId = r.id;
  lastEventAt = performance.now();
  const d = r && depts.find(d => d.room && d.room.id === r.id); if (d) startWalks(d);
  renderBoard();
  const row = document.createElement('div'); row.className = 'ev';
  row.innerHTML = `<i>${esc(ev.event)}${ev.tool ? ' · ' + esc(ev.tool) : ''}</i><em>${esc(ev.detail || '')}</em>`;
  evEl.prepend(row); while (evEl.children.length > D.maxEvents) evEl.lastChild.remove();
}
setInterval(() => { const before = rooms.list.length; sweep(rooms); if (rooms.list.length !== before) { layout(); renderBoard(); } }, 60000);

// 방 목록
const rooms = createRooms(config, { max: D.maxRooms, quietMs: D.roomQuietMin * 60 * 1000 });

// 이벤트 소스: SSE 또는 ?demo=1 시나리오(?demo=2 는 부서 두 개)
if (params.has('app')) document.body.classList.add('app');
if (demo) {
  const S = params.get('demo') === '2' ? ['demo-a', 'demo-b'] : ['demo-a'];
  const script = [
    [0, { event: 'SessionStart', cwd: '/examples/demo-office' }],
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
    while (i < script.length && performance.now() - t0 >= script[i][0]) { const [, e] = script[i++]; S.forEach((sid, k) => pushEvent({ ts: Date.now() / 1000, session: sid, ...e, cwd: k ? '/examples/demo-studio' : e.cwd })); }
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

function step(d, c, dt) {
  if (!c.path.length) return;
  const target = c.path[0]; const dx = target.x - c.pos.x, dy = target.y - c.pos.y; const dist = Math.hypot(dx, dy);
  if (dist < 0.02) {
    c.pos = { ...target }; c.path.shift();
    if (!c.path.length) {
      arrived(d.room.state, c.id); c.walking = null;
      const s = d.room.state.chars[c.id]; c.dir = s.at === c.id ? 'down' : 'left';
      if (s.going) { c.path = route(d, c.pos, destFor(d, c, s.going)); c.walking = s.going; }
    }
    return;
  }
  const mv = Math.min(dist, SPEED * dt);
  c.pos.x += dx / dist * mv; c.pos.y += dy / dist * mv;
  c.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  c.walkT += dt; c.frame = Math.floor(c.walkT * 8) % 4;
}

function deskDrawable(deskAbs, on) {
  return [
    { y: deskAbs.y + 0.5, draw: () => { ctx.drawImage(tiles.deskL, deskAbs.x * TILE, deskAbs.y * TILE); ctx.drawImage(on ? tiles.deskROn : tiles.deskR, (deskAbs.x + 1) * TILE, deskAbs.y * TILE); } },
    { y: deskAbs.y - 1.1, draw: () => ctx.drawImage(tiles.chair, deskAbs.x * TILE, (deskAbs.y - 1) * TILE) },
  ];
}
function charDrawable(c, s, now) {
  const typing = ['typing', 'working'].includes(s.status) && !c.path.length;
  const bob = typing ? (Math.floor(now / 180) % 2) : 0;
  const frame = c.path.length ? c.frame : 0;
  const px = Math.round(c.pos.x * TILE), py = Math.round(c.pos.y * TILE);
  // metrocity 는 32x32 프레임이라 타일 중심에 맞추려고 더 왼쪽/위로 당기고, 그림자도 프레임 안에 이미 구워져 있다.
  const out = CHAR_STYLE === 'metrocity'
    ? [{ y: c.pos.y + 0.01, draw: () => ctx.drawImage(sprites[c.id][c.dir][frame], px - 8, py - 14 - bob) }]
    : [{ y: c.pos.y + 0.01, draw: () => { ctx.drawImage(tiles.shadow, px, py); ctx.drawImage(sprites[c.id][c.dir][frame], px, py - 6 - bob); } }];
  if (s.status === 'approval') out.push({ y: 99, draw: () => ctx.drawImage(tiles.stamp, px + 13, py - 12 + Math.round(Math.sin(now / 200))) });
  return out;
}
// metrocity 프레임은 머리 꼭대기가 코드 캐릭터보다 8px 더 위(py-14 vs py-6)라 이름표/말풍선도 그만큼 올린다.
const NAME_Y = CHAR_STYLE === 'metrocity' ? 31 : 17;
const BUBBLE_Y = CHAR_STYLE === 'metrocity' ? 32 : 18;
function placeNameBubble(c, s) {
  const px = (c.pos.x + 0.5) * TILE * scale, py = c.pos.y * TILE * scale;
  c.name.style.transform = `translate(${px}px, ${py - NAME_Y * scale}px) translateX(-50%)`;
  if (s.bubble) { c.bubble.style.display = ''; c.bubble.textContent = s.bubble.length > 28 ? s.bubble.slice(0, 27) + '…' : s.bubble; c.bubble.style.transform = `translate(${px}px, ${py - BUBBLE_Y * scale}px) translate(-50%, -100%)`; }
  else c.bubble.style.display = 'none';
}

function draw(now) {
  ctx.drawImage(bg, 0, 0);
  const drawables = [];
  for (const d of depts) {
    for (const [id, cfg] of nonFixedChars) {
      const [dx, dy] = cfg.desk; const deskAbs = { x: d.origin.x + dx, y: d.origin.y + dy };
      const on = d.room && ['working', 'typing', 'thinking'].includes(d.room.state.chars[id].status);
      drawables.push(...deskDrawable(deskAbs, on));
    }
  }
  drawables.push(...deskDrawable({ x: ceoCfg.desk[0], y: ceoCfg.desk[1] }, false));
  for (const item of furniture) drawables.push(furnitureDrawable(ctx, item, TILE));
  for (const d of depts) {
    if (!d.room) continue;
    for (const c of d.chars) drawables.push(...charDrawable(c, d.room.state.chars[c.id], now));
  }
  const latest = depts.find(d => d.room && d.room.id === latestRoomId) || depts.find(d => d.room);
  const ceoState = latest ? latest.room.state.chars[ceoId] : { status: 'idle', bubble: '' };
  drawables.push(...charDrawable(ceoChar, ceoState, now));
  drawables.sort((a, b) => a.y - b.y).forEach(x => x.draw());

  for (const d of depts) {
    if (!d.room) continue;
    for (const c of d.chars) placeNameBubble(c, d.room.state.chars[c.id]);
    d.title.textContent = d.room.label;
    d.title.style.transform = `translate(${d.origin.x * TILE * scale}px, ${(d.origin.y + 7.1) * TILE * scale}px)`; // 부서 이름표는 묶음 아래쪽, 캐릭터 말풍선과 안 겹친다
  }
  placeNameBubble(ceoChar, ceoState);
}

function loop(now) {
  if (document.hidden) return;
  requestAnimationFrame(loop);
  if (now - lastFrame < frameMs) return;
  const dt = Math.min((now - last) / 1000, 0.05); last = now; lastFrame = now;
  if (performance.now() - lastEventAt > D.idleAfterSec * 1000) for (const d of depts) if (d.room) for (const s of Object.values(d.room.state.chars)) if (['working', 'typing', 'thinking'].includes(s.status)) { s.status = 'idle'; s.bubble = ''; }
  for (const d of depts) if (d.room) for (const c of d.chars) step(d, c, dt);
  draw(now);
}
requestAnimationFrame(loop);
