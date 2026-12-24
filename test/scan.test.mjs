import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { user, userPage } from './fixtures.mjs';

const src = ['lib/parse.js', 'page.js'].map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
const initial = (count) => 'window.__INITIAL_STATE__=' + JSON.stringify({
  entities: { users: { entities: { 999: { id_str: '999', followers_count: count, friends_count: 4 }, 1000: { followers_count: 777 } } } },
}) + ';window.app={}';

// 页面脚本按真实消息协议运行。名单仅由模拟网页加载，计时器使用虚拟时间。
function fixture(count, { hidden = false, fetch } = {}) {
  let clock = 1000;
  let receive;
  const messages = [];
  const location = { origin: 'https://x.com', pathname: '/me/followers' };
  class XHR {
    open(method, url) { this.url = url; }
    setRequestHeader() {}
    addEventListener(_, f) { this.loaded = f; }
    getResponseHeader(key) { return this.headers[key] ?? null; }
  }
  const document = {
    cookie: 'twid=u%3D999', scripts: [{ textContent: initial(count) }], hidden, documentElement: { scrollHeight: 3000 },
    querySelectorAll: (selector) => selector.includes('client-web') ? [{ src: '/client-web/main.js' }] : [],
  };
  const window = {
    addEventListener: (type, f) => { if (type === 'message') receive = f; },
    postMessage: (msg) => messages.push(msg),
    scrollTo() {}, scrollBy() {},
    fetch: async (url, options) => url === '/client-web/main.js' ? { text: async () => 'queryId:"QV",operationName:"Viewer",metadata:{featureSwitches:["f1"]}};queryId:"QF",operationName:"Following"' } : fetch(url, options),
  };
  const send = (data) => receive({ source: window, data: { from: 'wanglaibu-content', reqId: 'scan', ...data } });
  const setTimeout = (f, ms) => { clock += ms; if (clock > 1e6) throw Error('扫描未在预期时间内结束'); f(); };
  vm.runInNewContext(src, { XMLHttpRequest: XHR, window, location, document, URL, URLSearchParams, AbortController, Date: class extends Date { static now() { return clock; } }, setTimeout });
  send({ type: 'allow', agreed: true });
  function load(data, cursor, status = 200, userId = '999', headers = {}) {
    const x = new XHR();
    x.open('GET', '/i/api/graphql/Q/Followers?variables=' + encodeURIComponent(JSON.stringify({ userId, cursor })));
    x.status = status;
    x.headers = headers;
    x.response = data;
    x.responseType = 'json';
    x.loaded();
    return JSON.parse(new URL(x.url, location.origin).searchParams.get('variables')).cursor;
  }
  async function scan(opts) {
    await send({ type: 'scroll', op: 'Followers', viewerId: '999', ...opts });
    return messages.findLast((m) => m.type === 'done').result;
  }
  async function hello() {
    await send({ type: 'hello' });
    return messages.findLast(m => m.type === 'done').result;
  }
  function loadProfile(person, op = 'UserByScreenName', status = 200, body) {
    const x = new XHR();
    x.open('GET', '/i/api/graphql/Q/' + op);
    const data = op === 'Viewer' ? { viewer: { user_results: { result: person } } } : { user: { result: person } };
    Object.assign(x, { status, responseType: 'json', response: body ?? { data } });
    x.loaded();
  }
  return { window, document, location, messages, load, scan, send, hello, loadProfile, time: () => clock };
}

test('账号握手在首次排版前也能判断宽窄，不能读取会触发页面字体加载的窗口尺寸', async () => {
  const x = fixture(3);
  x.location.pathname = '/settings/notifications/filters';
  x.document.readyState = 'loading';
  Object.defineProperty(x.window, 'innerWidth', { get() { throw Error('账号握手强制排版'); } });
  let width = 767;
  x.window.matchMedia = query => {
    assert.equal(query, '(width < 768px)');
    return { matches: width < 768 };
  };
  const first = await x.hello();
  assert.equal(first.diagnostic.layout, 'narrow');
  assert.equal(first.diagnostic.loaded, false);
  width = 768;
  x.document.readyState = 'complete';
  const next = await x.hello();
  assert.equal(next.diagnostic.layout, 'wide');
  assert.equal(next.diagnostic.loaded, true);
});

test('无导航时用本人的 X 页面资料，忽略其他主页，切号后不复用原账号', async () => {
  const x = fixture(3);
  x.location.pathname = '/SomeoneElse';
  x.loadProfile(user(123, { handle: 'SomeoneElse' }));
  assert.equal((await x.hello()).handle, null);
  x.loadProfile(user(999, { handle: 'Mine' }));
  assert.equal((await x.hello()).handle, 'Mine');
  x.document.cookie = 'twid=u%3D888';
  assert.equal((await x.hello()).handle, null);
  x.document.cookie = 'twid=%invalid';
  assert.equal((await x.hello()).viewerId, null);
});

test('用户名迟到时只通知重连，不把用户名或 ID 放入通知。切换账号或撤销同意后清除识别结果', async () => {
  const x = fixture(4);
  x.document.scripts = [];
  x.document.readyState = 'complete';
  const id = '1000000000000000001', other = '1000000000000000000';
  x.document.cookie = 'twid=u%3D' + id;
  const notices = () => x.messages.filter(m => m.type === 'identityReady');
  x.loadProfile(user(other, { handle: 'Other' }), 'UserByRestId');
  const first = await x.hello();
  assert.equal(first.handle, null);
  assert.equal(first.diagnostic.byId, 'other');
  assert.equal(first.diagnostic.loaded, true);
  assert.equal(first.diagnostic.initState, 'absent');
  x.loadProfile(user(id, { handle: 'Mine', followers: 11 }), 'UserByRestId');
  x.loadProfile({ rest_id: id, legacy: { screen_name: 'Mine' } }, 'Viewer');
  assert.equal(notices().length, 1);
  assert.deepEqual(Object.keys(notices()[0]).sort(), ['from', 'type']);
  const ready = await x.hello();
  assert.equal(ready.handle, 'Mine');
  assert.equal(ready.counts.followers, 11);
  assert.equal(ready.diagnostic.source, 'viewer');
  x.document.cookie = 'twid=u%3D' + other;
  assert.equal((await x.hello()).handle, null);
  x.document.cookie = 'twid=u%3D' + id;
  assert.equal((await x.hello()).diagnostic.byId, 'unseen');
  x.loadProfile(user(id, { handle: 'Mine' }), 'Viewer');
  x.send({ type: 'allow', agreed: false });
  x.loadProfile(user(id, { handle: 'Mine' }), 'Viewer');
  x.send({ type: 'allow', agreed: true });
  assert.equal((await x.hello()).handle, null);
});

test('资料缺失、限流、格式异常可区分。登录用户冲突时拒绝导航和缓存，直到本人资料重新核实', async () => {
  const x = fixture(4);
  for (const [person, status, expected, body] of [
    [null, 503, 'httpError'], [null, 429, 'rate'], [null, 200, 'rate', { errors: [{ code: 88 }] }],
    [null, 200, 'unreadable', 'broken'], [null, 200, 'noUser'], [{ rest_id: 999 }, 200, 'invalidId'],
    [{ rest_id: '999' }, 200, 'noName'], [user(999, { handle: '@bad' }), 200, 'invalidName'],
    [{ ...user(999), id_str: '123' }, 200, 'mismatch'],
  ]) {
    x.loadProfile(person, 'UserByRestId', status, body);
    const hi = await x.hello();
    assert.equal(hi.handle, null);
    assert.equal(hi.diagnostic.byId, expected);
  }
  x.document.querySelectorAll = () => [new URL('https://x.com/Mine')];
  x.loadProfile(user(999, { handle: 'Mine' }), 'UserByRestId');
  x.loadProfile(user(123), 'Viewer');
  assert.equal((await x.hello()).diagnostic.conflict, true);
  x.loadProfile(null, 'Viewer', 503);
  assert.equal((await x.hello()).handle, null);
  x.loadProfile({ __typename: 'UserWithVisibilityResults', user: user(999, { handle: 'Mine' }) }, 'Viewer');
  assert.equal((await x.hello()).handle, 'Mine');
  x.window.__INITIAL_STATE__ = { session: { user_id_str: '123' } };
  assert.equal((await x.hello()).handle, null);
});

test('网页通过 fetch 获取 Viewer 时保留页面响应，按登录 ID 读取本人，忽略其他用户资料', async () => {
  let raw = user(123, { handle: 'Other' });
  const response = { status: 200, clone: () => ({ json: async () => ({ data: { viewer: { user: { result: raw } } } }) }) };
  const x = fixture(4, { fetch: async () => response });
  const load = async () => {
    assert.equal(await x.window.fetch('/i/api/graphql/Q/Viewer'), response);
    await new Promise(resolve => setImmediate(resolve));
    return x.hello();
  };
  assert.equal((await load()).handle, null);
  raw = user(999, { handle: 'Mine' });
  const me = await load();
  assert.equal(me.handle, 'Mine');
  assert.equal(me.diagnostic.source, 'viewer');
  x.loadProfile(user(432, { handle: 'Other' }), 'UserByRestId');
  assert.equal((await x.hello()).handle, 'Mine');
});

test('个人资料入口与本人数据必须一致，不将其他页面或外站链接当作用户名', async () => {
  const x = fixture(3);
  x.window.__INITIAL_STATE__ = { entities: { users: { entities: { 999: { screen_name: 'Mine' } } } } };
  x.document.scripts = [];
  assert.equal((await x.hello()).handle, 'Mine');
  for (const href of ['/other', '/mine/followers', 'https://example.org/Mine']) {
    x.document.querySelectorAll = () => [new URL(href, x.location.origin)];
    assert.equal((await x.hello()).handle, null);
  }
  x.document.querySelectorAll = () => [new URL('https://x.com/mine/?ref=nav')];
  assert.equal((await x.hello()).handle, 'mine');
  x.document.querySelectorAll = () => [];
  for (const invalid of ['@invalid', '1000000000000000000', 'a/b', 'a b', 123]) {
    x.window.__INITIAL_STATE__.entities.users.entities[999].screen_name = invalid;
    assert.equal((await x.hello()).handle, null);
  }
});

test('扫描由前台名单页翻页，只有明确的终点和本账号计数才可核对完整性', async () => {
  const x = fixture(3);
  x.load(userPage([user(87)], '0|1'), undefined, 200, '1000');
  x.load(userPage([user(1), user(2)], 'c|2'));
  x.window.scrollTo = () => x.load(userPage([user(2), user(3)], '0|4'), 'c|2');
  const r = await x.scan();
  assert.ok(r.ok && r.end && r.terminal);
  assert.equal(r.users.map((u) => u.id).join(), '1,2,3');
  assert.equal(r.counts.followers, 3);
  assert.ok(x.messages.some((m) => m.type === 'progress' && m.total === 3 && !m.hidden));

  const missing = fixture(undefined);
  missing.load(userPage([user(1)], '0|1'));
  const noCount = await missing.scan();
  assert.equal(noCount.counts, null, '不使用下一个用户的计数');
  assert.ok(noCount.ok && noCount.terminal && !noCount.end);
  const empty = fixture(0);
  empty.load(userPage([], '0|0'));
  assert.equal((await empty.scan()).end, true);
});

test('名单页隐藏时不滚动，即使旧设置请求后台扫描也要等用户切回', async () => {
  const x = fixture(2, { hidden: true });
  x.load(userPage([user(1)], 'c|1'));
  let n = 0;
  const post = x.window.postMessage;
  x.window.postMessage = (msg) => {
    post(msg);
    if (msg.hidden && ++n === 80) x.document.hidden = false;
  };
  x.window.scrollTo = () => {
    assert.equal(x.document.hidden, false);
    x.load(userPage([user(2)], '0|2'), 'c|1');
  };
  const r = await x.scan({ background: true });
  assert.equal(n, 80);
  assert.ok(r.ok && r.end && r.users.length === 2);
});

test('快速扫描遇到连续 40 位旧粉丝即停，不标记完整', async () => {
  const x = fixture(100);
  const known = Array.from({ length: 40 }, (_, i) => String(10 + i));
  x.load(userPage([user(2), ...known.slice(0, 39).map((id) => user(id))], 'c|40'));
  let scrolls = 0;
  x.window.scrollTo = () => { scrolls++; x.load(userPage([user(known.at(-1))], 'c|41'), 'c|40'); };
  const r = await x.scan({ known });
  assert.ok(r.ok && r.caught && !r.end);
  assert.equal(r.users.length, 41);
  assert.equal(scrolls, 1);
});

test('前台名单长时间无新数据时明确中止，不把缺失的粉丝视为取关', async () => {
  const x = fixture(3);
  x.load(userPage([user(1)], 'c|1'));
  const r = await x.scan();
  assert.equal(r.ok, false);
  assert.match(r.error, /名单不完整/);
  assert.ok(!r.end && !r.users);
  assert.ok(x.time() >= 36000 && x.time() < 41000);
});

test('粉丝首页限流只通知当前扫描操作和状态，不转发原始响应、请求头或账号', async () => {
  const x = fixture(2);
  x.load({ detail: 'private-content' }, undefined, 429, '999', { 'x-private': 'private-header' });
  assert.ok(!x.messages.some(m => m.type === 'httpIssue'));
  await x.scan({ type: 'scanPosition', head: true });
  const issues = x.messages.filter(m => m.type === 'httpIssue');
  assert.deepEqual(JSON.parse(JSON.stringify(issues)), [
    { from: 'wanglaibu-page', type: 'httpIssue', reqId: 'scan', op: 'Followers', status: 429, limited: true },
  ]);
});

test('429 限流遵循重置时间，等待期间不误判停滞', async () => {
  const x = fixture(2);
  x.load(userPage([user(1)], 'c|1'));
  x.load({}, 'c|1', 429, '999', { 'x-rate-limit-reset': '21' });
  x.window.scrollTo = () => x.load(userPage([user(2)], '0|2'), 'c|1');
  const r = await x.scan();
  assert.ok(r.ok && r.end);
  assert.ok(x.time() >= 23000);
  assert.ok(x.messages.some((m) => m.waitUntil === 23000));
});

test('限流期间切走，回到前台后才重试一次，即使重置时间已过', async () => {
  for (const startHidden of [true, false]) {
    const x = fixture(2, { hidden: startHidden });
    x.load(userPage([user(1)], 'c|1'));
    x.load({}, 'c|1', 429, '999', { 'x-rate-limit-reset': '21' });
    const post = x.window.postMessage;
    x.window.postMessage = (msg) => {
      post(msg);
      if (msg.waitUntil) x.document.hidden = true;
      if (msg.hidden && x.time() > 25000) x.document.hidden = false;
    };
    let clicks = 0;
    x.document.querySelectorAll = selector => !selector.includes('button') ? [] : [{ textContent: '重试', checkVisibility: () => true, getAttribute: () => null, closest: () => null, click() {
      assert.equal(x.document.hidden, false);
      assert.ok(x.time() >= 23000);
      clicks++;
      x.load(userPage([user(2)], '0|2'), 'c|1');
    } }];
    const r = await x.scan();
    assert.equal(clicks, 1);
    assert.ok(r.ok && r.end && r.users.length === 2);
  }
});

test('扫描拒绝错误、缺失和循环游标，点击停止不会宣告扫全', async () => {
  for (const bad of [{ data: {} }, userPage([user(2)], ''), userPage([], 'c|2'), userPage([user(2)], 'c|1'), { ...userPage([user(2)], '0|2'), errors: [{ message: '限制' }] }]) {
    const x = fixture(2);
    x.load(userPage([user(1)], 'c|1'));
    x.window.scrollTo = () => x.load(bad, 'c|1');
    const r = await x.scan();
    assert.ok(!r.ok && !r.end);
  }
  const x = fixture(2);
  x.window.scrollTo = () => { x.send({ type: 'stop' }); x.load(userPage([user(1), user(2)], '0|2')); };
  const r = await x.scan();
  assert.ok(r.stopped && !r.end);
});

test('切换账号、离开名单或撤回同意时丢弃结果', async () => {
  for (const interrupt of [(x) => { x.document.cookie = 'twid=u%3D1000'; }, (x) => { x.location.pathname = '/home'; }, (x) => x.send({ type: 'allow', agreed: false })]) {
    const x = fixture(2);
    x.load(userPage([user(1)], 'c|1'));
    x.window.scrollTo = () => interrupt(x);
    const r = await x.scan();
    assert.ok(!r.ok && !r.users?.length);
  }
});

test('正在关注的直接读取遇到游标循环停止，避免无休止分页', async () => {
  let n = 0;
  const x = fixture(3, { fetch: async () => ({ ok: true, json: async () => userPage([user(++n)], n % 2 ? 'A' : 'B') }) });
  const r = await x.scan({ type: 'following' });
  assert.ok(!r.ok && /重复/.test(r.error));
  assert.equal(n, 3);
});

function retryControl(label, click, overrides = {}) {
  return { textContent: label, checkVisibility: () => true, getAttribute: () => null, closest: () => null, click, ...overrides };
}

test('额度耗尽时保留进度，在发起下一页之前等到重置，忽略剩余额度为正的窗口', async () => {
  for (const remaining of ['0', '1']) {
    const x = fixture(2);
    x.load(userPage([user(1)], 'c|1'), undefined, 200, '999', { 'x-rate-limit-remaining': remaining, 'x-rate-limit-reset': '81' });
    const at = [];
    x.window.scrollTo = () => {
      at.push(x.time());
      x.load(userPage([user(2)], '0|2'), 'c|1');
    };
    assert.ok((await x.scan()).end);
    assert.deepEqual(at, [remaining === '0' ? 83000 : 1000]);
    if (remaining === '0') assert.ok(x.messages.some((m) => m.got === 1 && m.total === 2 && m.waitUntil === 83000));
  }
});

test('按 Retry-After 和重置时间的较晚者续扫；HTTP 200 内的限流错误也要等待', async () => {
  for (const [status, after] of [[429, '80'], [200, new Date(81000).toUTCString()]]) {
    const x = fixture(2);
    x.load(userPage([user(1)], 'c|1'));
    x.load({ errors: [{ code: 88 }] }, 'c|1', status, '999', { 'x-rate-limit-reset': '21', 'retry-after': after });
    const at = [];
    x.document.querySelectorAll = selector => !selector.includes('button') ? [] : [retryControl('Retry', () => {
      at.push(x.time());
      x.load(userPage([user(2)], '0|2'), 'c|1');
    })];
    assert.ok((await x.scan()).end);
    assert.deepEqual(at, [83000]);
  }
});

test('加载报错只有网页提示时，识别明确的重试按钮，避开用户行、其他按钮和隐藏按钮', async () => {
  const x = fixture(2);
  x.load(userPage([user(1)], 'c|1'));
  let retry = 0, wrong = 0;
  const bad = () => wrong++;
  x.document.querySelectorAll = selector => !selector.includes('button') ? [] : [
    retryControl('重试', bad, { closest: () => ({}) }), retryControl('重试', bad, { hidden: true }),
    retryControl('重试', () => { retry++; x.load(userPage([user(2)], '0|2'), 'c|1'); }), retryControl('正在关注', bad),
  ];
  const r = await x.scan();
  assert.ok(r.ok && r.end);
  assert.equal(retry, 1);
  assert.equal(wrong, 0);
  assert.ok(x.messages.some((m) => m.temporary && m.waitUntil === 4000));
});

test('同一页连续 503 只自动重试三次，手动成功后从这一页接着读，超时不提交残缺结果', async () => {
  for (const recover of [true, false]) {
    const x = fixture(3);
    x.load(userPage([user(1)], 'c|1'));
    const error = () => x.load({}, 'c|1', 503);
    error();
    const attempts = [];
    let manual = false;
    x.document.querySelectorAll = selector => manual || !selector.includes('button') ? [] : [retryControl('重试', () => { attempts.push(x.time()); error(); })];
    const post = x.window.postMessage;
    x.window.postMessage = (m) => {
      post(m);
      if (m.manual && recover && !manual) {
        manual = true;
        x.load(userPage([user(2)], 'c|2'), 'c|1');
      }
    };
    x.window.scrollTo = () => { if (manual) x.load(userPage([user(3)], '0|3'), 'c|2'); };
    const r = await x.scan();
    assert.deepEqual(attempts, [4000, 13000, 40000]);
    assert.equal(r.ok, recover);
    if (recover) assert.equal(r.users.map((u) => u.id).join(), '1,2,3');
    else assert.ok(!r.end && !r.users && /未扫完/.test(r.error));
  }
});

test('等待时停止或账号变化，不能点击重试或宣告完成', async () => {
  for (const stop of [true, false]) {
    const x = fixture(2);
    x.load(userPage([user(1)], 'c|1'));
    x.load({}, 'c|1', 429);
    let clicked = false;
    x.document.querySelectorAll = selector => !selector.includes('button') ? [] : [retryControl('重试', () => { clicked = true; })];
    const post = x.window.postMessage;
    x.window.postMessage = (m) => {
      post(m);
      if (m.waitUntil) {
        if (stop) x.send({ type: 'stop' });
        else x.document.cookie = 'twid=u%3D1000';
      }
    };
    const r = await x.scan();
    assert.equal(clicked, false);
    assert.ok(!r.end && (stop ? r.stopped : !r.ok));
  }
});

test('正在关注的读取也要等到重置时间，遇到临时错误遵守 Retry-After，只重试当前页', async () => {
  const calls = [];
  const x = fixture(2, { fetch: async (url) => {
    const { cursor } = JSON.parse(new URL(url, 'https://x.com').searchParams.get('variables'));
    calls.push([cursor, x.time()]);
    const respond = (status, headers, body) => ({ status, ok: status === 200, headers: { get: (k) => headers[k] ?? null }, json: async () => body });
    if (calls.length === 1) return respond(200, { 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': '40' }, userPage([user(1)], 'c|1'));
    if (calls.length === 2) return respond(429, { 'retry-after': '9' });
    if (calls.length === 3) return respond(503, { 'retry-after': '5' });
    return respond(200, {}, userPage([user(2)], '0|2'));
  } });
  const r = await x.scan({ type: 'following' });
  assert.deepEqual(calls.map(([c]) => c), [undefined, 'c|1', 'c|1', 'c|1']);
  assert.ok(calls[1][1] >= 42000 && calls[2][1] - calls[1][1] >= 11000 && calls[3][1] - calls[2][1] >= 7000);
  assert.ok(r.ok && r.end && r.users.length === 2);
});

test('429 无重置时间时逐次延长等待，恢复成功后下一页重新计数', async () => {
  const x = fixture(3);
  x.load(userPage([user(1)], 'c|1'));
  const hits = [];
  x.load({}, 'c|1', 429);
  x.document.querySelectorAll = selector => !selector.includes('button') ? [] : [retryControl('重試', () => {
    hits.push(x.time());
    if (hits.length < 3) x.load({}, 'c|1', 429);
    else if (hits.length === 3) {
      x.load(userPage([user(2)], 'c|2'), 'c|1');
      x.load({}, 'c|2', 429);
    } else x.load(userPage([user(3)], '0|3'), 'c|2');
  })];
  const r = await x.scan();
  assert.deepEqual(hits, [61000,181000,421000,481000]);
  assert.ok(r.ok && r.end && r.users.length === 3);
});

test('断点只传新增的一页和等待时间，原页需同时匹配账号、已读人数和游标', async () => {
  const x = fixture(3);
  x.load(userPage([user(1)], 'c|1'));
  let n = 0;
  x.window.scrollTo = () => {
    if (++n === 1) x.load(userPage([user(2)], 'c|2'), 'c|1');
    else x.load({}, 'c|2', 429, '999', { 'retry-after': '70' });
  };
  const post = x.window.postMessage;
  x.window.postMessage = (m) => {
    post(m);
    if (m.type === 'checkpoint' && m.waitUntil) x.send({ type: 'stop' });
  };
  const r = await x.scan({ checkpoint: true });
  assert.ok(r.stopped && !r.end);
  const parts = x.messages.filter((m) => m.type === 'checkpoint');
  assert.deepEqual(parts.map((m) => [m.got, m.cursor, m.users.map((u) => u.id).join()]), [[1, 'c|1', '1'], [2, 'c|2', '2'], [2, 'c|2', '']]);
  assert.ok(parts[2].waitUntil > x.time() + 60000);
  for (const [cursor, got, ok] of [['c|2', 2, true], ['c|3', 2, false], ['c|2', 3, false]]) {
    const position = await x.scan({ type: 'scanPosition', cursor, got });
    assert.equal(position.ok, ok);
    assert.equal(position.viewerId, '999');
  }
  x.document.cookie = 'twid=u%3D1000';
  assert.equal((await x.scan({ type: 'scanPosition', cursor: 'c|2', got: 2 })).ok, false);
});

test('正在关注续扫从已保存的下一页开始，只传回续读部分', async () => {
  const cursors = [];
  const x = fixture(3, { fetch: async (url) => {
    const { cursor } = JSON.parse(new URL(url, 'https://x.com').searchParams.get('variables'));
    cursors.push(cursor);
    return { ok: true, json: async () => userPage([user(3)], '0|3') };
  } });
  const r = await x.scan({ type: 'following', checkpoint: true, resume: { cursor: 'c|2', got: 2 } });
  assert.deepEqual(cursors, ['c|2']);
  assert.ok(r.ok && r.end);
  assert.equal(r.users.map((u) => u.id).join(), '3');
  assert.equal(x.messages.find((m) => m.type === 'progress').got, 3);
});

const saved = { checkpoint: true, resume: { from: 'c|1', size: 1, cursor: 'c|2', got: 2, total: 4 } };

test('重开后只接管本人名单的第一次翻页，后续翻页和原标签重连使用新位置', async () => {
  const x = fixture(4);
  x.load(userPage([user(1)], 'c|1'));
  const head = await x.scan({ type: 'scanPosition', head: true });
  assert.equal(head.ids.join(), '1');
  assert.equal(head.cursor, 'c|1');
  let hits = 0;
  x.window.scrollTo = () => {
    if (++hits === 1) {
      assert.equal(x.load({}, 'c|1', 200, '1000'), 'c|1');
      assert.equal(x.load(userPage([user(3)], 'c|3'), 'c|1'), 'c|2');
    } else {
      assert.equal(x.load(userPage([user(4)], '0|4'), 'c|3'), 'c|3');
    }
  };
  const r = await x.scan(saved);
  assert.ok(r.ok && r.resumed && r.end);
  assert.equal(r.users.map((u) => u.id).join(), '1,3,4');
  assert.equal(x.messages.findLast((m) => m.type === 'progress').got, 4);
  assert.ok((await x.scan({ type: 'scanPosition', got: 3, cursor: 'c|3' })).ok);
});

test('新页面再次限流时保留断点游标，按重置时间重试原页', async () => {
  const x = fixture(4);
  x.load(userPage([user(1)], 'c|1'));
  const hits = [];
  x.window.scrollTo = () => {
    hits.push(x.time());
    const cursor = hits.length === 1 ? x.load({}, 'c|1', 429, '999', { 'retry-after': '5' })
      : x.load(userPage([user(3), user(4)], '0|4'), 'c|1');
    assert.equal(cursor, 'c|2');
  };
  assert.ok((await x.scan(saved)).end);
  assert.ok(hits[1] - hits[0] >= 7000);
  const cp = x.messages.find((m) => m.type === 'checkpoint' && m.waitUntil);
  assert.deepEqual([cp.got, cp.cursor, cp.users.length], [2, 'c|2', 0]);
});

test('新页面人数或首屏位置变化时不翻页，旧游标失效或循环时不采纳结果', async () => {
  for (const [count, cursor] of [[5, 'c|1'], [4, 'changed']]) {
    const x = fixture(count);
    x.load(userPage([user(1)], cursor));
    x.window.scrollTo = () => assert.fail('不能在已变化的名单上续扫');
    assert.equal((await x.scan(saved)).stale, true);
    assert.ok(!x.messages.some((m) => m.type === 'checkpoint'));
  }
  for (const status of [400, 200, 403]) {
    const x = fixture(4);
    x.load(userPage([user(1)], 'c|1'));
    x.window.scrollTo = () => x.load(userPage([user(1)], 'c|1'), 'c|1', status);
    const r = await x.scan(saved);
    assert.equal(r.ok, false);
    assert.equal(r.stale, status !== 403);
  }
});

test('fetch 续扫只替换同源名单的游标，不修改其他参数和请求选项', async () => {
  const calls = [];
  const x = fixture(4, { fetch: async (url, options) => {
    calls.push([new URL(url, 'https://x.com'), options]);
    return { status: 200, headers: { get: () => null }, clone: () => ({ json: async () => userPage([user(3), user(4)], '0|4') }) };
  } });
  const options = { method: 'GET', credentials: 'include' };
  x.load(userPage([user(1)], 'c|1'));
  x.window.scrollTo = () => x.window.fetch('/i/api/graphql/Q/Followers?features=abc&variables=' +
    encodeURIComponent(JSON.stringify({ userId: '999', count: 20, cursor: 'c|1' })), options);
  const r = await x.scan(saved);
  assert.ok(r.ok && r.end);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0][0].searchParams.get('variables')), { userId: '999', count: 20, cursor: 'c|2' });
  assert.equal(calls[0][0].searchParams.get('features'), 'abc');
  assert.equal(calls[0][1], options);
});

test('正在关注续扫的旧游标失效可以重新核对，拒绝访问时停止', async () => {
  for (const status of [400, 403]) {
    const x = fixture(3, { fetch: async () => ({ ok: false, status }) });
    const r = await x.scan({ type: 'following', checkpoint: true, resume: { cursor: 'c|2', got: 2 } });
    assert.equal(r.ok, false);
    assert.equal(r.stale, status === 400);
  }
});

test('批量关系核对匹配后方可写一次，关系变化、响应不全和账号不符均禁止写入', async () => {
  for (const mode of ['match', 'changed', 'missing', 'account']) {
    let writes = 0;
    const f = fixture(1, { fetch: async (url, options) => {
      if (options.method === 'POST') {
        writes++;
        return { ok: true, json: async () => ({ id_str: '123' }) };
      }
      return { ok: true, json: async () => ({ relationship: {
        source: { id_str: mode === 'account' ? '777' : '999', following: false, followed_by: mode === 'missing' ? null : mode !== 'changed' },
        target: { id_str: '123' },
      } }) };
    } });
    const params = { id: '123', expected: { iFollow: false, followsMe: true } };
    const write = () => f.scan({ type: 'relation', ...params, action: 'follow' });
    assert.equal((await write()).halt, true);
    const r = await f.scan({ type: 'checkRelation', ...params });
    assert.equal(r.ok, mode === 'match');
    if (mode === 'changed') assert.equal(r.skipped, true);
    await write();
    assert.equal((await write()).halt, true);
    assert.equal(writes, mode === 'match' ? 1 : 0);
  }
});

test('挂机逐人核验限流等待，单人失败跳过，切号和未授权停止，均不产生写入许可', async () => {
  for (const [status, kind] of [[429, 'rate'], [404, 'skip'], [500, 'skip'], [401, 'halt'], [403, 'halt']]) {
    const f = fixture(1, { fetch: async () => ({
      status, ok: false, json: async () => ({}), headers: { get: k => k === 'retry-after' ? '30' : null },
    }) });
    const params = { id: '123', expected: { iFollow: false, followsMe: true }, idle: true };
    const now = f.time();
    const r = await f.scan({ type: 'checkRelation', ...params });
    if (kind === 'rate') assert.ok(r.waitUntil >= now + 30000);
    else if (kind === 'skip') assert.equal(r.skipped, true);
    else assert.equal(r.halt, true);
    assert.equal((await f.scan({ type: 'relation', action: 'follow', ...params })).halt, true);
  }
});

for (const timing of ['核验前', '核验中', '写入前']) {
  test('迟到的 Viewer 在' + timing + '报告账号冲突，拒绝关系写入', async () => {
    let checks = 0, writes = 0;
    const x = fixture(1, { fetch: async (url, options) => {
      if (options.method === 'POST') {
        writes++;
        return { ok: true, json: async () => ({ id_str: '123' }) };
      }
      checks++;
      return { ok: true, json: async () => {
        if (timing === '核验中') x.loadProfile(user(777), 'Viewer');
        return { relationship: {
          source: { id_str: '999', following: false, followed_by: true }, target: { id_str: '123' },
        } };
      } };
    } });
    const params = { id: '123', expected: { iFollow: false, followsMe: true } };
    if (timing === '核验前') x.loadProfile(user(777), 'Viewer');
    const check = await x.scan({ type: 'checkRelation', ...params });
    if (timing === '写入前') x.loadProfile(user(777), 'Viewer');
    const write = await x.scan({ type: 'relation', action: 'follow', ...params });
    assert.equal(writes, 0);
    assert.equal(checks, timing === '核验前' ? 0 : 1);
    assert.equal(check.ok, timing === '写入前');
    assert.equal(write.halt, true);
  });
}

test('迟到的 Viewer 在解析「正在关注」末页时报告冲突，不提交名单和断点', async () => {
  let reads = 0;
  const x = fixture(1, { fetch: async () => ({ ok: true, json: async () => {
    reads++;
    x.loadProfile(user(777), 'Viewer');
    return userPage([user(1)], '0|1');
  } }) });
  const result = await x.scan({ type: 'following', checkpoint: true, background: true });
  assert.equal(reads, 1);
  assert.ok(!result.ok || result.stopped);
  assert.ok(!result.end && !result.users?.length);
  assert.ok(!x.messages.some(m => m.type === 'checkpoint'));
});

test('迟到的 Viewer 在等待粉丝首页时报告冲突，拒绝使用该页续扫', async () => {
  const x = fixture(2);
  const position = x.scan({ type: 'scanPosition', op: 'Followers', head: true });
  x.load(userPage([user(1), user(2)], '0|2'));
  x.loadProfile(user(777), 'Viewer');
  const result = await position;
  assert.equal(result.ok, false);
  assert.ok(!result.users?.length && !result.ids?.length && !result.terminal);
  assert.equal((await x.scan({ type: 'scanPosition', cursor: '0|2', got: 2 })).ok, false);
});

test('被动来源都缺失时，页面加载完后主动查一次登录用户，按登录 ID 核验并只通知重连', async () => {
  const calls = [];
  let reply = { status: 200, body: () => ({ data: { viewer: { user_results: { result: user(999, { handle: 'Mine' }) } } } }) };
  const x = fixture(4, { fetch: async (url, options) => {
    calls.push({ url, options });
    const r = reply;
    return { status: r.status, headers: { get: k => r.headers?.[k] ?? null }, json: async () => r.body() };
  } });
  x.document.scripts = [];
  const settle = () => new Promise(r => setImmediate(r));
  assert.equal((await x.hello()).handle, null);
  await settle();
  assert.equal(calls.length, 0, '页面未加载完成时不主动请求');
  x.document.readyState = 'complete';
  assert.equal((await x.hello()).handle, null);
  await settle();
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^\/i\/api\/graphql\/QV\/Viewer\?/);
  assert.deepEqual(JSON.parse(new URL(calls[0].url, 'https://x.com').searchParams.get('features')), { f1: true });
  assert.equal(calls[0].options.credentials, 'include');
  assert.equal(x.messages.filter(m => m.type === 'identityReady').length, 1);
  const ready = await x.hello();
  assert.equal(ready.handle, 'Mine');
  assert.equal(ready.diagnostic.source, 'viewer');
  await settle();
  assert.equal(calls.length, 1, '识别成功后不再请求');
});

test('主动查询遇到限流退避、返回他人时停止，每个登录 ID 最多查 3 次', async () => {
  const calls = [];
  let reply = { status: 429, headers: { 'x-rate-limit-reset': '0' }, body: () => ({ errors: [{ code: 88 }] }) };
  const x = fixture(4, { fetch: async (url) => {
    calls.push(url);
    const r = reply;
    return { status: r.status, headers: { get: k => r.headers?.[k] ?? null }, json: async () => r.body() };
  } });
  x.document.scripts = [];
  x.document.readyState = 'complete';
  const settle = () => new Promise(r => setImmediate(r));
  await x.hello(); await settle();
  const limited = await x.hello(); await settle();
  assert.equal(calls.length, 1, '限流后在退避期内不重复请求');
  assert.equal(limited.diagnostic.viewer, 'rate');
  assert.equal(limited.handle, null);

  const y = fixture(4, { fetch: async (url) => {
    calls.push(url);
    return { status: 200, headers: { get: () => null }, json: async () => ({ data: { viewer: { user_results: { result: user(123, { handle: 'Other' }) } } } }) };
  } });
  y.document.scripts = [];
  y.document.readyState = 'complete';
  const before = calls.length;
  await y.hello(); await settle();
  const other = await y.hello(); await settle();
  assert.equal(other.handle, null);
  assert.equal(other.diagnostic.conflict, true);
  assert.equal(calls.length, before + 1, '登录用户冲突后不再请求');
});

test('上一账号的 Viewer 请求在途时，新账号可以立即识别，旧回包不污染新会话', async () => {
  let release, calls = 0;
  const x = fixture(1, { fetch: async () => {
    const first = ++calls === 1;
    if (first) await new Promise(resolve => { release = resolve; });
    const person = first ? user(999, { handle: 'Old' }) : user(888, { handle: 'Current' });
    return { status: 200, json: async () => ({ data: { viewer: { user_results: { result: person } } } }) };
  } });
  x.document.scripts = [];
  x.document.readyState = 'complete';
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await x.hello();
  await settle();
  assert.equal(calls, 1);
  x.document.cookie = 'twid=u%3D888';
  await x.hello();
  await settle();
  assert.equal(calls, 2);
  assert.equal((await x.hello()).handle, 'Current');
  release();
  await settle();
  const hi = await x.hello();
  assert.equal(hi.handle, 'Current');
  assert.equal(hi.diagnostic.viewer, 'found');
  assert.ok(!hi.diagnostic.conflict);
});

test('核验成功后即使冲突已消失，也必须重新核验才能写入', async () => {
  let writes = 0;
  const x = fixture(1, { fetch: async (url, options) => {
    if (options.method === 'POST') {
      writes++;
      return { ok: true, json: async () => ({ id_str: '123' }) };
    }
    return { ok: true, json: async () => ({ relationship: {
      source: { id_str: '999', following: false, followed_by: true }, target: { id_str: '123' },
    } }) };
  } });
  const params = { id: '123', expected: { iFollow: false, followsMe: true } };
  assert.ok((await x.scan({ type: 'checkRelation', ...params })).ok);
  x.loadProfile(user(777), 'Viewer');
  x.loadProfile(user(999), 'Viewer');
  assert.ok((await x.scan({ type: 'relation', action: 'follow', ...params })).halt);
  assert.equal(writes, 0);
  assert.ok((await x.scan({ type: 'checkRelation', ...params })).ok);
  assert.ok((await x.scan({ type: 'relation', action: 'follow', ...params })).ok);
  assert.equal(writes, 1);
});

test('后台已核验的用户名与迟到的本人资料不一致，禁止继续扫描和关系操作', async () => {
  let requests = 0;
  const x = fixture(1, { fetch: async () => { requests++; return null; } });
  x.load(userPage([user(1)], '0|1'));
  x.loadProfile(user(999, { handle: 'Current' }), 'Viewer');
  const task = { handle: 'Previous', id: '123', expected: { iFollow: false, followsMe: true } };
  for (const type of ['checkRelation', 'relation', 'following', 'scanPosition']) {
    const result = await x.scan({ type, ...task, action: 'follow', head: true });
    assert.equal(result.ok, false, type);
  }
  assert.equal(requests, 0);
  assert.equal((await x.scan({ type: 'scanPosition', handle: 'current', head: true })).ok, true);
});
