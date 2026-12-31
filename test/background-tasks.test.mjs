import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { taskIdentity } from '../src/lib/x-port.js';
import * as R from '../src/lib/relations.js';
import { idlePlan } from '../src/lib/stats.js';
import { pickLang } from '../src/lib/i18n.js';

const source = readFileSync(new URL('../src/lib/background-tasks.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
const tick = () => new Promise(resolve => setImmediate(resolve));
const event = () => ({ addListener(fn) { this.fire = fn; } });
const key = 'taskJob_42', scan = 'scanJob_42';
const owner = { viewerId: '42', handle: 'Me' };
const panel = { id: 'test', url: 'chrome-extension://test/src/panel.html' };
const batch = { kind: 'batch', operation: 'follow', group: 'fan', ids: ['1', '2'] };
const idle = { kind: 'idle', days: 0 };

function fixture() {
  const state = R.emptyState();
  state.followingDone = state.followersDone = true;
  state.counts = { followers: 2 };
  function add(uid, fan) {
    state.users[uid] = { id: uid, handle: 'u' + uid, blue: true };
    if (fan) { state.known[uid] = true; state.followerIds.push(uid); }
    else state.followingIds.push(uid);
  }
  add('1', true); add('2', true); add('3', false);
  const data = { consent: true, wlbViewerId: '42', state_42: state, cool: 0 };
  const tabs = new Map(), alarms = new Map(), timers = new Map(), requests = [], notices = [], scans = [], power = [];
  let seq = 0, now = 1800000000000;
  const f = { data, tabs, timers, alarms, requests, notices, scans, power, add, active: [],
    get job() { return data[key]; }, get now() { return now; },
    get writes() { return requests.filter(m => m.type === 'relation'); },
    get checks() { return requests.filter(m => m.type === 'checkRelation'); },
  };
  function storage(values) {
    return {
      onChanged: event(),
      async get(keys) {
        if (keys == null) return structuredClone(values);
        return structuredClone(Object.fromEntries([].concat(keys).filter(k => k in values).map(k => [k, values[k]])));
      },
      async set(patch) {
        const changes = Object.fromEntries(Object.keys(patch).map(k => [k, { oldValue: values[k], newValue: patch[k] }]));
        Object.assign(values, structuredClone(patch));
        this.onChanged.fire?.(changes);
      },
      async remove(k) {
        const oldValue = values[k];
        delete values[k];
        this.onChanged.fire?.({ [k]: { oldValue } });
      },
    };
  }
  const local = storage(data);
  const chrome = {
    storage: { local }, runtime: { id: 'test', getURL: path => 'chrome-extension://test/' + path,
      onMessage: event(), onStartup: event(), onInstalled: event() },
    alarms: { onAlarm: event(), async create(k, spec) { alarms.set(k, spec); }, async clear(k) { alarms.delete(k); } },
    power: { requestKeepAwake(mode) { power.push(mode); }, releaseKeepAwake() { power.push('released'); } },
    permissions: { contains: async () => !!f.notify },
    notifications: { async create(k, info) { notices.push({ k, ...info }); } },
    i18n: { getUILanguage: () => 'zh-CN' },
    tabs: {
      async create(opts) {
        assert.equal(opts.active, false);
        const tab = { ...opts, id: ++seq };
        tabs.set(tab.id, tab);
        return tab;
      },
      get: async id => tabs.get(id), query: async () => [...tabs.values()], remove: async id => tabs.delete(id),
    },
  };
  function boot() {
    chrome.storage.session = storage({});
    timers.clear();
    const locks = new Map();
    const navigator = { locks: { async request(name, opts, fn) {
      if (!fn) { fn = opts; opts = {}; }
      if (opts.ifAvailable && locks.has(name)) return fn(null);
      const before = locks.get(name);
      const current = Promise.resolve(before).then(() => fn({ name }));
      locks.set(name, current);
      try { return await current; } finally { if (locks.get(name) === current) locks.delete(name); }
    } } };
    f.lock = fn => navigator.locks.request('scan_42', fn);
    const deps = {
      async startScan(msg) {
        assert.equal(locks.has('scan_42'), false);
        assert.equal(f.job.phase, 'scanning');
        scans.push(structuredClone(msg));
        await local.set({ [scan]: { ...msg, phase: 'running' } });
        return true;
      },
      async stopScan(id, taskId) {
        assert.equal(locks.has('scan_42'), false);
        if (data[scan]?.taskId === taskId) await local.remove(scan);
      },
    };
    async function ask(tabId, msg) {
      assert.ok(tabs.has(tabId));
      requests.push({ ...structuredClone(msg), at: now });
      if (msg.type === 'hello') return { ok: true, ...(f.owner || owner) };
      if (msg.type === 'checkRelation') return f.check?.(msg) ?? { ok: true };
      assert.equal(f.job.pending, msg.id);
      assert.equal(f.job.remaining.includes(msg.id), false);
      assert.ok(data.actions_42.includes(now));
      return f.write?.(msg) ?? { ok: true };
    }
    vm.runInNewContext(source + '\ninstallBackgroundTasks(deps)', {
      chrome, navigator, R, idlePlan, pickLang, ask, taskIdentity, deps, console,
      Math: Object.assign(Object.create(Math), { random: () => f.random ?? Math.random() }), Date: { now: () => now },
      crypto: { randomUUID: () => 'token-' + ++seq },
      repliesSince: async () => f.active.map(uid => ({ uid })), loadCheckpoint: async () => f.checkpoint,
      setTimeout(fn, ms) { timers.set(++seq, { fn, ms }); return seq; }, clearTimeout(id) { timers.delete(id); },
    });
  }
  boot();
  f.local = local;
  f.command = (action, payload = {}, sender = panel) => new Promise(resolve => {
    const msg = { type: 'backgroundTask', ...owner, action, taskId: f.job?.taskId, ...payload };
    if (!chrome.runtime.onMessage.fire(msg, sender, resolve)) resolve(null);
  });
  f.start = async (payload = batch) => { assert.equal((await f.command('start', payload)).ok, true); await tick(); };
  f.next = async () => {
    const [id, { fn, ms }] = [...timers][0];
    const [min, max] = f.job.kind === 'batch' ? [4000, 6000] : [5000, 8000];
    assert.ok(ms >= min && ms <= max);
    timers.delete(id); now += ms; fn(); await tick();
  };
  f.alarm = async (at = f.job.waitUntil) => { now = Math.max(now, at); chrome.alarms.onAlarm.fire({ name: key }); await tick(); };
  f.reboot = async () => { boot(); await chrome.runtime.onStartup.fire(); await tick(); };
  f.complete = async (phase = 'complete') => { await local.set({ [scan]: { ...data[scan], phase } }); await tick(); };
  return f;
}

test('后台批量回关按间隔执行，先核对后记账，避免重复启动；结束清理自有页并按权限通知', async () => {
  const f = fixture();
  f.notify = true;
  f.data.cool = 30;
  f.tabs.set(999, { id: 999, url: 'https://x.com/home' });
  await f.start();
  assert.equal((await f.command('start', batch)).reason, 'busy');
  assert.equal(f.job.got, 1);
  assert.equal(f.job.ok, 1);
  assert.equal(f.data.cool_42, f.now + 1800000);
  await f.alarm(f.now); // 正常运行期间的重复唤醒不能加速或中止
  await f.next();
  assert.equal(f.job.phase, 'complete');
  assert.equal(f.job.ok, 2);
  assert.deepEqual(f.data.state_42.followingIds, ['2', '1', '3']);
  assert.deepEqual(f.requests.map(m => m.type), ['hello', 'checkRelation', 'relation', 'hello', 'checkRelation', 'relation']);
  assert.deepEqual(f.checks[0].expected, { iFollow: false, followsMe: true });
  assert.deepEqual([...f.tabs.keys()], [999]);
  assert.equal(f.alarms.size, 0);
  assert.equal(f.notices.length, 1);
  assert.equal((await f.command('start', batch)).reason, 'cooldown');
  assert.ok((await f.command('dismiss')).ok);
  assert.equal(f.job, undefined);
});

test('有通知权限但关闭任务通知时，批量操作正常完成且不弹通知', async () => {
  const f = fixture();
  f.notify = true;
  f.data.wlbTaskNotifications = false;
  await f.start();
  await f.next();
  assert.equal(f.job.phase, 'complete');
  assert.equal(f.notices.length, 0);
});

test('后台操作页没有用户名时仍核对账号和关系，切号或资料冲突时不再执行下一项', async () => {
  for (const conflict of [true, false]) {
    const f = fixture();
    const diagnostic = { loaded: true, nav: false, initial: false, profile: false, source: 'none' };
    f.owner = { viewerId: '42', handle: null, documentId: 'doc', diagnostic };
    await f.start();
    assert.equal(f.job.ok, 1);
    f.owner = { ...f.owner, viewerId: conflict ? '42' : '43', diagnostic: { ...diagnostic, conflict } };
    await f.next();
    assert.deepEqual(f.requests.map(m => m.type), ['hello', 'checkRelation', 'relation', 'hello']);
    assert.equal(f.job.reason, 'account');
  }
});

test('拒绝非侧栏消息、超限、手动扫描断点、冲突锁及其他账号', async () => {
  const f = fixture();
  assert.equal(await f.command('start', batch, { ...panel, url: 'https://x.com/' }), null);
  f.data.caps = { follow: 1 };
  assert.equal((await f.command('start', batch)).reason, 'limit');
  f.checkpoint = { runId: 'manual' };
  assert.equal((await f.command('start', idle)).reason, 'busy');
  f.checkpoint = null;
  await f.lock(async () => assert.equal((await f.command('start', idle)).reason, 'busy'));
  f.data.wlbViewerId = '77';
  assert.equal((await f.command('start', idle)).reason, 'account');
  assert.equal(f.job, undefined);
});

test('批量取关重新校验最新分组、保护和常来往，远端已变更跳过且不扣额度', async () => {
  const f = fixture();
  for (const id of ['4', '5', '6', '7']) f.add(id, false);
  f.data.state_42.keep['4'] = true;
  f.active = ['5', '7'];
  f.check = msg => msg.id === '6' ? { ok: false, skipped: true } : { ok: true };
  await f.start({ kind: 'batch', group: 'noback', operation: 'unfollow', ids: ['1', '4', '5', '6', '7'], activePicked: ['7'] });
  assert.deepEqual(f.job.skipped, ['1', '4', '5', '6']);
  assert.deepEqual(f.writes.map(m => m.id), ['7']);
  assert.deepEqual(f.writes[0].expected, { iFollow: true, followsMe: false });
  assert.equal(f.data.actions_42.length, 1);
  assert.equal(f.notices.length, 0);
});

test('滑动窗口满额按时唤醒，未到期及停止后均不继续执行', async () => {
  const f = fixture();
  f.data.actions_42 = Array(15).fill(f.now);
  await f.start();
  assert.equal(f.job.reason, 'quota');
  assert.equal(f.alarms.get(key).when, f.now + R.ACTION_WINDOW);
  await f.alarm(f.job.waitUntil - 1);
  assert.equal(f.requests.length, 0);
  await f.alarm();
  assert.equal(f.writes.length, 1);
  assert.equal((await f.command('cancel')).ok, true);
  await f.alarm();
  assert.equal(f.job.reason, 'cancelled');
  assert.equal(f.writes.length, 1);
  assert.equal(f.timers.size, 0);
});

test('浏览器重启不续写，确认后先全扫，等同账号扫描释放锁才写入', async () => {
  const f = fixture();
  await f.start();
  await f.reboot();
  assert.equal(f.job.phase, 'paused');
  assert.equal(f.job.reason, 'restart');
  await f.alarm();
  assert.equal(f.writes.length, 1);
  assert.ok((await f.command('resume')).ok);
  await tick();
  assert.equal(f.scans.length, 1);
  assert.equal(f.scans[0].quick, false);
  await f.lock(async () => { await f.complete(); assert.equal(f.writes.length, 1); });
  await tick();
  assert.deepEqual(f.writes.map(m => m.id), ['1', '2']);
  assert.equal(f.job.phase, 'complete');
});

test('端口断开或重启时发现待核对的写入，均不重试该账号，允许直接取消', async () => {
  for (const reboot of [false, true]) {
    const f = fixture();
    f.write = () => reboot ? new Promise(() => {}) : { ok: false, lost: true };
    await f.start();
    if (reboot) await f.reboot();
    assert.equal(f.job.phase, 'paused');
    assert.equal(f.job.reason, 'uncertain');
    assert.deepEqual(f.job.failed, ['1']);
    assert.deepEqual(f.job.remaining, ['2']);
    await f.alarm();
    assert.equal(f.writes.length, 1);
    assert.ok((await f.command('cancel')).ok);
    assert.equal(f.job.phase, 'complete');
  }
});

test('核验期间取消、撤回同意、切号或核对失败均不发起写入', async () => {
  for (const why of ['cancel', 'consent', 'account', 'check']) {
    const f = fixture();
    let resolve;
    f.check = () => new Promise(r => { resolve = r; });
    await f.start();
    let cancel;
    if (why === 'cancel') cancel = f.command('cancel');
    if (why === 'consent') await f.local.set({ consent: false });
    if (why === 'account') await f.local.set({ wlbViewerId: '77' });
    resolve({ ok: why !== 'check', halt: why === 'check' });
    if (cancel) assert.ok((await cancel).ok);
    await tick();
    assert.equal(f.writes.length, 0);
    assert.equal(f.data.actions_42, undefined);
    assert.ok(['error', 'paused', 'complete'].includes(f.job.phase));
  }
});

test('挂机每轮重新随机等待 30 到 45 分钟，按保存的时间唤醒', async () => {
  const f = fixture();
  await f.start(idle);
  for (const [draw, minutes] of [[0, 30], [0.5, 37.5], [1 - Number.EPSILON, 45]]) {
    f.random = draw;
    await f.complete();
    while (f.timers.size) await f.next();
    assert.equal(f.job.reason, 'idle');
    assert.equal(f.job.waitUntil, f.now + minutes * 60000);
    assert.equal(f.alarms.get(key).when, f.job.waitUntil);
    const before = f.scans.length;
    await f.alarm(f.job.waitUntil - 1);
    assert.equal(f.scans.length, before);
    await f.alarm();
    assert.equal(f.scans.length, before + 1);
  }
});

test('挂机随机间隔不能缩短已设置的较长冷却', async () => {
  const f = fixture();
  f.random = 0;
  f.data.cool = 60;
  await f.start(idle);
  await f.complete();
  while (f.timers.size) await f.next();
  assert.ok(f.data.cool_42 > f.now + 45 * 60000);
  assert.equal(f.job.reason, 'cooldown');
  assert.equal(f.job.waitUntil, f.data.cool_42);
  await f.alarm(f.now + 45 * 60000);
  assert.equal(f.scans.length, 1);
  await f.alarm();
  assert.equal(f.scans.length, 2);
});

test('挂机遵守扫描冷却、先回关后取关、每轮上限、跨轮保护和停止总结', async () => {
  const f = fixture();
  for (let i = 4; i <= 19; i++) f.add(String(i), false);
  f.data.state_42.keep['18'] = true;
  f.active = ['19'];
  f.data.scan_42 = { at: f.now, quick: false };
  await f.start(idle);
  assert.equal(f.job.reason, 'cooldown');
  await f.alarm();
  assert.equal(f.job.phase, 'scanning');
  assert.deepEqual(f.power, ['system']);
  assert.equal(f.writes.length, 0);
  const progress = [];
  f.check = () => {
    progress.push([f.job.phase, f.job.got, f.job.total, f.job.round?.follow, f.job.round?.unfollow]);
    return { ok: true };
  };
  await f.complete();
  while (f.timers.size) await f.next();
  assert.deepEqual(progress[0], ['running', 0, 15, 0, 0]);
  assert.deepEqual(progress[2], ['running', 2, 15, 2, 0]);
  assert.deepEqual(progress[14], ['running', 14, 15, 2, 12]);
  assert.equal(f.writes.length, R.WINDOW_LIMIT);
  assert.deepEqual(f.writes.slice(0, 3).map(m => m.action), ['follow', 'follow', 'unfollow']);
  assert.ok(!f.writes.some(m => ['18', '19'].includes(m.id)));
  assert.equal(f.job.sum.full, 1);
  assert.equal(f.job.reason, 'idle');
  assert.equal(f.job.last.follow, 2);
  assert.equal(f.job.last.unfollow, 13);
  assert.ok(f.job.waitUntil - f.now >= 1800000 && f.job.waitUntil - f.now <= 2700000);
  await f.alarm();
  assert.equal(f.scans.length, 2);
  assert.ok((await f.command('cancel')).ok);
  assert.equal(f.job.reason, 'cancelled');
  assert.equal(f.job.sum.follow.length, 2);
  assert.equal(f.job.sum.end, f.now);
  assert.equal(f.data[scan], undefined);
  assert.equal(f.power.at(-1), 'released');
});

test('挂机子扫描遇到过滤、异常中断或浏览器重启均不得写入，暂停时可取消', async () => {
  for (const cause of ['filter', 'interrupted', 'restart']) {
    const f = fixture();
    await f.start(idle);
    if (cause === 'filter') await f.complete('filter');
    if (cause === 'interrupted') await f.alarm();
    if (cause === 'restart') await f.reboot();
    assert.equal(f.job.phase, cause === 'filter' ? 'error' : 'paused');
    assert.equal(f.data[scan], undefined);
    assert.equal(f.writes.length, 0);
    assert.equal(f.power.at(-1), 'released');
    if (f.job.phase === 'paused') assert.ok((await f.command('cancel')).ok);
  }
});

test('批量操作中途新增保护或短暂切号，核验已通过也不能继续写入', async () => {
  for (const cause of ['keep', 'switch']) {
    const f = fixture();
    f.check = async () => {
      if (cause === 'keep') f.data.state_42.keep['3'] = true;
      else {
        await f.local.set({ wlbViewerId: '77' });
        await f.local.set({ wlbViewerId: '42' });
      }
      return { ok: true };
    };
    await f.start({ kind: 'batch', group: 'noback', operation: 'unfollow', ids: ['3'] });
    assert.equal(f.writes.length, 0);
    assert.equal(f.data.actions_42, undefined);
    if (cause === 'keep') assert.deepEqual(f.job.skipped, ['3']);
    else assert.equal(f.job.reason, 'account');
  }
});

test('专用页被改用时不关闭，清空数据后不重建任务或名册', async () => {
  const f = fixture();
  await f.start();
  const owned = f.job.tabId;
  f.tabs.get(owned).url = 'https://x.com/elsewhere';
  await f.next();
  assert.ok(f.tabs.has(owned));
  assert.equal(f.job.phase, 'error');
  assert.equal(f.writes.length, 1);

  const g = fixture();
  let resolve;
  g.check = () => new Promise(r => { resolve = r; });
  await g.start();
  for (const k of Object.keys(g.data)) await g.local.remove(k);
  resolve({ ok: true });
  await tick();
  assert.equal(g.writes.length, 0);
  assert.deepEqual(g.data, {});
  assert.equal(g.tabs.size, 0);
});

test('挂机限流、延迟事件与同账号重复广播不会误启动或误暂停，已失败账号跨轮跳过', async () => {
  const f = fixture();
  f.write = msg => msg.id === '1' ? { ok: false, halt: false } : { ok: true };
  await f.start(idle);
  await f.complete('waiting');
  await f.alarm();
  assert.equal(f.job.phase, 'scanning');
  assert.equal(f.requests.length, 0);
  await f.complete();
  await f.complete('waiting');
  await f.complete();
  await f.local.set({ wlbViewerId: '42' });
  await tick();
  assert.equal(f.job.phase, 'running');
  assert.deepEqual(f.job.failed, ['1']);
  while (f.timers.size) await f.next();
  assert.equal(f.job.reason, 'idle');
  await f.alarm();
  await f.complete();
  assert.equal(f.job.sum.full, 2);
  assert.equal(f.job.sum.failed, 1);
  assert.equal(f.writes.filter(m => m.id === '1').length, 1);
  assert.equal(f.job.reason, 'idle');
});

test('实时核验期间时间线用尽额度，保留最新账目，等窗口重置后重新核验', async () => {
  const f = fixture();
  f.data.actions_42 = Array(14).fill(f.now);
  f.check = () => { f.data.actions_42.push(f.now); return { ok: true }; };
  await f.start();
  assert.equal(f.job.reason, 'quota');
  assert.deepEqual(f.job.remaining, ['1', '2']);
  assert.equal(f.data.actions_42.length, 15);
  assert.equal(f.writes.length, 0);
  f.check = null;
  await f.alarm();
  assert.equal(f.checks.length, 2);
  assert.equal(f.writes.length, 1);
  assert.equal(f.data.actions_42.length, 1);
});

test('时间线和面板同时占用最后一个操作名额，只有一个成功，未授权的来源不能记账', async () => {
  const f = fixture();
  const timeline = { id: 'test', origin: 'https://x.com', frameId: 0 };
  const reserve = sender => f.command('', { type: 'reserveAction' }, sender);
  assert.equal((await reserve(timeline)).ok, false);
  f.data.followBtn = true;
  f.data.actions_42 = Array(14).fill(f.now);
  assert.equal(await reserve({ ...timeline, frameId: 1 }), null);
  const slots = await Promise.all([reserve(panel), reserve(timeline)]);
  assert.equal(slots.filter(s => s.ok).length, 1);
  assert.equal(slots.find(s => !s.ok).resetAt, f.now + 900000);
  assert.equal(f.data.actions_42.length, 15);
});

test('手动批量回关和取关间隔 4 到 6 秒，挂机保留原节奏，每人仍逐个核验', async () => {
  assert.deepEqual([0, 0.5, 1].map(R.batchDelay), [4000, 5000, 6000]);
  for (const operation of ['follow', 'unfollow', 'idle']) {
    const f = fixture();
    f.random = 0.5;
    const ids = Array.from({ length: 15 }, (_, i) => String(i + 10));
    for (const id of ids) f.add(id, operation === 'follow');
    if (operation === 'idle') {
      await f.start(idle);
      await f.complete();
    } else {
      await f.start({ ...batch, operation, group: operation === 'follow' ? 'fan' : 'noback', ids });
    }
    while (f.timers.size) await f.next();
    assert.equal(f.writes.length, 15);
    assert.deepEqual(f.checks.map(m => m.id), f.writes.map(m => m.id));
    assert.equal(f.writes.at(-1).at - f.writes[0].at, operation === 'idle' ? 91000 : 70000);
  }
});

test('挂机等待翻页重试时不写关注，失败总结保留真实原因和进度', async () => {
  const f = fixture();
  await f.start(idle);
  Object.assign(f.data[scan], { op: 'Followers', got: 1200, total: 3027, runId: 'saved', phase: 'waiting', retryAt: f.now + 60000 });
  await f.alarm();
  assert.equal(f.job.phase, 'scanning');
  await f.complete('foreground');
  assert.equal(f.job.phase, 'error');
  const { phase, got, total, op } = f.job.scanFailure;
  assert.deepEqual([phase, got, total, op], ['foreground', 1200, 3027, 'Followers']);
  assert.equal(f.writes.length, 0);
});

test('挂机人数不符只跳过当轮，连续不符仍按时全扫，核对成功后恢复操作', async () => {
  const f = fixture();
  const before = structuredClone(f.data.state_42);
  await f.start(idle);
  for (const [i, got] of [3034, 3032, 3034].entries()) {
    f.random = [0, 0.5, 1 - Number.EPSILON][i];
    Object.assign(f.data[scan], { op: 'Followers', got, total: 3033 });
    await f.complete('incomplete');
    assert.equal(f.job.phase, 'waiting');
    assert.equal(f.job.reason, 'idle');
    assert.equal(f.job.last.mismatch, i + 1);
    assert.equal(f.job.sum.missed, i + 1);
    assert.equal(f.job.sum.rounds + f.job.sum.full + f.writes.length, 0);
    assert.equal(f.data[scan], undefined);
    assert.deepEqual(f.data.state_42, before);
    assert.equal(f.power.at(-1), 'system');
    assert.equal(f.job.waitUntil - f.now, [30, 37.5, 45][i] * 60000);
    await f.alarm(f.job.waitUntil - 1);
    assert.equal(f.scans.length, i + 1);
    await f.alarm();
    assert.equal(f.scans.length, i + 2);
    assert.equal(f.scans.at(-1).quick, false);
  }
  await f.complete();
  while (f.timers.size) await f.next();
  assert.ok(f.writes.length > 0);
  assert.equal(f.job.sum.full, 1);
  assert.equal(f.job.last.mismatch, undefined);
  assert.equal(f.job.sum.missed, 3);
});

const fan = id => ({ id: String(id), handle: 'u' + id, blue: true, followsMe: true, iFollow: false });
const out = id => ({ ...fan(id), followsMe: false, iFollow: true });
async function partial(f, fans, others, options = {}) {
  Object.assign(f.data[scan], {
    partial: true, mismatch: true, followingOK: true, headIds: fans.map(u => u.id), pool: { fans, out: others }, ...options,
  });
  await f.complete();
  while (f.timers.size) await f.next();
}

test('挂机粉丝数不符仅执行本轮逐人核验的操作，保留历史快照及未核实关系', async () => {
  const f = fixture();
  const s = f.data.state_42;
  s.lost['9'] = { at: f.now - 100, confirmed: false };
  s.events.push({ id: '8', at: f.now - 50, type: 'unfollow' });
  const before = structuredClone(s);
  await f.start(idle);
  assert.equal(f.scans[0].incremental, false);
  await partial(f, [fan(6), { ...fan(7), requested: true }, fan(8), { ...fan(10), blue: false },
    { ...fan(11), notice: 'fake_account' }, fan(42)], [out(3), fan(12), { ...out(13), followsMe: undefined }]);
  assert.deepEqual(f.checks.map(m => [m.id, m.expected.iFollow, m.expected.followsMe, m.idle]),
    [['6', false, true, true], ['3', true, false, true]]);
  assert.deepEqual(f.writes.map(m => [m.id, m.action]), [['6', 'follow'], ['3', 'unfollow']]);
  assert.equal(f.job.last.limited, true);
  assert.equal(f.job.last.partial, true);
  assert.equal(f.job.sum.limited, 1);
  assert.equal(f.job.sum.full, 1);
  assert.equal(f.job.sum.rounds, 1);
  assert.deepEqual(f.job.sum.follow, ['@u6']);
  assert.deepEqual(f.job.sum.unfollow, ['@u3']);
  assert.equal(f.job.reason, 'idle');
  assert.equal(f.job.candidates, undefined);
  assert.equal(f.data[scan].pool, undefined);
  const after = f.data.state_42;
  for (const k of ['followerIds', 'followersAt', 'followersDone', 'counts', 'lost', 'history', 'retention']) {
    assert.deepEqual(after[k], before[k], k);
  }
  assert.deepEqual(after.known, { ...before.known, 6: true });
  assert.equal(after.users['6'].iFollow, true);
  assert.equal(after.users['6'].followsMe, true);
  assert.equal(after.users['7'], undefined);
  assert.deepEqual(after.events.map(e => e.type), ['unfollow', 'follow', 'unfollow']);
});

test('挂机正在关注人数未核准仍能回关，不能生成取关；首次部分扫描也可保存核实的关注申请', async () => {
  const f = fixture();
  delete f.data.state_42;
  await f.start(idle);
  await partial(f, [{ ...fan(8), locked: true }], [out(3)], { followingOK: false });
  assert.deepEqual(f.writes.map(m => m.id), ['8']);
  assert.equal(f.job.followingOK, false);
  assert.equal(f.job.last.followingOK, false);
  assert.equal(f.data.state_42.users['8'].requested, true);
  assert.equal(f.data.state_42.users['8'].iFollow, false);
  assert.deepEqual(f.data.state_42.followingIds, []);
  assert.equal(f.data.state_42.based, false);
  assert.deepEqual(f.data.state_42.followerIds, []);
});

test('挂机部分候选继续保护常来往、受保护、天数不够、起点未知和实时已变化的人', async () => {
  const f = fixture();
  for (const id of ['4', '5', '6', '7', '8', '9']) f.add(id, false);
  const s = f.data.state_42;
  for (const id of ['3', '4', '5', '6', '7', '8', '9', '10']) s.met[id] = f.now - 7 * 864e5;
  // 9 号虽然早已认识，但无法确定本次关注时间；10 号是这轮新发现的关注。
  for (const id of ['3', '4', '5', '7', '8']) s.events.push({ type: 'follow', id, at: s.met[id] });
  s.keep['4'] = true;
  f.active = ['5'];
  s.events.push({ type: 'follow', id: '6', at: f.now - 864e5 });
  f.check = msg => {
    if (msg.id === '7') f.data.state_42.keep['7'] = true;
    if (msg.id === '8') f.active.push('8');
    if (msg.id === '3') return { ok: false, skipped: true };
    return { ok: true };
  };
  await f.start({ ...idle, days: 3 });
  await partial(f, [], ['3', '4', '5', '6', '7', '8', '9', '10'].map(out));
  assert.deepEqual(f.checks.map(m => m.id), ['8', '7', '3']);
  assert.ok(f.checks[2].at - f.checks[0].at >= 10000);
  assert.equal(f.writes.length, 0);
  assert.equal(f.data.actions_42, undefined);
  assert.equal(f.job.reason, 'idle');
  assert.deepEqual(f.job.skipped, ['8', '7', '3']);
});

test('挂机人数不符后保留本轮候选余量，增量优先新粉，到三小时重新全扫；回落按实际模式计数', async () => {
  const f = fixture();
  f.random = 0;
  await f.start(idle);
  const first = Array.from({ length: 18 }, (_, i) => fan(100 + i));
  await partial(f, first, []);
  const at = f.job.fullAt;
  assert.equal(f.writes.length, 15);
  assert.equal(f.job.last.blueLeft, 3);
  assert.deepEqual(f.job.headIds, first.map(u => u.id));
  await f.alarm();
  assert.equal(f.scans.at(-1).incremental, true);
  await partial(f, [fan(200)], [], { mismatch: false, headIds: ['200', '117', '115', '116'], observedCount: 2 });
  assert.deepEqual(f.writes.slice(15).map(m => m.id), ['200', '115', '116']);
  assert.equal(f.job.sum.quick, 1);
  assert.equal(f.job.sum.full, 1);
  assert.equal(f.job.sum.limited, 1);
  assert.equal(f.job.fullAt, at);
  assert.equal(f.job.last.limited, false);
  assert.equal(f.job.last.partial, true);
  await f.alarm(at + 3 * 3600e3);
  assert.equal(f.scans.at(-1).incremental, false);
  await partial(f, [fan(201)], []);
  assert.equal(f.job.sum.full, 2);
  assert.ok(f.job.fullAt > at);
  await f.alarm();
  assert.equal(f.scans.at(-1).incremental, true);
  await partial(f, [fan(202)], [], { incremental: false });
  assert.equal(f.job.sum.full, 3);
  assert.equal(f.job.sum.quick, 1);
  assert.equal(f.job.incremental, false);
});

test('挂机已核准的完整名册也能将未处理蓝 V 留到增量轮，浏览器重启确认后仍须全扫', async () => {
  const f = fixture();
  for (let i = 100; i < 115; i++) f.add(String(i), true);
  await f.start(idle);
  f.data[scan].headIds = ['1', '2'];
  await f.complete();
  while (f.timers.size) await f.next();
  assert.equal(f.job.last.blueLeft, 2);
  await f.alarm();
  assert.equal(f.scans.at(-1).incremental, true);
  await partial(f, [fan(200)], [], { mismatch: false });
  assert.deepEqual(f.writes.slice(15).map(m => m.id), ['200', '113', '114']);
  await f.reboot();
  assert.equal(f.job.phase, 'paused');
  assert.ok((await f.command('resume')).ok);
  await tick();
  assert.equal(f.scans.at(-1).incremental, false);
  assert.equal(f.writes.length, 18);
});

test('挂机核验限流等到指定时间后从该人重新核验，不占额度、不重复扫描、不重放写入', async () => {
  const f = fixture();
  const until = f.now + 60000;
  f.check = () => ({ ok: false, waitUntil: until });
  await f.start(idle);
  await partial(f, [fan(7)], []);
  assert.equal(f.job.reason, 'rate');
  assert.equal(f.job.sum.rateCount, 1);
  assert.equal(f.job.checkingId, undefined);
  assert.equal(f.job.events.at(-1).until, until);
  assert.equal(f.job.waitUntil, until);
  assert.deepEqual(f.job.remaining, ['7']);
  assert.equal(f.job.candidates['7'].handle, 'u7');
  assert.equal(f.data[scan].pool, undefined);
  assert.equal(f.writes.length, 0);
  assert.equal(f.data.actions_42, undefined);
  assert.equal(f.tabs.size, 0);
  await f.alarm(until - 1);
  assert.equal(f.checks.length, 1);
  f.check = null;
  await f.alarm();
  assert.equal(f.scans.length, 1);
  assert.deepEqual(f.checks.map(m => m.id), ['7', '7']);
  assert.deepEqual(f.writes.map(m => m.id), ['7']);
  assert.equal(f.data.actions_42.length, 1);
  assert.equal(f.job.sum.rounds, 1);
  assert.equal(f.job.reason, 'idle');
  assert.deepEqual(f.job.events.filter(e => e.reason === 'rate').map(e => e.type), ['wait', 'continue']);
  assert.equal(f.job.sum.rateCount, 1);
});

test('挂机合并本轮扫描与操作记录，跨轮不重复核算、失败不漏记，停止后关闭总结清除记录', async () => {
  const f = fixture();
  await f.start(idle);
  const first = f.now;
  const audit = { following: 1, followingTotal: 1, followers: 3043, followersTotal: 3042, followingOK: true,
    followersOK: false, rateCount: 2, mismatch: true, partial: true, incremental: false, startedAt: first, endedAt: first };
  const child = { roundNo: 1, runId: 'r1', audit, events: [{ type: 'head', at: first, round: 1 }] };
  f.check = m => {
    assert.equal(f.job.checkingId, m.id);
    assert.equal(f.job.pending == null, true);
    return m.id === '7' ? { ok: false, skipped: true } : { ok: true };
  };
  f.write = m => {
    assert.equal(f.job.checkingId, undefined);
    return m.id === '3' ? { ok: false, halt: false } : { ok: true };
  };
  await partial(f, [fan(7), fan(8)], [out(3)], child);
  const { events, sum } = f.job;
  assert.deepEqual(f.job.audit, audit);
  assert.deepEqual(events.map(e => e.type), ['start','scan','head','result','plan','action','action','action','round','wait']);
  assert.ok(events.every((e, i) => e.round === 1 && (!i || e.at >= events[i-1].at)));
  assert.deepEqual(events.filter(e => e.type === 'action').map(e => [e.handle, e.action, e.result]),
    [['u7', 'follow', 'skipped'], ['u8', 'follow', 'ok'], ['u3', 'unfollow', 'failed']]);
  assert.deepEqual(events.at(-2), { type: 'round', at: f.now, round: 1, follow: 1, unfollow: 0, skipped: 1, failed: 1 });
  assert.equal(f.data[scan].events, undefined);
  assert.deepEqual([sum.rateCount, sum.skipped, sum.failed], [2, 1, 1]);
  await f.alarm();
  assert.equal(f.job.roundNo, 2);
  assert.equal(f.job.audit, undefined);
  await partial(f, [], [], { runId: 'r2', roundNo: 2, audit: { incremental: true, rateCount: 1 }, events: [] });
  assert.deepEqual(f.job.events.filter(e => e.type === 'result').map(e => e.round), [1, 2]);
  assert.equal(f.job.sum.rateCount, 3);
  assert.equal(f.job.sum.skipped, 1);
  await f.command('cancel');
  assert.equal(f.job.events.at(-1).type, 'end');
  assert.equal(f.job.events.at(-1).reason, 'cancelled');
  await f.command('dismiss');
  assert.equal(f.job, undefined);
});

test('重启或手动停止时保留当前扫描的限流记录，不能串入其他轮次，也不重复计数', async () => {
  for (const mode of ['restart', 'cancel', 'old']) {
    const f = fixture();
    await f.start(idle);
    Object.assign(f.data[scan], { phase: 'waiting', runId: 'a', roundNo: mode === 'old' ? 9 : 1,
      audit: { rateCount: 1, followers: 2500, followersTotal: 3042 },
      events: [{ at: f.now, type: 'wait', reason: 'scanRate', round: 1 }] });
    if (mode === 'restart') {
      await f.reboot();
      assert.equal(f.job.events.at(-1).type, 'pause');
      assert.equal(f.job.audit.followers, 2500);
    }
    await f.command('cancel');
    assert.equal(f.job.sum.rateCount, mode === 'old' ? 0 : 1);
    assert.equal(f.job.events.filter(e => e.type === 'wait').length, mode === 'old' ? 0 : 1);
    assert.equal(f.job.events.at(-1).type, 'end');
    assert.equal(f.writes.length, 0);
  }
});

test('长时挂机仅保留最近的过程记录，汇总不受影响，下一次启动重新计数', async () => {
  const f = fixture();
  await f.start(idle);
  f.job.events = Array.from({ length: 1024 }, (_, i) => ({ at: f.now - 1024 + i, round: 1, type: 'quality' }));
  f.job.sum.skipped = 12;
  f.job.sum.rateCount = 5;
  await partial(f, [], []);
  await f.command('cancel');
  assert.equal(f.job.events.length, 1024);
  assert.equal(f.job.events.at(-1).type, 'end');
  assert.equal(f.job.sum.skipped, 12);
  assert.equal(f.job.sum.rateCount, 5);
  await f.start(idle);
  assert.deepEqual(f.job.events.map(e => e.type), ['start', 'scan']);
  assert.deepEqual([f.job.sum.skipped, f.job.sum.rateCount, f.job.roundNo], [0, 0, 1]);
});

test('挂机局部扫描缺少候选、核验遇到权限或通信错误时不沿用旧名册执行', async () => {
  for (const cause of ['missing', 'halt', 'lost']) {
    const f = fixture();
    const before = structuredClone(f.data.state_42);
    await f.start(idle);
    f.check = () => cause === 'halt' ? { ok: false, halt: true } : { ok: false, lost: true };
    if (cause === 'missing') { f.data[scan].partial = true; await f.complete(); }
    else await partial(f, [fan(9)], []);
    assert.equal(f.job.phase, 'error');
    assert.equal(f.writes.length, 0);
    assert.deepEqual(f.data.state_42, before);
  }
});

test('部分扫描中核验后主动取关不改旧粉丝基准，下一轮不能因旧资料或对方再次出现而自动回关', async () => {
  const f = fixture();
  const s = f.data.state_42;
  s.known['3'] = true;
  s.users['3'].followsMe = true;
  s.followerIds.push('3');
  const before = structuredClone(s);
  await f.start(idle);
  await partial(f, [], [out(3)], { headIds: ['3', '2', '1'] });
  assert.deepEqual(f.data.state_42.known, before.known);
  assert.equal(f.data.state_42.users['3'].followsMe, true);
  assert.deepEqual(f.data.state_42.events.map(e => e.type), ['unfollow']);
  await f.alarm();
  assert.equal(f.scans.at(-1).incremental, true);
  await partial(f, [fan(3)], [], { mismatch: false });
  assert.deepEqual(f.checks.map(m => m.id), ['3']);
  assert.deepEqual(f.writes.map(m => m.action), ['unfollow']);
  assert.equal(f.job.reason, 'idle');
});

test('局部挂机在操作动态被挤出后仍跳过主动取关与刚重新关注的人', async () => {
  const f = fixture();
  const old = f.data.state_42;
  old.met['3'] = f.now - 60 * 864e5;
  let state = R.afterAction(old, '1', 'unfollow', f.now - 3 * 864e5);
  state = R.afterAction(state, '3', 'unfollow', f.now - 2 * 864e5);
  state = R.afterAction(state, '3', 'follow', f.now - 864e5);
  state.events = Array.from({ length: 5000 }, (_, n) => ({ type: 'in', id: String(n + 100), at: f.now - 5000 + n }));
  f.data.state_42 = state;
  await f.start({ ...idle, days: 7 });
  await partial(f, [fan(1), fan(2)], [out(3)]);
  assert.deepEqual(f.checks.map(m => m.id), ['2']);
  assert.deepEqual(f.writes.map(m => [m.id, m.action]), [['2', 'follow']]);
  assert.equal(f.data.state_42.events.length, 5000);
  assert.deepEqual(f.data.state_42.followHistory['1'], state.followHistory['1']);
  assert.deepEqual(f.data.state_42.followHistory['3'], state.followHistory['3']);
});
