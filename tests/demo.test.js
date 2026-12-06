import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const page = new URL('../web/index.html', import.meta.url);
const scripts = [...(await readFile(page, 'utf8')).matchAll(/<script type="module" src="([^"]+)">/g)]
  .map(([, src]) => new URL(src, page));
const config = JSON.parse(await readFile(new URL('../office.config.json', import.meta.url), 'utf8'));
config.display.characterStyle = 'code';

function element() {
  return {
    style: {}, classList: { add() {}, remove() {}, toggle() {} },
    children: [], clientWidth: 1200, clientHeight: 800,
    append(...children) { this.children.push(...children); },
    prepend(child) { this.children.unshift(child); },
    replaceChildren(...children) { this.children = children; },
    getContext: () => ({ drawImage() {}, fillRect() {}, beginPath() {}, ellipse() {}, fill() {} }),
    get lastChild() { return { remove: () => this.children.pop() }; },
  };
}

async function boot(t, search) {
  const calls = [], nodes = new Map(), intervals = new Map(), timeouts = [];
  const getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const globals = {
    location: { search },
    document: { body: element(), getElementById, createElement: element, addEventListener() {} },
    addEventListener() {},
    requestAnimationFrame() {},
    setTimeout(callback) { timeouts.push(callback); },
    setInterval(callback, delay) { intervals.set(delay, callback); },
    EventSource: class {
      constructor(url) {
        calls.push(url);
        this.emit = data => this.onmessage({ data: JSON.stringify(data) });
        globals.source = this;
      }
      addEventListener() {}
    },
    async fetch(url) {
      calls.push(url);
      if (url === './config.json') return { json: async () => config };
      return { ok: true, json: async () => url === '/api/approvals' ? [] : {} };
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else delete globalThis[name];
    });
  }
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  for (const script of scripts) {
    const url = new URL(script);
    url.searchParams.set('test', search);
    await import(url);
  }
  return {
    calls, nodes, intervals,
    advance(ms) { now += ms; for (const callback of timeouts.splice(0)) callback(); },
    send(event) { globals.source.emit(event); },
  };
}

test('one-room and two-room demos play example events without requesting live data', async t => {
  for (const search of ['?demo=1', '?demo=2']) await t.test(search, async t => {
    const { calls, nodes, intervals, advance } = await boot(t, search);
    advance(22_000);
    for (const poll of intervals.values()) poll();
    assert.deepEqual(calls, ['./config.json']);
    assert.match(nodes.get('hudtext').textContent, /데모/);
    assert.match(nodes.get('events').children[0].innerHTML, /Stop/);
    assert.match(nodes.get('approvals').children[0].textContent, /실제 결재를 불러오지 않습니다/);
  });
});

test('live view still opens its event stream and polls approvals and usage', async t => {
  const { calls, intervals, send } = await boot(t, '');
  assert.deepEqual(calls, ['./config.json', '/events', '/api/approvals']);
  send({ event: 'SessionStart', session: 'test-session', cwd: '/example/live' });
  await intervals.get(15000)();
  await intervals.get(10000)();
  assert.equal(calls.filter(url => url === '/api/approvals').length, 2);
  assert.equal(calls.filter(url => url === '/api/usage?sessions=test-ses').length, 2);
});
