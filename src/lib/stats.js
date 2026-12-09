// 统计和提醒，纯函数。
import { dayOf, isRestricted, lists } from './relations.js';
const DAY = 864e5;

// 粉丝总数，一天留最后一次
export function noteTotal(history, at, n) {
  if (n == null) return history;
  const last = history.at(-1);
  return [...(last && dayOf(last.at) === dayOf(at) ? history.slice(0, -1) : history), { at, n }].slice(-3000);
}

// 关注满几天还没回关。第一次扫描前就关注的，从第一次扫到那天算，只会少算不会多算
export function overdue(s, days, now) {
  const on = new Map();
  for (const e of s.events) if (e.type === 'follow') on.set(e.id, e.at); else if (e.type === 'unfollow') on.delete(e.id);
  return lists(s).noback.filter((u) => now - (on.get(u.id) ?? s.met[u.id] ?? now) >= days * DAY);
}

// 睡眠挂机这一轮做什么，一轮共 cap 个名额：先回关没回关的蓝 V；蓝 V 这一轮能全部回关完，剩下的名额取关没回关我的，最早关注的先取关。
// 我取关过的、跳过名单里的、近期常来往的（activeIds）、这次挂机失败过的（skip）不碰；「正在关注」没扫全时不取关，免得误伤。blueLeft、outLeft 是两边一共还剩几个
export function idlePlan(s, { days = 0, cap = 15, now, skip = new Set(), activeIds = null }) {
  const dropped = new Set();
  for (const e of s.events) if (e.type === 'unfollow') dropped.add(e.id); else if (e.type === 'follow') dropped.delete(e.id);
  const blue = lists(s).fan.filter((u) => u.blue && !isRestricted(u) && !dropped.has(u.id) && !skip.has(u.id));
  const out = s.followingDone ? (days ? overdue(s, days, now) : lists(s).noback).filter((u) => !s.keep[u.id] && !skip.has(u.id) && !activeIds?.has(u.id)).reverse() : [];
  const follow = blue.slice(0, cap).map((u) => u.id);
  const unfollow = blue.length <= cap ? out.slice(0, cap - follow.length).map((u) => u.id) : [];
  return { follow, unfollow, blueLeft: blue.length, outLeft: out.length };
}

// 走了又回来的人
export function bouncers(s) {
  const by = new Map();
  for (const e of s.events) {
    if (e.type !== 'in' && e.type !== 'out') continue;
    const b = by.get(e.id) || { id: e.id, outs: 0, backs: 0, at: 0 };
    by.set(e.id, b);
    if (e.type === 'out') b.outs++;
    else if (b.outs) b.backs++;
    b.at = e.at;
  }
  return [...by.values()].filter((b) => b.backs && s.users[b.id]).sort((a, b) => b.outs - a.outs || b.at - a.at);
}

// 互相关注的人，关注我满 100 天或满几年。隔天才打开也别错过，所以看最近 3 天
export function milestones(s, now) {
  const on = new Map();
  for (const e of s.events) if (e.type === 'in') on.set(e.id, e.at); else if (e.type === 'out') on.delete(e.id);
  const plus = (t, years, days) => { const d = new Date(t); return new Date(d.getFullYear() + years, d.getMonth(), d.getDate() + days); };
  const recent = new Set([0, 1, 2].map((n) => dayOf(plus(now, 0, -n))));
  const out = [];
  for (const u of lists(s).mutual) {
    const at = on.get(u.id);
    if (!at || isRestricted(u)) continue;
    if (recent.has(dayOf(plus(at, 0, 100)))) out.push({ u, days: 100 });
    for (let y = 1; plus(at, y, 0) <= now; y++) if (recent.has(dayOf(plus(at, y, 0)))) out.push({ u, years: y });
  }
  return out.sort((a, b) => (b.years || 0) - (a.years || 0) || (b.u.followers || 0) - (a.u.followers || 0));
}

// 最近 7 天，含今天
export function weekStart(now) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6).getTime();
}
export function week(s, replies, now) {
  const from = weekStart(now);
  const count = (type) => s.events.filter((e) => e.type === type && e.at >= from && e.at <= now).length;
  const by = new Map();
  for (const r of replies) if (r.at >= from && r.at <= now && s.users[r.uid]) by.set(r.uid, (by.get(r.uid) || 0) + 1);
  const top = [...by].sort((a, b) => b[1] - a[1])[0];
  return { from, in: count('in'), out: count('out'), top: top ? { u: s.users[top[0]], n: top[1] } : null };
}

// 纵轴：整数刻度，3 到 5 条线
export function ticks(min, max) {
  if (max - min < 4) { const mid = Math.floor((min + max) / 2); min = Math.max(0, mid - 2); max = min + 4; }
  const raw = (max - min) / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find((k) => k * p >= raw) * p);
  const out = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(v);
  return out;
}

// ---------- 每日数据 ----------
// 和 X 分析页一致，按 UTC 分天
export const utcDay = (t) => new Date(t).toISOString().slice(0, 10);

export function mergeDaily(daily, days) {
  const out = { ...daily };
  for (const [k, d] of Object.entries(days)) out[k] = { ...d, blue: d.blue ?? out[k]?.blue ?? null };
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-400));
}
export function noteMark(marks, at, n, views) {
  if (n == null) return marks;
  return [...marks.filter((m) => utcDay(m.at) !== utcDay(at)), { at, n, views }].slice(-400);
}

// 这天比上一个记录日多了多少有效曝光，占同期曝光多少。
// 同期曝光 = 上次那天剩下的 + 中间各天 + 这天到记录时为止；缺一天就不算，免得算错
export function gained(s, day) {
  const i = s.marks.findIndex((m) => utcDay(m.at) === day);
  if (i < 1) return null;
  const [a, b] = [s.marks[i - 1], s.marks[i]];
  const n = b.n - a.n;
  if (n < 0) return null; // 90 天前的曝光掉出去了，看不出新增多少
  let views = b.views - a.views;
  for (let t = Date.parse(utcDay(a.at)); t < Date.parse(day); t += DAY) {
    const d = s.daily[utcDay(t)];
    if (!d) return { n, since: a.at, rate: null };
    views += d.views;
  }
  return { n, since: a.at, rate: views > 0 && n <= views ? n / views : null };
}

export function dailyRows(s, count = 7) {
  return Object.entries(s.daily).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, count)
    .map(([day, d]) => ({ day, ...d, blueRate: d.blue != null && d.views ? Math.min(1, d.blue / d.views) : null, gain: gained(s, day) }));
}

// 战报：最近一天，加上含这天在内的 7 天合计。days 从早到晚
export const EARN_GOAL = 5e5; // 创作者收益要求的 90 天有效曝光

// 50 万有效曝光达标倒计时：取近 14 天内最早与最新的记录点估算日均增速
export function earnEta(s) {
  const marks = s.marks || [];
  if (!marks.length) return null;
  const last = marks.at(-1);
  if (last.n >= EARN_GOAL) return { done: true, pace: null, days: 0, etaAt: null };
  if (marks.length < 2) return null;
  const win = marks.filter((m) => last.at - m.at >= 0.5 * DAY && last.at - m.at <= 14 * DAY);
  const first = win[0] || marks.at(-2);
  const spanDays = (last.at - first.at) / DAY;
  const delta = last.n - first.n;
  if (spanDays < 0.5 || delta <= 0) return null;
  const pace = delta / spanDays;
  const days = Math.ceil((EARN_GOAL - last.n) / pace);
  if (!Number.isFinite(days) || days > 999) return null;
  return { done: false, pace, days, etaAt: last.at + days * DAY, spanDays: Math.max(1, Math.round(spanDays)) };
}

// 往来热力图：最近 weeks 周（对齐周一），每天统计来了/走了/净增及色阶 (-3..3)
export function heatmap(s, now, weeks = 16) {
  const by = new Map();
  for (const e of s.events || []) {
    if (e.type !== 'in' && e.type !== 'out') continue;
    const d = dayOf(e.at);
    const cur = by.get(d) || { in: 0, out: 0 };
    cur[e.type]++;
    by.set(d, cur);
  }
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const dow = (end.getDay() + 6) % 7; // 周一 = 0, 周日 = 6
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - dow - (weeks - 1) * 7);
  const levelOf = (net) => (!net ? 0 : Math.sign(net) * (Math.abs(net) >= 6 ? 3 : Math.abs(net) >= 3 ? 2 : 1));
  const cells = [];
  const total = weeks * 7;
  for (let i = 0; i < total; i++) {
    const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const future = dt.getTime() > end.getTime();
    const day = dayOf(dt.getTime());
    const rec = by.get(day) || { in: 0, out: 0 };
    const net = rec.in - rec.out;
    cells.push({ day, at: dt.getTime(), in: rec.in, out: rec.out, net, level: future ? 0 : levelOf(net), future });
  }
  return cells;
}

// 本月往来账：本月 1 号起统计来、走、净增、最常串门 Top 3、本月回头客、本月里程碑人数
export function monthStart(now) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}
export function monthReport(s, replies, now) {
  const from = monthStart(now);
  const inEvs = (s.events || []).filter((e) => e.type === 'in' && e.at >= from && e.at <= now);
  const outEvs = (s.events || []).filter((e) => e.type === 'out' && e.at >= from && e.at <= now);
  const by = new Map();
  for (const r of replies || []) if (r.at >= from && r.at <= now && s.users[r.uid]) by.set(r.uid, (by.get(r.uid) || 0) + 1);
  const tops = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ u: s.users[id], n }));
  const monthInIds = new Set(inEvs.map((e) => e.id));
  const bounced = bouncers(s).filter((b) => monthInIds.has(b.id));
  return {
    from,
    month: new Date(now).getMonth() + 1,
    year: new Date(now).getFullYear(),
    in: inEvs.length,
    out: outEvs.length,
    net: inEvs.length - outEvs.length,
    tops,
    bounced: bounced.length,
    bouncerTop: bounced[0] ? s.users[bounced[0].id] : null,
    fans: s.counts?.followers ?? null,
  };
}

// 脱敏 handle（用于公开晒图打码）
export function maskHandle(h) {
  const s = String(h || '');
  if (s.length <= 2) return s[0] + '*';
  return s[0] + '***' + s.slice(-1);
}

// 整合分享图：按数据可用性和用户勾选决定绘制哪些模块
export const SHARE_SECTIONS = ['daily', 'heat', 'week', 'month'];
export function shareAvailable(s) {
  return {
    daily: Object.keys(s.daily || {}).length > 0,
    heat: (s.events || []).some((e) => e.type === 'in' || e.type === 'out'),
    week: !!s.based,
    month: !!s.based,
  };
}
export function shareSections(s, picks = {}) {
  const avail = shareAvailable(s);
  return SHARE_SECTIONS.filter((k) => avail[k] && picks[k] !== false);
}

// 互关纪念卡数据：计算相识/互关天数与里程碑标签
export function cardInfo(s, id, repliesCount, now) {
  const u = s.users[id];
  if (!u) return null;
  const inEv = (s.events || []).findLast((e) => e.id === id && (e.type === 'in' || e.type === 'out'));
  const startAt = (inEv?.type === 'in' ? inEv.at : null) ?? s.met[id] ?? now;
  const exact = inEv?.type === 'in';
  const days = Math.max(1, Math.floor((now - startAt) / DAY) + 1);
  const ms = milestones(s, now).find((m) => m.u.id === id);
  return { u, startAt, exact, days, milestone: ms ? { days: ms.days || 0, years: ms.years || 0 } : null, replies: repliesCount || 0 };
}

export function report(s) {
  const rows = dailyRows(s, 7);
  const d = rows[0];
  if (!d) return null;
  const days = rows.filter((r) => Date.parse(r.day) > Date.parse(d.day) - 7 * DAY).reverse();
  const sum = (f, list = days) => list.reduce((n, r) => n + f(r), 0);
  const known = days.filter((r) => r.blue != null);
  const views = sum((r) => r.views, known);
  const total = s.history.at(-1);
  return {
    ...d, days,
    net: d.in - d.out,
    week: { posts: sum((r) => r.posts), replies: sum((r) => r.replies), views: sum((r) => r.views), net: sum((r) => r.in - r.out), blueRate: views ? Math.min(1, sum((r) => r.blue, known) / views) : null },
    earned: s.marks.find((m) => utcDay(m.at) === d.day)?.n ?? null,
    eta: earnEta(s),
    fans: total && utcDay(total.at) === d.day ? total.n : null, // 不是当天扫的总数不拿来用
  };
}
