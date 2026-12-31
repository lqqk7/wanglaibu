import { cleanTrail } from './trail.js';
import { inboxRows, reminderTime } from './inbox-data.js';
import { notificationModes, setNotification } from './reply-reminders.js';

// 侧栏只读已授权的本机数据。打开原帖交给用户，清单不会执行 X 操作。
export function initInbox({ box, el, getPosts, go, currentViewer }) {
  let viewer, en, exchanges, timer, revision = 0, posts = [], loading;
  let data, capture, notify, open = false, tab = 'pending', limit = 5, message = '', undo;
  const t = (zh, english) => en ? english : zh;
  const button = (textContent, key, onclick, props = {}) => {
    const b = el('button', { type: 'button', textContent, onclick, ...props });
    b.dataset.inbox = key;
    return b;
  };
  const active = () => viewer && viewer === currentViewer();
  const key = () => 'wlbTrail:' + viewer;
  const original = p => 'https://x.com/' + p.handle + '/status/' + p.id;
  const stamp = at => new Date(at).toLocaleString(en ? 'en-US' : 'zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  function reset() {
    ++revision;
    clearTimeout(timer);
    viewer = exchanges = data = undo = loading = null;
    posts = [];
    open = false;
    message = '';
    tab = 'pending';
    limit = 5;
    box.hidden = true;
    box.replaceChildren();
  }
  async function change(action, extra, note = '') {
    if (!active()) return;
    const owner = viewer;
    const response = await chrome.runtime.sendMessage({ type: 'trail', viewer, action, ...extra }).catch(() => null);
    if (!active() || owner !== viewer) return;
    message = response?.ok ? note : response?.full
      ? t('收藏和稍后再回共 500 条，请先移除几条。', 'Saved and Later are full. Remove some posts first.')
      : t('未能更新，请核对账号后重试。', 'Could not update. Check your account and try again.');
    undo = response?.ok && action === 'ignore' && extra.value ? extra.id : null;
    await refresh();
  }
  function check(label, name, checked, onChange) {
    const control = el('input', { type: 'checkbox', checked });
    control.dataset.inbox = name;
    control.onchange = () => {
      control.disabled = true;
      onChange(control.checked);
    };
    return el('label', {}, control, label);
  }
  function options() {
    const quick = check(t('在 X 帖子旁显示「稍后再回」', 'Show Reply later on X'), 'show', data.laterButton ?? (capture && data.enabled),
      value => change('laterButton', { value }));
    const alert = check(t('到期时用浏览器通知我', 'Use browser notifications when due'), 'notify', notify, async enabled => {
      const owner = viewer;
      const ok = await setNotification('reply', enabled).catch(() => false);
      if (owner !== viewer || !active()) return;
      message = ok ? '' : t('通知未开启，到期仍会在这里提示。', 'Notifications are off. Due items still appear here.');
      undo = null;
      refresh();
    });
    return el('div', { className: 'inboxPrefs' }, quick, alert,
      el('p', { className: 'dim' }, t('即使没开足迹，也能单独保存一条待回帖子。', 'Save one post at a time, even with History off.')));
  }
  function remind(p, now) {
    const picker = el('select', { ariaLabel: t('提醒我', 'Remind me') + ' @' + p.handle });
    picker.dataset.inbox = 'remind-' + p.id;
    const add = (label, value, disabled = false) => picker.append(el('option', { value, textContent: label, disabled }));
    add(p.remindAt ? t('改提醒', 'Reschedule') : t('提醒我', 'Remind me'), '', true);
    add(t('1 小时后', 'In 1 hour'), 'hour');
    add(t('今晚 20:00', 'Tonight at 20:00'), 'tonight', !reminderTime('tonight', now));
    add(t('明天 09:00', 'Tomorrow at 09:00'), 'tomorrow');
    if (p.remindAt) add(t('取消提醒', 'Cancel reminder'), 'cancel');
    picker.value = '';
    picker.onchange = () => change('remind', { id: p.id, choice: picker.value });
    return picker;
  }
  function entry(p, now) {
    const id = p.id;
    const link = el('a', { href: original(p), target: '_blank', rel: 'noopener noreferrer' },
      el('strong', {}, p.name || '@' + p.handle), p.name ? el('span', {}, ' @' + p.handle) : null);
    const at = tab === 'done' ? p.repliedAt : tab === 'missed' ? p.postedAt : p.laterAt || p.seenAt;
    const tag = tab === 'done' ? (p.byHand ? t('手动标记', 'Marked') : t('已找到回复', 'Reply found')) : '';
    const row = el('li', {}, el('div', { className: 'inboxBy' }, link, el('small', {}, [tag, stamp(at)].filter(Boolean).join(' · '))),
      el('p', { className: 'inboxExcerpt' }, p.text || t('打开原帖查看内容', 'Open the original to view this post.')));
    row.dataset.replyId = id;
    const actions = el('div', { className: 'inboxActions' },
      el('a', { href: original(p), target: '_blank', rel: 'noopener noreferrer' }, t('看原帖', 'Open post')));
    if (tab === 'pending') {
      if (p.remindAt) {
        const due = p.remindAt <= now;
        row.append(el('p', { className: due ? 'inboxDue' : 'inboxTime' },
          (due ? t('已到期 · ', 'Due · ') : t('提醒 · ', 'Reminder · ')) + stamp(p.remindAt)));
      }
      actions.append(remind(p, now),
        button(t('已回', 'Replied'), 'done-' + id, () => change('answered', { id }, t('已移到「已回复」。', 'Moved to Replied.'))),
        button(t('移出', 'Remove'), 'remove-' + id, () => change('later', { id, value: false })));
    } else {
      const reopen = tab === 'done';
      actions.append(button(reopen ? t('再回一次', 'Reply again') : t('稍后再回', 'Reply later'), 'later-' + id,
        () => change('later', { id, value: true, post: p, reopen }, t('已加入待回。', 'Added to Later.'))));
      if (!reopen) actions.append(
        button(t('已回', 'Replied'), 'done-' + id, () => change('answered', { id, post: p })),
        button(t('忽略', 'Dismiss'), 'ignore-' + id, () => change('ignore', { id, value: true }, t('已忽略这条提醒。', 'Suggestion dismissed.'))));
    }
    row.append(actions);
    return row;
  }
  function clock() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'glyph');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0ZM12 7v5l3.5 2');
    svg.append(path);
    return svg;
  }
  function draw() {
    if (!active() || !data) return;
    const now = Date.now(), rows = inboxRows(viewer, data, posts, now);
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.inbox : null;
    clearTimeout(timer);
    const until = rows.pending.find(p => p.remindAt > now)?.remindAt;
    const boundaries = [until, reminderTime('tonight', now), new Date(now).setHours(24, 0, 0, 0),
      ...rows.missed.map(p => p.postedAt + 7 * 864e5), ...rows.done.map(p => p.repliedAt + 30 * 864e5)];
    const wake = boundaries.reduce((wake, t) => t > now && t < wake ? t : wake, Infinity);
    if (Number.isFinite(wake)) timer = setTimeout(() => refresh(true), wake - now + 30);
    const summary = rows.due ? (en ? rows.due + ' due' : rows.due + ' 条到期') :
      rows.pending.length ? (en ? rows.pending.length + ' saved' : rows.pending.length + ' 条待回') :
      rows.missed.length ? (en ? rows.missed.length + ' possible' : rows.missed.length + ' 条可能漏回') : t('查看清单', 'View list');
    const toggle = button('', 'toggle', () => {
      open = !open;
      if (open) tab = rows.pending.length || !rows.missed.length ? 'pending' : 'missed';
      if (!open) { message = ''; undo = null; }
      draw();
    }, { className: 'inboxToggle', ariaExpanded: String(open) });
    toggle.append(clock(), el('strong', {}, t('待回清单', 'Reply list')),
      el('span', { className: rows.due ? 'inboxDue' : '' }, summary));
    toggle.setAttribute('aria-controls', 'replyBody');
    const body = el('div', { id: 'replyBody', hidden: !open });
    box.replaceChildren(toggle, body);
    box.hidden = false;
    if (open) {
      const tabs = el('div', { className: 'inboxTabs', role: 'group', ariaLabel: t('回复状态', 'Reply status') });
      for (const [key, label] of [['pending', t('待回', 'Later')], ['missed', t('可能漏回', 'Possible')], ['done', t('已回复', 'Replied')]]) {
        const b = button('', key, () => { tab = key; limit = 5; message = ''; undo = null; draw(); }, { ariaPressed: String(key === tab) });
        b.append(label, el('span', {}, rows[key].length));
        tabs.append(b);
      }
      const prefsFirst = !rows.pending.length && !data.laterButton && !(capture && data.enabled);
      if (prefsFirst) body.append(options());
      body.append(tabs);
      if (message) {
        const status = el('p', { className: 'inboxStatus', role: 'status' }, message);
        if (undo) status.append(button(t('撤销', 'Undo'), 'undo', () => change('ignore', { id: undo, value: false })));
        body.append(status);
      }
      const hints = {
        pending: t('在 X 帖子旁点「稍后再回」，或从足迹加入。', 'Choose Reply later on X or add a post from History.'),
        missed: t('近 7 天回复过你，本机还没看到你直接回复的帖子。记录可能不全。', 'Replies to you in the past 7 days with no direct answer seen here. Local records may be incomplete.'),
        done: t('本机找到的直接回复和你手动标记的帖子，保留最近 30 天。', 'Direct replies found locally and posts you marked as replied in the past 30 days.'),
      };
      if (tab !== 'pending' || !rows.pending.length) body.append(el('p', { className: 'inboxHint' }, hints[tab]));
      const list = el('ul', { className: 'inboxList' }, ...rows[tab].slice(0, limit).map(p => entry(p, now)));
      body.append(list);
      if (rows[tab].length > limit) body.append(button(t('再看 10 条', 'Show 10 more'), 'more', () => { limit += 10; draw(); }));
      if (!capture) {
        const help = el('p', { className: 'inboxHint' }, t('「在火」记录已关闭，漏回和自动归档不会更新。', 'Recording is off. New replies cannot be detected.'));
        help.append(button(t('查看设置', 'Review setting'), 'capture', () => go('hot')));
        body.append(help);
      }
      if (!prefsFirst) body.append(options());
    }
    if (focus) ([...box.querySelectorAll('[data-inbox]')].find(n => n.dataset.inbox === focus) ||
      tabsButton() || toggle).focus({ preventScroll: true });
    function tabsButton() { return box.querySelector('.inboxTabs [aria-pressed=true]'); }
    if (rows.archive.length) {
      chrome.runtime.sendMessage({ type: 'trail', viewer, action: 'archive', rows: rows.archive }).catch(() => {});
    }
  }
  async function refresh(reload = false) {
    if (!active()) return;
    const seq = ++revision, k = key();
    try {
      if (reload) loading = getPosts(viewer, exchanges);
      const [stored, modes, incoming] = await Promise.all([
        chrome.storage.local.get([k, 'wlbViewerId', 'capture', 'consent']), notificationModes(),
        loading || posts,
      ]);
      if (seq !== revision || !active()) return;
      if (!stored.consent || stored.wlbViewerId !== viewer) return reset();
      data = cleanTrail(stored[k], true);
      posts = incoming;
      loading = null;
      capture = !!stored.capture;
      notify = modes.reply;
      draw();
    } catch {
      if (seq !== revision || !active()) return;
      loading = null;
      box.hidden = false;
      box.replaceChildren(button(t('待回清单读取失败，点此重试', 'Reply list unavailable. Retry'), 'retry', () => refresh(true)));
    }
  }
  function render(id, english, activity) {
    if (!id || viewer !== id) reset();
    if (!id) return;
    viewer = id;
    if (en !== english) message = '';
    en = english;
    const reload = exchanges !== activity;
    exchanges = activity;
    return refresh(reload);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !viewer) return;
    if (changes.consent && !changes.consent.newValue || changes.wlbViewerId && changes.wlbViewerId.newValue !== viewer) return reset();
    if (!active()) return;
    const c = changes[key()];
    if (changes.capture || changes.wlbReplyNotifications) return refresh();
    if (!c) return;
    // 滚动只更新普通足迹时不要打断提醒下拉框，也不用再次读取所有帖子。
    const relevant = v => JSON.stringify([v?.enabled, v?.laterButton, v?.ignored,
      (v?.items || []).filter(p => p.later || p.repliedAt).map(p => [p.id, p.laterAt, p.repliedAt, p.remindAt, p.text, p.handle])]);
    if (relevant(c.newValue) !== relevant(c.oldValue)) refresh();
  });
  return { render, reset };
}
