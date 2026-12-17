import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../src/content.js', import.meta.url), 'utf8');

function checkbox(checked, attrs = { 'aria-label': '质量过滤' }, overrides = {}) {
  return {
    checked, getAttribute: name => attrs[name] ?? null,
    checkVisibility: options => !options.opacityProperty,
    closest: () => null, matches: selector => selector === 'input[type="checkbox"]',
    ...overrides,
  };
}

// 用虚拟时钟执行真实的 content script 消息入口，测试不访问 X。
function fixture() {
  let now = 0, listener;
  const state = {
    profiles: ['/Me'], controls: [checkbox(true)], consent: true, cookie: 'twid=u%3D42', documentId: 'uuid',
    location: { origin: 'https://x.com', pathname: '/settings/notifications/filters' },
  };
  const noop = { addListener() {} };
  vm.runInNewContext(src, {
    chrome: {
      runtime: { id: 'ext', onMessage: { addListener(fn) { listener = fn; } }, onConnect: noop },
      storage: { local: { get: async () => ({ consent: state.consent }) }, onChanged: noop },
    },
    crypto: { randomUUID: () => 'uuid' }, location: state.location,
    window: { addEventListener() {}, postMessage() {} },
    document: {
      get cookie() { return state.cookie; },
      querySelectorAll: selector => selector.includes('AppTabBar_Profile_Link')
        ? state.profiles.map(href => new URL(href, state.location.origin))
        : state.controls,
      getElementById: id => id === 'title' ? { textContent: 'Quality filter' } : null,
    },
    Date: { now: () => now },
    setTimeout(fn, ms) { now += ms; state.tick?.(now); fn(); },
  });
  state.send = (handle = 'ME', id = 'ext', type = 'qualityFilter', viewerId = '42') => new Promise(resolve => {
    const async = listener({ type, viewerId, handle, documentId: state.documentId }, { id }, reply => resolve({ ...reply }));
    if (!async) resolve(undefined);
  });
  return state;
}

test('质量过滤只响应本扩展专用请求，须已同意使用', async () => {
  const f = fixture();
  assert.equal(await f.send('me', 'other'), undefined);
  assert.equal(await f.send('me', 'ext', 'hello'), undefined);
  f.consent = false;
  assert.deepEqual(await f.send(), { ok: false });
});

test('账号、域名、设置路径不匹配以及等待时切换账号或离开设置页都返回未知', async () => {
  for (const change of [
    f => { f.documentId = 'stale'; }, f => { f.profiles = ['/other']; }, f => { f.profiles.push('/other'); },
    f => { f.location.origin = 'https://other.com'; }, f => { f.location.pathname += '/advanced'; },
    f => { f.tick = () => { f.profiles = ['/other']; }; },
    f => { f.tick = () => { f.cookie = 'twid=u%3D43'; }; },
    f => { f.tick = () => { f.location.pathname = '/home'; }; },
  ]) {
    const f = fixture();
    change(f);
    assert.deepEqual(await f.send(), { ok: false });
  }
  for (const handle of [null, '', '@me', 'me/followers']) assert.deepEqual(await fixture().send(handle), { ok: false });
});

test('没有导航时限已核对的文档和登录 ID，切号或导航冲突时不判定过滤关闭', async () => {
  const settings = () => {
    const f = fixture();
    f.profiles = [];
    f.cookie = 'foo=1; twid=%22u%3D42%22';
    f.controls = [checkbox(false)];
    return f;
  };
  assert.deepEqual(await settings().send(), { ok: true, enabled: false, handle: 'me' });
  const stale = settings();
  stale.documentId = undefined;
  assert.deepEqual(await stale.send(), { ok: false });
  assert.deepEqual(await settings().send('me', 'ext', 'qualityFilter', '41'), { ok: false });
  for (const change of [
    f => { f.cookie = 'twid=u%3D41'; }, f => { f.cookie = ''; }, f => { f.profiles.push('/other'); },
  ]) {
    const f = settings();
    f.tick = () => change(f);
    assert.deepEqual(await f.send(), { ok: false });
  }
});

test('等待开关稳定，读取透明原生 checkbox 的实时值，忽略无关开关', async () => {
  const f = fixture();
  f.profiles = [];
  f.controls = [checkbox(false, { 'aria-label': '其他过滤器' }), checkbox(false)];
  f.tick = now => {
    f.profiles = ['/me/'];
    if (now >= 500) f.controls[1].checked = true;
  };
  assert.deepEqual(await f.send(), { ok: true, enabled: true, handle: 'me' });
});

test('能识别多语言名称、关联标签和 ARIA 开关的未勾选状态', async () => {
  for (const el of [
    checkbox(false, { 'aria-label': '品質篩選器' }),
    checkbox(false, { 'aria-label': 'クオリティフィルター' }),
    checkbox(false, {}, { labels: [{ innerText: '质量过滤\n说明' }] }),
    checkbox(undefined, { 'aria-labelledby': 'title', 'aria-checked': 'false' }, { matches: () => false }),
  ]) {
    const f = fixture();
    f.controls = [el];
    assert.deepEqual(await f.send(), { ok: true, enabled: false, handle: 'me' });
  }
});

test('缺失、隐藏、禁用、名称不明、多个同名或状态冲突都不能判定已关闭', async () => {
  for (const controls of [
    [], [checkbox(false), checkbox(true)], [checkbox(false, { 'aria-label': '非质量过滤' })],
    [checkbox(false, undefined, { disabled: true })], [checkbox(false, undefined, { indeterminate: true })],
    [checkbox(false, undefined, { checkVisibility: () => false })],
    [checkbox(false, undefined, { closest: () => ({}) })],
    [checkbox(false, { 'aria-label': 'Quality filter', 'aria-checked': 'true' })],
    [checkbox(undefined, { 'aria-label': 'Quality filter', 'aria-checked': 'mixed' }, { matches: () => false })],
  ]) {
    const f = fixture();
    f.controls = controls;
    assert.deepEqual(await f.send(), { ok: false });
  }
});
