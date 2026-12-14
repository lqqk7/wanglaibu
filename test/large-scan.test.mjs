import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { user, userPage } from './fixtures.mjs';
import { applyFollowers, emptyState, isComplete } from '../src/lib/relations.js';

const src = ['lib/parse.js', 'page.js'].map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
const ids = Array.from({ length: 10000 }, (_, i) => String(i + 1));
const owner = '10001';
const baseline = applyFollowers(emptyState(), ids.map((id) => ({ id, name: '用户' + id, handle: 'user' + id, followsMe: true })), { complete: true, now: 1 });

// 名单由模拟网页按每页 20 人加载。限流只允许通过同一页的重试按钮继续。
async function scan({ limits = new Map(), forbiddenAt } = {}) {
  const start = 1800000000000;
  let now = start, offset = 0, receive, result, retryAt;
  const clicks = [], pages = [], waits = new Set();
  class XHR {
    open() {}
    setRequestHeader() {}
    addEventListener(event, fn) { if (event === 'load') this.loaded = fn; }
    getResponseHeader(key) { return key === 'x-rate-limit-reset' && this.status === 429 ? String(retryAt / 1000) : null; }
  }
  function load() {
    if (retryAt || offset >= ids.length) return;
    const variables = { userId: owner, cursor: offset ? 'c|' + offset : undefined };
    const x = new XHR();
    x.open('GET', '/i/api/graphql/Q/Followers?variables=' + encodeURIComponent(JSON.stringify(variables)));
    x.responseType = 'json';
    if (limits.has(offset)) {
      retryAt = Math.ceil(now / 1000) * 1000 + limits.get(offset);
      limits.delete(offset);
      x.status = 429;
    } else if (offset === forbiddenAt) {
      x.status = 403;
    } else {
      pages.push(offset);
      x.status = 200;
      const rows = ids.slice(offset, offset + 20).map((id) => user(id, { followsMe: true }));
      offset += rows.length;
      x.response = userPage(rows, (offset === ids.length ? '0|' : 'c|') + offset);
    }
    x.loaded();
  }
  const button = {
    tagName: 'BUTTON', textContent: '重试', innerText: '重试', disabled: false, hidden: false,
    closest: () => null, getAttribute: () => null, checkVisibility: () => true, getClientRects: () => [{}],
    click() {
      clicks.push({ offset, at: now, retryAt });
      retryAt = null;
      load();
    },
  };
  const initial = { entities: { users: { entities: { [owner]: { id_str: owner, followers_count: ids.length, friends_count: 0 } } } } };
  const document = {
    cookie: 'twid=u%3D' + owner, hidden: false, documentElement: { scrollHeight: 3000 },
    scripts: [{ textContent: 'window.__INITIAL_STATE__=' + JSON.stringify(initial) + ';window.app={}' }],
    querySelectorAll: (selector) => retryAt && selector.includes('primaryColumn') && selector.includes('button') ? [button] : [],
  };
  const window = {
    addEventListener(type, fn) { if (type === 'message') receive = fn; },
    postMessage(msg) {
      if (msg.type === 'done') result = msg.result;
      if (msg.type === 'progress' && msg.waitUntil) waits.add(msg.got);
    },
    scrollTo: load, scrollBy() {},
  };
  const location = { origin: 'https://x.com', pathname: '/me/followers' };
  const setTimeout = (fn, ms) => {
    now += ms;
    if (now - start > 6 * 3600e3) throw Error('虚拟时间超过 6 小时');
    fn();
  };
  vm.runInNewContext(src, { XMLHttpRequest: XHR, window, location, document, URL, AbortController, Date: class extends Date { static now() { return now; } }, setTimeout });
  const send = (data) => receive({ source: window, data: { from: 'wanglaibu-content', reqId: 'scan', ...data } });
  await send({ type: 'allow', agreed: true });
  load();
  await send({ type: 'scroll', op: 'Followers', viewerId: owner });
  return { result, clicks, pages, waits };
}

test('一万粉丝分 500 页跨三次限流，按各次真实重置时间在原页续扫', async () => {
  const limits = new Map([[2000, 18 * 60e3], [5000, 15 * 60e3], [8000, 15 * 60e3]]);
  const expected = [...limits.keys()];
  const { result, clicks, pages, waits } = await scan({ limits });
  assert.deepEqual(clicks.map((c) => c.offset), expected);
  for (const c of clicks) assert.ok(c.at >= c.retryAt, '第 ' + c.offset + ' 人后提前 ' + (c.retryAt - c.at) + ' 毫秒重试');
  assert.deepEqual([...waits], expected);
  assert.deepEqual(pages, Array.from({ length: 500 }, (_, i) => i * 20));
  assert.ok(result.ok && result.end && result.terminal);
  assert.deepEqual(Array.from(result.users, (u) => u.id), ids);
  const complete = isComplete(result.end, result.users.length, result.counts.followers);
  assert.equal(complete, true);
  const state = applyFollowers(baseline, result.users, { complete, now: 2 });
  assert.deepEqual(state.followerIds, ids);
  assert.deepEqual(state.lost, {});
  assert.deepEqual(state.events, []);
});

test('一万粉丝读到第 250 页后返回 403，不能重试或把剩余 5000 人判成取关', async () => {
  const { result, clicks, pages } = await scan({ forbiddenAt: 5000 });
  assert.equal(pages.length, 250);
  assert.equal(clicks.length, 0);
  assert.equal(result.ok, false);
  assert.ok(!result.end && !result.terminal);
  const complete = isComplete(result.end, pages.length * 20, ids.length);
  assert.equal(complete, false);
  const state = applyFollowers(baseline, result.users || [], { complete, now: 2 });
  assert.deepEqual(state.followerIds, ids);
  assert.deepEqual(state.lost, {});
  assert.deepEqual(state.events, []);
});
