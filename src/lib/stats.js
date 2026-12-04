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
