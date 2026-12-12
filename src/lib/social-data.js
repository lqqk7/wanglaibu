// 所有关系日期均为本机观察时间。一次未确认的消失不能视作取关。
import { dayOf } from './relations.js';

const DAY = 864e5;
const days = (a, b) => Math.max(0, Math.floor((b - a) / DAY));
const pending = (state, e) => e.type === 'out' && state.lost[e.id]?.at === e.at && !state.lost[e.id].confirmed;
const sampleKey = (row) => row.id + '/' + row.at;
const validTime = (at) => Number.isSafeInteger(at) && at > 0 && at < 864e13;

export function cleanRetention(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => typeof r?.id === 'string' && /^\d{1,25}$/.test(r.id)
    && validTime(r.at) && validTime(r.checkedAt) && r.checkedAt - r.at >= 7 * DAY
    && typeof r.kept === 'boolean' && typeof r.blue === 'boolean' && typeof r.followed === 'boolean')
    .slice(-5000).map(({ id, at, checkedAt, kept, blue, followed }) => ({ id, at, checkedAt, kept, blue, followed }));
}

// 同一人先走再回属于两段关注。只在完整扫描时固化满七天后的首次可判定结果。
function visits(state) {
  const list = [];
  const active = new Map();
  for (const e of state.events) {
    if (e.type === 'in') {
      const visit = { id: e.id, at: e.at };
      active.set(e.id, visit);
      list.push(visit);
    } else if (e.type === 'out' && active.has(e.id)) {
      if (!pending(state, e)) active.get(e.id).end = e.at;
      active.delete(e.id);
    }
  }
  return list;
}

export function sampleRetention(state, now) {
  const followed = new Set(state.followingIds);
  const sampled = new Map((state.retention || []).map((row) => [sampleKey(row), row]));
  for (const visit of visits(state)) {
    const { id, at, end } = visit;
    if (now - at < 7 * DAY || sampled.has(sampleKey(visit))) continue;
    if (!state.users[id] || (!end && !state.known[id])) continue;
    sampled.set(sampleKey(visit), { id, at, checkedAt: now, kept: !end, blue: !!state.users[id].blue, followed: followed.has(id) });
  }
  return [...sampled.values()].sort((a, b) => a.at - b.at).slice(-5000);
}

export function retentionReport(state) {
  const rows = state.retention || [];
  const byDay = new Map();
  const count = (samples) => ({ total: samples.length, kept: samples.filter((r) => r.kept).length });
  for (const row of rows) {
    const day = dayOf(row.at);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(row);
  }
  const cohorts = [...byDay].map(([day, group]) => ({
    day, ...count(group), maxDays: Math.max(...group.map((r) => days(r.at, r.checkedAt))),
  })).sort((a, b) => b.day.localeCompare(a.day));
  const groups = ['blue', 'followed'].flatMap((key) => [true, false].map((value) => count(rows.filter((r) => r[key] === value))));
  const best = cohorts.filter((r) => r.kept).sort((a, b) => b.kept / b.total - a.kept / a.total || b.total - a.total)[0];
  const early = visits(state).filter((r) => r.end && r.end - r.at <= DAY).reverse();
  return { cohorts, best, groups, early, ...count(rows) };
}

export function audience(state, now) {
  const ids = Object.keys(state.known).filter((id) => state.users[id]);
  const users = ids.map((id) => state.users[id]);
  const group = (valid, match) => {
    const sample = users.filter(valid);
    return { total: sample.length, count: sample.filter(match).length };
  };
  return [
    group(() => true, (u) => u.blue),
    group((u) => u.followers != null, (u) => u.followers >= 10000),
    group((u) => u.posts != null, (u) => u.posts === 0),
    group((u) => u.createdAt > 0 && u.createdAt <= now, (u) => now - u.createdAt < 30 * DAY),
    group(() => true, (u) => state.tags?.[u.id]?.some((tag) => /^(同行|peer|peers)$/i.test(tag))),
  ];
}

export function comebacks(state, now) {
  const summaries = new Map();
  for (const e of state.events) {
    if (!['in', 'out'].includes(e.type) || pending(state, e) || !state.users[e.id]) continue;
    const row = summaries.get(e.id) || { id: e.id, outs: 0, backs: 0, longest: null };
    summaries.set(e.id, row);
    if (e.type === 'in') {
      if (row.outs) row.backs++;
      row.start = e.at;
    } else {
      row.outs++;
      if (row.start) row.longest = Math.max(row.longest, days(row.start, e.at));
      row.start = null;
    }
  }
  const rows = [...summaries.values()].filter((r) => r.backs);
  for (const r of rows) if (r.start && state.known[r.id]) r.longest = Math.max(r.longest, days(r.start, now));
  return rows.sort((a, b) => b.outs - a.outs || b.backs - a.backs);
}

// 老版帖子没有 viewerId 或 replyTo。只从当前账号亲自发布的帖子回溯父帖。
function myPosts(posts, viewerId, now) {
  const own = posts.filter((p) => !p.viewerId || p.viewerId === viewerId);
  const parents = new Map(own.map((p) => [p.id, p]));
  return own.filter((p) => p.uid === viewerId && p.postedAt <= now && now - p.postedAt < 30 * DAY)
    .map((p) => ({ ...p, replyTo: p.replyTo || (p.replyToPost && parents.get(p.replyToPost)?.uid) || '' }));
}

export function conversationLog(viewerId, replies, posts, now) {
  const log = new Map();
  for (const r of replies) if (r.me === viewerId && r.uid !== viewerId && r.at <= now) log.set(r.id, r);
  for (const p of myPosts(posts, viewerId, now)) {
    if (p.replyTo && p.replyTo !== viewerId && !log.has(p.id)) {
      log.set(p.id, { id: p.id, me: viewerId, uid: p.replyTo, at: p.postedAt, direction: 'out' });
    }
  }
  return [...log.values()];
}

export function conversations(state, log, now, windowDays = 0) {
  const startDay = new Date(now);
  startDay.setHours(0, 0, 0, 0);
  startDay.setDate(startDay.getDate() + 1 - windowDays);
  const from = windowDays ? startDay.getTime() : 0;
  const people = new Map();
  const touch = (id, at, direction) => {
    if (!state.users[id]) return;
    const row = people.get(id) || { id, received: 0, sent: 0, dates: new Set(), first: at, last: at, recent: 0 };
    people.set(id, row);
    row.first = Math.min(row.first, at);
    row.last = Math.max(row.last, at);
    row.dates.add(dayOf(at));
    row[direction]++;
    if (now - at < 30 * DAY) row.recent++;
  };
  for (const r of log) {
    if (r.at >= from && r.at <= now) touch(r.uid, r.at, r.direction === 'out' ? 'sent' : 'received');
  }
  const mutual = new Set(state.followingIds.filter((id) => state.known[id]));
  const since = new Map();
  for (const e of state.events) if (e.type === 'follow' || e.type === 'in') since.set(e.id, e.at);
  // 限定日期时只看该时段内有回复的人，互关时长加分也按时段截断。
  if (!windowDays) for (const id of mutual) {
    if (state.users[id] && !people.has(id)) people.set(id, { id, received: 0, sent: 0, dates: new Set(), recent: 0 });
  }
  for (const row of people.values()) {
    row.days = row.dates.size;
    const start = since.get(row.id) || state.met[row.id];
    row.mutual = mutual.has(row.id) && start ? days(Math.max(start, from), now) : null;
    // 一来一回加权，跨天往来比同一天刷屏更有分量。互关时长最多加 12 分。
    row.score = row.received + row.sent + 2 * Math.min(row.received, row.sent)
      + 3 * row.days + Math.min(12, Math.floor((row.mutual || 0) / 30));
  }
  const ranking = [...people.values()].filter((r) => r.score).sort((a, b) => b.score - a.score || (b.last || 0) - (a.last || 0));
  const quiet = ranking.filter((r) => r.days >= 3 && !r.recent).sort((a, b) => b.days - a.days);
  return { people, ranking, quiet };
}

export function bond(state, id, row, now) {
  const mine = state.events.find((e) => e.id === id && e.type === 'follow');
  const theirs = state.events.find((e) => e.id === id && e.type === 'in');
  const known = state.met[id];
  const first = Math.min(known || Infinity, row?.first || Infinity);
  // 双方关注是同一天发现的，扫描顺序不等于关注顺序。
  let leader = '';
  if (mine && theirs && dayOf(mine.at) !== dayOf(theirs.at) && mine.at >= known && theirs.at >= known) {
    leader = mine.at < theirs.at ? 'me' : 'them';
  }
  return { leader, days: Number.isFinite(first) ? days(first, now) : null };
}

export function commentReport(posts, viewerId, now) {
  const my = myPosts(posts, viewerId, now).filter((p) => Number.isFinite(p.views) && p.views >= 0);
  const comments = my.filter((p) => p.replyToPost || p.replyTo).sort((a, b) => b.views - a.views);
  const originals = my.filter((p) => !p.replyToPost && !p.replyTo);
  const sum = (rows) => rows.reduce((n, p) => n + p.views, 0);
  const average = (rows) => rows.length ? Math.round(sum(rows) / rows.length) : null;
  const targets = new Map();
  for (const p of comments) {
    if (!p.replyTo || p.replyTo === viewerId) continue;
    if (!targets.has(p.replyTo)) targets.set(p.replyTo, []);
    targets.get(p.replyTo).push(p);
  }
  const byPerson = [...targets].map(([id, rows]) => ({ id, count: rows.length, views: sum(rows), average: average(rows) }))
    .sort((a, b) => b.views - a.views);
  const month = dayOf(now).slice(0, 7);
  const monthly = comments.filter((p) => dayOf(p.postedAt).startsWith(month));
  return {
    comments, byPerson, monthly, monthViews: sum(monthly), originalCount: originals.length,
    commentAverage: average(comments), originalAverage: average(originals),
    originalBest: originals.length ? originals.reduce((best, p) => Math.max(best, p.views), 0) : null,
  };
}

export function yearReport(state, log, now, year) {
  const start = new Date(year, 0, 1).getTime();
  const end = Math.min(now, new Date(year + 1, 0, 1).getTime() - 1);
  const during = (at) => at >= start && at <= end;
  const met = Object.entries(state.met).filter(([id, at]) => state.users[id] && during(at)).sort((a, b) => a[1] - b[1]);
  const messages = log.filter((r) => during(r.at));
  const top = new Map();
  for (const r of messages) top.set(r.uid, (top.get(r.uid) || 0) + 1);
  const contact = [...top].sort((a, b) => b[1] - a[1])[0];
  const changes = new Map();
  let gained = 0, lost = 0;
  const history = state.history.filter((h) => during(h.at));
  let from = Math.min(met[0]?.[1] || Infinity, history[0]?.at || Infinity);
  for (const r of messages) from = Math.min(from, r.at);
  const links = new Map();
  for (const e of state.events) {
    if (e.at > end || pending(state, e)) continue;
    if (e.type === 'in' || e.type === 'follow') links.set(e.id, e.at);
    if (!during(e.at)) continue;
    from = Math.min(from, e.at);
    if (e.type !== 'in' && e.type !== 'out') continue;
    const key = dayOf(e.at);
    if (e.type === 'in') gained++;
    else lost++;
    changes.set(key, (changes.get(key) || 0) + (e.type === 'in' ? 1 : -1));
  }
  const peak = [...changes].filter(([, change]) => change > 0).sort((a, b) => b[1] - a[1])[0];
  // 当前互关状态只能证明本年现况，历史年度不猜测年末关系。
  const longest = year === new Date(now).getFullYear() ? state.followingIds
    .filter((id) => state.known[id] && state.users[id] && state.met[id])
    .map((id) => [id, days(links.get(id) || state.met[id], now)])
    .sort((a, b) => b[1] - a[1])[0] : null;
  return { from: Number.isFinite(from) ? from : null, end, first: met[0], gained, lost, peak, contact, longest, replies: messages.length };
}
