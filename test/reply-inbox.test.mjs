import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTrail, updateTrail, installTrail } from '../src/lib/trail.js';
import { inboxRows, reminderTime } from '../src/lib/inbox-data.js';
import { notificationModes, setNotification, installReplyReminders } from '../src/lib/reply-reminders.js';
import * as backup from '../src/lib/backup.js';

const now = +new Date(2026, 11, 31, 19, 30);
const day = 864e5;
const post = (id = '10', extra = {}) => ({ id, handle: 'lin', name: '林', text: '两种定价的区别', uid: '2', types: [], ...extra });
const later = (p = post(), value = true) => ({ action: 'later', id: p.id, post: p, value });
const remind = (choice, id = '10') => ({ action: 'remind', id, choice });
const answer = (extra = {}) => ({ uid: '1', viewerId: '1', replyTo: '2', replyToPost: '10', id: '30', postedAt: now + 2000, ...extra });
const received = (id = '10', extra = {}) => post(id, { viewerId: '1', replyTo: '1', replyToPost: '6', postedAt: now - 3000, ...extra });

test('待回单独保存，容量与收藏共用，移出单条不残留正文，不开启在火和足迹', () => {
  let trail = updateTrail(undefined, later(), now);
  assert.equal(trail.enabled, false);
  assert.ok(trail.items[0].later && trail.items[0].manual);
  assert.deepEqual(updateTrail(trail, { action: 'record', rows: [post('11')] }, now).items, trail.items);
  assert.equal(updateTrail(trail, later(post(), false), now).items.length, 0);
  trail = updateTrail(trail, { action: 'saved', value: true, id: '10' }, now);
  trail = updateTrail(trail, later(post(), false), now);
  assert.equal(trail.items[0].saved, true);
  assert.equal(updateTrail(trail, { action: 'saved', value: false, id: '10' }, now).items.length, 0);
  const full = { items: Array.from({ length: 500 }, (_, i) => post(String(i + 100), { saved: true, seenAt: now })) };
  assert.throws(() => updateTrail(full, later(), now), /full/);
  assert.equal(updateTrail(full, later(post('100')), now).items.filter(p => p.later).length, 1);
  assert.throws(() => updateTrail({}, later(post('a')), now), /missing/);
});

test('待回只采信同一浏览账号本人的直接回复，归档保留收藏并撤销提醒，手动重开不会被旧回复关掉', () => {
  const original = updateTrail({ items: [post('10', { saved: true, seenAt: now - 80 * day })] }, later(), now);
  const plan = updateTrail(original, remind('hour'), now);
  const done = (trail, rows) => updateTrail(trail, { action: 'archive', viewer: '1', rows }, now + 5000);
  const wrong = [
    { uid: '3' }, { viewerId: '2' }, { replyTo: '3' }, { replyTo: '1' }, { replyToPost: '11' },
    { replyToPost: '' }, { id: '10' }, { postedAt: now - 5000 }, { postedAt: now + 8000 },
  ].map(answer);
  assert.deepEqual(done(plan, wrong).items, plan.items);
  const unknown = updateTrail(null, later(post('10', { uid: undefined })), now);
  assert.equal(done(unknown, [answer(), answer({ replyTo: '3' })]).items[0].later, true);
  const archived = done(plan, [...wrong, answer()]);
  const p = archived.items[0];
  assert.ok(!p.later && p.saved && p.repliedAt && !p.remindAt);
  const back = updateTrail(archived, later(), now + 3000);
  assert.equal(done(back, [answer()]).items[0].later, true);
  assert.equal(done(back, [answer({ postedAt: now + 4000 })]).items[0].later, false);
  assert.equal(updateTrail(plan, { action: 'answered', id: '10' }, now).items[0].byHand, true);
  assert.equal(inboxRows('1', archived, [], now + 31 * day).done.length, 0);
});

test('可能漏回过滤自回、跨账号、过期、重复、错误时间和忽略项，待回优先且能撤销忽略', () => {
  const posts = [received(), received('11'), received('12'), received('12'), received('13', { viewerId: '2' }),
    received('14', { postedAt: now - 7 * day }), received('15', { uid: '1' }), received('16', { replyTo: '3' }),
    received('17', { replyToPost: '' }), received('18', { handle: 'url/' }), received('19', { postedAt: now + 5000 }),
    answer({ replyToPost: '11' }), answer({ replyToPost: '12', postedAt: now - 4000 })];
  const data = updateTrail(null, later(), now);
  const rows = trail => inboxRows('1', trail, posts, now + 3000);
  assert.deepEqual(rows(data).pending.map(p => p.id), ['10']);
  assert.deepEqual(rows(data).missed.map(p => p.id), ['12']);
  assert.deepEqual(rows(data).done.map(p => p.id), ['11']);
  const ignored = updateTrail(data, { action: 'ignore', value: true, id: '12' }, now);
  assert.equal(rows(ignored).missed.length, 0);
  assert.equal(rows(updateTrail(ignored, { action: 'ignore', value: false, id: '12' }, now)).missed.length, 1);
  assert.equal(cleanTrail(ignored, true, now + 8 * day).ignored.length, 0);
  const manual = updateTrail(ignored, { action: 'answered', post: received('12'), id: '12' }, now);
  assert.equal(rows(manual).done.length, 2);
});

test('超过一周的来帖只在确认直接回过时进入已回复，满 30 天后不再展示', () => {
  const posts = [received('10', { postedAt: now - 8 * day }), received('11', { postedAt: now - 9 * day }),
    received('12', { postedAt: now - 30 * day }), answer({ postedAt: now - day }),
    answer({ id: '32', postedAt: now - day, replyToPost: '12' })];
  const rows = inboxRows('1', { items: [] }, posts, now);
  assert.deepEqual(rows.missed, []);
  assert.deepEqual(rows.done.map(p => p.id), ['10']);
});

test('到期优先、同日仅晚八点前能设今晚、明天按本地日历跨年，清空和备份不会重新开启权限或提醒', () => {
  assert.equal(reminderTime('hour', now), now + 36e5);
  assert.equal(reminderTime('tonight', now), now + 18e5);
  assert.equal(reminderTime('tonight', now + 18e5), 0);
  assert.equal(reminderTime('tomorrow', now), +new Date(2027, 0, 1, 9));
  const at = Date.now();
  let data = updateTrail({}, later(), at);
  data = updateTrail(data, later(post('11')), at);
  data = updateTrail(data, remind('hour'), at);
  data = updateTrail(data, remind('tomorrow', '11'), at);
  const due = inboxRows('1', data, [], at + 36e5);
  assert.equal(due.due, 1);
  assert.equal(due.pending[0].id, '10');
  assert.equal(updateTrail(data, remind('cancel'), at).items.find(p => p.id === '10').remindAt, undefined);
  const file = backup.make({ 'wlbTrail:1': { ...data, enabled: true, laterButton: true },
    wlbTaskNotifications: true, wlbReplyNotifications: true }, [], [], at);
  const json = JSON.stringify(file);
  assert.doesNotMatch(json, /Notifications|laterButton|remindAt|notified/);
  const back = backup.read(json).trails['1'];
  assert.ok(!back.enabled && back.items.every(p => p.later));
  assert.equal(updateTrail(back, { action: 'clear', all: true }, at).items.length, 0);
});

test('只用待回、专题和清爽设置的账号导入时不会用空名册覆盖已有扫描与挂机保护', () => {
  const at = Date.now();
  const data = backup.make({
    'wlbTrail:1': updateTrail(null, later(), at), 'wlbClean:1': 'fold',
    reading_2: { ideas: [{ id: '12', at, folder: '产品', note: '私密', title: '几个套餐' }] },
  }, [], [], at, [], true);
  const restored = backup.read(JSON.stringify(data));
  assert.deepEqual(data.accounts, {});
  assert.deepEqual(restored.accounts, {});
  assert.equal(restored.trails[1].items[0].later, true);
  assert.equal(restored.cleans[1].mode, 'fold');
  assert.equal(restored.readings[2].ideas[0].folder, '产品');
  assert.deepEqual(backup.accountIds(restored).sort(), ['1', '2']);
});

function extension(t) {
  const saved = globalThis.chrome;
  t.after(() => { globalThis.chrome = saved; });
  const events = {}, notifications = [], alarms = new Map();
  const event = name => ({ addListener(fn) { (events[name] ??= []).push(fn); } });
  const state = { consent: true, wlbViewerId: '1' };
  const permission = { granted: false, allow: true, requests: 0 };
  const emit = (type, ...args) => Promise.all(events[type].map(fn => fn(...args)));
  globalThis.chrome = {
    runtime: { id: 'test', onMessage: event('message'), onInstalled: event('install'), onStartup: event('startup'), getURL: path => 'chrome-extension://test/' + path },
    storage: { onChanged: event('change'), local: {
      get: async () => structuredClone(state),
      set: async patch => { Object.assign(state, patch); },
    } },
    i18n: { getUILanguage: () => 'zh-CN' },
    permissions: {
      contains: async () => permission.granted,
      request: async () => { permission.requests++; return permission.granted = permission.allow; },
      remove: async () => { permission.granted = false; }, onRemoved: event('removed'),
    },
    alarms: { onAlarm: event('alarm'), create: async (key, { when }) => alarms.set(key, { scheduledTime: when }),
      get: async key => alarms.get(key), clear: async key => alarms.delete(key) },
    notifications: { clear: async () => {}, create: async (key, n) => notifications.push({ key, n }) },
  };
  const write = installTrail();
  const refresh = installReplyReminders(write);
  const page = (viewer, data) => new Promise(resolve => {
    const sender = { id: 'test', origin: 'https://x.com', url: 'https://x.com/home' };
    events.message[0]({ type: 'trail', viewer, ...data }, sender, resolve);
  });
  return { state, permission, notifications, alarms, emit, refresh, write, page };
}

test('仅打开手动入口的页面不能录足迹、设置提醒、归档、跨账号写入或在撤回授权后写入', async t => {
  const { state, page, write } = extension(t);
  assert.equal((await page('1', later())).ok, false);
  assert.ok((await write({ viewer: '1', action: 'laterButton', value: true })).ok);
  assert.equal(state.capture, undefined);
  assert.ok((await page('1', later())).ok);
  assert.equal((await page('1', { action: 'record', rows: [post('11')] })).ok, false);
  assert.equal((await page('1', remind('hour'))).ok, false);
  assert.equal((await page('1', { action: 'answered', id: '10' })).ok, false);
  state.wlbViewerId = '2';
  assert.equal((await page('1', later(post('11')))).ok, false);
  state.consent = false;
  assert.equal((await page('1', later(post('11')))).ok, false);
  assert.deepEqual(state['wlbTrail:1'].items.map(p => p.id), ['10']);
});

test('通知权限可拒绝，待回与扫描互不代开，旧用户保留扫描通知，最后一个关闭才移除权限', async t => {
  const { permission } = extension(t);
  permission.allow = false;
  assert.equal(await setNotification('reply', true), false);
  assert.deepEqual(await notificationModes(), { scan: false, reply: false });
  permission.allow = true;
  await setNotification('reply', true);
  assert.deepEqual(await notificationModes(), { scan: false, reply: true });
  await setNotification('scan', true);
  await setNotification('reply', false);
  assert.deepEqual(await notificationModes(), { scan: true, reply: false });
  assert.equal(permission.granted, true);
  await setNotification('scan', false);
  assert.equal(permission.granted, false);
  const other = extension(t);
  other.permission.granted = true;
  assert.deepEqual(await notificationModes(), { scan: true, reply: false });
});

test('提醒随启动重建，同一时刻只发一次无正文通知，切号、撤销、移出与改期后不误报', async t => {
  const { state, permission, notifications, alarms, emit, refresh, write } = extension(t);
  const now = Date.now();
  const key = 'wlbTrail:1';
  state[key] = updateTrail(null, later(), now);
  state[key] = updateTrail(state[key], remind('hour'), now);
  const alarm = 'wlbReplyDue';
  await refresh();
  assert.equal(alarms.size, 0);
  assert.equal(permission.requests, 0);
  await setNotification('reply', true);
  await emit('startup');
  assert.equal(alarms.get(alarm).scheduledTime, now + 36e5);
  state.wlbViewerId = '2';
  await emit('change', { wlbViewerId: { newValue: '2' } }, 'local');
  assert.equal(alarms.size, 0);
  state[key].items[0].remindAt = now - 1000;
  await emit('alarm', { name: alarm });
  assert.equal(notifications.length, 0);
  state.wlbViewerId = '1';
  await Promise.all([refresh(), refresh(), refresh()]);
  assert.equal(notifications.length, 1);
  assert.doesNotMatch(JSON.stringify(notifications), /两种定价|林|lin_write|x\.com/);
  await emit('startup');
  assert.equal(notifications.length, 1);
  await write({ viewer: '1', ...remind('hour') });
  await refresh();
  assert.ok(alarms.get(alarm).scheduledTime > now);
  await write({ viewer: '1', ...later(post(), false) });
  await refresh();
  assert.equal(alarms.size, 0);
  state[key] = updateTrail(null, later(), now);
  state[key].items[0].remindAt = now - 1000;
  state.consent = false;
  await refresh();
  assert.equal(notifications.length, 1);
});
