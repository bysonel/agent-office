import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createState, apply, arrived } from './director.js';

const config = await (await fetch('./config.json', { cache: 'no-cache' })).json();
const D = { idleAfterSec: 90, maxEvents: 10, fps: 30, pixelRatio: 1, shadows: true, ...(config.display || {}) };
const hex = h => parseInt(String(h).replace('#', ''), 16);
const CHARS = Object.fromEntries(Object.entries(config.characters).map(([id, c]) => [id, { name: c.name, desk: [c.desk[0], 0, c.desk[1]], hair: hex(c.hair || '#333333') }]));
const COLORS = Object.fromEntries(Object.entries(config.characters).map(([id, c]) => [id, hex(c.color)]));
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(D.pixelRatio);
renderer.shadowMap.enabled = D.shadows;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d22);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
camera.position.set(16, 17, 18);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(1, 0, -1); controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2.2;

scene.add(new THREE.HemisphereLight(0xfff6e5, 0x30323a, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(8, 18, 6); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
scene.add(sun);

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
function box(w, h, d, c, x, y, z, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}

// 바닥, 벽, 대표실 유리벽
const floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 20), mat(0xc9a877, { roughness: 1 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
box(26, 4, 0.3, 0xe9e4d6, 0, 2, -10);
box(0.3, 4, 20, 0xe9e4d6, -13, 2, 0);
const glass = mat(0xa8d8e8, { transparent: true, opacity: 0.35, roughness: 0.2 });
const g1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4, 7), glass); g1.position.set(5, 2, -6.5); scene.add(g1);
const g2 = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 0.12), glass); g2.position.set(9, 2, -3); scene.add(g2);
const rug = new THREE.Mesh(new THREE.PlaneGeometry(6, 5), mat(0x5e7a6e, { roughness: 1 })); rug.rotation.x = -Math.PI / 2; rug.position.set(9, 0.01, -6.5); scene.add(rug);
box(3, 0.9, 1.3, 0x6b4f2f, 0, 0.45, 6); // 회의 테이블
for (const [x, z] of [[-12, -8], [-12, 8], [12, 8]]) { box(0.6, 1.2, 0.6, 0x3d7a4e, x, 0.6, z); box(0.5, 0.5, 0.5, 0x8a6a4a, x, 0.25, z); }

function desk(id) {
  const [x, , z] = CHARS[id].desk; const g = new THREE.Group(); g.position.set(x, 0, z);
  box(2.6, 0.12, 1.3, 0xd9cdb6, 0, 0.78, 0, g);
  for (const sx of [-1.2, 1.2]) box(0.1, 0.78, 1.1, 0x8a7d6b, sx, 0.39, 0, g);
  const mon = box(1.2, 0.7, 0.06, 0x202228, 0, 1.25, -0.35, g); mon.name = 'monitor';
  const screen = box(1.1, 0.6, 0.02, 0x3a4256, 0, 1.25, -0.31, g); screen.name = 'screen';
  box(0.3, 0.05, 0.9, 0x2b2d33, -0.9, 0.87, 0.15, g);
  box(1, 0.1, 1, 0x4c4f58, 0, 0.5, 1.1, g); box(0.1, 1, 1, 0x4c4f58, 0.5, 1, 1.1, g); box(0.1, 0.5, 0.12, 0x4c4f58, 0, 0.25, 1.1, g);
  scene.add(g); return g;
}
const desks = Object.fromEntries(Object.keys(CHARS).map(id => [id, desk(id)]));

// 캐릭터: 몸 캡슐 + 머리 + 이름표 스프라이트
function labelSprite() {
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 100;
  const tex = new THREE.CanvasTexture(cv); tex.minFilter = THREE.LinearFilter;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(3.2, 1, 1); sp.center.set(0.5, 0);
  sp.draw = (name, bubble, color) => {
    const c = cv.getContext('2d'); c.clearRect(0, 0, 320, 100); c.textAlign = 'center';
    if (bubble) {
      c.font = '600 22px -apple-system, "Apple SD Gothic Neo", sans-serif';
      const w = Math.min(310, c.measureText(bubble).width + 30);
      c.fillStyle = '#fffdf7'; c.beginPath(); c.roundRect(160 - w / 2, 4, w, 38, 9); c.fill();
      c.fillStyle = '#1b1d22'; c.fillText(bubble, 160, 31);
    }
    c.font = 'bold 24px -apple-system, "Apple SD Gothic Neo", sans-serif';
    c.fillStyle = '#' + color.toString(16).padStart(6, '0'); c.fillText(name, 160, 82);
    tex.needsUpdate = true;
  };
  return sp;
}
function character(id) {
  const g = new THREE.Group(); const color = COLORS[id];
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.7, 4, 10), mat(color)); body.position.y = 0.75; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12), mat(0xf1c9a5)); head.position.y = 1.55; head.castShadow = true; g.add(head);
  const hair = box(0.5, 0.2, 0.52, CHARS[id].hair, 0, 1.78, 0, g);
  const arms = []; for (const sx of [-0.42, 0.42]) { const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.45, 3, 6), mat(color)); a.position.set(sx, 0.9, 0); g.add(a); arms.push(a); }
  const label = labelSprite(); label.position.y = 2.25; g.add(label);
  const [x, , z] = CHARS[id].desk; g.position.set(x, 0, z + 1.1); g.rotation.y = Math.PI;
  g.userData = { id, label, arms, body, head, hair, phase: Math.random() * 6 };
  label.draw(CHARS[id].name, '', color);
  scene.add(g); return g;
}
const actors = Object.fromEntries(Object.keys(CHARS).map(id => [id, character(id)]));
// 목적지가 사람이면 그 사람이 지금 있는 책상 옆에 선다. 자기 자리면 의자 위치.
const standAt = (who, visitor) => { const deskId = visitor === who ? who : (state.chars[who]?.at || who); const [x, , z] = CHARS[deskId].desk; return visitor === who ? new THREE.Vector3(x, 0, z + 1.1) : new THREE.Vector3(x + 1.9, 0, z + 1.4); };

// 상태 → 화면
const state = createState(config);
const tasksEl = document.getElementById('tasks'); const evEl = document.getElementById('events'); const hud = document.getElementById('hud');
const prev = {};
function syncLabels() {
  for (const [id, c] of Object.entries(state.chars)) {
    const key = c.status + '|' + c.bubble;
    if (prev[id] !== key) { actors[id].userData.label.draw(CHARS[id].name, c.bubble, COLORS[id]); prev[id] = key; }
    const screen = desks[id].getObjectByName('screen');
    screen.material.color.set(['working', 'typing', 'thinking'].includes(c.status) ? 0x7fd3ff : 0x3a4256);
  }
  tasksEl.innerHTML = state.tasks.length ? state.tasks.map(t => `<div class="task"><b class="${t.state === '결재 대기' ? 'wait' : ''}">${t.state}</b><span>${esc(t.title)}</span></div>`).join('') : '<div class="ev">아직 접수된 업무가 없습니다.</div>';
}
const esc = s => String(s ?? '').replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
function pushEvent(ev) {
  apply(state, ev); syncLabels(); lastEventAt = performance.now();
  const row = document.createElement('div'); row.className = 'ev';
  row.innerHTML = `<i>${esc(ev.event)}${ev.tool ? ' · ' + esc(ev.tool) : ''}</i><em>${esc(ev.detail || '')}</em>`;
  evEl.prepend(row); while (evEl.children.length > D.maxEvents) evEl.lastChild.remove();
}
let lastEventAt = performance.now();

// 이벤트 소스: SSE 또는 ?demo=1 시나리오
const params = new URLSearchParams(location.search);
if (params.has('demo')) {
  const script = [
    [0, { event: 'UserPromptSubmit', detail: '업무 이력 문서의 해시·경로 가림 처리' }],
    [1500, { event: 'PreToolUse', tool: 'Write', detail: '.pm/spec-001.md' }],
    [3000, { event: 'PreToolUse', tool: 'Agent', detail: 'SWE: 가림 규칙 구현' }],
    [5200, { event: 'SubagentStart' }],
    [6500, { event: 'PreToolUse', tool: 'Edit', agent_id: 'a1', detail: 'web/js/mask.js' }],
    [8500, { event: 'PreToolUse', tool: 'Bash', engine: 'codex', detail: 'codex exec: 정규식 오탐 원인 분석' }],
    [12000, { event: 'PostToolUse', tool: 'Bash', engine: 'codex' }],
    [14500, { event: 'SubagentStop' }],
    [17500, { event: 'Stop', detail: '결재 올립니다' }],
  ];
  hud.classList.add('live'); document.getElementById('hudtext').textContent = '데모 시나리오 재생 중';
  const t0 = performance.now(); let i = 0;
  const tick = () => { while (i < script.length && performance.now() - t0 >= script[i][0]) pushEvent({ ts: Date.now() / 1000, ...script[i++][1] }); if (i < script.length) requestAnimationFrame(tick); };
  tick();
} else {
  const es = new EventSource('/events'); let live = false;
  es.onmessage = e => { try { pushEvent(JSON.parse(e.data)); } catch {} };
  es.addEventListener('live', () => { live = true; hud.classList.add('live'); document.getElementById('hudtext').textContent = '훅 이벤트 수신 중'; });
  es.onerror = () => { hud.classList.remove('live'); document.getElementById('hudtext').textContent = '서버 연결 끊김, 재시도 중'; };
}

// 애니메이션
const clock = new THREE.Clock();
const frameMs = 1000 / D.fps; let lastFrame = 0;
document.addEventListener('visibilitychange', () => { if (!document.hidden) { clock.getDelta(); requestAnimationFrame(animate); } });
function animate(now = 0) {
  if (document.hidden) return;
  if (now - lastFrame < frameMs) { requestAnimationFrame(animate); return; }
  lastFrame = now;
  const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime;
  if (performance.now() - lastEventAt > D.idleAfterSec * 1000) { for (const c of Object.values(state.chars)) if (['working', 'typing', 'thinking'].includes(c.status)) { c.status = 'idle'; c.bubble = ''; } syncLabels(); }
  for (const [id, a] of Object.entries(actors)) {
    const c = state.chars[id]; const u = a.userData;
    if (c.going) {
      const dest = standAt(c.going, id); const d = dest.clone().sub(a.position); const dist = d.length();
      if (dist < 0.08) { a.position.copy(dest); arrived(state, id); syncLabels(); a.rotation.y = c.at === id ? Math.PI : -Math.PI / 2; }
      else { const step = Math.min(dist, 3.2 * dt); a.position.add(d.normalize().multiplyScalar(step)); a.rotation.y = Math.atan2(d.x, d.z); a.position.y = Math.abs(Math.sin(t * 14)) * 0.08; }
      u.arms.forEach((arm, k) => arm.rotation.x = Math.sin(t * 14 + k * Math.PI) * 0.6);
    } else {
      a.position.y = 0;
      if (c.status === 'typing' || c.status === 'working') { u.arms.forEach((arm, k) => { arm.rotation.x = -1.1 + Math.sin(t * 18 + k * 2 + u.phase) * 0.12; }); u.head.rotation.x = 0.15; }
      else if (c.status === 'thinking') { u.arms[1].rotation.x = -2.2; u.arms[0].rotation.x = 0; u.head.rotation.x = -0.1; u.head.rotation.z = Math.sin(t * 1.5) * 0.08; }
      else if (c.status === 'waiting') { u.arms[1].rotation.x = Math.PI; u.arms[0].rotation.x = 0; u.head.rotation.x = 0; }
      else { u.arms.forEach(arm => arm.rotation.x = 0); u.head.rotation.x = 0; u.head.rotation.z = 0; u.body.position.y = 0.75 + Math.sin(t * 2 + u.phase) * 0.015; }
    }
  }
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(animate);
}
function resize() { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize(); syncLabels(); animate();
