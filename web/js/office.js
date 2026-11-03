import { createState, apply, arrived } from './director.js';
import { bakeCharacter, bakeTiles, THEMES } from './sprites.js';

const config = await (await fetch('./config.json', { cache: 'no-cache' })).json();
const D = { idleAfterSec: 90, maxEvents: 10, fps: 30, theme: 'day', ...(config.display || {}) };
const theme = THEMES[new URLSearchParams(location.search).get('theme') || D.theme] || THEMES.day;
const TILE = 16, COLS = 22, ROWS = 16, AISLE = 8;

// 맵: 문자 하나가 타일 하나. W 벽 위  F 벽 면  N 창문  . 바닥  r 러그  | 유리(세로)  - 유리(가로)  + 유리 모서리  D 문  P 화분  B 빔프로젝터  t 테이블 윗줄  T 테이블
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
canvas.width = COLS * TILE; canvas.height = ROWS * TILE;
const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
const overlay = document.getElementById('overlay'); const view = document.getElementById('view');
const tiles = bakeTiles(theme);

// 배경은 한 번만 그려 두고 매 프레임 복사한다
const bg = document.createElement('canvas'); bg.width = canvas.width; bg.height = canvas.height;
{
  const c = bg.getContext('2d');
  const pick = { W: 'wallTop', F: 'wallFace', N: 'window', '.': 'floor', r: 'rug', u: 'rugEdgeT', b: 'rugEdgeB', '|': 'glassV', '-': 'glassH', '+': 'glassCorner', D: 'door', t: 'tableTop', T: 'table' };
  MAP.forEach((row, y) => [...row].forEach((ch, x) => {
    const base = ch === 'P' ? 'floor' : (pick[ch] || 'floor');
    c.drawImage(tiles[base === 'floor' && y % 2 === 1 ? 'floor2' : base], x * TILE, y * TILE);
    if (ch === 'P') c.drawImage(tiles.plant, x * TILE, y * TILE);
  }));
  c.drawImage(tiles.projector, 10 * TILE, 1 * TILE);
  // 회의 테이블(8..10, 11..12)
  c.fillStyle = theme.tableEdge; c.fillRect(8 * TILE + 1, 11 * TILE + 2, 46, 30);
  c.fillStyle = theme.table; c.fillRect(8 * TILE + 2, 11 * TILE + 3, 44, 28);
  c.fillStyle = theme.tableHi; c.fillRect(8 * TILE + 2, 11 * TILE + 3, 44, 3);
  c.fillStyle = theme.tableEdge; c.fillRect(8 * TILE + 2, 11 * TILE + 29, 44, 2);
  c.drawImage(tiles.chair, 7 * TILE - 4, 11 * TILE + 6); c.drawImage(tiles.chair, 11 * TILE + 4, 11 * TILE + 6);
}

// 캐릭터
const chars = Object.entries(config.characters).map(([id, cfg]) => {
  const [dx, dy] = cfg.desk;
  return { id, cfg, sprite: bakeCharacter(cfg), home: { x: dx, y: dy - 1 }, pos: { x: dx, y: dy - 1 }, dir: 'down', path: [], frame: 0, walkT: 0, blink: 0 };
});
const byId = Object.fromEntries(chars.map(c => [c.id, c]));
const isHome = p => chars.some(c => c.home.x === Math.round(p.x) && c.home.y === Math.round(p.y));
// 목적지: 자기 자리면 집, 남이면 그 사람이 지금 있는 책상 옆(x+2)
function destFor(c, going) {
  if (going === c.id) return { ...c.home };
  // 상대가 이동 중이면 지금 자리가 아니라 도착할 자리로 간다
  const host = state.chars[going]; const hostAt = host.going || host.at || going;
  const h = byId[hostAt].home; return { x: h.x + 2, y: h.y };
}
// 경로: 책상 옆 통로 열(x+2)로 나와 복도(AISLE)를 따라가고 목적지 열로 들어간다
function route(from, to) {
  const sx = Math.round(from.x) + (isHome(from) ? 2 : 0), tx = to.x + (isHome(to) ? 2 : 0);
  const pts = [{ x: sx, y: Math.round(from.y) }, { x: sx, y: AISLE }, { x: tx, y: AISLE }, { x: tx, y: to.y }, { x: to.x, y: to.y }];
  return pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
}

// 상태
const state = createState(config);
const tasksEl = document.getElementById('tasks'); const evEl = document.getElementById('events'); const hud = document.getElementById('hud');
document.getElementById('legend').innerHTML = chars.map(c => `<span style="--c:${c.cfg.color}">${c.cfg.name}</span>`).join('');
const esc = s => String(s ?? '').replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
let lastEventAt = performance.now();

function pushEvent(ev) {
  apply(state, ev); lastEventAt = performance.now();
  for (const c of chars) {
    const s = state.chars[c.id];
    if (s.going && !c.walking) { c.path = route(c.pos, destFor(c, s.going)); c.walking = s.going; }
  }
  renderBoard();
  const row = document.createElement('div'); row.className = 'ev';
  row.innerHTML = `<i>${esc(ev.event)}${ev.tool ? ' · ' + esc(ev.tool) : ''}</i><em>${esc(ev.detail || '')}</em>`;
  evEl.prepend(row); while (evEl.children.length > D.maxEvents) evEl.lastChild.remove();
}
function renderBoard() {
  tasksEl.innerHTML = state.tasks.length ? state.tasks.map(t => `<div class="task"><b class="${t.state === '결재 대기' ? 'wait' : ''}">${t.state}</b><span>${esc(t.title)}</span></div>`).join('') : '<div class="ev">아직 접수된 업무가 없습니다.</div>';
}

// 이벤트 소스
const params = new URLSearchParams(location.search);
if (params.has('demo')) {
  const script = [
    [0, { event: 'UserPromptSubmit', detail: '업무 이력 문서의 해시·경로 가림 처리' }],
    [1500, { event: 'PreToolUse', tool: 'Write', detail: '.pm/spec-001.md' }],
    [3000, { event: 'PreToolUse', tool: 'Agent', detail: 'SWE: 가림 규칙 구현' }],
    [6500, { event: 'SubagentStart' }],
    [7500, { event: 'PreToolUse', tool: 'Edit', agent_id: 'a1', detail: 'web/js/mask.js' }],
    [9500, { event: 'PreToolUse', tool: 'Bash', engine: 'codex', detail: 'codex exec: 정규식 오탐 원인 분석' }],
    [14000, { event: 'PostToolUse', tool: 'Bash', engine: 'codex' }],
    [17500, { event: 'SubagentStop' }],
    [21000, { event: 'Stop', detail: '결재 올립니다' }],
  ];
  hud.classList.add('live'); document.getElementById('hudtext').textContent = '데모 시나리오 재생 중';
  const t0 = performance.now(); let i = 0;
  const tick = () => { while (i < script.length && performance.now() - t0 >= script[i][0]) pushEvent({ ts: Date.now() / 1000, ...script[i++][1] }); if (i < script.length) setTimeout(tick, 100); };
  tick();
} else {
  const es = new EventSource('/events');
  es.onmessage = e => { try { pushEvent(JSON.parse(e.data)); } catch {} };
  es.addEventListener('live', () => { hud.classList.add('live'); document.getElementById('hudtext').textContent = '훅 이벤트 수신 중'; });
  es.onerror = () => { hud.classList.remove('live'); document.getElementById('hudtext').textContent = '서버 연결 끊김, 재시도 중'; };
}

// 오버레이(이름, 말풍선)는 DOM 으로. 캐릭터 수만큼만 있어 가볍다.
const labels = Object.fromEntries(chars.map(c => {
  const name = document.createElement('div'); name.className = 'name'; name.style.color = c.cfg.color; name.textContent = c.cfg.name;
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.style.display = 'none';
  overlay.append(name, bubble); return [c.id, { name, bubble }];
}));

let scale = 3;
function resize() {
  const stage = document.getElementById('stage');
  scale = Math.max(1, Math.floor(Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height)));
  canvas.style.width = canvas.width * scale + 'px'; canvas.style.height = canvas.height * scale + 'px';
  view.style.width = canvas.style.width; view.style.height = canvas.style.height;
}
addEventListener('resize', resize); resize();

const SPEED = 4; // 타일/초
const frameMs = 1000 / D.fps; let lastFrame = 0; let last = performance.now();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); requestAnimationFrame(loop); } });

function step(c, dt) {
  if (!c.path.length) return;
  const target = c.path[0]; const dx = target.x - c.pos.x, dy = target.y - c.pos.y; const dist = Math.hypot(dx, dy);
  if (dist < 0.02) { c.pos = { ...target }; c.path.shift(); if (!c.path.length) { arrived(state, c.id); c.walking = null; const s = state.chars[c.id]; c.dir = s.at === c.id ? 'down' : 'left'; if (s.going) { c.path = route(c.pos, destFor(c, s.going)); c.walking = s.going; } } return; }
  const mv = Math.min(dist, SPEED * dt);
  c.pos.x += dx / dist * mv; c.pos.y += dy / dist * mv;
  c.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  c.walkT += dt; c.frame = Math.floor(c.walkT * 8) % 4;
}

function loop(now) {
  if (document.hidden) return;
  requestAnimationFrame(loop);
  if (now - lastFrame < frameMs) return;
  const dt = Math.min((now - last) / 1000, 0.05); last = now; lastFrame = now;
  if (performance.now() - lastEventAt > D.idleAfterSec * 1000) for (const s of Object.values(state.chars)) if (['working', 'typing', 'thinking'].includes(s.status)) { s.status = 'idle'; s.bubble = ''; }

  ctx.drawImage(bg, 0, 0);
  for (const c of chars) step(c, dt);
  const order = [...chars].sort((a, b) => a.pos.y - b.pos.y);
  // 책상은 주인 캐릭터보다 앞(아래)에 있으므로 캐릭터 → 책상 순으로 그리되 y 정렬을 지킨다
  const drawables = [];
  for (const c of chars) { const [dx, dy] = c.cfg.desk; const on = ['working', 'typing', 'thinking'].includes(state.chars[c.id].status); drawables.push({ y: dy + 0.5, draw: () => { ctx.drawImage(tiles.deskL, dx * TILE, dy * TILE); ctx.drawImage(on ? tiles.deskROn : tiles.deskR, (dx + 1) * TILE, dy * TILE); } }); drawables.push({ y: dy - 1.1, draw: () => ctx.drawImage(tiles.chair, dx * TILE, (dy - 1) * TILE) }); }
  for (const c of order) {
    const s = state.chars[c.id];
    const typing = ['typing', 'working'].includes(s.status) && !c.path.length;
    const bob = typing ? (Math.floor(now / 180) % 2) : 0;
    const frame = c.path.length ? c.frame : 0;
    drawables.push({ y: c.pos.y + 0.01, draw: () => { ctx.drawImage(tiles.shadow, Math.round(c.pos.x * TILE), Math.round(c.pos.y * TILE)); ctx.drawImage(c.sprite[c.dir][frame], Math.round(c.pos.x * TILE), Math.round(c.pos.y * TILE) - 6 - bob); } });
    if (s.status === 'approval' && c.id === 'pm') drawables.push({ y: 99, draw: () => ctx.drawImage(tiles.stamp, Math.round(c.pos.x * TILE) + 13, Math.round(c.pos.y * TILE) - 12 + Math.round(Math.sin(now / 200)) ) });
  }
  drawables.sort((a, b) => a.y - b.y).forEach(d => d.draw());

  for (const c of chars) {
    const s = state.chars[c.id]; const L = labels[c.id];
    const px = (c.pos.x + 0.5) * TILE * scale, py = c.pos.y * TILE * scale;
    L.name.style.transform = `translate(${px}px, ${py - 17 * scale}px) translateX(-50%)`;
    if (s.bubble) { L.bubble.style.display = ''; L.bubble.textContent = s.bubble; L.bubble.style.transform = `translate(${px}px, ${py - 18 * scale}px) translate(-50%, -100%)`; }
    else L.bubble.style.display = 'none';
  }
}
requestAnimationFrame(loop);
