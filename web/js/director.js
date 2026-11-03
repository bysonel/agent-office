// office.config.json 의 규칙으로 훅 이벤트를 캐릭터 상태 변화로 바꾼다. 브라우저와 node 테스트가 같이 쓴다.
export function createState(config) {
  const chars = {};
  for (const id of Object.keys(config.characters)) chars[id] = { status: 'idle', bubble: '', at: id, going: null, then: null };
  return { config, chars, tasks: [], last: null, subagents: 0 };
}

function matches(when, ev, state) {
  for (const [k, v] of Object.entries(when)) {
    if (k === 'sub') { if (!!(ev.agent_id || ev.agent_type || state.subagents > 0) !== v) return false; }
    else if (ev[k] !== v) return false;
  }
  return true;
}
const fill = (s, ev) => String(s ?? '').replace(/\{(\w+)\}/g, (_, k) => ev[k] ?? '');

export function apply(state, ev) {
  state.last = ev;
  // 훅은 서브에이전트 안의 도구 호출에 agent_id 를 싣지 않는다. Start~Stop 사이의 도구 이벤트는 SWE 것으로 본다.
  if (ev.event === 'SubagentStart') state.subagents += 1;
  if (ev.event === 'SubagentStop') state.subagents = Math.max(0, state.subagents - 1);
  const rule = state.config.rules.find(r => matches(r.when, ev, state));
  if (!rule) return state;
  if (rule.task) {
    if (rule.task === '접수' || !state.tasks[0]) {
      state.tasks.unshift({ ts: ev.ts, title: ev.detail || '', state: rule.task });
      state.tasks = state.tasks.slice(0, state.config.display?.maxTasks || 8);
    } else state.tasks[0].state = rule.task;
  }
  for (const act of rule.do) {
    const targets = act.who === '*' ? Object.values(state.chars) : [state.chars[act.who]].filter(Boolean);
    for (const c of targets) {
      if (act.walk) { c.status = 'walk'; c.bubble = fill(act.bubble, ev); c.going = act.walk; c.then = act.then || null; }
      else { if (act.status) c.status = act.status; if (act.bubble !== undefined) c.bubble = fill(act.bubble, ev); }
    }
  }
  return state;
}

// 걷기가 끝났을 때 호출. then.back 이면 자기 자리로 돌아간다.
export function arrived(state, id) {
  const c = state.chars[id];
  if (!c.going) return;
  const dest = c.going; const t = c.then || {};
  c.going = null; c.then = null; c.at = dest;
  c.status = t.status || 'idle'; c.bubble = t.bubble || '';
  if (t.back && dest !== id) { c.going = id; c.then = { status: 'idle', bubble: '' }; }
}
