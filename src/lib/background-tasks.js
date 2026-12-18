// 侧栏只负责确认和展示。任务、配额和待核对的写入意图持久化，执行许可只保留到本次浏览器会话结束。
import * as R from './relations.js';
import { idlePlan } from './stats.js';
import { repliesSince } from './db.js';
import { loadCheckpoint } from './scan-checkpoint.js';
import { ask, taskIdentity } from './x-port.js';
import { pickLang } from './i18n.js';

const key = id => 'taskJob_' + id;
const validId = id => typeof id === 'string' && /^\d{1,25}$/.test(id);
const live = job => ['running', 'waiting', 'scanning'].includes(job?.phase);
const scanning = job => ['checking', 'running', 'waiting'].includes(job?.phase);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const reject = reason => ({ ok: false, reason });
const fail = reason => { throw new Error(reason); };
const groupFor = job => job.kind === 'batch' ? job.group : job.action === 'follow' ? 'fan' : 'noback';

async function closePage(job, restored = false) {
  if (!job.url) return;
  const tabs = restored || !job.tabId ? await chrome.tabs.query({ url: 'https://x.com/*' })
    : [await chrome.tabs.get(job.tabId).catch(() => null)];
  const ours = tabs.filter(t => t && (t.pendingUrl || t.url) === job.url);
  if (ours.length === 1) await chrome.tabs.remove(ours[0].id).catch(() => {});
  job.tabId = job.url = null;
}

async function notify(job) {
  if (!await chrome.permissions.contains({ permissions: ['notifications'] })) return;
  const en = pickLang((await chrome.storage.local.get('lang')).lang, chrome.i18n.getUILanguage()) === 'en';
  const done = job.phase === 'complete';
  await chrome.notifications.create(key(job.viewerId), {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title: en ? 'Wanglaibu' : '往来簿',
    message: done ? (en ? 'Batch finished. Open the side panel for results.' : '批量操作已结束，打开侧栏查看结果。')
      : (en ? 'Background task stopped. Review it in the side panel.' : '后台任务已停下，请打开侧栏核对。'),
  });
}

async function plan(job, state) {
  const replies = await repliesSince(job.viewerId, Date.now() - 30 * 864e5);
  return idlePlan(state, { cap: R.WINDOW_LIMIT, now: Date.now(), days: job.days,
    skip: new Set(job.failed), activeIds: new Set(replies.map(r => r.uid)) });
}

async function eligible(job, state, uid) {
  if (!state?.users[uid] || uid === job.viewerId) return false;
  if (job.kind === 'idle') return (await plan(job, state))[job.action].includes(uid);
  if (!R.lists(state)[job.group].some(u => u.id === uid) || R.actionFor(state, job.group, uid) !== job.action) return false;
  return job.action !== 'unfollow' || job.activePicked?.includes(uid) ||
    !(await repliesSince(job.viewerId, Date.now() - 30 * 864e5)).some(r => r.uid === uid);
}

export function installBackgroundTasks({ startScan, stopScan }) {
  const { local: store, session } = chrome.storage;
  const stops = new Map(), timers = new Map();
  const read = async k => (await store.get(k))[k];
  const serial = (id, fn) => navigator.locks.request(key(id), fn);
  const save = (job, extra) => store.set({ [key(job.viewerId)]: job, ...extra });
  const arm = (job, when = Date.now() + 60000) => chrome.alarms.create(key(job.viewerId), { when, periodInMinutes: 1 });

  // 网页和扩展页的 Web Locks 不同源，统一在后台按账号占用名额。
  function reserve(id, job, extra, timeline = false) {
    const log = 'actions_' + id;
    return navigator.locks.request(log, async () => {
      const data = await store.get([log, 'consent', 'followBtn', 'wlbViewerId']);
      if (!data.consent || (timeline ? !data.followBtn : data.wlbViewerId !== id)) return reject('account');
      const now = Date.now();
      const q = R.quota(data[log] || [], now);
      if (!q.left) return { ok: false, resetAt: q.resetAt };
      const patch = { [log]: [...q.recent, now], ...extra };
      if (job) {
        await authorized(job);
        job.pending = job.remaining.shift();
        await save(job, patch);
      } else await store.set(patch);
      return { ok: true };
    });
  }

  async function authorized(job) {
    const id = job.viewerId, k = key(id);
    const data = await store.get(['consent', 'wlbViewerId', k]);
    if (!data.consent || data[k]?.taskId !== job.taskId) fail('consent');
    if (data.wlbViewerId !== id) fail('account');
    if ((await session.get(k))[k] !== job.taskId) fail('restart');
    if (stops.has(job.taskId)) fail(stops.get(job.taskId));
    if (stops.has(id)) fail(stops.get(id));
  }

  async function finish(job, reason = '') {
    const id = job.viewerId, k = key(id);
    if (job.phase === 'scanning' || job.phase === 'paused') await stopScan(id, job.taskId);
    clearTimeout(timers.get(job.taskId));
    timers.delete(job.taskId);
    await chrome.alarms.clear(k);
    await session.remove(k);
    await closePage(job, reason === 'restart');
    if (job.kind === 'idle') chrome.power?.releaseKeepAwake();
    if (job.pending) {
      job.failed.push(job.pending);
      job.got++;
      if (job.sum) job.sum.failed++;
      job.pending = null;
      if (reason !== 'cancelled') reason = 'uncertain';
    }
    const paused = ['restart', 'uncertain', 'account'].includes(reason) && (job.kind === 'idle' || job.remaining.length);
    job.phase = paused ? 'paused' : !reason || reason === 'cancelled' ? 'complete' : 'error';
    job.reason = reason;
    job.waitUntil = 0;
    if (job.sum) job.sum.end = Date.now();
    if ((await read(k))?.taskId !== job.taskId) return; // 清空数据后绝不重建任务
    await save(job);
    if (reason !== 'cancelled' && await read('consent')) await notify(job).catch(() => {});
  }

  async function wait(job, reason, when) {
    await authorized(job);
    await closePage(job);
    Object.assign(job, { phase: 'waiting', reason, waitUntil: when });
    await save(job);
    await arm(job, when);
  }

  // 挂机和重启后重新确认的批次均先完整核对。不得在持有扫描锁时启动子扫描。
  async function scan(job) {
    const id = job.viewerId, k = 'scan_' + id;
    const data = await store.get([k, 'scanCool', 'cool_' + id]);
    const now = Date.now();
    const until = Math.max(data['cool_' + id] || 0, now + R.scanWait(data[k], R.cleanCool(data.scanCool, R.SCAN_COOL_DEFAULT), false, now));
    if (until > now) return wait(job, 'cooldown', until);
    Object.assign(job, { phase: 'scanning', reason: '', waitUntil: 0 });
    await save(job);
    await authorized(job);
    if (!await startScan({ viewerId: id, handle: job.handle, quick: false, taskId: job.taskId })) fail('scan');
  }

  async function page(job) {
    if (!job.tabId) {
      await authorized(job);
      job.url = 'https://x.com/home#wlb-task-' + crypto.randomUUID();
      await save(job);
      job.tabId = (await chrome.tabs.create({ active: false, url: job.url })).id;
      await authorized(job);
      await save(job);
    }
    for (let n = 0; n < 24; n++) {
      await authorized(job);
      const t = await chrome.tabs.get(job.tabId);
      if ((t.pendingUrl || t.url) !== job.url) fail('failed');
      const hi = taskIdentity(await ask(t.id, { type: 'hello' }, 1500), job, 'actions', n + 1);
      if (hi?.ok && (hi.diagnostic?.conflict || (hi.viewerId && hi.viewerId !== job.viewerId))) fail('account');
      if (hi?.ok && hi.viewerId && hi.handle) {
        if (hi.handle.toLowerCase() !== job.handle.toLowerCase()) fail('account');
        return;
      }
      await sleep(500);
    }
    fail('failed');
  }

  async function nextRound(job) {
    const id = job.viewerId;
    const state = await read('state_' + id);
    const { blueLeft, outLeft } = await plan(job, state);
    job.last = { ...job.round, blueLeft, outLeft };
    job.sum.fans1 = state.counts?.followers ?? null;
    const next = Math.max(Date.now() + (30 + Math.random() * 30) * 60000, await read('cool_' + id) || 0);
    await wait(job, 'idle', next);
  }

  async function step(job) {
    const id = job.viewerId, account = 'state_' + id, log = 'actions_' + id, cool = 'cool_' + id;
    await authorized(job);
    if (job.phase === 'scanning' && job.kind === 'idle') {
      const state = await read(account);
      const { follow, unfollow } = await plan(job, state);
      job.sum.rounds++;
      job.sum.full++;
      job.sum.fans1 = state.counts?.followers ?? null;
      job.round = { follow: 0, unfollow: 0 };
      job.remaining = [...follow, ...unfollow];
      job.followIds = follow;
      job.total = job.remaining.length;
      job.got = job.ok = 0;
      job.skipped = [];
    }
    Object.assign(job, { phase: 'running', reason: '', waitUntil: 0 });
    while (job.remaining.length) {
      const uid = job.remaining[0];
      if (job.kind === 'idle') job.action = job.followIds.includes(uid) ? 'follow' : 'unfollow';
      const q = R.quota(await read(log) || [], Date.now());
      if (!q.left) return wait(job, 'quota', q.resetAt);
      if (!await eligible(job, await read(account), uid)) {
        job.skipped.push(job.remaining.shift());
        job.got++;
        continue;
      }
      await page(job);
      const expected = { iFollow: job.action === 'unfollow', followsMe: ['fan', 'mutual'].includes(groupFor(job)) };
      const check = await ask(job.tabId, { type: 'checkRelation', viewerId: id, handle: job.handle, id: uid, expected }, 15000);
      await authorized(job);
      if (!check?.ok && !check?.skipped) fail('failed');
      if (check.skipped || !await eligible(job, await read(account), uid)) {
        job.skipped.push(job.remaining.shift());
        job.got++;
        continue;
      }
      const minutes = R.cleanCool(await read('cool'));
      const cooling = () => minutes ? { [cool]: Date.now() + minutes * 60000 } : {};
      // 先出队并记账。端口断开、进程退出或落盘失败后，这个人永远不会自动重试。
      await authorized(job);
      // 实时核验期间，时间线上的关注按钮也可能用掉最后一个名额。
      const reserved = await reserve(id, job, cooling());
      if (reserved.resetAt) return wait(job, 'quota', reserved.resetAt);
      if (!reserved.ok) fail('account');
      await authorized(job);
      const result = await ask(job.tabId, { type: 'relation', action: job.action, viewerId: id, handle: job.handle, id: uid, expected }, 20000);
      if (!result || result.lost || (!result.ok && !result.skipped && result.halt == null)) fail('uncertain');
      const data = await store.get([account, 'consent', key(id)]);
      if (!data.consent || data[key(id)]?.taskId !== job.taskId) fail('consent');
      const patch = cooling();
      if (result.ok) {
        patch[account] = R.afterAction(data[account], uid, job.action, Date.now());
        job.ok++;
        if (job.sum) {
          job.round[job.action]++;
          job.sum[job.action].push('@' + (data[account].users[uid]?.handle || uid));
        }
      } else if (result.skipped) job.skipped.push(uid);
      else {
        job.failed.push(uid);
        if (job.sum) job.sum.failed++;
      }
      job.pending = null;
      job.got++;
      await save(job, patch);
      if (result.halt) fail('failed');
      await authorized(job);
      if (job.remaining.length) {
        await arm(job);
        timers.set(job.taskId, setTimeout(() => {
          timers.delete(job.taskId);
          wake(id, job.taskId);
        }, job.kind === 'batch' ? R.batchDelay(Math.random()) : 5000 + Math.random() * 3000));
        return;
      }
    }
    await authorized(job);
    return job.kind === 'idle' ? nextRound(job) : finish(job);
  }

  async function advance(id, token, childTaskId) {
    const job = await read(key(id));
    if (!live(job) || (token && token !== job.taskId) || (childTaskId && (job.phase !== 'scanning' || job.taskId !== childTaskId))) return;
    try {
      await authorized(job);
      if (job.pending) fail('uncertain');
      if (job.phase === 'waiting') {
        if (job.waitUntil > Date.now()) return;
        if (job.reason !== 'quota') return await scan(job);
      } else if (job.phase === 'scanning') {
        const child = await read('scanJob_' + id);
        if (child?.taskId !== job.taskId) fail('scan');
        if (scanning(child)) {
          // 等待限流的扫描由闹钟唤醒；运行中的扫描应始终持有锁。进程异常中止后不能永远卡在这一轮。
          if (child.phase !== 'waiting') await navigator.locks.request('scan_' + id, { ifAvailable: true }, async lock => {
            if (lock && (await read('scanJob_' + id))?.phase === child.phase) fail('restart');
          });
          return;
        }
        if (child.phase !== 'complete') fail('scan');
      } else {
        if (timers.has(job.taskId)) return;
        if (!token) fail('restart'); // 服务进程意外中止，不能由看门狗重放写操作
        if (job.verify) {
          job.verify = false;
          return await scan(job);
        }
      }
      // 子扫描写入 complete 后还要清理断点。等它释放同一把锁再读取名单。
      await navigator.locks.request('scan_' + id, () => step(job));
    } catch (err) {
      const reason = ['account', 'consent', 'uncertain', 'restart', 'scan', 'cancelled'].includes(err.message) ? err.message : 'failed';
      await finish(job, reason);
    }
  }
  const wake = (id, token, child) => serial(id, () => advance(id, token, child)).catch(console.error);

  async function start(msg, old) {
    const { viewerId: id, handle, operation, kind, ids, days, group } = msg;
    const data = await store.get(['consent', 'wlbViewerId', 'caps', 'state_' + id, 'cool_' + id, 'scanJob_' + id]);
    if (!data.consent) return reject('consent');
    if (data.wlbViewerId !== id) return reject('account');
    if (typeof handle !== 'string' || !/^[a-zA-Z0-9_]{1,15}$/.test(handle)) return reject('invalid');
    if (scanning(data['scanJob_' + id]) || await loadCheckpoint(id)) return reject('busy');
    let job;
    if (msg.action === 'resume') {
      if (old?.phase !== 'paused' || old.taskId !== msg.taskId || old.handle.toLowerCase() !== handle.toLowerCase()) return reject('invalid');
      job = { ...old, verify: true };
      if (job.sum) delete job.sum.end;
    } else {
      if (live(old) || old?.phase === 'paused') return reject('busy');
      job = { viewerId: id, handle, startedAt: Date.now(), taskId: crypto.randomUUID(), kind, got: 0, total: 0, ok: 0, failed: [], skipped: [], remaining: [] };
      if (kind === 'batch') {
        if ((data['cool_' + id] || 0) > Date.now()) return reject('cooldown');
        if (!['fan', 'lost', 'noback', 'mutual'].includes(group) || operation !== (group === 'fan' ? 'follow' : 'unfollow')) return reject('invalid');
        if (!Array.isArray(ids) || !ids.length || !ids.every(validId) || new Set(ids).size !== ids.length) return reject('invalid');
        if (ids.length > R.cleanCap(data.caps?.[operation])) return reject('limit');
        const activePicked = Array.isArray(msg.activePicked) ? ids.filter(uid => msg.activePicked.includes(uid)) : [];
        Object.assign(job, { action: operation, group, total: ids.length, remaining: ids, activePicked });
      } else if (kind === 'idle' && [0, 3, 5, 7].includes(days)) {
        job.days = days;
        job.verify = true;
        job.sum = { handle, at: Date.now(), rounds: 0, quick: 0, full: 0, follow: [], unfollow: [], failed: 0,
          fans0: data['state_' + id]?.counts?.followers ?? null, fans1: null };
      } else return reject('invalid');
    }
    Object.assign(job, { phase: 'running', reason: '', waitUntil: 0 });
    await session.set({ [key(id)]: job.taskId });
    await arm(job);
    await save(job);
    if (job.kind === 'idle') chrome.power?.requestKeepAwake('system');
    wake(id, job.taskId);
    return { ok: true };
  }

  async function command(msg) {
    const id = msg.viewerId, k = key(id);
    if (msg.action === 'cancel') stops.set(msg.taskId, 'cancelled');
    try {
      return await serial(id, async () => {
        const old = await read(k);
        if (['start', 'resume'].includes(msg.action)) {
          return navigator.locks.request('scan_' + id, { ifAvailable: true }, lock => lock ? start(msg, old) : reject('busy'));
        }
        if (!old || old.taskId !== msg.taskId) return reject('invalid');
        if (msg.action === 'cancel' && old.reason === 'cancelled') return { ok: true };
        if (msg.action === 'cancel' && (live(old) || old.phase === 'paused')) await finish(old, 'cancelled');
        else if (msg.action === 'dismiss' && ['complete', 'error'].includes(old.phase)) await store.remove(k);
        else return reject('invalid');
        return { ok: true };
      });
    } finally { if (msg.action === 'cancel') stops.delete(msg.taskId); }
  }

  // 切号后即使马上切回来，本轮授权也失效，不沿用原有确认。
  function interrupt(id, reason) {
    stops.set(id, reason);
    serial(id, async () => {
      const job = await read(key(id));
      if (live(job)) await finish(job, reason);
    }).catch(console.error).finally(() => stops.delete(id));
  }
  async function restore() {
    for (const k of await store.getKeys?.() ?? Object.keys(await store.get(null))) if (/^taskJob_\d+$/.test(k)) wake(k.slice(8));
  }
  chrome.runtime.onStartup.addListener(restore);
  chrome.runtime.onInstalled.addListener(restore);
  chrome.alarms.onAlarm.addListener(({ name }) => { if (/^taskJob_\d+$/.test(name)) wake(name.slice(8)); });
  store.onChanged.addListener(changes => {
    if (changes.consent && !changes.consent.newValue) {
      read('wlbViewerId').then(id => { if (validId(id)) interrupt(id, 'consent'); }).catch(console.error);
    }
    if (changes.wlbViewerId?.oldValue && changes.wlbViewerId.oldValue !== changes.wlbViewerId.newValue) interrupt(changes.wlbViewerId.oldValue, 'account');
    for (const [k, { oldValue, newValue }] of Object.entries(changes)) {
      if (/^scanJob_\d+$/.test(k) && newValue?.taskId && !scanning(newValue) && newValue.phase !== oldValue?.phase) wake(k.slice(8), null, newValue.taskId);
      if (!/^taskJob_\d+$/.test(k)) continue;
      if (!newValue && live(oldValue)) finish(oldValue, 'consent').catch(console.error);
    }
  });
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type === 'reserveAction' && validId(msg.viewerId) && sender.id === chrome.runtime.id) {
      const timeline = sender.origin === 'https://x.com' && sender.frameId === 0;
      if (!timeline && sender.url !== chrome.runtime.getURL('src/panel.html')) return;
      reserve(msg.viewerId, null, null, timeline).then(reply, () => reply(reject('failed')));
      return true;
    }
    if (msg?.type !== 'backgroundTask' || !validId(msg.viewerId) || sender.id !== chrome.runtime.id ||
        sender.url !== chrome.runtime.getURL('src/panel.html')) return;
    command(msg).then(reply, () => reply(reject('failed')));
    return true;
  });
}
