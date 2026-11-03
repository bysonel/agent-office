import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRooms, dispatch, sweep } from '../web/js/rooms.js';

const config = JSON.parse(readFileSync(new URL('../office.config.json', import.meta.url), 'utf8'));

test('세션마다 방이 생기고 SessionStart 의 cwd 가 방 이름이 된다', () => {
  const rooms = createRooms(config);
  dispatch(rooms, { session: 'aaaa1111', event: 'SessionStart', cwd: '/Users/x/dev/agent-office' });
  dispatch(rooms, { session: 'bbbb2222', event: 'UserPromptSubmit', detail: '다른 세션' });
  assert.equal(rooms.list.length, 2);
  assert.equal(rooms.list[0].label, 'agent-office');
  assert.equal(rooms.list[1].state.chars.pm.status, 'thinking');
  assert.equal(rooms.list[0].state.chars.pm.status, 'idle');
});

test('SessionEnd 는 방을 닫고, 조용한 방은 sweep 이 치운다', () => {
  const rooms = createRooms(config, { quietMs: 1000 });
  dispatch(rooms, { session: 'a', event: 'SessionStart' }, 0);
  dispatch(rooms, { session: 'b', event: 'SessionStart' }, 0);
  dispatch(rooms, { session: 'a', event: 'SessionEnd' }, 10);
  assert.deepEqual(rooms.list.map(r => r.id), ['b']);
  sweep(rooms, 5000);
  assert.equal(rooms.list.length, 0);
});

test('방 수가 상한을 넘으면 가장 오래 조용한 방이 빠진다', () => {
  const rooms = createRooms(config, { max: 2 });
  dispatch(rooms, { session: 'a', event: 'SessionStart' }, 0);
  dispatch(rooms, { session: 'b', event: 'SessionStart' }, 1);
  dispatch(rooms, { session: 'c', event: 'SessionStart' }, 2);
  assert.deepEqual(rooms.list.map(r => r.id).sort(), ['b', 'c']);
});

test('세션이 없는 Codex 이벤트는 가장 최근 방에 붙는다', () => {
  const rooms = createRooms(config);
  dispatch(rooms, { session: 'a', event: 'SessionStart' }, 0);
  dispatch(rooms, { session: 'b', event: 'SessionStart' }, 1);
  const r = dispatch(rooms, { src: 'codex', event: 'CodexTool', detail: 'ls' }, 2);
  assert.equal(r.id, 'b');
});
