import { recordDiagnostic } from './diagnostics.js';
// 快扫和完整扫描由 MV3 后台持有。侧栏只订阅状态，名单和游标留在同一笔 IndexedDB 事务内。
import { ask, call, taskIdentity } from './x-port.js';
import { saveCheckpoint, loadCheckpoint, clearCheckpoint } from './scan-checkpoint.js';
import { alignHead, finishScan, mergeIdleHead, idlePool } from './scan-merge.js';
import { emptyState, scanWait, applyFollowing } from './relations.js';
import { pickLang } from './i18n.js';
import { scanBadgeState, setScanBadge } from './scan-badge.js';

const store = chrome.storage.local;
const running = new Map();
const key = id => 'scanJob_' + id;
const settings = 'https://x.com/settings/notifications/filters';
const active = job => ['checking', 'running', 'waiting'].includes(job?.phase);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = phase => { throw new Error(phase); };

// 日志与本轮扫描一起落盘，唤醒后接着记。每页只更新进度，日志只记阶段变化。
function scanEvent(job, type, details) {
  if (!job.idle) return;
  job.events.push({ at: Date.now(), round: job.roundNo, type, ...details });
  if (job.events.length > 128) job.events.shift();
}

function scanWaitEvent(job, reason, until) {
  if (!job.idle) return;
  if (reason === 'scanRate') job.audit.rateCount++;
  scanEvent(job, 'wait', { reason, until, op: job.op, got: job.got, total: job.total });
}

async function closeOwned({ tabId, url }, restored = false) {
  if (!tabId || !url) return;
  // Chrome 重启后可能给同一专用页分配新编号。仅清理带有本次随机标记的原地址。
  const tabs = restored && chrome.tabs.query
    ? await chrome.tabs.query({ url: 'https://x.com/*' })
    : [await chrome.tabs.get(tabId).catch(() => null)];
  for (const t of tabs) {
    if (t && (t.pendingUrl || t.url) === url) await chrome.tabs.remove(t.id).catch(() => {});
  }
}

async function notify(job) {
  if (job.taskId) return;
  const done = job.phase === 'complete';
  if (!await chrome.permissions.contains({ permissions: ['notifications'] })) return;
  const { lang, wlbTaskNotifications } = await store.get(['lang', 'wlbTaskNotifications']);
  if (wlbTaskNotifications === false) return;
  const en = pickLang(lang, chrome.i18n.getUILanguage()) === 'en';
  await chrome.notifications.create(key(job.viewerId), {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title: en ? 'Wanglaibu' : '往来簿',
    message: done && job.quick ? (en ? 'Quick scan complete. Open the roster for results.' : '快速扫描已完成，打开往来簿查看结果。')
      : done ? (en ? 'Full scan complete. Open the roster for results.' : '完整扫描已完成，打开往来簿查看结果。')
      : (en ? 'Scan paused. Open the side panel to continue.' : '扫描已暂停，请打开侧栏查看原因。'),
  });
}

async function run(job, control, cp, headIds) {
  const { viewerId: id, handle, runId, startedAt } = job;
  const k = key(id), last = 'scan_' + id, account = 'state_' + id;
  const initialGot = cp?.got || 0;
  const check = () => { if (control.stop) fail(control.stop); };
  async function authorized() {
    const data = await store.get(['consent', 'wlbViewerId', ...(job.taskId ? ['taskJob_' + id] : [])]);
    if (!data.consent || (job.taskId && data['taskJob_' + id]?.taskId !== job.taskId)) fail('cancelled');
    if (data.wlbViewerId !== id) fail('account');
    check();
  }
  async function update(patch) {
    if (job.recovering && (patch.got > initialGot || (patch.op && patch.op !== job.op))) job.recovering = false;
    if (patch.got != null && cp?.at) job.savedAt = cp.at;
    Object.assign(job, patch);
    if (job.idle && patch.got != null) {
      const side = job.op === 'Following' ? 'following' : 'followers';
      job.audit[side] = job.got;
      job.audit[side + 'Total'] = job.total ?? null;
    }
    if (!job.checkOnly) await store.set({ [k]: { ...job } });
  }
  let previousDocument;
  async function open(base, focus = false, cursor = '') {
    const reuse = job.tabId && job.url?.startsWith(base + '#wlb-') && base !== settings;
    if (!reuse) await closeOwned(job);
    await authorized();
    const url = reuse ? job.url : base + '#wlb-' + crypto.randomUUID();
    let tab;
    if (reuse) {
      tab = await chrome.tabs.get(job.tabId);
      if ((tab.pendingUrl || tab.url) !== url) fail('page');
      control.seed = cursor ? { url, cursor, viewerId: id, tabId: tab.id } : null;
      await chrome.tabs.reload(tab.id);
    } else {
      tab = await chrome.tabs.create({ active: focus, url });
      control.tabId = tab.id;
      await update({ url, tabId: tab.id });
    }
    for (let n = 0; n < 24; n++) {
      await sleep(500);
      check();
      const current = await chrome.tabs.get(tab.id);
      if ((current.pendingUrl || current.url) !== url) fail('page');
      const reply = await ask(tab.id, { type: 'hello' }, 1500);
      if (reuse && reply?.documentId === previousDocument) continue;
      const hi = taskIdentity(reply, job, base === settings ? 'filters' : 'followers', n + 1);
      if (hi?.ok && (hi.diagnostic?.conflict || (hi.viewerId && hi.viewerId !== id))) fail('account');
      if (!hi?.ok || !hi.viewerId || !hi.handle) continue;
      previousDocument = hi.documentId;
      if (hi.handle.toLowerCase() !== handle.toLowerCase()) fail('account');
      return tab.id;
    }
    fail('page');
  }
  async function quality() {
    const tabId = await open(settings);
    const result = await Promise.race([
      chrome.tabs.sendMessage(tabId, { type: 'qualityFilter', documentId: previousDocument, viewerId: id, handle }, { frameId: 0 }).catch(() => null),
      sleep(11000).then(() => null),
    ]);
    check();
    if (job.idle) job.audit.quality = 'unknown';
    if (result?.ok && result.handle && result.handle !== handle.toLowerCase() && job.quick) fail('account');
    if (!result?.ok || result.handle !== handle.toLowerCase() || typeof result.enabled !== 'boolean') fail('unknown');
    if (result.enabled) {
      if (job.idle) job.audit.quality = 'filter';
      fail('filter');
    }
    // 设置页不一定显示个人资料链接。接受“关闭”前，再核对同一文档的登录账号和用户名。
    const hi = taskIdentity(await ask(tabId, { type: 'hello' }, 1500), job, 'verify');
    check();
    if (!hi?.ok || !hi.documentId || hi.documentId !== previousDocument) fail('unknown');
    if (hi.viewerId !== id || hi.handle?.toLowerCase() !== handle.toLowerCase()) fail('account');
    if (job.idle) job.audit.quality = 'off';
  }
  // 单独检查不持有扫描任务。
  if (job.checkOnly) {
    try { await quality(); recordDiagnostic('FILTER_OFF'); return 'off'; }
    catch (e) {
      recordDiagnostic(e.message === 'filter' ? 'FILTER_ON' : 'FILTER_UNKNOWN');
      return e.message === 'filter' ? 'filter' : 'unknown';
    }
    finally { await closeOwned(job); }
  }
  async function wait(until) {
    if (!Number.isSafeInteger(until) || until <= Date.now()) fail('page');
    scanWaitEvent(job, 'scanRate', until);
    await store.set({ [last]: { at: 0, quick: job.quick, waitUntil: until } });
    await update({ phase: 'waiting', waitUntil: until, focus: false });
    await chrome.alarms.create(k, { when: until });
  }
  // 每页只写新增用户，暂停时等最后一笔写入后再关闭专用页。
  async function read(op, users, resume) {
    const direct = op === 'Following';
    const tabId = job.tabId;
    let writes = Promise.resolve(), failed = false;
    const onCheckpoint = m => {
      if (!Array.isArray(m.users) || failed || control.stop) return;
      const rows = [];
      for (const u of m.users) if (!users.has(u.id)) { users.set(u.id, u); rows.push(u); }
      const meta = { runId, startedAt, op, direct, quick: job.quick, tabId, documentId: m.documentId, got: users.size,
        cursor: m.cursor || '', total: m.total, at: Date.now(), waitUntil: m.waitUntil || 0 };
      writes = writes.then(async () => {
        if (failed || control.stop === 'cancelled') return;
        if (!await saveCheckpoint(id, meta, rows)) fail('save');
        cp = meta;
        await update({ op, got: meta.got, total: meta.total, waitUntil: meta.waitUntil });
      }).catch(() => { failed = true; control.cancel?.(); });
    };
    const req = call(tabId, { type: direct ? 'following' : 'scroll', op, viewerId: id, handle,
      checkpoint: true, compact: !direct, background: !job.focus, resume }, { onCheckpoint, timeout: job.focus && !direct ? 45000 : 25000 });
    control.cancel = req.stop;
    const r = await req.done;
    control.cancel = null;
    await writes;
    if (failed) fail('save');
    check();
    if (r.stale) fail('stale');
    if (!r.ok || r.stopped) fail(r.lost && !direct ? 'foreground' : 'page');
    if (r.waiting) { await wait(r.waitUntil); return r; }
    if (r.foreground && (!cp?.cursor || !users.size || job.focus)) fail('foreground');
    if (r.end) for (const u of r.users) users.set(u.id, u);
    return r;
  }

  async function position(tabId) {
    const fetchHead = () => ask(tabId, { type: 'scanPosition', head: true, op: 'Followers', viewerId: id, handle }, 15000);
    let h = await fetchHead();
    // 等原请求，不重复翻页。
    if (h.pending && h.viewerId === id && !control.stop) h = await fetchHead();
    check();
    if (h.viewerId !== id) fail('account');
    return h;
  }

  // 每次从新的粉丝首页开始，最多读三页。完整扫描末页已经落盘，限流后只需重做这一步。
  async function freshHead(previous, first) {
    const head = new Map(), visited = new Set();
    let cursor = '';
    for (let page = 0; page < 3; page++) {
      const h = !page && first ? first :
        await position(await open('https://x.com/' + handle + '/followers', false, cursor));
      if (h.waitUntil > Date.now() && !h.ok) return wait(h.waitUntil);
      if (!h.ok || !Array.isArray(h.users) || !h.cursor || (!h.terminal && !h.users.length)) fail('page');
      if ((h.seed || '') !== cursor || visited.has(h.cursor)) {
        if (h.waitUntil > Date.now()) return wait(h.waitUntil);
        if (!head.size) fail('stale');
        return { head: [...head.values()], joined: null, counts: h.counts, cursor };
      }
      visited.add(h.cursor);
      for (const u of h.users) {
        if (!/^\d{1,25}$/.test(u?.id) || typeof u.id !== 'string' || u.id === id) fail('stale');
        head.set(u.id, u);
      }
      const rows = [...head.values()];
      const joined = mergeIdleHead(previous, rows, h.terminal);
      if (job.incremental) await update({ got: rows.length, total: h.counts?.followers });
      if (joined || page === 2) {
        if ((!joined || first) && h.waitUntil > Date.now()) return wait(h.waitUntil);
        return { head: rows, joined, counts: h.counts, cursor: h.cursor, terminal: h.terminal };
      }
      if (h.waitUntil > Date.now()) return wait(h.waitUntil);
      cursor = h.cursor;
      await sleep(3500);
    }
  }

  async function complete(following, followers, counts) {
    await authorized();
    const data = await store.get(account);
    const now = Date.now();
    const next = finishScan({ ...emptyState(), ...data[account] }, following, followers, counts, now);
    if (!next) fail('incomplete');
    check();
    if (Number.isSafeInteger(counts?.following) && following.length !== counts.following) {
      recordDiagnostic('COUNT_MISMATCH', { mode: 'full', op: 'Following', check: 'mismatch', delta: following.length - counts.following });
    }
    await store.set({ [account]: next, [last]: { at: now, quick: false }, [k]: { ...job, phase: 'complete' } });
    job.phase = 'complete';
    await clearCheckpoint(id, runId);
  }

  async function idleCheck(following, scanned) {
    const incremental = job.incremental;
    if (!incremental) scanEvent(job, 'head');
    await update({ rechecking: !incremental, verifying: false });
    const result = await freshHead(incremental ? headIds.map(id => ({ id })) : scanned);
    if (!result) return; // 限流，闹钟会唤醒
    const { head, joined, counts } = result;
    job.audit.headCount = head.length;
    if (incremental && !joined) {
      scanEvent(job, 'fallback');
      Object.assign(job.audit, { incremental: false, fallback: true });
      await update({ incremental: false, fallback: true, got: 0, total: counts?.followers });
      return 'full';
    }
    // 增量只用这次实际见到的人。头部无法衔接时也不能把两张名单强行拼成完整结果。
    const fans = incremental ? head : joined || [...new Map([...scanned, ...head].map(u => [u.id, u])).values()];
    const followingOK = following.length === counts?.following;
    const mismatch = !followingOK || !joined || !Number.isSafeInteger(counts?.followers) ||
      (incremental && !result.terminal ? head.length > counts.followers : fans.length !== counts.followers);
    const partial = incremental || mismatch;
    // 只查最新粉丝时不将首段人数与整份名单相比。X 未给出总数也不能显示为已核准。
    const followersOK = !Number.isSafeInteger(counts?.followers) ? null :
      !joined || fans.length > counts.followers ? false :
      incremental && !result.terminal ? null : fans.length === counts.followers;
    Object.assign(job.audit, { following: following.length, followingTotal: counts?.following ?? null });
    await update({ rechecking: false, verifying: true, got: fans.length, total: counts?.followers });
    await quality();
    await authorized();
    Object.assign(job.audit, { endedAt: Date.now(), partial, mismatch, followersOK,
      followingOK: Number.isSafeInteger(counts?.following) ? followingOK : null });
    Object.assign(job, { verifying: false, followingOK, partial, mismatch, observedCount: fans.length,
      headIds: (joined || head).slice(0, 200).map(u => u.id) });
    if (!partial) return complete(following, fans, counts);
    const pool = idlePool(following, fans, followingOK);
    if (!pool) fail('stale');
    // 保留原来的完整名册和时间戳。子任务只交出可实时核验的候选。
    await store.set({ [last]: { at: Date.now(), quick: incremental },
      [k]: { ...job, pool, phase: 'complete' } });
    job.pool = pool;
    job.phase = 'complete';
    await clearCheckpoint(id, runId);
  }

  try {
    await chrome.alarms.create(k, { periodInMinutes: 1 });
    try {
      await quality();
      job.quality = 'off';
      scanEvent(job, 'quality');
    } catch (e) {
      // 快扫只使用正在关注中明确返回的双向关系，不按粉丝名单缺失推断取关。
      if (!job.quick || !['filter', 'unknown'].includes(e.message)) throw e;
      job.quality = e.message;
    }
    await authorized();
    if (job.quick && cp?.op === 'Followers') fail('stale');
    await update({ phase: 'running', waitUntil: 0 });
    let following = cp?.following;
    if (cp?.op !== 'Followers') {
      if (cp && !cp.direct) fail('stale');
      const list = new Map(cp?.users.map(u => [u.id, u]));
      const r = await read('Following', list, cp && { got: cp.got, cursor: cp.cursor });
      if (r.waiting) return;
      if (!r.end) fail('page');
      following = [...list.values()];
      if (job.quick) {
        const total = r.counts?.following ?? cp?.total;
        if (total != null && following.length !== total) {
          recordDiagnostic('COUNT_MISMATCH', { mode: 'quick', op: 'Following', check: 'mismatch', delta: following.length - total });
          await update({ got: following.length, total });
          fail('stale');
        }
        await authorized();
        const data = await store.get(account);
        const now = Date.now();
        const next = applyFollowing({ ...emptyState(), ...data[account] }, following.map(u => ({ ...u, iFollow: true })), { complete: true, now });
        await authorized();
        Object.assign(job, { got: following.length, total: following.length });
        await store.set({ [account]: next, [last]: { at: now, quick: true, followingOnly: true }, [k]: { ...job, phase: 'complete' } });
        job.phase = 'complete';
        await clearCheckpoint(id, runId);
        return;
      }
      cp = { runId, startedAt, op: 'Followers', got: 0, cursor: '', at: Date.now(), total: r.counts?.followers, users: [] };
      if (!await saveCheckpoint(id, cp, [], { following })) fail('save');
      if (job.idle) {
        const followingTotal = r.counts?.following ?? null;
        job.audit.following = following.length;
        job.audit.followingTotal = followingTotal;
        scanEvent(job, 'followers', { following: following.length, followingTotal });
      }
      await update({ op: cp.op, got: 0, total: cp.total });
    }
    if (!following) fail('stale');
    if (job.idle && job.incremental && await idleCheck(following) !== 'full') return;
    if (job.idle && cp.terminal) return await idleCheck(following, cp.users);
    let users = new Map(cp.users.map(u => [u.id, u]));
    let paged = false, retried = false;
    const cursors = new Set();
    while (true) {
      const pageStart = Date.now();
      const cursor = paged ? cp.cursor : '';
      const tabId = await open('https://x.com/' + handle + '/followers', job.focus, cursor);
      const prior = users.size;
      let resume, r;
      if (prior || cp.terminal) {
        const h = await position(tabId);
        if (h.waitUntil > Date.now() && !h.terminal && (!paged || !h.ok)) return await wait(h.waitUntil);
        if (cp.terminal) {
          // 末页已入断点。复核时只比对当前首页和总数，不用末页游标再次翻页。
          if (!h.ok) fail('page');
          if (h.counts?.followers !== prior) {
            await update({ got: prior, total: h.counts?.followers });
            fail('incomplete');
          }
          if (!Array.isArray(h.users) || (prior && !h.users.length) ||
              h.users.some((u, i) => u.id !== cp.users[i]?.id) || (h.terminal && h.users.length !== prior)) fail('stale');
          r = { end: true, terminal: true, counts: h.counts };
        } else if (paged) {
          // 文档有时先于扩展发出首页请求。仅在确认为同一名单、没有限流时，允许重试一次。
          if (!retried && (h.pending || (h.ok && !h.seed && alignHead([...users.values()], h.users)))) {
            retried = true;
            await sleep(3500);
            continue;
          }
          if (!h.ok || h.seed !== cursor || cursors.has(h.cursor) || !h.cursor || h.cursor === cursor) fail('foreground');
          retried = false;
          cursors.add(cursor);
          const rows = h.users.filter(u => !users.has(u.id));
          if (!rows.length && !h.terminal) fail('stale');
          for (const u of rows) users.set(u.id, u);
          if (!h.terminal) {
            cp = { runId, startedAt, op: 'Followers', tabId, documentId: h.documentId, got: users.size,
              cursor: h.cursor, total: h.total ?? cp.total, at: Date.now(), waitUntil: h.waitUntil || 0 };
            if (!await saveCheckpoint(id, cp, rows)) fail('save');
            await update({ got: cp.got, total: cp.total, pageRetries: 0 });
            if (h.waitUntil > Date.now()) return await wait(h.waitUntil);
            // 正常页从发起加载时计时，保留最短休息。额度不足或重试时仍用原间隔。
            const delay = h.remaining != null && h.remaining <= 5 ? 3500 : Math.max(900, 3500 - (Date.now() - pageStart));
            await sleep(delay);
            continue;
          }
          r = { end: true, terminal: true, counts: h.counts, rows, waitUntil: h.waitUntil };
        } else {
          if (!h.ok) fail('page');
          const saved = [...users.values()];
          let aligned = alignHead(saved, h.users), extra;
          if (!aligned || (h.terminal && aligned.length > h.users.length)) {
            if (!job.idle) fail('stale');
            // 限流期间可能已有大量新粉丝。再核对两页，无法衔接就从新前缀往后读。
            extra = await freshHead(saved, h);
            if (!extra) return;
            aligned = extra.joined || extra.head;
            if (!aligned.length) fail('stale');
          }
          if (extra || aligned.length !== prior || h.users.some((u, i) => u.id !== saved[i]?.id)) {
            users = new Map(aligned.map(u => [u.id, u]));
            const prefix = extra?.head ?? h.users;
            cp = { ...cp, got: users.size, total: extra?.counts?.followers ?? h.total, at: Date.now(), waitUntil: 0,
              cursor: users.size === prefix.length ? (extra?.cursor ?? h.cursor) : cp.cursor };
            if (!await saveCheckpoint(id, cp, aligned, { aligned: true })) fail('save');
          }
          if (extra) {
            if (!extra.joined) {
              job.audit.fallback = true;
              scanEvent(job, 'fallback', { op: 'Followers' });
            }
            await update({ got: cp.got, total: cp.total, paged: true, fallback: !extra.joined || job.fallback });
            if (!extra.terminal) { paged = true; await sleep(3500); continue; }
            r = { end: true, terminal: true, counts: extra.counts };
          } else if (users.size > h.users.length) {
            if (job.paged && !job.focus) { paged = true; continue; }
            resume = { from: h.cursor, size: h.users.length, cursor: cp.cursor, got: users.size, total: h.total };
          }
        }
      }
      const before = users.size;
      r ||= await read('Followers', users, resume);
      if (r.foreground) { paged = true; await update({ paged: true }); continue; }
      if (r.waiting) return;
      if (r.segment && users.size > before) continue;
      if (!r.end || !r.terminal) fail('stale');
      if (!job.idle && users.size !== r.counts?.followers) {
        await update({ got: users.size, total: r.counts?.followers });
        fail('incomplete');
      }
      if (!cp.terminal) {
        // X 的设置页也可能暂时不可用。先保存最后一批，复核成功之前不更新名册。
        const rows = r.rows ?? (cp.got === users.size ? [] : [...users.values()].slice(cp.got));
        cp = { ...cp, got: users.size, total: users.size, terminal: true, at: Date.now(), waitUntil: 0 };
        if (!await saveCheckpoint(id, cp, rows)) fail('save');
        await update({ got: cp.got, total: job.idle ? r.counts?.followers ?? null : cp.total, verifying: true });
        if (job.idle) {
          if (r.waitUntil > Date.now()) return await wait(r.waitUntil);
          return await idleCheck(following, [...users.values()]);
        }
        await quality();
      }
      await complete(following, [...users.values()], r.counts);
      break;
    }
  } catch (e) {
    if (job.phase !== 'complete') {
      // 退出时标签断开可能比后台停止更早，不能把正在运行的任务永久改为页面失败。
      if (!control.stop && job.tabId && !['stale','save','account','filter','incomplete'].includes(e.message)) {
        const tab = await chrome.tabs.get(job.tabId).catch(() => null);
        if (!tab && control.closing) job.resumeOnStartup = true;
      }
      const phase = control.stop || e.message;
      job.phase = ['paused','cancelled','account','unknown','filter','save','stale','foreground','incomplete'].includes(phase) ? phase : 'page';
      const retry = job.verifyRetries || 0;
      const minutes = [1, 5, 10][retry];
      // 子扫描只在已保存粉丝游标时重试。重新打开专用页后仍需核对账号、过滤和首页。
      const delay = [1, 3, 10][job.pageRetries || 0];
      if (job.taskId && delay && !control.stop && !job.resumeOnStartup && !cp?.terminal &&
          cp?.op === 'Followers' && cp.cursor && cp.got && ['foreground', 'page'].includes(phase)) {
        const retryAt = Date.now() + delay * 60000;
        scanWaitEvent(job, 'retry', retryAt);
        await update({ phase: 'waiting', retryAt, pageRetries: (job.pageRetries || 0) + 1, focus: false });
        await chrome.alarms.create(k, { when: retryAt });
      } else if ((cp?.terminal || job.incremental) && (phase === 'unknown' || (job.idle && phase === 'page')) && minutes && !job.resumeOnStartup) {
        const verifyAt = Date.now() + minutes * 60000;
        scanWaitEvent(job, 'verify', verifyAt);
        await update({ phase: 'waiting', verifyAt, verifyRetries: retry + 1, focus: false });
        await chrome.alarms.create(k, { when: verifyAt });
      }
    }
  } finally {
    await closeOwned(job);
    if (control.stop && job.phase === 'waiting') job.phase = control.stop;
    if (job.phase !== 'waiting') await chrome.alarms.clear(k);
    if (job.phase === 'cancelled') {
      await clearCheckpoint(id, runId);
      await store.remove(k);
    } else if ((await store.get('consent')).consent) {
      await update({ tabId: null, url: null });
      if (!job.resumeOnStartup && !['waiting','paused'].includes(job.phase)) await notify(job).catch(() => {});
    }
  }
}

async function stopSavedScan(id, action) {
  const k = key(id), job = (await store.get(k))[k];
  if (!active(job) || job.taskId) return false;
  await chrome.alarms.clear(k);
  await closeOwned(job);
  if (action === 'cancelled') { await clearCheckpoint(id, job.runId); await store.remove(k); }
  else await store.set({ [k]: { ...job, phase: 'paused' } });
  return true;
}

async function launch(id, request, reply, startup = false) {
  if (running.has(id)) return reply(false);
  const control = { taskId: request?.taskId };
  running.set(id, control);
  try {
    await navigator.locks.request('scan_' + id, { ifAvailable: true }, async lock => {
      if (!lock) return reply(false);
      const k = key(id), last = 'scan_' + id;
      const taskKey = 'taskJob_' + id;
      const data = await store.get([k, last, 'consent', 'wlbViewerId', 'scanCool', taskKey]);
      const old = data[k];
      if (!data.consent || (request && data.wlbViewerId !== id)) return reply(false);
      if (!request && !active(old) && !(startup && old?.resumeOnStartup)) { await chrome.alarms.clear(k); return; }
      if (request && active(old)) return reply(false);
      const task = data[taskKey];
      const taskId = request ? request.taskId : old.taskId;
      if (taskId) {
        if (startup || task?.taskId !== taskId || task.phase !== 'scanning' || (await chrome.storage.session.get(taskKey))[taskKey] !== taskId) return reply(false);
      } else if (task && !['complete', 'error'].includes(task.phase)) return reply(false);
      control.taskId = taskId;
      if (!request) await closeOwned(old, startup);
      let cp = await loadCheckpoint(id, { withUsers: true });
      const until = Math.max(cp?.waitUntil || 0, data[last]?.waitUntil || 0, old?.waitUntil || 0,
        !request && old?.verifyAt || 0, !request && old?.retryAt || 0);
      if (until > Date.now()) {
        if (!request) {
          await store.set({ [k]: { ...old, phase: 'waiting', waitUntil: old.verifyAt === until || old.retryAt === until ? 0 : until, tabId: null, url: null, resumeOnStartup: false } });
          await chrome.alarms.create(k, { when: until });
        }
        return reply(false);
      }
      if (!request) {
        if (((old.got || old.op === 'Followers') && !cp) || (cp && old.runId !== cp.runId)) {
          const expired = !cp && old.savedAt && Date.now() >= old.savedAt + 86400e3;
          const stopped = { ...old, phase: expired ? 'expired' : 'stale', resumeOnStartup: false, tabId: null, url: null };
          await store.set({ [k]: stopped });
          await notify(stopped).catch(() => {});
          await chrome.alarms.clear(k);
          return;
        }
      } else {
        if ((cp && !request.restart && !!cp.quick !== !!request.quick) || (cp?.runId || null) !== request.resume || typeof request.handle !== 'string' || !/^[a-zA-Z0-9_]{1,15}$/.test(request.handle)) return reply(false);
        if (!cp && scanWait(data[last], data.scanCool ?? 15, !!request.quick, Date.now())) return reply(false);
        if (request.restart && cp) { await clearCheckpoint(id, cp.runId); cp = null; }
      }
      const job = { viewerId: id, quick: !!(cp?.quick ?? (request || old).quick),
        ...(taskId && { taskId, idle: task.kind === 'idle' }), handle: request?.handle ?? old.handle, runId: cp?.runId || crypto.randomUUID(),
        incremental: !!(taskId && task.kind === 'idle' && (request || old).incremental && task.headIds?.length && !cp?.terminal),
        fallback: !!(!request && old?.fallback),
        startedAt: cp?.startedAt || Date.now(), phase: 'checking', focus: !!request?.focus,
        pageRetries: !request && taskId ? old.pageRetries || 0 : 0,
        recovering: !request && !!cp, paged: !!cp && cp.runId === old?.runId && !!old?.paged,
        verifying: !!cp?.terminal, verifyRetries: !request ? old.verifyRetries || 0 : 0,
        savedAt: cp?.at || 0, op: cp?.op || 'Following', got: cp?.got || 0, total: cp?.total ?? null };
      if (job.idle) {
        const prior = !request && old.taskId === taskId && old;
        job.roundNo = task.roundNo || 1;
        job.events = prior?.events || [];
        job.audit = prior?.audit || { startedAt: job.startedAt, incremental: job.incremental, fallback: job.fallback, rateCount: 0 };
        if (cp?.terminal) job.total = job.audit.followersTotal ?? null;
        if (prior?.phase === 'waiting') {
          const reason = prior.retryAt ? 'retry' : prior.verifyAt ? 'verify' : 'scanRate';
          scanEvent(job, 'continue', { reason, op: job.op, got: job.got, total: job.total });
        }
      }
      await store.set({ [k]: job });
      reply(true);
      await run(job, control, cp, task?.headIds);
      // 等待状态落盘期间也可能收到暂停。释放扫描锁前兑现这次请求。
      control.finished = true;
      if (job.phase === 'waiting' && control.stop && !control.taskId) await stopSavedScan(id, control.stop);
    });
  } finally { running.delete(id); }
}

export function installBackgroundScan() {
  // 只在状态变化时更新角标。按当前账号读取，避免其他账号的定时任务覆盖它。
  let revision = 0;
  async function refreshBadge() {
    const current = ++revision;
    const { wlbViewerId: id, consent, lang } = await store.get(['wlbViewerId', 'consent', 'lang']);
    const taskKey = 'taskJob_' + id;
    const data = consent && id ? await store.get([key(id), taskKey]) : {};
    const scan = data[key(id)], task = data[taskKey];
    const child = scan?.taskId && scan.taskId === task?.taskId;
    const terminal = ['complete', 'error'].includes(task?.phase);
    const newer = !scan || scan.taskId || task?.startedAt >= scan.startedAt;
    const showTask = task && (terminal ? newer : !(child && active(scan) && task.phase === 'scanning'));
    const job = showTask ? task : (child || !scan?.taskId) && scan;
    const paused = consent && id && !job && await loadCheckpoint(id);
    if (current === revision) await setScanBadge(paused ? 'paused' : scanBadgeState(job), pickLang(lang, chrome.i18n.getUILanguage()) === 'en', showTask && task.kind);
  }
  const wake = (id, startup = false) => launch(id, null, () => {}, startup).catch(console.error);
  chrome.tabs.onRemoved?.addListener((tabId, info) => {
    if (info.isWindowClosing) for (const c of running.values()) if (c.tabId === tabId) c.closing = true;
  });
  chrome.alarms.onAlarm.addListener(({ name }) => { if (/^scanJob_\d+$/.test(name)) wake(name.slice(8)); });
  chrome.runtime.onInstalled.addListener(() => refreshBadge().catch(console.error));
  chrome.runtime.onStartup.addListener(async () => {
    refreshBadge().catch(console.error);
    for (const k of await store.getKeys?.() ?? Object.keys(await store.get(null))) if (/^scanJob_\d+$/.test(k)) wake(k.slice(8), true);
  });
  store.onChanged.addListener(c => {
    if (c.consent || c.wlbViewerId || c.lang || Object.entries(c).some(([k, change]) =>
      /^(scan|task)Job_\d+$/.test(k) && scanBadgeState(change.oldValue) !== scanBadgeState(change.newValue))) {
      refreshBadge().catch(console.error);
    }
    if (c.consent && !c.consent.newValue) for (const control of running.values()) {
      control.stop = 'cancelled';
      control.cancel?.();
    }
  });
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type === 'scanSeed' && sender.id === chrome.runtime.id && sender.frameId === 0 && sender.origin === 'https://x.com') {
      for (const c of running.values()) if (!c.stop && c.seed && c.seed.url === sender.url && c.seed.tabId === sender.tab?.id) {
        const { url, cursor, viewerId } = c.seed;
        reply({ url, cursor, viewerId });
        c.seed = null;
        break;
      }
      return;
    }
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('src/panel.html') ||
        msg?.type !== 'fullScan' || !/^\d{1,25}$/.test(msg.viewerId)) return;
    const id = msg.viewerId;
    if (msg.action === 'check' && typeof msg.handle === 'string' && /^[a-zA-Z0-9_]{1,15}$/.test(msg.handle)) {
      run({ viewerId: id, handle: msg.handle, checkOnly: true }, {}).then(reply, () => reply('unknown'));
    } else if (msg.action === 'start' && !msg.taskId) launch(id, msg, reply).catch(() => reply(false));
    else if (['paused','cancelled'].includes(msg.action)) {
      const control = running.get(id);
      if (control?.taskId) return;
      if (control && !control.finished) { control.stop = msg.action; control.cancel?.(); reply(true); }
      else stopSavedScan(id, msg.action).then(reply, () => reply(false));
    } else return;
    return true;
  });

  function startScan({ viewerId, handle, taskId, incremental = false }) {
    return new Promise(resolve => {
      if (!taskId) return resolve(false);
      launch(viewerId, { handle, taskId, incremental, resume: null }, resolve).catch(() => resolve(false));
    });
  }
  async function stopScan(id, taskId, keepRunId) {
    if (!taskId) return;
    const control = running.get(id);
    if (control?.taskId === taskId) {
      control.stop = 'cancelled';
      control.cancel?.();
    }
    return navigator.locks.request('scan_' + id, {}, async () => {
      const k = key(id), job = (await store.get(k))[k];
      if (job?.taskId !== taskId) return;
      await chrome.alarms.clear(k);
      await closeOwned(job, true);
      if (keepRunId && job.runId === keepRunId && ['foreground', 'page'].includes(job.phase) &&
          (await loadCheckpoint(id))?.runId === keepRunId) {
        // 已结束的挂机不再持有断点，手动继续只读扫描，不恢复关注操作。
        await store.set({ [k]: { ...job, taskId: null, resumeOnStartup: false } });
        return true;
      }
      await clearCheckpoint(id, job.runId);
      await store.remove(k);
    });
  }
  return { startScan, stopScan };
}
