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

// 过程记录只随当前挂机任务保存。限制体积，避免长时间运行时每次进度更新都复制无限增长的历史。
function note(job, type, details) {
  if (job.kind !== 'idle') return;
  const events = job.events ||= [];
  events.push({ at: Date.now(), round: job.roundNo || 1, type, ...details });
  if (events.length > 1024) events.splice(0, events.length - 1024);
}

function noteAction(job, id, result, handle) {
  if (job.kind !== 'idle') return;
  if (result === 'skipped') job.sum.skipped = (job.sum.skipped || 0) + 1;
  note(job, 'action', { action: job.action, id, handle: handle || job.checkingHandle, result });
  delete job.checkingId;
  delete job.checkingHandle;
}

// 任务锁内接收子扫描记录。提前停止也保留已经发生的限流、重试和断点进度。
function collectScan(job, child) {
  if (job.kind !== 'idle' || !child?.audit || child.taskId !== job.taskId ||
      child.roundNo !== job.roundNo || (child.runId && child.runId === job.auditRunId)) return;
  job.audit = child.audit;
  job.auditRunId = child.runId;
  job.sum.rateCount = (job.sum.rateCount || 0) + (child.audit.rateCount || 0);
  job.events = (job.events || []).concat(child.events || []).slice(-1024);
  if (child.phase === 'complete') note(job, 'result', { audit: child.audit });
}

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
  const { lang, wlbTaskNotifications } = await chrome.storage.local.get(['lang', 'wlbTaskNotifications']);
  if (wlbTaskNotifications === false) return;
  const en = pickLang(lang, chrome.i18n.getUILanguage()) === 'en';
  const done = job.phase === 'complete';
  await chrome.notifications.create(key(job.viewerId), {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title: en ? 'Wanglaibu' : '往来簿',
    message: done ? (en ? 'Batch finished. Open the side panel for results.' : '批量操作已结束，打开侧栏查看结果。')
      : (en ? 'Background task stopped. Review it in the side panel.' : '后台任务已停下，请打开侧栏核对。'),
  });
}

async function plan(job, state, cap = R.WINDOW_LIMIT) {
  const replies = await repliesSince(job.viewerId, Date.now() - 30 * 864e5);
  return idlePlan(state, { cap, now: Date.now(), days: job.days,
    skip: new Set(job.failed), activeIds: new Set(replies.map(r => r.uid)) });
}

// 仅用于本轮筛选，不把局部证据当作完整名册。沿用保护、关注天数、近期互动等规则。
function candidates(job, state, fans, out) {
  const users = {}, known = {}, followerIds = [], followingIds = [];
  const followed = new Set(state.followingIds);
  for (const u of fans) {
    if (!validId(u?.id) || u.id === job.viewerId || users[u.id] || u.iFollow || u.requested || followed.has(u.id)) continue;
    users[u.id] = u;
    known[u.id] = true;
    followerIds.push(u.id);
  }
  if (job.followingOK) for (const u of out) {
    if (!validId(u?.id) || u.id === job.viewerId || users[u.id] || u.followsMe !== false) continue;
    // 新发现的关注对象不能按过去首次认识的时间计算本次关注天数。
    if (job.days && !followed.has(u.id)) continue;
    users[u.id] = u;
    followingIds.push(u.id);
  }
  // 旧名册先按原始名单迁移，不能把本轮筛过的少数候选当成上次完整的关注名单。
  return { ...state, followHistory: R.followHistory(state), users, known, followerIds, followingIds, followingDone: job.followingOK };
}

async function eligible(job, state, uid) {
  if (job.kind === 'idle' && job.partial) {
    const u = job.candidates?.[uid];
    if (u?.id !== uid) return false;
    state = candidates(job, state || R.emptyState(), job.action === 'follow' ? [u] : [], job.action === 'unfollow' ? [u] : []);
  }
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
    if (job.phase === 'scanning' || job.phase === 'paused') {
      const keep = reason === 'scan' && job.scanFailure?.runId;
      if (job.kind === 'idle' && job.phase === 'scanning') collectScan(job, await read('scanJob_' + id));
      const saved = await stopScan(id, job.taskId, keep);
      if (job.scanFailure) job.scanFailure.saved = !!saved;
    }
    clearTimeout(timers.get(job.taskId));
    timers.delete(job.taskId);
    await chrome.alarms.clear(k);
    await session.remove(k);
    await closePage(job, reason === 'restart');
    if (job.kind === 'idle') {
      chrome.power?.releaseKeepAwake();
      delete job.candidates;
      delete job.carry;
      delete job.headIds;
    }
    if (job.pending) {
      noteAction(job, job.pending, 'uncertain');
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
    delete job.checkingId;
    delete job.checkingHandle;
    note(job, paused ? 'pause' : 'end', { reason, phase: job.scanFailure?.phase });
    if (job.sum) job.sum.end = Date.now();
    if ((await read(k))?.taskId !== job.taskId) return; // 清空数据后绝不重建任务
    await save(job);
    if (reason !== 'cancelled' && await read('consent')) await notify(job).catch(() => {});
  }

  async function wait(job, reason, when) {
    await authorized(job);
    await closePage(job);
    Object.assign(job, { phase: 'waiting', reason, waitUntil: when });
    if (reason === 'rate' && job.sum) job.sum.rateCount = (job.sum.rateCount || 0) + 1;
    delete job.checkingId;
    delete job.checkingHandle;
    note(job, 'wait', { reason, until: when });
    await save(job);
    await arm(job, when);
  }

  // 首轮、重新确认、没有衔接点或上次全扫已过三小时，都从完整核对开始。
  async function scan(job) {
    const id = job.viewerId, k = 'scan_' + id;
    const data = await store.get([k, 'scanCool', 'cool_' + id]);
    const now = Date.now();
    const until = Math.max(data['cool_' + id] || 0, now + R.scanWait(data[k], R.cleanCool(data.scanCool, R.SCAN_COOL_DEFAULT), false, now));
    if (until > now) return wait(job, 'cooldown', until);
    const incremental = job.kind === 'idle' && !!job.headIds?.length && now >= job.fullAt && now - job.fullAt < 3 * 3600e3;
    if (job.kind === 'idle') {
      job.roundNo = job.sum.rounds + (job.sum.missed || 0) + 1;
      delete job.audit;
      note(job, 'scan', { incremental });
    }
    Object.assign(job, { phase: 'scanning', reason: '', waitUntil: 0, incremental });
    await save(job);
    await authorized(job);
    if (!await startScan({ viewerId: id, handle: job.handle, quick: false, incremental, taskId: job.taskId })) fail('scan');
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
    let blueLeft = job.carry.length, outLeft = job.outLeft;
    if (!job.partial) {
      const state = await read('state_' + job.viewerId);
      ({ blueLeft, outLeft } = await plan(job, state));
      job.sum.fans1 = state.counts?.followers ?? null;
    }
    job.last = { ...job.round, blueLeft, outLeft, partial: job.partial, limited: job.mismatch, followingOK: job.followingOK };
    note(job, 'round', { ...job.round, skipped: job.skipped.length, failed: job.got - job.ok - job.skipped.length });
    delete job.candidates;
    return scheduleRound(job);
  }

  async function scheduleRound(job) {
    const next = Date.now() + (30 + Math.random() * 15) * 60000;
    const coolUntil = await read('cool_' + job.viewerId) || 0;
    await wait(job, coolUntil > next ? 'cooldown' : 'idle', Math.max(next, coolUntil));
  }

  async function startRound(job, child) {
    let state = await read('state_' + job.viewerId) || R.emptyState();
    job.incremental = !!child.incremental;
    job.partial = !!child.partial;
    job.mismatch = !!child.mismatch;
    job.followingOK = child.followingOK === true || (!job.partial && child.followingOK == null);
    if ((job.incremental || job.mismatch || !job.followingOK) && !job.partial) fail('scan');
    job.headIds = (child.headIds || []).slice(0, 200).filter(validId);
    if (job.partial) {
      const { fans, out } = child.pool || {};
      if (!Array.isArray(fans) || !Array.isArray(out)) fail('scan');
      // 仅保留上轮因名额不足未处理的蓝 V。新页上已不符合条件者不沿用旧资料。
      const seen = new Set([...job.headIds.slice(0, child.observedCount), ...out.map(u => u.id)]);
      const carry = job.incremental ? (job.carry || []).filter(u => !seen.has(u.id)) : [];
      state = candidates(job, state, fans.concat(carry), out);
    } else job.sum.fans1 = state.counts?.followers ?? null;

    const { follow, unfollow } = await plan(job, state, Infinity);
    job.sum.rounds++;
    job.sum.limited = (job.sum.limited || 0) + Number(job.mismatch);
    if (job.incremental) job.sum.quick++;
    else { job.sum.full++; job.fullAt = Date.now(); }
    job.round = { follow: 0, unfollow: 0 };
    job.followIds = follow.slice(0, R.WINDOW_LIMIT);
    job.remaining = job.followIds.concat(unfollow.slice(0, R.WINDOW_LIMIT - job.followIds.length));
    job.carry = follow.slice(R.WINDOW_LIMIT).map(id => {
      const { handle, name, locked } = state.users[id];
      return { id, handle, name, locked, blue: true, followsMe: true };
    });
    job.outLeft = Math.max(0, unfollow.length - (job.remaining.length - job.followIds.length));
    if (job.partial) job.candidates = Object.fromEntries(job.remaining.map(id => [id, state.users[id]]));
    job.total = job.remaining.length;
    job.got = job.ok = 0;
    job.skipped = [];
    note(job, 'plan', { follow: job.followIds.length, unfollow: job.total - job.followIds.length });
  }

  async function later(job) {
    await arm(job);
    timers.set(job.taskId, setTimeout(() => {
      timers.delete(job.taskId);
      wake(job.viewerId, job.taskId);
    }, job.kind === 'batch' ? R.batchDelay(Math.random()) : 5000 + Math.random() * 3000));
  }

  async function step(job, child) {
    const id = job.viewerId, account = 'state_' + id, log = 'actions_' + id, cool = 'cool_' + id;
    await authorized(job);
    let consumed;
    if (job.phase === 'scanning' && job.kind === 'idle') {
      // 扫描锁释放后再取最终状态。任务队列与候选池清理一起落盘，避免重启后重复消费。
      const k = 'scanJob_' + id, current = await read(k);
      if (current?.taskId !== job.taskId || current.phase !== 'complete' || current.runId !== child.runId) fail('scan');
      collectScan(job, current);
      await startRound(job, current);
      if (current.pool || current.events) {
        await authorized(job);
        delete current.pool;
        delete current.events;
        consumed = { [k]: current };
      }
    }
    Object.assign(job, { phase: 'running', reason: '', waitUntil: 0 });
    if (consumed) await save(job, consumed);
    while (job.remaining.length) {
      const uid = job.remaining[0];
      if (job.kind === 'idle') job.action = job.followIds.includes(uid) ? 'follow' : 'unfollow';
      const q = R.quota(await read(log) || [], Date.now());
      if (!q.left) return wait(job, 'quota', q.resetAt);
      const state = await read(account);
      const handle = job.candidates?.[uid]?.handle || state?.users[uid]?.handle;
      if (!await eligible(job, state, uid)) {
        noteAction(job, uid, 'skipped', handle);
        job.skipped.push(job.remaining.shift());
        job.got++;
        continue;
      }
      if (job.kind === 'idle') {
        job.checkingId = uid;
        job.checkingHandle = handle;
        if (job.tabId) { // 新建专用页时由 page 一起保存
          await authorized(job);
          await save(job);
        }
      }
      await page(job);
      const expected = { iFollow: job.action === 'unfollow', followsMe: ['fan', 'mutual'].includes(groupFor(job)) };
      const check = await ask(job.tabId, { type: 'checkRelation', viewerId: id, handle: job.handle, id: uid, expected, idle: job.kind === 'idle' }, 15000);
      await authorized(job);
      if (job.kind === 'idle' && check?.ok === false && !check.halt && Number.isSafeInteger(check.waitUntil) &&
          check.waitUntil > Date.now()) return wait(job, 'rate', check.waitUntil);
      if (check?.halt || (check?.ok !== true && !check?.skipped)) fail('failed');
      if (check.skipped || !await eligible(job, await read(account), uid)) {
        noteAction(job, uid, 'skipped');
        job.skipped.push(job.remaining.shift());
        job.got++;
        if (job.kind === 'idle' && job.remaining.length) {
          await save(job);
          return later(job);
        }
        continue;
      }
      const minutes = R.cleanCool(await read('cool'));
      const cooling = () => minutes ? { [cool]: Date.now() + minutes * 60000 } : {};
      // 先出队并记账。端口断开、进程退出或落盘失败后，这个人永远不会自动重试。
      await authorized(job);
      // 实时核验期间，时间线上的关注按钮也可能用掉最后一个名额。
      delete job.checkingId;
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
        const now = Date.now();
        const state = data[account] || R.emptyState();
        if (job.partial) {
          const u = job.candidates[uid];
          state.met[uid] ??= now;
          if (job.action === 'follow') {
            state.known[uid] = true;
            state.users[uid] = { ...state.users[uid], ...u, followsMe: true, iFollow: false };
            const lost = state.lost[uid];
            if (lost && !lost.confirmed) state.events = state.events.filter(e => e.id !== uid || e.type !== 'out' || e.at !== lost.at);
            delete state.lost[uid];
          } else state.users[uid] ??= u;
        }
        patch[account] = R.afterAction(state, uid, job.action, now);
        job.ok++;
        if (job.sum) {
          job.round[job.action]++;
          job.sum[job.action].push('@' + (state.users[uid]?.handle || uid));
        }
      } else if (result.skipped) job.skipped.push(uid);
      else {
        job.failed.push(uid);
        if (job.sum) job.sum.failed++;
      }
      noteAction(job, uid, result.ok ? 'ok' : result.skipped ? 'skipped' : 'failed');
      job.pending = null;
      job.got++;
      await save(job, patch);
      if (result.halt) fail('failed');
      await authorized(job);
      if (job.remaining.length) return later(job);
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
      let child;
      if (job.phase === 'waiting') {
        if (job.waitUntil > Date.now()) return;
        note(job, 'continue', { reason: job.reason });
        if (!['quota', 'rate'].includes(job.reason)) return await scan(job);
      } else if (job.phase === 'scanning') {
        child = await read('scanJob_' + id);
        if (child?.taskId !== job.taskId) fail('scan');
        if (scanning(child)) {
          // 等待限流的扫描由闹钟唤醒；运行中的扫描应始终持有锁。进程异常中止后不能永远卡在这一轮。
          if (child.phase !== 'waiting') await navigator.locks.request('scan_' + id, { ifAvailable: true }, async lock => {
            if (lock && (await read('scanJob_' + id))?.phase === child.phase) fail('restart');
          });
          return;
        }
        if (child.phase !== 'complete') {
          const { phase, op, got, total, runId } = child;
          if (job.kind === 'idle' && phase === 'incomplete' && Number.isSafeInteger(total) &&
              Number.isSafeInteger(got) && total >= 0 && got >= 0 && got !== total) {
            // 只清理本任务未通过核对的扫描，不从旧名册生成本轮操作。
            collectScan(job, child);
            note(job, 'missed', { op, got, total });
            await stopScan(id, job.taskId);
            job.headIds = [];
            job.last = { op, got, total, mismatch: (job.last?.mismatch || 0) + 1 };
            job.sum.missed = (job.sum.missed || 0) + 1;
            return await scheduleRound(job);
          }
          job.scanFailure = { phase, op, got, total, runId };
          fail('scan');
        }
      } else {
        if (timers.has(job.taskId)) return;
        if (!token) fail('restart'); // 服务进程意外中止，不能由看门狗重放写操作
        if (job.verify) {
          job.verify = false;
          return await scan(job);
        }
      }
      // 子扫描写入 complete 后还要清理断点。等它释放同一把锁再读取名单。
      await navigator.locks.request('scan_' + id, () => step(job, child));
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
      job = { ...old, verify: true, headIds: [] };
      if (job.sum) delete job.sum.end;
      note(job, 'resume');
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
        job.roundNo = 1;
        job.sum = { handle, at: Date.now(), rounds: 0, quick: 0, full: 0, limited: 0, follow: [], unfollow: [], failed: 0, skipped: 0, rateCount: 0,
          fans0: data['state_' + id]?.counts?.followers ?? null, fans1: null };
        note(job, 'start');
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
