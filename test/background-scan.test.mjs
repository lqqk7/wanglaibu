import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { alignHead, finishScan, mergeIdleHead, idlePool } from '../src/lib/scan-merge.js';
import { emptyState, applyFollowing, scanWait } from '../src/lib/relations.js';
import { pickLang } from '../src/lib/i18n.js';

// 使用真实的端口、断点、后台任务代码。重建 VM 模拟浏览器重启，只保留本地持久化数据。
const source = ['x-port', 'scan-checkpoint', 'scan-badge', 'background-scan'].map(name =>
  readFileSync(new URL('../src/lib/' + name + '.js', import.meta.url), 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '')
).join('\n');
const owner = { viewerId: '42', handle: 'Me' };
const job = 'scanJob_42';
const user = id => ({ id: String(id), name: '用户' + id, handle: 'u' + id, followsMe: false });
const counts = { following: 1, followers: 3 };
const off = { ok: true, enabled: false, handle: 'me' };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  const data = { consent: true, wlbViewerId: '42', state_42: { notes: { 1: '保留' } }, state_77: { notes: { 2: '其他账号' } } };
  const records = new Map(), tabs = new Map(), alarms = new Map();
  const jobs = [];
  const messages = [], badges = [], notices = [], created = [], commits = [];
  const toolbar = {};
  let now = 1800000000000, seq = 0;
  const until = now + 900000;
  const event = () => ({ addListener(fn) { this.fire = fn; } });
  const local = {
    onChanged: event(),
    async get(keys) {
      if (keys == null) return structuredClone(data);
      return structuredClone(Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]])));
    },
    async set(patch) {
      if (patch[job]) jobs.push(structuredClone(patch[job]));
      if (Object.keys(patch).some(k => k.startsWith('state_'))) commits.push(structuredClone(patch));
      const changes = Object.fromEntries(Object.keys(patch).map(k => [k, { oldValue: data[k], newValue: patch[k] }]));
      Object.assign(data, structuredClone(patch));
      local.onChanged.fire(changes);
    },
    async remove(k) {
      const oldValue = data[k];
      delete data[k];
      local.onChanged.fire({ [k]: { oldValue } });
    },
  };
  const scanRecord = async (id, action) => {
    let rec = structuredClone(records.get(id));
    const result = await action(rec?.meta, {
      clear() { rec = undefined; },
      resetPages() { rec.pages = []; },
      stage(list) { rec = { pages: [], following: list }; },
      following: () => rec.following,
      pages: () => rec.pages,
      put(meta, users) {
        if (meta.cursor === f.failCursor) throw Error('模拟断点写入失败');
        rec ||= { pages: [] };
        rec.meta = meta;
        if (users.length) rec.pages.push(users);
      },
    });
    if (rec) records.set(id, structuredClone(rec));
    else records.delete(id);
    return structuredClone(result);
  };
  const chrome = {
    storage: { local, session: { get: async k => ({ [k]: f.session }) } },
    runtime: { id: 'test', getURL: path => 'chrome-extension://test/' + path, onStartup: event(), onInstalled: event(), onMessage: event() },
    alarms: {
      onAlarm: event(),
      async create(k, spec) { alarms.set(k, structuredClone(spec)); },
      async clear(k) { alarms.delete(k); },
    },
    action: {
      async setBadgeText({ text }) { toolbar.text = text; badges.push(text); },
      async setBadgeBackgroundColor({ color }) { toolbar.background = color; },
      async setBadgeTextColor({ color }) { toolbar.color = color; },
      async setTitle({ title }) { toolbar.title = title; },
    },
    permissions: { contains: async () => f.notifications },
    i18n: { getUILanguage: () => 'zh-CN', getMessage: k => k === 'open' ? '打开往来簿' : '往来簿' },
    notifications: { async create(k, info) { notices.push({ k, ...info }); } },
    tabs: {
      onRemoved: event(),
      async query() { return [...tabs.values()]; },
      async create(options) {
        const tab = { ...options, id: ++seq };
        tabs.set(tab.id, tab);
        created.push({ ...tab });
        return tab;
      },
      async get(id) { return tabs.get(id); },
      async reload(id) {
        const tab = tabs.get(id);
        const request = (tabId, url) => chrome.runtime.onMessage.fire({ type: 'scanSeed' },
          { id: 'test', origin: 'https://x.com', frameId: 0, tab: { id: tabId }, url }, seed => f.seeds.push(seed.cursor));
        request(id + 1, tab.url);
        request(id, tab.url + 'other');
        request(id, tab.url);
        request(id, tab.url);
        tab.reloads = (tab.reloads || 0) + 1;
        f.onReload?.(tab);
      },
      async remove(id) { tabs.delete(id); },
      async sendMessage(id, msg) {
        messages.push(structuredClone(msg));
        return f.quality(tabs.get(id));
      },
      connect(id) {
        const onMessage = event();
        const done = result => onMessage.fire({ type: 'done', result });
        const page = (users, cursor, waitUntil = 0) => onMessage.fire({
          type: 'checkpoint', documentId: 'doc' + id, users, cursor, waitUntil, total: counts.followers,
        });
        return {
          onMessage, onDisconnect: event(), disconnect() {},
          postMessage(msg) {
            messages.push(structuredClone(msg));
            if (msg.type === 'hello') done({ ok: true, ...f.viewer, documentId: id + '-' + (tabs.get(id).reloads || 0) });
            if (msg.type === 'following') f.following ? f.following(page, done) : done({ ok: true, users: [user(1)], counts, end: true });
            if (msg.type === 'scanPosition') done(f.getHead?.() || f.head);
            if (msg.type === 'scroll') f.scroll(page, done);
          },
        };
      },
    },
  };
  const f = {
    data, records, tabs, alarms, messages, jobs, badges, notices, commits, created, until, local, toolbar,
    diagnostics: [], seeds: [], viewer: owner, notifications: true, quality: () => off,
    head: { ok: true, viewerId: '42', users: [user(1)], cursor: 'first', total: 3 },
    scroll(page, done) {
      page([user(1), user(2)], 'saved', until);
      done({ ok: true, waiting: true, waitUntil: until });
    },
    boot() {
      vm.runInNewContext(source + '\ncapture(installBackgroundScan());', {
        capture(api) { f.api = api; },
        recordDiagnostic(code) { f.diagnostics.push(code); },
        recordConnection() { f.diagnostics.push('X_UNREACHABLE'); },
        chrome, scanRecord, alignHead, finishScan, mergeIdleHead, idlePool, emptyState, applyFollowing, scanWait, pickLang, console,
        crypto: { randomUUID: () => 'id-' + ++seq }, Date: { now: () => now },
        navigator: { locks: { request: async (_, options, run) => run({}) } },
        // 只推进等待新标签加载的短计时。长超时、限流闹钟由测试控制。
        setTimeout(fn, ms) { if (ms <= 3500) { f.delay?.(ms); queueMicrotask(fn); } }, clearTimeout() {},
      });
    },
    async send(action = 'start', extra = {}) {
      const accepted = await new Promise(resolve => {
        const async = chrome.runtime.onMessage.fire({ type: 'fullScan', action, ...owner, resume: null, ...extra },
          { id: 'test', url: chrome.runtime.getURL('src/panel.html') }, resolve);
        if (!async) resolve(undefined);
      });
      await tick();
      return accepted;
    },
    closeWindow() {
      const id = data[job].tabId;
      tabs.delete(id);
      chrome.tabs.onRemoved.fire(id, { isWindowClosing: true });
    },
    advance(ms) { now += ms; },
    async updateExtension() { f.boot(); await chrome.runtime.onInstalled.fire?.({ reason: 'update' }); await tick(); },
    async startup() { f.boot(); await chrome.runtime.onStartup.fire(); await tick(); },
    async alarm(at = until, name = job) { now = at; chrome.alarms.onAlarm.fire({ name }); await tick(); },
    async revoke() {
      data.consent = false;
      local.onChanged.fire({ consent: { oldValue: true, newValue: false } });
      await tick();
    },
    calls: type => messages.filter(m => m.type === type),
  };
  f.boot();
  return f;
}

test('质量过滤开启、未知或返回另一账号时，不读取名单，不写入名册', async () => {
  for (const [quality, phase] of [[{ ...off, enabled: true }, 'filter'], [{ ok: false }, 'unknown'], [{ ...off, handle: 'other' }, 'unknown']]) {
    const f = fixture();
    f.quality = () => quality;
    f.notifications = false;
    assert.equal(await f.send(), true);
    assert.equal(f.data[job].phase, phase);
    assert.deepEqual(f.messages.map(m => m.type), ['hello', 'qualityFilter']);
    assert.equal(f.commits.length + f.records.size + f.tabs.size + f.alarms.size, 0);
    assert.equal(f.badges.at(-1), '!');
    assert.equal(f.notices.length, 0);
  }
});

test('同账号任务仅在文档加载完成且身份无冲突时可沿用用户名，其他情形不读名单', async () => {
  const diagnostic = { loaded: true, nav: false, initial: false, profile: false, source: 'none' };
  for (const [viewerId, extra, phase] of [
    ['42', { conflict: true }, 'account'], ['43', {}, 'account'], ['42', { loaded: false }, 'page'],
    ['42', { nav: true }, 'page'], ['42', { initState: 'mismatch' }, 'page'], [null, {}, 'page'],
  ]) {
    const f = fixture();
    f.viewer = { viewerId, handle: null, diagnostic: { ...diagnostic, ...extra } };
    assert.equal(await f.send(), true);
    assert.equal(f.data[job].phase, phase);
    assert.equal(f.messages.some(m => m.type !== 'hello'), false);
    assert.equal(f.commits.length + f.records.size + f.tabs.size, 0);
  }
});

test('质量过滤返回关闭后再次核对文档、ID 和用户名，发生变化不读取名单', async () => {
  for (const [change, phase] of [
    [(f, tab) => { tab.reloads = 1; }, 'unknown'],
    [f => { f.viewer = { ...owner, viewerId: '43' }; }, 'account'],
    [f => { f.viewer = { ...owner, handle: 'another' }; }, 'account'],
    [f => { f.viewer = { ...owner, handle: null, diagnostic: { conflict: true } }; }, 'account'],
  ]) {
    const f = fixture();
    f.quality = tab => { change(f, tab); return off; };
    assert.equal(await f.send(), true);
    assert.equal(f.data[job].phase, phase);
    assert.deepEqual(f.messages.map(m => m.type), ['hello', 'qualityFilter', 'hello']);
    assert.equal(f.messages[1].viewerId, owner.viewerId);
    assert.equal(f.messages[1].documentId, f.created[0].id + '-0');
    assert.equal(f.commits.length + f.records.size + f.tabs.size, 0);
  }
});

test('限流时保存两张名单和游标，重启后未到期不读取，到期核对首页并从原账号断点提交一次', async () => {
  const f = fixture();
  assert.equal(await f.send(), true);
  assert.equal(f.data[job].phase, 'waiting');
  assert.deepEqual(f.alarms.get(job), { when: f.until });
  assert.equal(f.records.get('42').meta.cursor, 'saved');
  assert.deepEqual(f.records.get('42').following, [user(1)]);
  assert.equal(f.tabs.size + f.commits.length + f.notices.length, 0);
  f.alarms.clear();
  await f.startup();
  assert.deepEqual(f.alarms.get(job), { when: f.until });
  await f.alarm(f.until - 1);
  assert.equal(f.calls('scroll').length, 1);
  f.scroll = (page, done) => {
    page([user(3)], 'end');
    done({ ok: true, end: true, terminal: true, counts, users: [user(3)] });
  };
  await f.alarm();
  assert.deepEqual(f.calls('scroll')[1].resume, { from: 'first', cursor: 'saved', size: 1, got: 2, total: 3 });
  assert.equal(f.calls('following').length, 1);
  assert.equal(f.calls('qualityFilter').length, 3);
  assert.ok(f.created.every(t => t.active === false));
  assert.equal(f.commits.length, 1);
  assert.equal(f.commits[0][job].phase, 'complete');
  assert.deepEqual(f.data.state_42.followerIds, ['1', '2', '3']);
  assert.deepEqual(f.data.state_42.followingIds, ['1']);
  assert.deepEqual(f.data.state_42.notes, { 1: '保留' });
  assert.deepEqual(f.data.state_77, { notes: { 2: '其他账号' } });
  assert.equal(f.tabs.size + f.records.size + f.alarms.size, 0);
  assert.equal(f.badges.at(-1), '✓');
  assert.equal(f.notices.length, 1);
  assert.match(f.notices[0].message, /已完成/);
  assert.equal(f.notices[0].iconUrl, 'chrome-extension://test/icons/128.png');
  await f.alarm();
  assert.equal(f.commits.length, 1);
});

test('限流期间切换账号、丢失断点或首页错位都不能续接旧任务', async () => {
  for (const [change, phase] of [
    [f => { f.data.wlbViewerId = '77'; }, 'account'],
    [f => { f.viewer = { viewerId: '77', handle: 'Me' }; }, 'account'],
    [f => { f.records.clear(); }, 'stale'],
    [f => { f.records.get('42').meta.runId = 'other'; }, 'stale'],
    [f => { delete f.records.get('42').following; }, 'stale'],
    [f => { f.head.users = [user(99)]; }, 'stale'],
  ]) {
    const f = fixture();
    await f.send();
    change(f);
    await f.alarm();
    assert.equal(f.data[job].phase, phase);
    assert.equal(f.calls('scroll').length, 1);
    assert.equal(f.commits.length + f.alarms.size, 0);
  }
});

test('没有结束游标、去重后总数不符或提交前过滤状态改变时保留断点，不写入名册', async () => {
  for (const [terminal, users, phase] of [
    [false, [user(1), user(2), user(3)], 'stale'],
    [true, [user(1), user(2), user(2)], 'incomplete'],
    [true, [user(1), user(2), user(3)], 'filter'],
  ]) {
    const f = fixture();
    f.scroll = (page, done) => {
      page(users, 'next');
      f.quality = () => ({ ...off, enabled: true });
      done({ ok: true, end: true, terminal, counts, users });
    };
    await f.send();
    assert.equal(f.data[job].phase, phase);
    assert.equal(f.records.get('42').meta.cursor, 'next');
    assert.equal(f.commits.length, 0);
  }
});

test('清理仅关闭仍在专用网址的标签，保留用户已跳转或即将跳转的标签', async () => {
  for (const field of ['url', 'pendingUrl']) {
    const f = fixture();
    f.quality = tab => { tab[field] = 'https://x.com/home'; return { ok: false }; };
    await f.send();
    assert.equal(f.tabs.size, 1);
    assert.equal([...f.tabs.values()][0][field], 'https://x.com/home');
    assert.equal(f.data[job].tabId, null);
  }
});

test('读取中暂停先持久化已收到的页，取消等待则清除断点与闹钟', async () => {
  const paused = fixture();
  paused.scroll = page => page([user(1)], 'next');
  await paused.send();
  assert.equal(await paused.send(), false);
  assert.equal(await paused.send('paused'), true);
  assert.equal(paused.calls('stop').length, 1);
  assert.equal(paused.data[job].phase, 'paused');
  assert.equal(paused.records.get('42').meta.cursor, 'next');
  assert.equal(paused.tabs.size + paused.alarms.size + paused.commits.length, 0);
  const cancelled = fixture();
  await cancelled.send();
  assert.equal(await cancelled.send('cancelled'), true);
  assert.equal(cancelled.data[job], undefined);
  assert.equal(cancelled.records.size + cancelled.alarms.size + cancelled.commits.length, 0);
  await cancelled.alarm();
  assert.equal(cancelled.calls('scroll').length, 1);
});

test('断点写入失败即使收到完整终页也不提交，保留最后一笔已成功写入的分页', async () => {
  const f = fixture();
  f.failCursor = 'end';
  f.scroll = (page, done) => {
    page([user(1)], 'saved');
    page([user(2), user(3)], 'end');
    done({ ok: true, end: true, terminal: true, counts, users: [user(1), user(2), user(3)] });
  };
  await f.send();
  assert.equal(f.data[job].phase, 'save');
  assert.equal(f.records.get('42').meta.cursor, 'saved');
  assert.deepEqual(f.records.get('42').pages, [[user(1)]]);
  assert.equal(f.tabs.size + f.alarms.size + f.commits.length, 0);
});

test('读取中撤销授权立即停止，清除断点和任务，不再通知或入库', async () => {
  const f = fixture();
  f.scroll = page => page([user(1)], 'saved');
  await f.send();
  assert.equal(f.records.get('42').meta.cursor, 'saved');
  await f.revoke();
  assert.equal(f.data[job], undefined);
  assert.equal(f.calls('stop').length, 1);
  assert.equal(f.records.size + f.tabs.size + f.alarms.size + f.commits.length + f.notices.length, 0);
});

test('后台布局暂停后复用同一标签，每个断点只发给对应文档一次，严格核对末页再提交', async () => {
  for (const mismatch of [true, false]) {
    const f = fixture();
    f.scroll = (page, done) => {
      page([user(1)], 'first');
      done({ ok: true, end: false, foreground: true });
    };
    f.onReload = tab => {
      const end = tab.reloads === 2;
      f.head = { ok: true, viewerId: '42', counts, users: [user(end ? 3 : 2)],
        seed: mismatch ? 'bad' : f.seeds.at(-1), cursor: end ? '0|end' : 'next', terminal: end };
    };
    await f.send();
    assert.equal(f.created.filter(t => t.url.includes('/followers#')).length, 1);
    assert.deepEqual(f.seeds, mismatch ? ['first'] : ['first','next']);
    assert.equal(f.data[job].phase, mismatch ? 'foreground' : 'complete');
    assert.equal(f.commits.length, mismatch ? 0 : 1);
    if (!mismatch) assert.deepEqual(f.data.state_42.followerIds, ['1','2','3']);
  }
});

test('独立质量检查不会创建后台任务、读取名单或触发完成提醒', async () => {
  for (const [quality, expected] of [[off, 'off'], [{ ...off, enabled: true }, 'filter'], [{ ok: false }, 'unknown']]) {
    const f = fixture();
    f.quality = () => quality;
    assert.equal(await f.send('check'), expected);
    assert.deepEqual(f.diagnostics, [{ off: 'FILTER_OFF', filter: 'FILTER_ON', unknown: 'FILTER_UNKNOWN' }[expected]]);
    assert.equal(f.data[job], undefined);
    assert.equal(f.calls('following').length + f.calls('scroll').length + f.tabs.size + f.notices.length + f.alarms.size, 0);
  }
});

test('限流解除后先复核质量过滤，开启时仅保留断点，再次关闭后无需重读关注名单', async () => {
  const f = fixture();
  await f.send();
  f.quality = () => ({ ...off, enabled: true });
  await f.alarm();
  assert.equal(f.data[job].phase, 'filter');
  assert.equal(f.records.get('42').meta.got, 2);
  assert.equal(f.calls('scroll').length, 1);
  assert.equal(f.commits.length + f.tabs.size + f.alarms.size, 0);
  f.quality = () => off;
  f.scroll = (_, done) => done({ ok: true, terminal: true, end: true, users: [user(3)], counts });
  assert.ok(await f.send('start', { resume: f.records.get('42').meta.runId }));
  assert.equal(f.calls('following').length, 1);
  assert.equal(f.data[job].phase, 'complete');
  assert.equal(f.commits.length, 1);
});

test('后台按游标读到剩余额度为零的成功页，先保存新增数据再停止请求', async () => {
  const f = fixture();
  f.scroll = (page, done) => {
    page([user(1)], 'first');
    done({ ok: true, end: false, foreground: true });
  };
  f.onReload = () => {
    f.head = { ok: true, viewerId: '42', users: [user(2)], total: 3, seed: 'first',
      cursor: 'second', terminal: false, waitUntil: f.until };
  };
  await f.send();
  assert.equal(f.data[job].phase, 'waiting');
  assert.equal(f.records.get('42').meta.got, 2);
  assert.equal(f.records.get('42').meta.cursor, 'second');
  assert.equal(f.records.get('42').meta.waitUntil, f.until);
  assert.equal(f.data.scan_42.waitUntil, f.until);
  assert.equal(f.tabs.size + f.commits.length, 0);
  assert.equal(await f.send('paused'), true);
  await f.alarm();
  assert.equal(f.data[job].phase, 'paused');
  assert.equal(f.calls('scroll').length, 1);
});

test('运行中退出后只用原断点请求下一批，回收重启后编号不同的旧专用页，普通同路径标签不动', async () => {
  const f = fixture();
  f.scroll = page => page([user(1), user(2)], 'after-two');
  await f.send();
  const old = f.data[job];
  assert.equal(old.phase, 'running');
  f.tabs.clear();
  f.tabs.set(100, {id: 100, url: old.url});
  f.tabs.set(101, {id: 101, url: old.url.split('#')[0]});
  f.alarms.clear();
  old.paged = true;
  f.onReload = () => {
    f.head = { ok: true, viewerId: '42', counts, users: [user(3)], seed: f.seeds.at(-1), cursor: '0|end', terminal: true };
  };
  await f.startup();
  assert.equal(f.calls('following').length, 1);
  assert.equal(f.calls('scanPosition').length, 2);
  assert.equal(f.calls('scroll').length, 1);
  assert.deepEqual(f.seeds, ['after-two']);
  assert.deepEqual([...f.tabs.keys()], [101]);
  assert.ok(f.jobs.some(j => j.recovering && j.got === 2 && j.runId === old.runId));
  assert.equal(f.data[job].phase, 'complete');
  assert.equal(f.data[job].recovering, false);
  assert.deepEqual(f.data.state_42.followerIds, ['1','2','3']);
  assert.equal(f.commits.length, 1);
});

test('退出窗口导致连接先断开时只允许下次 Chrome 启动恢复，普通定时器不抢跑', async () => {
  const f = fixture();
  let disconnect;
  f.scroll = (page, done) => {
    page([user(1),user(2)], 'last-good');
    disconnect = () => done({ok: false, lost: true});
  };
  await f.send();
  f.closeWindow();
  disconnect();
  await tick();
  assert.equal(f.data[job].resumeOnStartup, true);
  await f.alarm();
  assert.equal(f.calls('scroll').length, 1);
  f.scroll = (_, done) => done({ok:true, users:[user(3)], end:true, terminal:true, counts});
  await f.startup();
  assert.equal(f.calls('scroll')[1].resume.cursor, 'last-good');
  assert.equal(f.commits.length, 1);
});

test('手动暂停与过期断点重启后均不继续请求', async () => {
  for (const manual of [true, false]) {
    const f = fixture();
    f.scroll = page => page([user(1)], 'c1');
    await f.send();
    if (manual) await f.send('paused');
    else f.advance(24 * 3600e3);
    await f.startup();
    assert.equal(f.data[job].phase, manual ? 'paused' : 'expired');
    assert.equal(f.calls('qualityFilter').length, 1);
    assert.equal(f.calls('scroll').length, 1);
    assert.equal(f.records.size, manual ? 1 : 0);
    assert.equal(f.commits.length, 0);
  }
});

test('恢复时首批响应迟到只复查同一文档，避免多发请求或提前推进', async () => {
  const f = fixture();
  f.scroll = (page, done) => {
    page([user(1)], 'next');
    done({ok:true, foreground:true});
  };
  let reads = 0;
  f.onReload = () => Object.defineProperty(f, 'head', { get() {
    return ++reads === 1 ? { ok:false, pending:true, viewerId:'42' }
      : { ok:true, viewerId:'42', seed:'next', users:[user(2),user(3)], counts, terminal:true, cursor:'0|end' };
  } });
  await f.send();
  assert.equal(f.data[job].phase, 'complete');
  assert.equal(reads, 2);
  assert.deepEqual(f.seeds, ['next']);
  assert.equal(f.commits.length, 1);
});

test('网页抢先加载同一名单首页时只重试一次，不重复累计首页人数', async () => {
  const f = fixture();
  f.scroll = (page, done) => {
    page([user(1)], 'saved');
    done({ok:true, foreground:true});
  };
  f.head.seed = '';
  await f.send();
  assert.deepEqual(f.seeds, ['saved','saved']);
  assert.equal(f.data[job].phase, 'foreground');
  assert.equal(f.records.get('42').meta.got, 1);
  assert.equal(f.records.get('42').meta.cursor, 'saved');
  assert.equal(f.commits.length, 0);
});

test('末页已收齐但 X 设置页暂不可用，重启后按时复核，不重复读取末页或提前入库', async () => {
  const f = fixture();
  f.scroll = (page, done) => {
    page([user(1), user(2)], 'next');
    done({ok: true, foreground: true});
  };
  f.onReload = () => {
    f.head = {ok: true, viewerId: '42', counts, seed: 'next', users: [user(3)], cursor: '0|end', terminal: true};
    f.quality = () => ({ok: false});
  };
  await f.send();
  assert.equal(f.records.get('42').meta.got, 3);
  assert.equal(f.records.get('42').meta.terminal, true);
  assert.equal(f.data[job].phase, 'waiting');
  assert.equal(f.tabs.size + f.commits.length + f.notices.length, 0);
  const at = f.alarms.get(job).when;
  assert.equal(at, f.data[job].verifyAt);
  assert.equal(f.toolbar.text, 'Ⅱ');
  assert.match(f.toolbar.title, /等待自动复核/);
  assert.ok(at > 1800000000000);
  f.alarms.clear();
  await f.startup();
  assert.deepEqual(f.alarms.get(job), {when: at});
  assert.equal(f.calls('qualityFilter').length, 2);
  f.quality = () => off;
  f.head = {ok: true, viewerId: '42', counts, users: [user(1)], cursor: 'first'};
  await f.alarm(at);
  assert.equal(f.data[job].phase, 'complete');
  assert.deepEqual(f.data.state_42.followerIds, ['1','2','3']);
  assert.equal(f.commits.length, 1);
  assert.deepEqual(f.seeds, ['next']);
  assert.equal(f.calls('following').length, 1);
  assert.equal(f.calls('scroll').length, 1);
  assert.equal(f.records.size + f.alarms.size + f.tabs.size, 0);
});

test('末页复核不能跳过过滤、账号和名单检查，持续失败有重试上限', async () => {
  for (const expected of ['filter','account','stale','incomplete','unknown','paused']) {
    const f = fixture();
    f.scroll = (_, done) => {
      f.quality = () => ({ok:false});
      done({ok:true, end:true, terminal:true, counts, users:[user(1), user(2), user(3)]});
    };
    await f.send();
    assert.equal(f.records.get('42').meta.got, 3);
    if (expected !== 'unknown') f.quality = () => ({...off, enabled: expected === 'filter'});
    if (expected === 'account') f.viewer = {...owner, viewerId:'77'};
    if (expected === 'paused') await f.send('paused');
    f.head.counts = expected === 'incomplete' ? {...counts, followers:4} : counts;
    if (expected === 'stale') f.head.users = [user(9)];
    for (let i = 0; i < 3 && f.alarms.has(job); i++) await f.alarm(f.alarms.get(job).when);
    await f.startup();
    assert.equal(f.data[job].phase, expected);
    assert.equal(f.records.get('42').meta.got, 3);
    assert.equal(f.alarms.size + f.commits.length + f.tabs.size, 0);
    if (expected === 'unknown') assert.equal(f.calls('qualityFilter').length, 5);
  }
});

test('退出发生在末页复核期间，重启保留整份名单，核验后仅提交一次', async () => {
  const f = fixture();
  f.scroll = (page, done) => {
    page([user(1), user(2)], 'next');
    f.quality = () => new Promise(() => {});
    done({ok: true, terminal: true, end: true, users: [user(2), user(3)], counts});
  };
  await f.send();
  assert.equal(f.data[job].verifying, true);
  assert.equal(f.records.get('42').meta.got, 3);
  assert.equal(f.commits.length, 0);
  f.quality = () => off;
  f.head.counts = counts;
  await f.startup();
  await f.startup();
  assert.equal(f.calls('scroll').length, 1);
  assert.equal(f.data[job].phase, 'complete');
  assert.deepEqual(f.data.state_42.followerIds, ['1','2','3']);
  assert.equal(f.commits.length, 1);
  assert.equal(f.tabs.size + f.records.size + f.alarms.size, 0);
});

test('工具栏按扫描、暂停、出错和完成显示四种角标，禁用通知不影响角标', async () => {
  const f = fixture();
  f.notifications = false;
  f.scroll = page => page([user(1)], 'first');
  await f.send();
  assert.deepEqual(f.toolbar, { text: '↻', background: '#2563EB', color: '#FFFFFF', title: '往来簿 · 正在扫描' });
  await f.send('paused');
  assert.deepEqual(f.toolbar, { text: 'Ⅱ', background: '#BF5700', color: '#FFFFFF', title: '往来簿 · 扫描已暂停' });
  f.toolbar.text = '';
  await f.startup();
  assert.equal(f.toolbar.text, 'Ⅱ');
  const resume = f.records.get('42').meta.runId;
  f.quality = () => ({...off, enabled: true});
  await f.send('start', { resume });
  assert.deepEqual(f.toolbar, { text: '!', background: '#DC2626', color: '#FFFFFF', title: '往来簿 · 扫描出错，请打开侧栏查看' });
  f.quality = () => off;
  f.scroll = (_, done) => done({ ok: true, end: true, terminal: true, counts, users: [user(2), user(3)] });
  await f.send('start', { resume });
  assert.deepEqual(f.toolbar, { text: '✓', background: '#15803D', color: '#FFFFFF', title: '往来簿 · 扫描已完成' });
  assert.equal(f.notices.length, 0);
  await f.local.remove(job);
  await tick();
  assert.equal(f.toolbar.text, '');
  assert.equal(f.toolbar.title, '打开往来簿');
});

test('重启和切换账号时只显示本账号的角标，等待后继续扫描，停止时清除', async () => {
  const f = fixture();
  await f.send();
  assert.equal(f.toolbar.text, 'Ⅱ');
  assert.match(f.toolbar.title, /等待自动重试/);
  f.toolbar.text = '';
  await f.startup();
  assert.equal(f.toolbar.text, 'Ⅱ');
  await f.local.set({ wlbViewerId: '77' });
  await tick();
  assert.equal(f.toolbar.text, '');
  await f.local.set({ scanJob_77: { phase: 'complete' }, lang: 'en' });
  await tick();
  assert.equal(f.toolbar.text, '✓');
  assert.match(f.toolbar.title, /Scan complete/);
  await f.local.set({ wlbViewerId: '42' });
  await tick();
  assert.equal(f.toolbar.text, 'Ⅱ');
  f.scroll = () => {};
  await f.alarm();
  assert.equal(f.toolbar.text, '↻');
  await f.send('cancelled');
  assert.equal(f.toolbar.text, '');
  assert.equal(f.toolbar.title, '打开往来簿');
});

test('从旧版升级时只有断点没有后台任务，恢复暂停角标，不启动扫描或改写断点', async () => {
  const f = fixture();
  const checkpoint = { meta: { runId: 'legacy', op: 'Followers', got: 93, total: 2910,
    at: 1800000000000, startedAt: 1800000000000, waitUntil: 0, cursor: 'old' } };
  f.records.set('42', structuredClone(checkpoint));
  await f.updateExtension();
  assert.equal(f.toolbar.text, 'Ⅱ');
  assert.equal(f.toolbar.background, '#BF5700');
  f.toolbar.text = '';
  await f.startup();
  assert.equal(f.toolbar.text, 'Ⅱ');
  assert.deepEqual(f.records.get('42'), checkpoint);
  assert.equal(f.data[job], undefined);
  assert.equal(f.created.length + f.messages.length + f.commits.length + f.alarms.size, 0);
});

test('后台快扫只更新关注关系，不使用粉丝缺失推断，不改统计，可立即完整扫描', async () => {
  for (const [quality, expected] of [[off, 'off'], [{ ...off, enabled: true }, 'filter'], [{ ok: false }, 'unknown']]) {
    const f = fixture();
    Object.assign(f.data.state_42, { followerIds: ['7'], followersAt: 123, history: [42], counts, known: { 7: true } });
    f.quality = () => quality;
    assert.equal(await f.send('start', { quick: true }), true);
    assert.equal(f.data[job].phase, 'complete');
    assert.equal(f.data[job].quality, expected);
    assert.equal(f.data[job].got, 1);
    assert.deepEqual(f.data.state_42.followingIds, ['1']);
    assert.deepEqual(f.data.state_42.followerIds, ['7']);
    assert.deepEqual(f.data.state_42.history, [42]);
    assert.equal(f.data.state_42.followersAt, 123);
    assert.equal(f.data.state_42.known['7'], true);
    assert.equal(f.calls('scroll').length + f.records.size + f.tabs.size, 0);
    assert.match(f.notices[0].message, /快速扫描/);
    assert.equal(await f.send('start', { quick: true }), false);
    assert.equal(await f.send(), true);
  }
});

test('快扫限流时关浏览器，唤醒后沿原游标继续，拒绝把快扫变成完整扫描', async () => {
  const f = fixture();
  f.following = (page, done) => {
    page([user(1)], 'next', f.until);
    done({ ok: true, waiting: true, waitUntil: f.until });
  };
  await f.send('start', { quick: true });
  assert.equal(f.records.get('42').meta.quick, true);
  assert.equal(f.data[job].phase, 'waiting');
  await f.startup();
  assert.equal(f.calls('following').length, 1);
  f.following = (_, done) => done({ ok: true, users: [user(2)], counts: { following: 2 }, end: true });
  await f.alarm();
  assert.equal(f.calls('following').at(-1).resume.cursor, 'next');
  assert.deepEqual(f.data.state_42.followingIds, ['1', '2']);
  assert.equal(f.data[job].quick, true);
  assert.equal(f.calls('scroll').length + f.records.size, 0);
});

test('快扫名单缺失或账号变更不更新名册', async () => {
  const f = fixture();
  f.following = (_, done) => done({ ok: true, users: [], counts, end: true });
  await f.send('start', { quick: true });
  assert.equal(f.data[job].phase, 'stale');
  f.quality = () => ({ ...off, handle: 'another' });
  await f.send('start', { quick: true });
  assert.equal(f.data[job].phase, 'account');
  assert.equal(f.commits.length, 0);
});

test('子扫描仅接受当前会话的同账号任务，独立取消，不覆盖用户断点或重复通知', async () => {
  const f = fixture();
  const taskId = 'mine';
  await f.local.set({ taskJob_42: { taskId, phase: 'scanning', kind: 'idle' } });
  assert.equal(await f.send(), false);
  assert.equal(await f.api.startScan({ ...owner, taskId }), false);
  await tick();
  f.session = taskId;
  assert.equal(await f.api.startScan({ ...owner, taskId }), true);
  await tick();
  assert.equal(f.data[job].taskId, taskId);
  assert.equal(f.data[job].phase, 'waiting');
  await f.api.stopScan('42', 'other');
  assert.equal(f.records.size, 1);
  await f.api.stopScan('42', taskId);
  assert.equal(f.records.size + f.notices.length + f.alarms.size, 0);
  assert.equal(f.data[job], undefined);
  await f.local.set({ taskJob_42: { taskId, phase: 'paused', kind: 'idle' } });
  await tick();
  assert.match(f.toolbar.title, /睡眠挂机.*已暂停/);
});

test('挂机翻页中断后按闹钟核对首页并续扫，同一断点连续失败最多重试三次', async () => {
  for (const recover of [true, false]) {
    const f = fixture();
    const taskId = 'idle';
    f.session = taskId;
    await f.local.set({ taskJob_42: { taskId, phase: 'scanning', kind: 'idle' } });
    f.scroll = (page, done) => {
      page([user(1)], 'first');
      done({ ok: true, foreground: true });
    };
    const head = f.head;
    let resumed = false;
    f.onReload = () => {
      const seed = f.seeds.at(-1);
      if (seed === 'first') f.head = { ...head, seed, users: [user(2)], cursor: 'saved' };
      else if (resumed && recover) f.head = { ...head, seed, users: [user(3)], cursor: '0|end', terminal: true, counts };
      else f.head = { ok: false, viewerId: '42' };
    };
    f.getHead = () => f.data[job].rechecking ? { ...head, users: [user(1), user(2), user(3)], counts, terminal: true } : f.head;
    assert.equal(await f.api.startScan({ ...owner, taskId }), true);
    await tick();
    let previous = f.data[job].startedAt;
    for (let i = 0; i < (recover ? 1 : 3); i++) {
      const { phase, retryAt, got, total } = f.data[job];
      assert.equal(phase, 'waiting');
      assert.deepEqual([got, total], [2, 3]);
      assert.ok(retryAt > previous);
      assert.deepEqual(f.alarms.get(job), { when: retryAt });
      assert.equal(f.records.get('42').meta.cursor, 'saved');
      assert.equal(f.tabs.size + f.commits.length + f.notices.length, 0);
      f.head = head;
      resumed = true;
      await f.alarm(retryAt - 1);
      assert.equal(f.calls('qualityFilter').length, i + 1);
      await f.alarm(retryAt);
      previous = retryAt;
    }
    assert.equal(f.calls('following').length, 1);
    assert.equal(f.calls('scroll').length, 1);
    assert.equal(f.calls('scanPosition').length, f.seeds.length + (recover ? 2 : 3), '每次自动续扫先核对首页');
    assert.deepEqual(f.seeds, ['first', ...Array(recover ? 2 : 4).fill('saved')]);
    assert.equal(f.data[job].phase, recover ? 'complete' : 'foreground');
    assert.equal(f.commits.length, recover ? 1 : 0);
    if (recover) assert.deepEqual(f.data.state_42.followerIds, ['1', '2', '3']);
    else {
      const runId = f.data[job].runId;
      assert.equal(await f.api.stopScan('42', taskId, runId), true);
      assert.equal(f.data[job].taskId, null);
      assert.equal(f.records.get('42').meta.cursor, 'saved');
      assert.equal(f.data[job].phase, 'foreground');
    }
    assert.equal(f.alarms.size + f.tabs.size + f.notices.length, 0);
  }
});

test('后台翻页将文档加载时间计入间隔，保留最小间距，余量低时维持原等待', async () => {
  for (const [load, remaining, delay] of [[1500, 40, 2000], [3200, 20, 900], [1500, 5, 3500]]) {
    const f = fixture();
    const delays = [];
    // 排除 hello 响应超时计时器。
    f.delay = ms => { if (ms > 500 && ms !== 1500) delays.push(ms); };
    f.scroll = (page, done) => {
      page([user(1)], 'first');
      done({ ok: true, foreground: true });
    };
    f.onReload = tab => {
      f.advance(load);
      const terminal = tab.reloads === 2;
      f.head = { ok: true, viewerId: '42', counts, users: [user(terminal ? 3 : 2)], remaining,
        seed: f.seeds.at(-1), cursor: terminal ? '0|end' : 'next', terminal };
    };
    await f.send();
    assert.deepEqual(delays, [delay]);
    assert.equal(f.data[job].phase, 'complete');
    assert.deepEqual(f.data.state_42.followerIds, ['1','2','3']);
  }
});

test('写回等待状态的最后一刻暂停或停止，不能被自动唤醒覆盖', async () => {
  for (const action of ['paused', 'cancelled']) {
    const f = fixture();
    const save = f.local.set;
    let request;
    f.local.set = async patch => {
      await save(patch);
      if (patch[job]?.phase === 'waiting' && patch[job].tabId === null && !request) request = f.send(action);
    };
    await f.send();
    assert.equal(await request, true);
    assert.equal(f.data[job]?.phase, action === 'paused' ? 'paused' : undefined);
    assert.equal(f.alarms.size, 0);
    assert.equal(f.records.has('42'), action === 'paused');
    await f.alarm();
    assert.equal(f.calls('scroll').length, 1);
  }
});

const people = (start, n) => Array.from({ length: n }, (_, i) => user(start + i));
function idleFixture(fans, totals = { following: 1, followers: fans.length }) {
  const f = fixture();
  const taskId = f.session = 'idle';
  f.data.taskJob_42 = { taskId, phase: 'scanning', kind: 'idle', headIds: fans.slice(0, 200).map(u => u.id) };
  f.scroll = (_, done) => done({ ok: true, end: true, terminal: true, users: fans, counts: totals });
  f.head = { ...f.head, users: fans.slice(0, 50), terminal: fans.length <= 50, counts: totals };
  f.runIdle = async (incremental = false) => {
    assert.ok(await f.api.startScan({ ...owner, taskId, incremental }));
    await tick();
    return f.data[job];
  };
  return f;
}

test('挂机末页持久化后复读新首页，新增粉丝接回原名单，跟踪入库一次', async () => {
  const users = people(100, 110);
  const f = idleFixture(users);
  f.head = { ...f.head, users: [user(99), ...users.slice(0, 49)], counts: { following: 1, followers: 111 } };
  const result = await f.runIdle();
  assert.deepEqual([result.phase, result.partial, result.mismatch], ['complete', false, false]);
  assert.equal(f.data.state_42.followerIds.length, 111);
  assert.equal(f.data.state_42.followerIds[0], '99');
  assert.equal(f.commits.length, 1);
  assert.ok(f.jobs.some(j => j.rechecking));
  assert.deepEqual(result.events.map(e => e.type), ['quality', 'followers', 'head']);
  assert.deepEqual([result.audit.following, result.audit.followingTotal, result.audit.followingOK], [1, 1, true]);
  assert.deepEqual([result.audit.followers, result.audit.followersTotal, result.audit.followersOK], [111, 111, true]);
  assert.deepEqual([result.audit.headCount, result.audit.partial, result.audit.mismatch], [50, false, false]);
  assert.equal(result.audit.startedAt, result.startedAt);
  assert.equal(result.audit.quality, 'off');
  assert.ok(result.audit.endedAt >= result.audit.startedAt);
  assert.equal(f.calls('qualityFilter').length, 2);
  assert.equal(f.records.size + f.tabs.size, 0);
});

test('挂机增减相抵也检查头部，人数不符保留原名册，关注未核准时禁止取关', async () => {
  for (const op of ['Following', 'Followers']) {
    const users = people(100, 110);
    const f = idleFixture(users);
    const old = structuredClone(f.data.state_42);
    f.head = { ...f.head, users: [{ ...user(99), blue: true }, ...users.slice(0, 49)],
      counts: { following: op === 'Following' ? 2 : 1, followers: op === 'Following' ? 111 : 110 } };
    const result = await f.runIdle();
    assert.deepEqual([result.phase, result.partial, result.mismatch], ['complete', true, true]);
    assert.equal(result.followingOK, op !== 'Following');
    assert.equal(result.audit.followingOK, op !== 'Following');
    assert.equal(result.audit.followersOK, op !== 'Followers');
    assert.deepEqual(result.pool.fans.map(u => u.id), ['99']);
    assert.deepEqual(result.pool.out.map(u => u.id), op === 'Following' ? [] : ['1']);
    assert.deepEqual(f.data.state_42, old);
    assert.equal(f.commits.length + f.records.size, 0);
  }
});

test('增量轮核对关注，再读粉丝前两页对齐，不重扫后段、不写正式名册', async () => {
  const users = people(100, 100);
  const f = idleFixture(users);
  f.head.users = [{ ...user(77), blue: true }, ...users.slice(0, 19)];
  f.head.counts.followers = 101;
  f.onReload = () => { f.head = { ...f.head, cursor: 'next', seed: 'first', users: users.slice(19, 39) }; };
  const result = await f.runIdle(true);
  assert.deepEqual([result.phase, result.incremental, result.partial, result.mismatch], ['complete', true, true, false]);
  assert.equal(f.calls('following').length, 1);
  assert.equal(f.calls('scanPosition').length, 2);
  assert.equal(f.calls('scroll').length + f.commits.length, 0);
  assert.equal(result.headIds.length, 101);
  assert.deepEqual([result.audit.incremental, result.audit.followers, result.audit.followersTotal,
    result.audit.headCount, result.audit.followersOK], [true, 40, 101, 40, null]);
  assert.deepEqual(result.pool.fans.map(u => u.id), ['77']);
  assert.equal(f.calls('qualityFilter').length, 2);
});

test('增量三页接不上自动回到完整扫描，并在结束时再次核对头部', async () => {
  const fans = people(100, 100);
  const f = idleFixture(fans);
  f.data.taskJob_42.headIds = people(500, 100).map(u => u.id);
  f.getHead = () => {
    const page = f.seeds.length;
    if (f.data[job].rechecking) return f.head;
    return { ...f.head, cursor: 'p' + (page + 1), seed: page ? 'p' + page : '', users: fans.slice(page * 30, page * 30 + 30) };
  };
  const result = await f.runIdle(true);
  assert.deepEqual([result.phase, result.incremental, result.fallback, result.partial], ['complete', false, true, false]);
  assert.deepEqual(result.events.map(e => e.type), ['quality', 'followers', 'fallback', 'head']);
  assert.deepEqual([result.audit.incremental, result.audit.fallback], [false, true]);
  assert.equal(f.calls('following').length, 1);
  assert.equal(f.calls('scroll').length, 1);
  assert.equal(f.calls('scanPosition').length, 4);
  assert.equal(f.commits.length, 1);
});

test('挂机补扫和增量限流后等待，到点只重读头部，不重扫或提前提交', async () => {
  for (const incremental of [true, false]) {
    const f = idleFixture(people(100, 100));
    f.data.taskJob_42.roundNo = 4;
    f.following = (_, done) => done({ ok: true, users: [user(1)], counts: { following: 1, followers: 100 }, end: true });
    const head = f.head;
    f.head = { ok: false, viewerId: '42', waitUntil: f.until };
    const result = await f.runIdle(incremental);
    assert.equal(result.phase, 'waiting');
    assert.equal(result.audit.rateCount, 1);
    assert.equal(result.audit.following, 1);
    assert.deepEqual(result.events.at(-1), { at: result.startedAt, round: 4, type: 'wait',
      reason: 'scanRate', until: f.until, op: 'Followers', got: incremental ? 0 : 100, total: 100 });
    assert.equal(f.commits.length, 0);
    assert.equal(f.records.get('42').meta.got, incremental ? 0 : 100);
    await f.alarm(f.until - 1);
    assert.equal(f.data[job].audit.rateCount, 1);
    assert.equal(f.data[job].events.filter(e => e.reason === 'scanRate').length, 1);
    assert.equal(f.calls('scanPosition').length, 1);
    f.head = head;
    await f.alarm();
    assert.equal(f.data[job].phase, 'complete');
    assert.equal(f.data[job].incremental, incremental);
    const { events, audit } = f.data[job];
    assert.equal(audit.rateCount, 1);
    assert.equal(audit.startedAt, result.startedAt);
    assert.equal(audit.endedAt, f.until);
    assert.ok(events.every(e => e.round === 4));
    assert.deepEqual(events.filter(e => e.reason === 'scanRate').map(e => e.type), ['wait', 'continue']);
    assert.equal(events.find(e => e.type === 'continue').at, f.until);
    assert.equal(f.calls('following').length, 1);
    assert.equal(f.calls('scroll').length, incremental ? 0 : 1);
    assert.equal(f.commits.length, incremental ? 0 : 1);
    assert.equal(f.records.size, 0);
  }
});

test('复核失败后显示自动复核时间，不能记为限流，不能提前报告名册已核准', async () => {
  const f = idleFixture(people(100, 100));
  f.quality = () => f.calls('qualityFilter').length === 2 ? { ok: false } : off;
  const waiting = await f.runIdle();
  assert.equal(waiting.phase, 'waiting');
  assert.equal(waiting.events.at(-1).reason, 'verify');
  assert.equal(waiting.events.at(-1).until, waiting.verifyAt);
  assert.equal(waiting.audit.rateCount, 0);
  assert.equal(waiting.audit.endedAt, undefined);
  assert.equal(waiting.audit.followersOK, undefined);
  assert.equal(waiting.audit.quality, 'unknown');
  await f.alarm(waiting.verifyAt);
  const done = f.data[job];
  assert.equal(done.phase, 'complete');
  assert.deepEqual(done.events.filter(e => e.reason === 'verify').map(e => e.type), ['wait', 'continue']);
  assert.equal(done.audit.rateCount, 0);
  assert.equal(done.audit.endedAt, waiting.verifyAt);
  assert.equal(done.audit.quality, 'off');
});

test('挂机复核开关期间刷新设置页或切号，不记录为已关闭，不提交名册或候选', async () => {
  for (const incremental of [true, false]) {
    for (const switchAccount of [true, false]) {
      const f = idleFixture(people(100, 110));
      f.quality = tab => {
        if (f.calls('qualityFilter').length === 2) {
          if (switchAccount) f.viewer = { ...owner, viewerId: '43' };
          else tab.reloads = 1;
        }
        return off;
      };
      const result = await f.runIdle(incremental);
      assert.equal(result.phase, switchAccount ? 'account' : 'waiting');
      assert.equal(result.audit.quality, 'unknown');
      assert.equal(result.pool, undefined);
      assert.equal(f.commits.length, 0);
      if (!switchAccount) {
        await f.alarm(result.verifyAt);
        assert.equal(f.data[job].phase, 'complete');
        assert.equal(f.data[job].audit.quality, 'off');
      }
    }
  }
});

test('挂机补扫后过滤重开、核验错误账号均不产出任何候选', async () => {
  for (const incremental of [true, false]) {
    const f = idleFixture(people(100, 110));
    f.quality = () => f.calls('qualityFilter').length > 1 ? { ...off, enabled: true } : off;
    const result = await f.runIdle(incremental);
    assert.equal(result.phase, 'filter');
    assert.equal(result.audit.quality, 'filter');
    assert.equal(result.pool, undefined);
    assert.equal(f.commits.length, 0);
    const g = idleFixture(people(100, 110));
    g.head.viewerId = '77';
    assert.equal((await g.runIdle(incremental)).phase, 'account');
    assert.equal(g.data[job].pool, undefined);
    assert.equal(g.commits.length, 0);
  }
});

test('挂机限流期间新增 31 名粉丝，恢复时能用第二页对齐并沿原游标继续，接不上则只重读粉丝', async () => {
  for (const match of [true, false]) {
    const saved = people(100, 150);
    const fresh = match ? people(69, 181) : people(500, 150);
    const f = idleFixture(saved);
    const totals = { following: 1, followers: fresh.length + 1 };
    f.scroll = (page, done) => {
      page(saved, 'saved', f.until);
      done({ ok: true, waiting: true, waitUntil: f.until });
    };
    f.getHead = () => {
      const seed = f.data[job].rechecking ? '' : f.seeds.at(-1) || '';
      const pos = seed === 'saved' ? fresh.length : Number(seed);
      const terminal = pos === fresh.length;
      return { ok: true, viewerId: '42', seed, users: terminal ? [user(800)] : fresh.slice(pos, pos + 50),
        cursor: terminal ? '0|end' : String(pos + 50), counts: totals, total: totals.followers, terminal };
    };
    assert.equal((await f.runIdle()).phase, 'waiting');
    await f.alarm();
    assert.equal(f.data[job].phase, 'complete');
    assert.deepEqual(f.seeds, match ? ['50', 'saved'] : ['50', '100', '150']);
    assert.deepEqual(f.data.state_42.followerIds, [...fresh, user(800)].map(u => u.id));
    assert.equal(f.calls('following').length, 1);
    assert.equal(f.commits.length, 1);
  }
});
