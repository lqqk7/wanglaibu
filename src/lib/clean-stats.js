// 只留下今天的分类计数和按账号、日期隔离的去重摘要，不记录作者、原文、链接或明细时间。
import './invites.js';

const alarm = 'wlbCleanMidnight';
const validId = id => typeof id === 'string' && /^\d{1,25}$/.test(id);
const dayKey = id => 'wlbCleanDay:' + id;
const bucketKey = (id, hash) => 'wlbCleanSeen:' + id + ':' + hash[0];

export function cleanDay(now = Date.now()) {
  const date = new Date(now);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}
export function nextMidnight(now = Date.now()) {
  return new Date(now).setHours(24, 0, 0, 0);
}
export function todayStats(value, now = Date.now()) {
  const day = cleanDay(now);
  const zero = { day, seen: 0, mutual: 0, social: 0, custom: 0, folded: 0 };
  if (value?.day !== day) return zero;
  const { seen, mutual, social, custom, folded } = value;
  if (![seen, mutual, social, custom, folded].every(n => Number.isSafeInteger(n) && n >= 0) ||
      mutual + social + custom > seen || folded > mutual + social + custom) return zero;
  return { day, seen, mutual, social, custom, folded };
}

async function fingerprint(viewer, day, id) {
  const data = new TextEncoder().encode([viewer, day, id].join('/'));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest, 0, 16), n => n.toString(16).padStart(2, '0')).join('');
}

export function installCleanFeed() {
  const store = chrome.storage.local;
  let pending = Promise.resolve(), swept;
  // 每次读改写（包括跨页去重和过期回收）在这个扩展自己的后台排队。
  function enqueue(fn) {
    const result = pending.then(fn);
    pending = result.catch(() => {});
    return result;
  }

  async function prune(revoked = false) {
    const day = cleanDay();
    const keys = store.getKeys ? await store.getKeys() : Object.keys(await store.get(null));
    const meta = keys.filter(k => /^wlbClean(?:Day|Pause):\d+$/.test(k));
    const values = await store.get(['consent', ...meta]);
    const reset = revoked || !values.consent;
    const stale = keys.filter(k => {
      const m = k.match(/^wlbClean(?:Day|Seen):(\d+)(?::[a-f\d])?$/);
      if (m) return reset || values[dayKey(m[1])]?.day !== day;
      return /^wlbCleanPause:\d+$/.test(k) && (reset || !(values[k] > Date.now()));
    });
    if (stale.length) await store.remove(stale);
    swept = reset ? null : day;
    if (swept && meta.some(k => k.startsWith('wlbCleanDay:') && values[k]?.day === day))
      await chrome.alarms.create(alarm, { when: nextMidnight() });
    else await chrome.alarms.clear(alarm);
  }

  async function write(msg) {
    const { viewer } = msg;
    const prefs = ['consent', 'wlbViewerId', 'wlbClean:' + viewer, 'wlbCleanPause:' + viewer];
    const active = state => state.consent && (!state.wlbViewerId || state.wlbViewerId === viewer) &&
      ['mark', 'fold'].includes(state[prefs[2]]) && !(state[prefs[3]] > Date.now());
    if (msg.type === 'wlbCleanAdd') {
      const key = 'wlbCleanRules:' + viewer;
      const state = await store.get([...prefs, key]);
      if (!active(state)) return { ok: false };
      const rules = globalThis.wlbInvites.clean(state[key]);
      const status = globalThis.wlbInvites.addRule(rules, msg.phrase);
      if (status === 'added') await store.set({ [key]: rules });
      return { ok: status === 'added', status };
    }
    const { rows, at } = msg;
    const day = cleanDay();
    if (!Array.isArray(rows) || !rows.length || rows.length > 100 ||
        !Number.isSafeInteger(at) || cleanDay(at) !== day || rows.some(r => !validId(r?.id) ||
        !['', 'mutual', 'social', 'custom'].includes(r.reason) || typeof r.folded !== 'boolean' || (!r.reason && r.folded))) return { ok: false };
    const hashes = await Promise.all(rows.map(r => fingerprint(viewer, day, r.id)));
    // 分成 16 个桶，避免每滚动一下就搬运一整天的去重记录。
    const key = dayKey(viewer);
    if (swept !== day) {
      // MV3 会频繁唤醒后台。当天已有记录时，不再为此扫描所有存储键。
      if ((await store.get([key]))[key]?.day === day) swept = day;
      else await prune();
    }
    const buckets = new Set(hashes.map(hash => bucketKey(viewer, hash)));
    const state = await store.get([...prefs, key, ...buckets]);
    if (!active(state) || state[prefs[2]] !== msg.mode || cleanDay() !== day) return { ok: false };
    const totals = todayStats(state[key]);
    const patch = {};
    for (const [i, hash] of hashes.entries()) {
      const bucket = bucketKey(viewer, hash);
      const entries = patch[bucket] || state[bucket] || {};
      if (Object.hasOwn(entries, hash)) continue;
      entries[hash] = 1;
      patch[bucket] = entries;
      const { reason, folded } = rows[i];
      // 以第一次满足可见时长时的状态为准，展开、重复转帖或切换规则不追改。
      totals.seen++;
      if (reason) totals[reason]++;
      if (folded) totals.folded++;
    }
    if (Object.keys(patch).length) {
      await store.set({ ...patch, [key]: totals });
      if (state[key]?.day !== day) await chrome.alarms.create(alarm, { when: nextMidnight() });
    }
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!['wlbCleanView', 'wlbCleanAdd'].includes(msg?.type) || sender.id !== chrome.runtime.id ||
        sender.origin !== 'https://x.com' || sender.frameId !== 0 || !validId(msg.viewer)) return;
    enqueue(() => write(msg)).then(reply, () => reply({ ok: false }));
    return true;
  });
  chrome.runtime.onStartup.addListener(() => enqueue(() => prune()));
  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === alarm) enqueue(() => prune());
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.consent && !changes.consent.newValue) enqueue(() => prune(true));
  });
}
