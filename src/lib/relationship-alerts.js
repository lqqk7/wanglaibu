import { EVENT_LIMIT, dayOf, followHistory, followStart, isRestricted, watchChanges } from './relations.js';
import { conversationLog } from './social-data.js';

const DAY = 864e5;

// 只统计本账号实际看过的直接回复。一条帖子重复采集只算一次。
function exchanges(viewerId, replies, now) {
  const people = new Map();
  const recent = replies.filter(r => r?.id && r.uid && Number.isFinite(r.at) && r.at >= now - 30 * DAY &&
    (r.direction == null || r.direction === 'in' || r.direction === 'out'));
  for (const r of conversationLog(viewerId, recent, [], now)) {
    const row = people.get(r.uid) || { sent: 0, received: 0, dates: new Set(), first: r.at, last: r.at };
    row[r.direction === 'out' ? 'sent' : 'received']++;
    row.first = Math.min(row.first, r.at);
    row.last = Math.max(row.last, r.at);
    row.dates.add(dayOf(r.at));
    people.set(r.uid, row);
  }
  return people;
}

export function relationshipAlerts({ state: s, viewerId, replies = [], now = Date.now(), watched }) {
  if (!viewerId) return [];
  const start = now - 7 * DAY;
  const shown = new Set((watched ?? watchChanges(s, now)).filter(a => a.type === 'lost').map(a => a.u.id));
  const history = followHistory(s);
  const mine = new Set(s.followingIds);
  const left = new Map(), returns = new Map(), newIds = new Set();
  for (const { id, type, at } of s.events) {
    if (at > now || id === viewerId) continue;
    if (type === 'out') {
      left.set(id, at);
      returns.delete(id);
    }
    if (at < start) continue;
    if (type === 'in' && left.get(id) < at) returns.set(id, at);
    if (type === 'follow' || type === 'in') newIds.add(id);
  }

  const rows = [];
  for (const [id, at] of returns) {
    const u = s.users[id];
    // 待确认的缺席在对方回来时会被撤销。没有离开记录，不能只凭新粉事件判断回归。
    if (!u || !s.known[id] || s.lost[id]) continue;
    const starred = s.starred[id] && s.starred[id] <= at;
    rows.push({ type: starred ? 'starBack' : 'back', u, at, leftAt: left.get(id) });
  }
  for (const [id, { sent, received, dates, first, last }] of exchanges(viewerId, replies, now)) {
    const u = s.users[id];
    if (!u || returns.has(id) || shown.has(id)) continue;
    const lost = s.lost[id];
    if (lost) {
      const since = followStart(history, id);
      if (!lost.confirmed || lost.at < start || lost.at > now || s.known[id] || !mine.has(id) ||
          !u.iFollow || since == null || since >= lost.at || isRestricted(u)) continue;
      if (sent + received >= 3 && dates.size >= 2 && received) {
        rows.push({ type: 'activeLost', u, at: lost.at, sent, received, days: dates.size });
      }
      continue;
    }
    // 首次扫描已有的人、此前已聊过的人、记录截断后无法判断的人，不称为新认识。
    const met = s.met[id];
    if (!newIds.has(id) || left.has(id) || !(met >= start && met <= now) || first < start || history[id]?.at < start ||
        (!mine.has(id) && !s.known[id]) || (s.events.length >= EVENT_LIMIT && s.events[0].at >= met)) continue;
    if (sent >= 2 && received >= 2) rows.push({ type: 'newContact', u, at: Math.max(last, met), sent, received });
  }
  return rows.sort((a, b) => b.at - a.at || a.u.id.localeCompare(b.u.id));
}

function label({ type, u, at, leftAt, sent, received, days }, en) {
  const name = '@' + u.handle;
  if (type === 'activeLost') return en
    ? [name + ' no longer follows you', 'Last 30 days · ' + (sent + received) + ' replies across ' + days + ' days']
    : [name + ' 已取消互关', '近 30 天记录到 ' + (sent + received) + ' 条回复，分布在 ' + days + ' 天'];
  if (type === 'newContact') return en
    ? ['New contact · ' + name, 'First listed in the last 7 days · ' + sent + ' replies from you, ' + received + ' from them']
    : ['新往来 · ' + name, '近 7 天首次入册 · ' + (sent === received ? '双方各回 ' + sent + ' 条' : '你回 ' + sent + ' 条，对方回 ' + received + ' 条')];
  const who = (type === 'starBack' ? '★ ' : '') + name;
  const year = new Date(leftAt).getFullYear() === new Date(at).getFullYear() ? undefined : 'numeric';
  const date = t => new Date(t).toLocaleDateString(en ? 'en-US' : 'zh-CN', { year, month: 'short', day: 'numeric' });
  return en
    ? [who + ' follows you again', 'Marked as lost on ' + date(leftAt) + ' · Seen again on ' + date(at)]
    : [who + ' 又关注了你', date(leftAt) + ' 记录离开 · ' + date(at) + ' 扫描发现回归'];
}

// 与今日的其他近期动态共用列表。只在用户展开时创建后面的行。
export function relationshipAlertRows(options) {
  const { en, openPerson } = options;
  const alerts = relationshipAlerts(options);
  const make = (tag, textContent) => Object.assign(document.createElement(tag), { textContent });
  const row = alert => {
    const button = document.createElement('button');
    button.className = 'todo relationship-alert rel-' + alert.type;
    button.type = 'button';
    button.onclick = () => openPerson(alert.u.id);
    const [title, detail] = label(alert, en);
    const text = document.createElement('span');
    text.append(make('strong', title), make('small', detail));
    button.append(text, make('span', en ? 'View' : '去看看'));
    return button;
  };
  const visible = alerts.splice(0, 3).map(row);
  if (alerts.length) {
    const more = document.createElement('button');
    more.className = 'relationship-more';
    more.type = 'button';
    const update = () => { more.textContent = en ? 'More updates (' + alerts.length + ')' : '更多推友动态（' + alerts.length + '）'; };
    update();
    more.onclick = () => {
      const next = alerts.splice(0, 10).map(row);
      more.before(...next);
      if (alerts.length) update();
      else more.remove();
      next[0].focus();
    };
    visible.push(more);
  }
  return visible;
}
