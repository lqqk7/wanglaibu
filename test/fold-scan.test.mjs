import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { user, userPage } from './fixtures.mjs';

const src = ['lib/parse.js', 'page.js'].map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');

// 只模拟名单页面的补绘和计时，不发真实网络请求。任何滚动、抢焦点或点击都会使测试失败。
function fixture({ count = 9, hidden = true, fetch, handle } = {}) {
  let now = 1000, style, profile = '/Me', folded = 0;
  const events = {}, messages = [], rows = [];
  const location = { origin: 'https://x.com', pathname: '/me/followers' };
  class XHR {
    open(method, url) { this.url = url; }
    addEventListener(type, f) { this[type] = f; }
    getResponseHeader(k) { return this.headers[k] ?? null; }
    setRequestHeader() {}
  }
  function row(id, mixed = false) {
    const cell = { closest: () => item, querySelectorAll: () => [{ getAttribute: () => '/User' + id }] };
    const item = { cell, querySelectorAll: () => mixed ? [cell, cell] : [cell], hasAttribute: () => item.fold,
      setAttribute() { assert.ok(style); folded++; item.fold = true; }, removeAttribute() { item.fold = false; } };
    rows.push(item);
  }
  const initial = { entities: { users: { entities: { 999: { id_str: '999', screen_name: handle, followers_count: count, friends_count: 4 } } } } };
  const document = {
    documentElement: {},
    cookie: 'twid=u%3D999', hidden, scripts: [{ textContent: 'window.__INITIAL_STATE__=' + JSON.stringify(initial) }],
    head: { append: el => { style = el; assert.match(style.textContent, /height:1px!important/); } },
    createElement: () => ({ remove: () => { style = null; } }),
    querySelectorAll: selector => selector.includes('AppTabBar_Profile_Link') ? (profile ? [new URL(profile, location.origin)] : [])
      : selector.includes('client-web') ? [{ src: '/client-web/main.js' }]
      : selector.includes('UserCell') ? rows.map(r => r.cell) : rows.filter(r => r.fold),
  };
  const window = {
    get scrollY() { throw Error('免滚屏扫描不能同步读取滚动位置'); },
    addEventListener: (type, f) => { events[type] = f; }, removeEventListener: type => { delete events[type]; },
    postMessage: msg => messages.push(msg),
    fetch: async url => url === '/client-web/main.js' ? { text: async () => 'queryId:"QF",operationName:"Following"' } : fetch(url),
  };
  const send = data => events.message({ source: window, data: { from: 'wanglaibu-content', reqId: 'fold', ...data } });
  const x = {
    document, location, row, send, messages, events, profile: p => { profile = p; }, time: () => now,
    load(page, cursor, status = 200, headers = {}, owner = '999') {
      const req = new XHR();
      req.open('GET', '/i/api/graphql/Q/Followers?variables=' + encodeURIComponent(JSON.stringify({ userId: owner, cursor })));
      Object.assign(req, { headers, status, responseType: 'json', response: page });
      req.load();
      return JSON.parse(new URL(req.url, location.origin).searchParams.get('variables')).cursor;
    },
    pendingRequest() {
      const req = new XHR();
      req.open('GET', '/i/api/graphql/Q/Followers?variables=' + encodeURIComponent(JSON.stringify({ userId: '999' })));
      return JSON.parse(new URL(req.url, location.origin).searchParams.get('variables')).cursor;
    },
    async run(opts) {
      await send({ type: 'scroll', op: 'Followers', viewerId: '999', checkpoint: true, compact: true, background: true, ...opts });
      assert.ok(!style && !rows.some(r => r.fold) && !events.pagehide && !events.scroll && !observing, '退出后还原名单与事件监听');
      return messages.findLast(m => m.type === 'done').result;
    },
    folds: () => folded, checkpoints: () => messages.filter(m => m.type === 'checkpoint'),
  };
  let observing, pending;
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; }
    observe(root) { assert.equal(root, document.documentElement); observing = pending = this; }
    unobserve() { observing = pending = null; }
    disconnect() { this.unobserve(); }
  }
  const setTimeout = (f, ms) => {
    now += ms;
    assert.ok(now < 1e5);
    x.tick?.(folded);
    // 隐藏文档默认不派发布局通知，显式提供位置时才模拟浏览器绘制。
    if (pending && x.top != null) {
      pending.callback([{ boundingClientRect: { top: x.top } }]);
      pending = null;
    }
    f();
  };
  vm.runInNewContext(src, { XMLHttpRequest: XHR, IntersectionObserver, window, location, document, URL, AbortController, Date: class extends Date { static now() { return now; } }, setTimeout });
  send({ type: 'allow', agreed: true });
  return x;
}

test('免滚屏扫描不强制排版，页面滚离顶部时保留断点，前台和后台均不误报完成', async () => {
  for (const hidden of [false, true]) {
    const x = fixture({ hidden });
    x.load(userPage([user(1)], 'c1')); x.row(1);
    x.top = 0;
    x.tick = n => {
      if (!n) return;
      x.tick = null;
      x.top = -120;
      x.events.scroll();
    };
    const r = await x.run();
    assert.equal(x.folds(), 1);
    assert.ok(x.time() < 3000 && !r.end && !r.terminal);
    assert.equal(x.checkpoints().at(-1).cursor, 'c1');
    if (hidden) assert.ok(r.ok && r.foreground && r.users.length === 1);
    else assert.ok(!r.ok && r.error === 'X 返回的名单不完整');
  }
});

test('前台名单已滚离顶部时不折叠，滚动后仍在顶部则继续扫描', async () => {
  const x = fixture({ hidden: false });
  x.load(userPage([user(1)], 'c1')); x.row(1);
  x.top = -80;
  const r = await x.run();
  assert.ok(!r.ok && r.error === 'X 返回的名单不完整' && !x.folds() && x.time() < 3000);
  x.top = 0;
  x.tick = n => {
    if (!n) return;
    x.events.scroll();
    x.row(2);
    x.load(userPage([user(2)], 'c2'), 'c1');
    x.tick = count => { if (count === 2) x.load(userPage([user(3)], '0|3'), 'c2'); };
  };
  const next = await x.run();
  assert.ok(next.ok && next.terminal && next.end && x.folds() === 2);
});

test('后台收起已读单人行，补绘后再收起；第八页交回断点，明确末页优先', async () => {
  for (const terminal of [false, true]) {
    const x = fixture({ count: terminal ? 9 : 10 });
    x.load(userPage([user(1), user(2)], 'c1'), undefined, 200, { 'x-rate-limit-remaining': '21' });
    const head = await x.run({ type: 'scanPosition', head: true });
    assert.ok(head.ok && head.users.length === 2 && head.ids.join() === '1,2' && head.remaining === 21 && head.total === (terminal ? 9 : 10));
    x.row(1); x.row(1, true); x.row(777);
    let loaded = 0;
    x.tick = n => {
      if (n <= loaded) return;
      loaded = n;
      if (n > 1) x.load(userPage([user(n + 1)], n === 8 && terminal ? '0|9' : 'c' + n), 'c' + (n - 1));
      x.row(n + 1);
    };
    const r = await x.run();
    assert.ok(r.ok && r.terminal === terminal && r.end === terminal && !!r.segment !== terminal);
    assert.equal(r.users.length, 9);
    assert.equal(x.folds(), 8);
    assert.equal(x.checkpoints().at(-1).cursor, terminal ? 'c7' : 'c8');
  }
});

const resume = { from: 'c1', cursor: 'c7', got: 7, size: 1, total: 9 };
test('无个人主页入口时仅在本人的粉丝页续扫，不能借用他人路径', async () => {
  for (const path of ['/me/followers', '/other/followers']) {
    const x = fixture({ handle: 'Me' });
    x.profile(null);
    x.location.pathname = path;
    x.load(userPage([user(1)], 'c1')); x.row(1);
    x.tick = n => {
      if (!n) return;
      x.tick = null;
      assert.equal(x.load(userPage([user(8), user(9)], '0|9'), 'c1'), 'c7');
    };
    const r = await x.run({ resume });
    if (path === '/me/followers') assert.ok(r.ok && r.resumed && r.terminal && r.end);
    else assert.ok(!r.ok && !x.folds());
  }
});

test('后台从已核对断点接续；限流时交还重置时间，不在页面上自行重试', async () => {
  for (const status of [200, 429]) {
    const x = fixture();
    x.load(userPage([user(1)], 'c1')); x.row(1);
    x.tick = n => {
      if (!n) return;
      x.tick = null;
      assert.equal(x.load({}, 'c1', 200, {}, '888'), 'c1');
      assert.equal(x.load(userPage([user(8)], 'c8'), 'c1', status, { 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': '90' }), 'c7');
    };
    const r = await x.run({ resume });
    assert.ok(r.ok && r.resumed && r.waiting && !r.end && !r.terminal && r.waitUntil === 92000 && x.time() < 3000);
    const cp = x.checkpoints().at(-1);
    assert.equal(cp.waitUntil, r.waitUntil);
    assert.equal(cp.cursor, status === 429 ? 'c7' : 'c8');
    assert.equal(cp.got, status === 429 ? 7 : 8);
  }
});

test('隐藏页无补绘时限时交还前台；首屏即限流时不改动页面', async () => {
  const x = fixture();
  x.load(userPage([user(1)], 'c1')); x.row(1);
  const r = await x.run();
  assert.ok(r.ok && r.foreground && !r.terminal && !r.end && r.users.length === 1 && x.time() >= 16000);
  const y = fixture();
  y.load({}, undefined, 429, { 'retry-after': '100' });
  const head = await y.run({ type: 'scanPosition', head: true });
  assert.ok(!head.ok && head.remaining === 0 && head.waitUntil === 103000);
  const wait = await y.run();
  assert.ok(wait.waiting && !wait.end && !y.folds() && wait.waitUntil === head.waitUntil);
});

test('暂停、导航、撤回同意与账号变化恢复原行；其他名单、无断点、错误游标禁止折叠', async () => {
  for (const interrupt of [x => x.send({ type: 'stop' }), x => x.events.pagehide(), x => x.send({ type: 'allow', agreed: false }),
    x => { x.location.pathname = '/home'; }, x => x.profile('/other'), x => { x.document.cookie = ''; }]) {
    const x = fixture();
    x.load(userPage([user(1)], 'c1')); x.row(1);
    x.tick = () => interrupt(x);
    const r = await x.run();
    assert.ok(x.folds() === 1 && !r.end && (r.stopped || !r.ok));
  }
  for (const opts of [{ op: 'Following' }, { checkpoint: false }, { resume: { ...resume, from: 'wrong' } }, { viewerId: '888' }]) {
    const x = fixture();
    x.load(userPage([user(1)], 'c1')); x.row(1);
    assert.ok(!(await x.run(opts)).ok && !x.folds());
  }
});

test('正在关注后台读取耗尽额度或 429 时立即交还断点，保留旧游标或新页', async () => {
  for (const status of [200, 429]) {
    let calls = 0;
    const x = fixture({ fetch: async () => {
      calls++;
      return { status, ok: status === 200, headers: { get: k => ({ 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': '90' })[k] },
        json: async () => userPage([user(2)], 'c2') };
    } });
    const r = await x.run({ type: 'following', compact: false, resume: { got: 1, cursor: 'c1' } });
    const cp = x.checkpoints().at(-1);
    assert.ok(r.ok && r.waiting && !r.terminal && !r.end && r.waitUntil === 92000 && calls === 1);
    assert.ok(cp.waitUntil === r.waitUntil && cp.total === 4 && cp.cursor === (status === 200 ? 'c2' : 'c1'));
  }
});

test('后台重建文档只衔接本人的一次首次请求，首批未返回前不得把断点当作响应', async () => {
  const x = fixture();
  x.location.hash = '#wlb-' + 'a'.repeat(36);
  x.location.href = x.location.origin + x.location.pathname + x.location.hash;
  const seed = { url: x.location.href, cursor: 'prior', viewerId: '999' };
  await x.send({ type: 'allow', agreed: true, seed });
  assert.equal(x.load(userPage([user(8)], 'other'), undefined, 200, {}, '123'), undefined);
  assert.equal(x.load(userPage([user(2)], 'next')), 'prior');
  const h = await x.run({ type: 'scanPosition', head: true });
  assert.equal(h.ok, true);
  assert.equal(h.seed, 'prior');
  assert.equal(h.cursor, 'next');
  assert.equal(h.ids.join(), '2');
  assert.equal(x.load(userPage([user(2)], 'second')), undefined);
  const stale = await x.run({ type: 'scanPosition', head: true });
  assert.equal(stale.ok, false);
});

test('普通粉丝页及其他账号不能加载专用断点', async () => {
  for (const own of [false, true]) {
    const x = fixture();
    x.location.hash = own ? '' : '#wlb-' + 'b'.repeat(36);
    x.location.href = x.location.origin + x.location.pathname + x.location.hash;
    await x.send({ type: 'allow', agreed: true, seed: { url: x.location.href, cursor: 'prior', viewerId: own ? '999' : '111' } });
    assert.equal(x.load(userPage([user(1)], 'next')), undefined);
  }
});

test('带断点的请求已发出但尚未收到响应时，不能把请求游标当成成功返回的新页', async () => {
  const x = fixture();
  x.location.hash = '#wlb-' + 'd'.repeat(36);
  x.location.href = x.location.origin + x.location.pathname + x.location.hash;
  await x.send({ type: 'allow', agreed: true, seed: { url: x.location.href, cursor: 'saved', viewerId: '999' } });
  assert.equal(x.pendingRequest(), 'saved');
  const h = await x.run({ type: 'scanPosition', head: true });
  assert.equal(h.ok, false);
  assert.equal(h.pending, true);
});
