// 세션마다 방 하나. 이벤트의 session 으로 방을 찾고, 세션이 끝나거나 오래 조용하면 닫는다.
import { createState, apply } from './director.js';

export function createRooms(config, { max = 4, quietMs = 30 * 60 * 1000 } = {}) {
  return { config, max, quietMs, list: [] };
}

export function roomFor(rooms, session, now = Date.now()) {
  let r = rooms.list.find(r => r.id === session);
  if (r) return r;
  r = { id: session, label: session ? session.slice(0, 8) : '세션', state: createState(rooms.config), lastAt: now, startedAt: now };
  rooms.list.push(r);
  while (rooms.list.length > rooms.max) {
    const oldest = rooms.list.reduce((a, b) => (a.lastAt <= b.lastAt ? a : b));
    rooms.list.splice(rooms.list.indexOf(oldest), 1);
  }
  return r;
}

// 이벤트를 알맞은 방에 적용하고 그 방을 돌려준다. Codex 이벤트는 세션이 비어 있으면 가장 최근 방에 붙는다.
export function dispatch(rooms, ev, now = Date.now()) {
  let session = ev.session || '';
  if (!session && rooms.list.length) session = rooms.list.reduce((a, b) => (a.lastAt >= b.lastAt ? a : b)).id;
  const r = roomFor(rooms, session, now);
  r.lastAt = now;
  if (ev.event === 'SessionStart' && ev.cwd) r.label = ev.cwd.split('/').filter(Boolean).pop() || r.label;
  if (ev.event === 'SessionEnd') { rooms.list.splice(rooms.list.indexOf(r), 1); return null; }
  apply(r.state, ev);
  return r;
}

export function sweep(rooms, now = Date.now()) {
  rooms.list = rooms.list.filter(r => now - r.lastAt < rooms.quietMs);
}
