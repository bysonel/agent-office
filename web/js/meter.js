// 방마다 세션 상태와 토큰 계기판을 보여주는 상태 줄. 15초마다 /api/usage 를 불러
// 방 제목 옆(또는 방이 하나뿐이면 왼쪽 위 모서리)에 DOM 으로 그린다. 모델 호출 없이
// 서버가 세션 기록 파일만 읽어 계산한 값을 그대로 보여준다.
const POLL_MS = 15000;
const BARS = 6;

const nodes = new Map(); // room.id -> DOM 노드

function fmtK(n) {
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

function fmtAgo(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

function bars(ratio) {
  const filled = Math.min(BARS, Math.max(0, Math.round(ratio * BARS)));
  return '▮'.repeat(filled) + '▯'.repeat(BARS - filled);
}

function render(node, usage, room) {
  if (!usage) { node.textContent = ''; node.style.display = 'none'; return; }
  node.style.display = 'block';
  const ratio = usage.context / usage.contextLimit;
  node.classList.toggle('warn', ratio >= 0.6 && ratio < 0.8);
  node.classList.toggle('danger', ratio >= 0.8);
  const ago = fmtAgo(Date.now() - (room.lastAt || Date.now()));
  const clearBadge = ratio >= 0.8 ? '<b class="meter-clear">비우기</b>' : '';
  node.innerHTML = `PM 컨텍스트 ${fmtK(usage.context)}/${fmtK(usage.contextLimit)} ${bars(ratio)} · 출력 ${fmtK(usage.outputTotal)} · ${ago} ${clearBadge}`;
}

function ensureNode(overlay, room) {
  let node = nodes.get(room.id);
  if (!node) {
    node = document.createElement('div');
    node.className = 'room-meter';
    overlay.append(node);
    nodes.set(room.id, node);
  }
  return node;
}

function sessionId8(id) { return (id || '').slice(0, 8); }

// views: office.js 의 views 배열, scale: 현재 화면 배율
export async function updateMeters(views, scale) {
  const overlay = document.getElementById('overlay');
  const ids = new Set(views.map(v => v.room.id));
  for (const [id, node] of nodes) {
    if (!ids.has(id)) { node.remove(); nodes.delete(id); }
  }
  if (!views.length) return;

  const sessions = views.map(v => sessionId8(v.room.id)).filter(Boolean);
  let usageMap = {};
  if (sessions.length) {
    try {
      const res = await fetch(`/api/usage?sessions=${sessions.join(',')}`, { cache: 'no-cache' });
      if (res.ok) usageMap = await res.json();
    } catch { /* 네트워크 문제면 다음 주기에 다시 시도 */ }
  }

  const multi = views.length > 1;
  for (const v of views) {
    const node = ensureNode(overlay, v.room);
    const usage = usageMap[sessionId8(v.room.id)];
    render(node, usage, v.room);
    const tileX = multi ? v.origin.x + 1 : v.origin.x + 0.3;
    const tileY = multi ? v.origin.y + 1 : v.origin.y + 0.3;
    node.style.transform = `translate(${tileX * 16 * scale}px, ${tileY * 16 * scale}px)`;
  }
}
