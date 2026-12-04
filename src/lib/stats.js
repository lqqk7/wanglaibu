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
