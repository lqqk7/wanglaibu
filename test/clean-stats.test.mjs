import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDay, nextMidnight, todayStats, installCleanFeed } from '../src/lib/clean-stats.js';

// 模拟持久化时的拷贝和不同标签同时发来的消息，不依赖系统当前时刻。
function setup(t) {
  let now = +new Date(2026, 10, 1, 23, 58);
  t.mock.method(Date, 'now', () => now);
  const old = globalThis.chrome;
  t.after(() => { if (old) globalThis.chrome = old; else delete globalThis.chrome; });
  const state = { consent: true, wlbViewerId: '42', 'wlbClean:42': 'fold', 'wlbClean:43': 'mark' };
  const slots = {}, alarms = new Map();
  const event = k => ({ addListener: cb => { slots[k] = cb; } });
  globalThis.chrome = {
    storage: {
      local: {
        getKeys: async () => Object.keys(state),
        get: async keys => structuredClone(Object.fromEntries(keys.map(k => [k, state[k]]))),
        set: async patch => Object.assign(state, structuredClone(patch)),
        remove: async keys => { for (const k of keys) delete state[k]; },
      },
      onChanged: event('change'),
    },
    alarms: {
      onAlarm: event('alarm'),
      create: async (k, info) => alarms.set(k, info.when),
      clear: async k => alarms.delete(k),
    },
    runtime: { id: 'extension', onMessage: event('message'), onStartup: event('startup') },
  };
  installCleanFeed();
  const sender = { id: 'extension', origin: 'https://x.com', frameId: 0 };
  const send = (msg, from = sender) => new Promise(resolve => {
    const pending = slots.message({ type: 'wlbCleanView', at: now, viewer: '42', mode: 'fold', ...msg }, from, resolve);
    if (!pending) resolve(null);
  });
  return { state, alarms, send, slots, sender, advance: ms => { now += ms; } };
}
const row = (id, reason = '', folded = false) => ({ id, reason, folded });

test('按账号、原帖和本地自然日去重，并发标签、改规则、重新加载均取第一次的分类', async t => {
  const { state, alarms, send, slots, advance } = setup(t);
  const id = '1987654321901234567';
  const rows = [row(id, 'social', true), row(id), row('2', 'custom'), row('3'), row('4', 'mutual', true)];
  const replies = await Promise.all([send({ rows }), send({ rows: [row(id, 'mutual'), row('4')] })]);
  assert.deepEqual(replies, [{ ok: true }, { ok: true }]);
  const expected = { day: '2026-11-01', seen: 4, mutual: 1, social: 1, custom: 1, folded: 2 };
  assert.deepEqual(state['wlbCleanDay:42'], expected);
  assert.ok(!JSON.stringify(state).includes(id));
  const hashes = Object.keys(state).filter(k => k.startsWith('wlbCleanSeen:42:')).flatMap(k => Object.keys(state[k]));
  assert.equal(hashes.length, 4);
  assert.ok(hashes.every(hash => /^[0-9a-f]{32}$/.test(hash)));
  assert.equal(alarms.get('wlbCleanMidnight'), +new Date(2026, 10, 2));
  await slots.startup();
  await send({ rows });
  assert.deepEqual(state['wlbCleanDay:42'], expected);
  state.wlbViewerId = '43';
  assert.deepEqual(await send({ rows: [row('5')] }), { ok: false });
  await send({ viewer: '43', mode: 'mark', rows: [row(id)] });
  assert.equal(state['wlbCleanDay:43'].seen, 1);
  assert.deepEqual(state['wlbCleanDay:42'], expected);
  const yesterday = Date.now();
  advance(121000);
  slots.alarm({ name: 'wlbCleanMidnight' });
  const next = { viewer: '43', mode: 'mark', rows: [row(id)] };
  assert.deepEqual(await send({ ...next, at: yesterday }), { ok: false });
  assert.ok(!Object.keys(state).some(k => /^wlbClean(Day|Seen):/.test(k)));
  await send(next);
  assert.equal(state['wlbCleanDay:43'].day, '2026-11-02');
  assert.equal(state['wlbCleanDay:43'].seen, 1);
  advance(86400000);
  await send(next); // 浏览器休眠错过午夜闹钟，直接接收次日第一条。
  assert.equal(state['wlbCleanDay:43'].day, '2026-11-03');
  assert.equal(state['wlbCleanDay:43'].seen, 1);
});

test('拒绝无授权、暂停、关闭、错账号、非顶层 X 页面和异常批次，撤销后清除全部账号的临时数据', async t => {
  const { state, send, sender, advance, slots } = setup(t);
  const rows = [row('22', 'mutual', true)];
  for (const from of [{ ...sender, id: 'other' }, { ...sender, frameId: 1 }, { ...sender, origin: 'https://other.test' }])
    assert.equal(await send({ rows }, from), null);
  for (const msg of [{ rows, viewer: '43' }, { rows, mode: 'mark' }, { rows: [row('abc')] },
    { rows: [row('1', 'body')] }, { rows: [row('1', '', true)] }, { rows: [] }, { rows, at: 1 }])
    assert.deepEqual(await send(msg), { ok: false });
  const add = { type: 'wlbCleanAdd', phrase: '来组个队' };
  for (const patch of [{ consent: false }, { consent: true, 'wlbClean:42': 'off' },
    { 'wlbClean:42': 'fold', 'wlbCleanPause:42': Date.now() + 1800000 }]) {
    Object.assign(state, patch);
    assert.deepEqual(await send({ rows }), { ok: false });
    assert.deepEqual(await send(add), { ok: false });
  }
  assert.equal(state['wlbCleanRules:42'], undefined);
  assert.equal(state['wlbCleanDay:42'], undefined);
  advance(1800000);
  await send({ rows });
  assert.equal(state['wlbCleanDay:42'].seen, 1);
  assert.equal((await send(add)).status, 'added');
  assert.equal((await send(add)).status, 'exists');
  assert.equal((await send({ ...add, phrase: 'https://example.test' })).status, 'invalid');
  assert.deepEqual(state['wlbCleanRules:42'], { added: [add.phrase], removed: [] });
  state['wlbCleanPause:43'] = Date.now() + 1000;
  state.consent = false;
  slots.change({ consent: { newValue: false } }, 'local');
  await send({ rows });
  assert.ok(!Object.keys(state).some(k => /^wlbClean(Day|Seen|Pause):/.test(k)));
  assert.equal(state['wlbClean:42'], 'fold');
});

test('旧日期和不一致的计数不进入界面与分享图', () => {
  const at = +new Date(2026, 3, 20, 14, 9);
  const zero = { day: '2026-04-20', seen: 0, mutual: 0, social: 0, custom: 0, folded: 0 };
  assert.equal(cleanDay(at), zero.day);
  assert.equal(nextMidnight(at), +new Date(2026, 3, 21));
  for (const invalid of [{ day: '2026-04-19', seen: 1 }, { seen: -1 }, { seen: 1.1 }, { social: 1 },
    { seen: 1, folded: 1 }, { seen: 2, mutual: 1, social: 1, custom: 1 }])
    assert.deepEqual(todayStats({ ...zero, ...invalid }, at), zero);
});
