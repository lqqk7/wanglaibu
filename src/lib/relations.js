// 关系计算，纯函数，不碰浏览器接口。
export const WINDOW_LIMIT = 15; // 每 15 分钟最多动手几次
export const ACTION_WINDOW = 15 * 60e3;
export const CAP_DEFAULT = 15;
export const CAP_MAX = 200;
export const COOL_DEFAULT = 30; // 分钟
export const COOL_MAX = 1440;
export const SCAN_COOL_DEFAULT = 15; // 分钟，和 X 的限流周期一样长
export const EVENT_LIMIT = 5000;

export const emptyState = () => ({
  users: {}, // id -> 最近一次看到的资料
  followingIds: [], followingAt: 0, followingDone: false,
  followerIds: [], followersAt: 0, followersDone: false,
  based: false, // 粉丝列表完整扫过一次，之后新出现的才算「来了」
  known: {}, // id -> true 表示上次确认他关注我
  lost: {}, // id -> { at, confirmed }
  keep: {}, // 批量取关时跳过
  retention: [],
  tags: {}, // 账号编号 -> 分组名称列表
  tagNames: [], // 取消最后一名成员后，分组仍可再次选择
  starred: {}, // 特别关注的起始时间
  joined: null, // 自己的 X 注册日期
  notes: {}, // id -> 备注
  renames: {}, // id -> [{ at, fromHandle, toHandle, fromName, toName }]
  met: {}, // id -> 第一次扫到的时间
  followHistory: null, // id -> 本次关注起点或停止回关的依据。null 表示还没有迁移旧名册。
  events: [], // { id, at, type }，type：in 来了、out 走了、follow 我关注、unfollow 我取关
  counts: null, // X 显示的 { followers, following }
  history: [], // 粉丝总数 { at, n }，一天一条
  daily: {}, // X 分析页的每日数据，UTC 日期 -> { posts, replies, views, blue, in, out }
  dailyAt: 0, // 每日数据上次更新
  marks: [], // 有效曝光进度 { at, n, views }，views 是当时那天的曝光；一天留最后一条
  gap: null, // 完整扫描时，X 显示的总数比扫到的多几个
  unseen: 0, // 快速扫描后对不上的人数：负数是走了，正数是来了
});

export function dayOf(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 操作保护不随动态列表滚动淘汰。旧名册只有最后一次完整关注名单和仍在的操作可作依据。
export function followHistory(s) {
  if (s.followHistory) return s.followHistory;
  const history = {};
  const mine = new Set(s.followingIds);
  if (s.events.length >= EVENT_LIMIT) {
    const first = s.events[0].at;
    for (const id of Object.keys(s.users)) {
      // 旧记录有缺口，不能把早就认识的人当成从未取关过的新粉。
      if (!mine.has(id) && !(s.met[id] > first)) history[id] = { at: first, type: 'missing' };
    }
  }
  for (const { id, at, type } of s.events) {
    if (history[id]?.at > at) continue;
    if (type === 'unfollow') history[id] = { at, type };
    if (type === 'follow') {
      // 旧版的关注事件也可能只是向锁定账号发出申请。
      history[id] = { at, type: mine.has(id) && !s.users[id]?.locked ? 'follow' : 'missing' };
    }
  }
  if (s.followingDone && s.followingAt) for (const id of mine) {
    const h = history[id];
    if (!h || (h.type !== 'follow' && h.at < s.followingAt)) history[id] = { at: s.followingAt, type: 'seen' };
  }
  return history;
}

export function followStart(history, id) {
  const h = history[id];
  return h?.type === 'follow' || h?.type === 'seen' ? h.at : null;
}

const log = (s, id, at, type) => s.events.push({ id, at, type });
function came(s, u, now) {
  const l = s.lost[u.id];
  if (l && !l.confirmed) s.events = s.events.filter((e) => !(e.id === u.id && e.type === 'out' && e.at === l.at)); // 虚惊一场，撤掉「走了」
  else if (l) log(s, u.id, now, 'in');
  else if (!s.known[u.id] && (s.based || s.users[u.id]?.followsMe === false)) log(s, u.id, now, 'in');
  s.known[u.id] = true;
  delete s.lost[u.id];
}
function meet(s, u, now) {
  const old = s.users[u.id];
  if (old && (old.handle.toLowerCase() !== u.handle.toLowerCase() || old.name !== u.name)) {
    const list = (s.renames ||= {})[u.id] || [];
    s.renames[u.id] = [...list, { at: now, fromHandle: old.handle, toHandle: u.handle, fromName: old.name, toName: u.name }].slice(-10);
  }
  s.met[u.id] ||= now;
  s.users[u.id] = { ...u, posts: u.posts ?? old?.posts ?? null };
}

// 「正在关注」里每个人都带着他是否关注我，是直接证据，没扫全也能用
export function applyFollowing(prev, users, { complete, now }) {
  const s = structuredClone(prev);
  const history = s.followHistory = followHistory(s);
  const before = new Set(s.followingIds);
  for (const u of users) {
    // 上次扫全了没有他，或者上次看到时还没关注，才算新关注
    const fresh = !before.has(u.id) && (prev.followingDone || prev.users[u.id]?.iFollow === false);
    if (fresh) log(s, u.id, now, 'follow');
    if (!before.has(u.id) || followStart(history, u.id) == null) history[u.id] = { at: now, type: fresh ? 'follow' : 'seen' };
    if (u.followsMe) came(s, u, now);
    else if (s.known[u.id]) {
      s.lost[u.id] = { at: now, confirmed: true };
      log(s, u.id, now, 'out');
      delete s.known[u.id];
    } else if (s.lost[u.id]) s.lost[u.id].confirmed = true;
    meet(s, u, now);
  }
  const ids = users.map((u) => u.id);
  if (complete) {
    const after = new Set(ids);
    for (const id of before) if (!after.has(id)) {
      if (s.users[id]) s.users[id].iFollow = false;
      // 确认已不在关注名单，但不知道原因，不替用户自动关注回来。
      history[id] = { at: now, type: 'missing' };
    }
  }
  s.followingIds = complete ? ids : [...new Set([...s.followingIds, ...ids])];
  s.followingAt = now;
  s.followingDone = complete;
  return prune(s);
}

// 粉丝列表只能靠「不见了」推断，所以：没扫全不推断；第一次不见标为待确认；我关注的人交给上面那个函数判断
// 从最新的往后翻，没翻完就和老名单合并；名单扫全过一次，合并后还算全
export function applyFollowers(prev, users, { complete, now }) {
  const s = structuredClone(prev);
  s.followHistory = followHistory(s);
  const seen = new Set(users.map((u) => u.id));
  for (const u of users) {
    came(s, u, now);
    meet(s, u, now);
  }
  if (complete) {
    const followed = new Set(s.followingIds);
    for (const [id, l] of Object.entries(s.lost)) if (!seen.has(id) && !followed.has(id)) l.confirmed = true;
    for (const id of Object.keys(s.known)) {
      if (seen.has(id) || followed.has(id)) continue;
      s.lost[id] = { at: now, confirmed: false };
      log(s, id, now, 'out');
      delete s.known[id];
    }
    s.based = true;
  }
  s.followerIds = complete ? [...seen] : [...new Set([...seen, ...s.followerIds])];
  s.followersAt = now;
  s.followersDone = s.based;
  return prune(s);
}

// 质量过滤可能只隐藏少量账号，即使只差一人也不能根据缺席推断取关。
export const isComplete = (end, got, expected) => !!end && Number.isSafeInteger(expected) && got === expected;

// X 显示的总数和扫到的人数本来就差几个（比如被冻结的账号）。完整扫描时记下差多少，快速扫描后再比，多出来的差额就是没认出来的人
const gapOf = (s) => (s.counts ? s.counts.followers - Object.keys(s.known).length : null);
// 打开旧名册时只迁移一次，避免每一行的关注日期都重读整份旧记录。
export function withGap(s) {
  if (!s.followHistory) s = { ...s, followHistory: followHistory(s) };
  return s.gap == null && s.followersDone ? { ...s, gap: gapOf(s) } : s;
}
export const canQuick = (s) => s.based && s.gap != null;
export function reconcile(s, followers, full) {
  const now = followers == null ? null : followers - Object.keys(s.known).length;
  if (full) return { ...s, gap: now, unseen: 0 };
  return { ...s, unseen: now == null || s.gap == null ? s.unseen : now - s.gap };
}

function prune(s) {
  s.events = s.events.slice(-EVENT_LIMIT);
  const used = new Set([...s.followingIds, ...s.followerIds, ...s.events.map((e) => e.id), ...['lost', 'known', 'keep', 'notes', 'tags', 'starred'].flatMap((k) => Object.keys(s[k] || {}))]);
  for (const id of Object.keys(s.users)) if (!used.has(id)) { delete s.users[id]; delete s.met[id]; if (s.renames) delete s.renames[id]; }
  return s;
}

export function afterAction(prev, id, action, now) {
  const s = structuredClone(prev);
  const history = s.followHistory = followHistory(s);
  const u = s.users[id];
  const on = action === 'follow';
  // 对方锁了账号时，关注只是发出申请
  if (on && u?.locked) {
    u.requested = true;
    history[id] ??= { at: now, type: 'missing' };
    return s;
  }
  if (u) {
    u.requested = false;
    u.iFollow = on;
  }
  s.followingIds = s.followingIds.filter((x) => x !== id);
  if (on) s.followingIds.unshift(id); // 名单是最近的在前
  history[id] = { at: now, type: action };
  log(s, id, now, action);
  if (s.events.length > EVENT_LIMIT) s.events = s.events.slice(-EVENT_LIMIT);
  return s;
}

// 在 X 页面上（时间线的关注按钮）做的关注，记进名册。名册里没有的人先补上资料
export function absorb(prev, list, now) {
  let s = prev;
  for (const e of list) {
    if (!/^\d+$/.test(e?.id) || !['follow', 'unfollow'].includes(e.action)) continue;
    // 面板关着时的时间线操作可能晚于更新的取关记录才送达，不能覆盖新决定。
    const at = e.at || now;
    if (followHistory(s)[e.id]?.at > at) continue;
    const old = s.users[e.id];
    if (e.user?.id === e.id && !old) {
      s = structuredClone(s);
      const { at, ...u } = e.user;
      s.users[e.id] = u;
      s.met[e.id] ??= e.at || now;
    } else if (e.user?.id === e.id && typeof e.user.locked === 'boolean' && old.locked !== e.user.locked) {
      s = { ...s, users: { ...s.users, [e.id]: { ...old, locked: e.user.locked } } };
    }
    s = afterAction(s, e.id, e.action, at);
  }
  return s;
}

export const isRestricted = (u) => ['fake_account', 'timeout'].includes(u?.notice);

// 僵尸 / 异常号判定：受限、0 帖空号、或高关注低粉刷关号（关注 >= 2000 且超过粉丝 5 倍）
export function ghostKind(u) {
  if (!u) return null;
  if (isRestricted(u)) return 'restricted';
  if (u.posts === 0) return 'zero';
  if (u.following != null && u.followers != null && u.following >= 2000 && u.following > Math.max(u.followers, 1) * 5) return 'ratio';
  return null;
}
export const isGhost = (u) => !!ghostKind(u);

// 最近改名的账号列表（按时间倒序，每人取最近一次）
export function recentRenames(s, days = 7, now = Date.now()) {
  const from = now - days * 864e5;
  return Object.entries(s.renames || {})
    .filter(([id, list]) => s.users[id] && Array.isArray(list) && list.length)
    .map(([id, list]) => ({ u: s.users[id], ...list.at(-1) }))
    .filter((r) => r.at >= from)
    .sort((a, b) => b.at - a.at);
}

export function lists(s) {
  const pick = (ids) => ids.map((id) => s.users[id]).filter(Boolean);
  const following = new Set(s.followingIds);
  return {
    lost: pick(Object.keys(s.lost)).sort((a, b) => s.lost[b.id].at - s.lost[a.id].at),
    noback: pick(s.followingIds).filter((u) => !s.known[u.id]),
    fan: pick(s.followerIds).filter((u) => s.known[u.id] && !u.requested && !following.has(u.id)),
    mutual: pick(s.followingIds).filter((u) => s.known[u.id]),
  };
}

// 这个名单里，批量时能对他做什么；null 表示不能选
export function actionFor(s, group, id) {
  if (group === 'fan') return 'follow';
  return s.followingIds.includes(id) && !s.keep[id] ? 'unfollow' : null;
}

// 按天分页，最近的在前；只留有人来或走的日子
export function days(s) {
  const by = new Map();
  for (const e of s.events) {
    if (e.type !== 'in' && e.type !== 'out') continue;
    const d = dayOf(e.at);
    if (!by.has(d)) by.set(d, { day: d, in: [], out: [] });
    by.get(d)[e.type].unshift(e);
  }
  return [...by.values()].sort((a, b) => b.day.localeCompare(a.day));
}

// 「走了又回来」隔了几天
export function awayDays(s, e) {
  const out = s.events.findLast((x) => x.id === e.id && x.type === 'out' && x.at < e.at);
  return out ? Math.max(1, Math.round((e.at - out.at) / 864e5)) : 0;
}

// 关注时间。X 不给日期：扫描后新出现的、在这里点的，有记录；更早的只知道在第一次扫到之前
export function since(s, id, mine) {
  if (mine) {
    const history = followHistory(s);
    const at = followStart(history, id);
    return at == null ? null : { at, exact: history[id].type === 'follow' };
  }
  const e = s.events.findLast((x) => x.id === id && (x.type === 'in' || x.type === 'out'));
  if (e?.type === 'in') return { at: e.at, exact: true };
  return s.met[id] ? { at: s.met[id], exact: false } : null;
}

export function filterUsers(users, { q = '', blue = '', sort = 'default', kind = '', activeIds = null, followingIds = [] } = {}) {
  const k = q.trim().toLowerCase().replace(/^@/, '');
  const following = kind === 'following' ? new Set(followingIds) : null;
  const out = users.filter((u) =>
    (!k || u.handle.toLowerCase().includes(k) || u.name.toLowerCase().includes(k)) &&
    (!blue || u.blue === (blue === 'yes')) &&
    (!following || following.has(u.id)) &&
    (kind !== 'ghost' || isGhost(u)) &&
    (kind !== 'active' || activeIds?.has(u.id))
  );
  if (sort === 'oldest') out.reverse();
  if (sort === 'most') out.sort((a, b) => (b.followers ?? -1) - (a.followers ?? -1));
  if (sort === 'least') out.sort((a, b) => (a.followers ?? Infinity) - (b.followers ?? Infinity));
  return out;
}

// 用户自己填的单次上限
export function cleanCap(v) {
  const n = Math.floor(Number(v));
  return n >= 1 ? Math.min(n, CAP_MAX) : CAP_DEFAULT;
}

// 冷却分钟数，0 表示不冷却
export function cleanCool(v, fallback = COOL_DEFAULT) {
  const n = String(v ?? '').trim() === '' ? NaN : Math.floor(Number(v));
  return n >= 0 ? Math.min(n, COOL_MAX) : fallback;
}
// 手动只查互关或增量核对后人数对不上时，允许补完整扫描。X 的限流时间始终有效。
export function scanWait(last, minutes, quick, now, unseen = 0) {
  if (!last) return 0;
  const cooldown = last.quick && !quick && (last.followingOnly || unseen) ? 0 : last.at + minutes * 6e4;
  return Math.max(0, Math.max(cooldown, last.waitUntil || 0) - now);
}
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n) => String(n).padStart(2, '0');
  return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
}

// 15 分钟滑动窗口
export function quota(times, now) {
  const recent = times.filter((t) => now - t < ACTION_WINDOW).sort((a, b) => a - b);
  return { recent, left: Math.max(0, WINDOW_LIMIT - recent.length), resetAt: recent.length ? recent[0] + ACTION_WINDOW : now };
}

// 手动批量操作的估时和实际调度共用同一间隔。
export const batchDelay = (fraction) => 4000 + fraction * 2000;

// 批量做完大约要几分钟，满 15 个等下一个 15 分钟。
export function estimate(n, left) {
  const waits = n > left ? Math.ceil((n - left) / WINDOW_LIMIT) : 0;
  const tail = n > left ? (n - left - 1) % WINDOW_LIMIT + 1 : n;
  return Math.max(1, Math.ceil(waits * 15 + (tail * batchDelay(0.5)) / 60000));
}

export function toCsv(rows) {
  const cell = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // 防止表格软件把昵称当公式执行
    return `"${t.replace(/"/g, '""')}"`;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

export function cleanTagNames(tags) {
  if (!Array.isArray(tags)) return [];
  const names = tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim().slice(0, 24));
  return [...new Set(names.filter(Boolean))];
}

export function cleanTags(tags) {
  return cleanTagNames(tags).slice(0, 12);
}

// 旧版只保存成员关系。合并目录，兼容尚未编辑过的名册和旧备份。
export function groupNames(s) {
  return [...new Set([...(s.tagNames || []), ...Object.values(s.tags).flat()])];
}

// 每个草稿项保留打开时的原名，避免改名或删除后复用旧名时串组。
export function groupChanges(s, id, groups, selected) {
  const renamed = new Map(groups.filter(g => g.original).map(g => [g.original, g.name]));
  const tags = {};
  for (const [uid, names] of Object.entries(s.tags)) {
    const next = names.map(name => renamed.get(name)).filter(Boolean);
    if (next.length) tags[uid] = next;
  }
  if (selected.size) tags[id] = [...selected];
  else delete tags[id];
  return { tags, tagNames: groups.map(g => g.name) };
}

// 不把第一次缺席和手动取消关注当作对方取消互关。
export function watchChanges(s, now) {
  const changes = [];
  const history = followHistory(s);
  for (const [id, since] of Object.entries(s.starred)) {
    const u = s.users[id];
    if (!u) continue;
    const start = Math.max(since, now - 7 * 864e5);
    const rename = s.renames[id]?.at(-1);
    if (rename?.at >= start) changes.push({ u, at: rename.at, type: 'rename' });
    const lost = s.lost[id];
    const followedAt = followStart(history, id);
    if (lost?.confirmed && lost.at >= start && lost.at <= now && !s.known[id] && u.iFollow &&
        (followedAt == null || followedAt < lost.at)) changes.push({ u, at: lost.at, type: 'lost' });
  }
  return changes.sort((a, b) => b.at - a.at);
}

export function accountBirthday(joined, now) {
  if (!joined) return 0;
  const start = new Date(joined);
  const today = new Date(now);
  const years = today.getFullYear() - start.getFullYear();
  const day = new Date(today.getFullYear(), start.getMonth(), start.getDate());
  return years > 0 && dayOf(day) === dayOf(today) ? years : 0;
}
