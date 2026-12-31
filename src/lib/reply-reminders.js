import { pickLang } from './i18n.js';

const permission = { permissions: ['notifications'] };
const alarm = 'wlbReplyDue';
const pref = { scan: 'wlbTaskNotifications', reply: 'wlbReplyNotifications' };

// 旧版只有扫描一个用途。首次为待回授权，不能顺带打开扫描通知。
export async function notificationModes() {
  const [granted, state] = await Promise.all([
    chrome.permissions.contains(permission), chrome.storage.local.get(Object.values(pref)),
  ]);
  return { scan: granted && state[pref.scan] !== false, reply: granted && state[pref.reply] === true };
}

export async function setNotification(kind, enabled) {
  const before = notificationModes();
  // 必须在用户点击事件里请求可选权限。拒绝权限仍然可以使用侧栏到期提示。
  if (enabled && !await chrome.permissions.request(permission).catch(() => false)) return false;
  const next = { ...await before, [kind]: enabled };
  await chrome.storage.local.set({ [pref.scan]: next.scan, [pref.reply]: next.reply });
  if (!next.scan && !next.reply) await chrome.permissions.remove(permission).catch(() => {});
  return true;
}

function reminders(data) {
  return (data?.items || []).filter(p => p.later && Number.isSafeInteger(p.remindAt) && p.remindAt > 0);
}

export function installReplyReminders(enqueue) {
  const store = chrome.storage.local;
  let pending = Promise.resolve();
  async function sync() {
    const state = await store.get(['consent', 'wlbViewerId', pref.reply, 'lang']);
    const viewer = state.wlbViewerId;
    const key = 'wlbTrail:' + viewer;
    if (!state.consent || !state[pref.reply] || !/^\d{1,25}$/.test(viewer) || !await chrome.permissions.contains(permission)) {
      await chrome.alarms.clear(alarm);
      await chrome.notifications?.clear(alarm);
      return;
    }
    const now = Date.now();
    const all = reminders((await store.get(key))[key]);
    const next = Math.min(...all.filter(p => p.remindAt > now).map(p => p.remindAt));
    if (Number.isFinite(next)) {
      if ((await chrome.alarms.get(alarm))?.scheduledTime !== next) await chrome.alarms.create(alarm, { when: next });
    } else await chrome.alarms.clear(alarm);
    const due = all.filter(p => p.remindAt <= now);
    if (!due.length) return chrome.notifications.clear(alarm);
    const fresh = due.filter(p => p.notified !== p.remindAt);
    if (!fresh.length) return;
    const latest = await store.get(['consent', 'wlbViewerId', pref.reply, key]);
    if (!latest.consent || !latest[pref.reply] || latest.wlbViewerId !== viewer) return;
    const scheduled = new Map(reminders(latest[key]).map(p => [p.id, p.remindAt]));
    const delivered = fresh.filter(p => scheduled.get(p.id) === p.remindAt).map(p => [p.id, p.remindAt]);
    if (!delivered.length) return;
    const en = pickLang(state.lang, chrome.i18n.getUILanguage()) === 'en';
    await chrome.notifications.create(alarm, {
      type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title: en ? 'Wanglaibu' : '往来簿',
      message: en ? 'A reply is due. Open Today to review your list.' : '有待回帖子到时间了，打开「今日」查看。',
    });
    await enqueue({ viewer, action: 'notified', delivered });
  }
  // 只留当前账号最近的一次闹钟。恢复浏览器、切号、重新授权时都从本机记录重新核对。
  function refresh() {
    pending = pending.then(sync).catch(() => {}); // 系统禁用通知也不妨碍侧栏显示
    return pending;
  }
  chrome.alarms.onAlarm.addListener(({ name }) => { if (name === alarm) return refresh(); });
  chrome.runtime.onStartup.addListener(refresh);
  chrome.runtime.onInstalled.addListener(refresh);
  chrome.permissions.onRemoved?.addListener(p => {
    if (p.permissions?.includes('notifications')) return refresh();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.consent || changes.wlbViewerId || changes[pref.reply]) return refresh();
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith('wlbTrail:')) continue;
      const signature = data => reminders(data).map(p => p.id + ':' + p.remindAt).sort().join(',');
      if (signature(change.oldValue) !== signature(change.newValue)) return refresh();
    }
  });
  return refresh;
}
