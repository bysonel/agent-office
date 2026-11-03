import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, apply, arrived } from '../web/js/director.js';

const config = JSON.parse(readFileSync(new URL('../office.config.json', import.meta.url), 'utf8'));
const fresh = () => createState(config);

test('설정의 캐릭터 수만큼 상태가 생긴다', () => {
  assert.deepEqual(Object.keys(fresh().chars), Object.keys(config.characters));
});

test('기획 전달은 PM 을 생각중으로, 업무를 접수로 올린다', () => {
  const s = apply(fresh(), { event: 'UserPromptSubmit', detail: '리스키 처리', ts: 1 });
  assert.equal(s.chars.pm.status, 'thinking');
  assert.equal(s.tasks[0].state, '접수');
});

test('Agent 호출이면 PM 이 SWE 자리로 간다', () => {
  const s = apply(fresh(), { event: 'PreToolUse', tool: 'Agent' });
  assert.equal(s.chars.pm.going, 'swe');
  arrived(s, 'pm');
  assert.equal(s.chars.pm.at, 'swe');
  assert.equal(s.chars.pm.status, 'working');
});

test('codex 호출은 시니어가 받고, 끝나면 PM 에게 보고하고 자리로 돌아간다', () => {
  const s = apply(fresh(), { event: 'PreToolUse', tool: 'Bash', engine: 'codex' });
  assert.equal(s.chars.senior.status, 'working');
  apply(s, { src: 'codex', event: 'CodexDone' });
  assert.equal(s.chars.senior.going, 'pm');
  apply(s, { event: 'PostToolUse', tool: 'Bash', engine: 'codex' });
  assert.equal(s.chars.pm.bubble, '보고 확인');
  arrived(s, 'senior');
  assert.equal(s.chars.senior.going, 'senior');
});

test('서브에이전트 안의 도구 호출은 SWE 가 타이핑하고 말풍선에 도구명이 들어간다', () => {
  const s = apply(fresh(), { event: 'PreToolUse', tool: 'Edit', agent_id: 'a1' });
  assert.equal(s.chars.swe.status, 'typing');
  assert.equal(s.chars.swe.bubble, 'Edit');
  assert.equal(s.chars.pm.status, 'idle');
});

test('서브에이전트 종료는 SWE 보고, Stop 은 PM 결재 요청', () => {
  const s = fresh();
  apply(s, { event: 'SubagentStop' });
  assert.equal(s.chars.swe.going, 'pm');
  apply(s, { event: 'UserPromptSubmit', detail: 'x', ts: 2 });
  apply(s, { event: 'Stop' });
  assert.equal(s.chars.pm.going, 'ceo');
  assert.equal(s.tasks[0].state, '결재 대기');
});

test('규칙에 없는 이벤트는 상태를 바꾸지 않는다', () => {
  const s = apply(fresh(), { event: 'PreCompact' });
  assert.ok(Object.values(s.chars).every(c => c.status === 'idle'));
});

test('PM 은 지시한 뒤 자기 자리로 돌아온다', () => {
  const s = apply(fresh(), { event: 'PreToolUse', tool: 'Agent' });
  arrived(s, 'pm');
  assert.equal(s.chars.pm.at, 'swe');
  assert.equal(s.chars.pm.going, 'pm');
  arrived(s, 'pm');
  assert.equal(s.chars.pm.at, 'pm');
});

test('Codex 이벤트: 도구 호출은 시니어 타이핑, 끝나면 PM 에게 보고', () => {
  const s = apply(fresh(), { src: 'codex', event: 'CodexTool', tool: 'command_execution', detail: 'npm test' });
  assert.equal(s.chars.senior.status, 'typing');
  assert.equal(s.chars.senior.bubble, 'npm test');
  apply(s, { src: 'codex', event: 'CodexDone' });
  assert.equal(s.chars.senior.going, 'pm');
});

test('SubagentStart 뒤의 도구 이벤트는 agent_id 가 없어도 SWE 가 맡는다', () => {
  const s = apply(fresh(), { event: 'SubagentStart' });
  apply(s, { event: 'PreToolUse', tool: 'Bash' });
  assert.equal(s.chars.swe.status, 'typing');
  apply(s, { event: 'SubagentStop' });
  apply(s, { event: 'PreToolUse', tool: 'Bash' });
  assert.equal(s.chars.pm.status, 'working');
});
