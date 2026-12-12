import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTrail, filterTrail, installTrail, updateTrail } from '../src/lib/trail.js';

const now = +new Date(2026, 11, 12, 8);
const day = 864e5;
const post = (id, overrides = {}) => ({ id: String(id), handle: 'Author' + id, name: '作者' + id, text: '猫咪', types: ['photo'], seenAt: now, ...overrides });
const record = (...rows) => ({ action: 'record', rows });

test('足迹：默认关闭，重刷同帖保留标记、长文摘录、阅读进度，普通记录在 30 天后过期', () => {
  assert.deepEqual(updateTrail(null, record(post(1)), now).items, []);
  let data = updateTrail({ enabled: true }, record(post(1), post(2), post(3)), now);
  data = updateTrail(data, { action: 'saved', id: '1', value: true }, now);
  data = updateTrail(data, { action: 'later', id: '2', value: true }, now);
  data = updateTrail(data, { action: 'record', rows: [], root: '1', position: { id: '2', handle: 'Author2', offset: .42 } }, now);
  data = updateTrail(data, record(post(1, { text: '', types: [] })), now + day);
  assert.equal(data.items.length, 3);
  assert.equal(data.items[0].position.offset, .42);
  assert.equal(data.items[0].text, '猫咪');
  assert.deepEqual(data.items[0].types, ['photo']);
  assert.equal(data.items[0].saved, true);
  assert.equal(data.items[0].seenAt, now + day);
  assert.deepEqual(cleanTrail(data, true, now + 31 * day).items.map((p) => p.id), ['1', '2']);
  assert.deepEqual(updateTrail(data, { action: 'clear', all: false }, now + day).items.map((p) => p.id), ['1', '2']);
  assert.equal(updateTrail(data, { action: 'remove', id: '1' }, now + day).items.length, 2);
  assert.deepEqual(updateTrail(data, { action: 'clear', all: true }, now + day).items, []);
});

test('足迹：导入不自动开启，验证帖子和阅读位置，限量保留最近记录且不挤掉收藏', () => {
  const unsafe = { id: '1', handle: 'foo/../admin', offset: 0 };
  const data = cleanTrail({ enabled: true, items: [
    post(1, { handle: 'javascript:foo' }), post(2, { position: unsafe }), post(2),
    post(3, { seenAt: Infinity }), post(4, { text: 'a'.repeat(3000), types: ['photo', 'x'] }),
  ] }, false, now);
  assert.equal(data.enabled, false);
  assert.deepEqual(data.items.map((p) => p.id), ['2', '4']);
  assert.equal(data.items[0].position, null);
  assert.equal(data.items[1].text.length, 800);
  assert.deepEqual(data.items[1].types, ['photo']);
  const items = Array.from({ length: 2100 }, (_, i) => post(i, { seenAt: now - i, saved: i === 2099 }));
  const kept = cleanTrail({ items }, false, now).items;
  assert.equal(kept.length, 2001);
  assert.equal(kept.at(-1).id, '2099');
  const pins = items.slice(0, 501).map((p, i) => ({ ...p, saved: i < 500 }));
  assert.throws(() => updateTrail({ items: pins }, { action: 'later', id: '500', value: true }, now), /full/);
});

test('足迹搜索：按本地浏览日期、正文、用户名、媒体和待回标记组合过滤', () => {
  const rows = [post(1), post(2, { seenAt: now - day, later: true, types: ['long', 'video'] }), post(3, { seenAt: now - 7 * day })];
  const find = (opts) => filterTrail(rows, { search: '', ...opts }, new Date(now)).map((p) => p.id);
  assert.deepEqual(find({ search: '@aUthor2 猫', kind: 'video', period: 'yesterday', tab: 'later' }), ['2']);
  assert.deepEqual(find({ period: 'today' }), ['1']);
  assert.deepEqual(find({ period: 'week' }), ['1', '2']);
  assert.deepEqual(find({ period: 'date', date: '2026-12-05' }), ['3']);
  assert.deepEqual(find({ search: '作者1', kind: 'link' }), []);
});

test('足迹后台：多标签并发、账号隔离、关闭授权后拦截写入，网页不能打开记录或清除数据', async (t) => {
  const old = globalThis.chrome;
  t.after(() => { globalThis.chrome = old; });
  let listener, startup;
  const state = { consent: 1, 'wlbTrail:9': { items: [post(1, { seenAt: 1 }), post(2, { seenAt: 1, saved: true })] } };
  const base = 'chrome-extension://test/';
  globalThis.chrome = {
    runtime: {
      id: 'test', getURL: (path) => base + path,
      onMessage: { addListener(fn) { listener = fn; } },
      onStartup: { addListener(fn) { startup = fn; } },
    },
    storage: { local: { get: async () => structuredClone(state), set: async (patch) => Object.assign(state, patch) } },
  };
  installTrail();
  function send(viewer, action, panel = false) {
    const sender = { id: 'test', origin: panel ? base : 'https://x.com', url: panel ? base + 'src/panel.html' : 'https://x.com/home' };
    return new Promise((resolve) => listener({ type: 'trail', viewer, ...action }, sender, resolve));
  }
  const enable = { action: 'enable', value: true };
  startup();
  assert.equal((await send('1', enable)).ok, false);
  assert.deepEqual(state['wlbTrail:9'].items.map((p) => p.id), ['2']);
  await send('1', enable, true);
  assert.equal(state.capture, true);
  await Promise.all([send('1', record(post(1))), send('1', record(post(2))), send('1', { action: 'saved', value: true, id: '1' }, true)]);
  assert.equal(state['wlbTrail:1'].items.length, 2);
  assert.ok(state['wlbTrail:1'].items.find((p) => p.id === '1').saved);
  assert.equal((await send('1', { action: 'clear', all: true })).ok, false);
  assert.equal((await send('2', record(post(3)))).ok, false);
  await send('2', enable, true);
  await send('2', record(post(3)));
  assert.deepEqual(state['wlbTrail:2'].items.map((p) => p.id), ['3']);
  state.capture = false;
  assert.equal((await send('1', record(post(4)))).ok, false);
  state.consent = 0;
  assert.equal((await send('1', enable, true)).ok, false);
  assert.equal(state['wlbTrail:1'].items.length, 2);
});
