// 备份文件的生成和检查，纯函数。文件可能被改过，读进来的每个字段都要核对类型。
import { EVENT_LIMIT, SCAN_COOL_DEFAULT, cleanCap, cleanCool, cleanTags, cleanTagNames, emptyState, followHistory } from './relations.js';
import { cleanRetention } from './social-data.js';
import { normalizeReading } from './reading.js';
import { cleanTrail } from './trail.js';
import './invites.js';
const ID = /^\d{1,25}$/;
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
const ids = (v) => [...new Set(arr(v).filter((x) => typeof x === 'string' && ID.test(x)))];
const map = (v, f) => Object.fromEntries(Object.entries(obj(v)).filter(([k]) => ID.test(k)).map(([k, x]) => [k, f(x, k)]).filter(([, x]) => x));
const HANDLE = /^\w{1,30}$/;

function cleanUser(v, id) {
  const u = obj(v);
  if (!HANDLE.test(u.handle)) return null;
  return {
    id, createdAt: num(u.createdAt), handle: u.handle, name: str(u.name, 200) || u.handle, avatar: /^https:\/\/pbs\.twimg\.com\//.test(u.avatar) ? u.avatar : '', blue: !!u.blue, followers: num(u.followers), following: num(u.following),
    posts: num(u.posts), bio: str(u.bio), followsMe: !!u.followsMe, iFollow: !!u.iFollow, requested: !!u.requested, locked: !!u.locked, notice: str(u.notice, 50),
  };
}
export function cleanState(v) {
  const s = obj(v);
  const counts = obj(s.counts);
  const state = {
    ...emptyState(),
    users: map(s.users, cleanUser),
    followingIds: ids(s.followingIds), followingAt: num(s.followingAt) || 0, followingDone: !!s.followingDone,
    followerIds: ids(s.followerIds), followersAt: num(s.followersAt) || 0, followersDone: !!s.followersDone,
    based: !!s.based,
    known: map(s.known, (x) => x === true),
    lost: map(s.lost, (x) => num(obj(x).at) && { at: x.at, confirmed: !!x.confirmed }),
    keep: map(s.keep, (x) => x === true),
    tags: map(s.tags, cleanTags),
    tagNames: cleanTagNames(s.tagNames),
    starred: map(s.starred, num),
    joined: num(s.joined),
    retention: cleanRetention(s.retention),
    notes: map(s.notes, (x) => str(x)),
    renames: map(s.renames, (x) => {
      const list = arr(x).filter((r) => num(obj(r).at) && HANDLE.test(r.fromHandle) && HANDLE.test(r.toHandle))
        .map((r) => ({ at: r.at, fromHandle: r.fromHandle, toHandle: r.toHandle, fromName: str(r.fromName, 200) || r.fromHandle, toName: str(r.toName, 200) || r.toHandle })).slice(-10);
      return list.length ? list : null;
    }),
    met: map(s.met, num),
    events: arr(s.events).filter((e) => ID.test(obj(e).id) && num(e.at) && ['in', 'out', 'follow', 'unfollow'].includes(e.type)).map((e) => ({ id: String(e.id), at: e.at, type: e.type })).sort((a, b) => a.at - b.at),
    counts: num(counts.followers) == null ? null : { followers: counts.followers, following: num(counts.following) },
    history: arr(s.history).filter((h) => num(obj(h).at) && num(h.n) != null).map((h) => ({ at: h.at, n: h.n })).sort((a, b) => a.at - b.at).slice(-3000),
    daily: Object.fromEntries(Object.entries(obj(s.daily)).filter(([k]) => /^\d{4}-\d\d-\d\d$/.test(k)).map(([k, v]) => { const d = obj(v); return [k, { posts: num(d.posts) || 0, replies: num(d.replies) || 0, views: num(d.views) || 0, blue: num(d.blue), in: num(d.in) || 0, out: num(d.out) || 0 }]; })),
    dailyAt: num(s.dailyAt) || 0,
    marks: arr(s.marks).filter((m) => num(obj(m).at) && num(m.n) != null && num(m.views) != null).map((m) => ({ at: m.at, n: m.n, views: m.views })).sort((a, b) => a.at - b.at).slice(-400),
    gap: Number.isFinite(s.gap) ? s.gap : null,
    unseen: Number.isFinite(s.unseen) ? s.unseen : 0,
  };
  // 先提取操作保护，再截断动态，避免旧备份中仅存的操作依据被丢弃。
  if (s.followHistory && typeof s.followHistory === 'object' && !Array.isArray(s.followHistory)) {
    state.followHistory = map(s.followHistory, h =>
      num(obj(h).at) && ['follow', 'seen', 'unfollow', 'missing'].includes(h.type)
        ? { at: h.at, type: h.type } : { at: 0, type: 'missing' });
    for (const { id, at, type } of state.events) {
      const h = state.followHistory[id];
      if (h && h.at >= at) continue;
      if (type === 'unfollow') state.followHistory[id] = { at, type };
      if (type === 'follow' && h?.type !== 'unfollow') state.followHistory[id] = { at, type: 'missing' };
    }
  } else state.followHistory = followHistory(state);
  state.events = state.events.slice(-EVENT_LIMIT);
  return state;
}
function cleanPost(v) {
  const p = obj(v);
  if (!ID.test(p.id) || !ID.test(p.uid) || !HANDLE.test(p.handle) || !num(p.postedAt) || !num(p.seenAt)) return null;
  return {
    id: String(p.id), uid: String(p.uid), handle: p.handle, name: str(p.name, 200) || p.handle, avatar: '', blue: !!p.blue, followers: num(p.followers), text: str(p.text, 30000), postedAt: p.postedAt, seenAt: p.seenAt,
    views: num(p.views), likes: num(p.likes), reposts: num(p.reposts), replies: num(p.replies), bookmarks: num(p.bookmarks),
    sources: [...new Set(arr(p.sources).filter((x) => ['home', 'profile', 'search', 'detail', 'list'].includes(x)))],
    truncated: !!p.truncated, quoted: !!p.quoted, hasMedia: !!p.hasMedia,
    links: arr(p.links).filter((x) => typeof x === 'string' && /^https?:\/\//i.test(x) && x.length <= 2048).slice(0, 8),
    viewerId: ID.test(p.viewerId) ? String(p.viewerId) : '',
    replyTo: ID.test(p.replyTo) ? String(p.replyTo) : '',
    replyToPost: ID.test(p.replyToPost) ? String(p.replyToPost) : '',
    snaps: arr(p.snaps).filter((x) => num(obj(x).t) && num(x.v) != null).map((x) => ({ t: x.t, v: x.v })).slice(-12),
  };
}
const cleanReply = (v) => { const r = obj(v); return ID.test(r.id) && ID.test(r.me) && ID.test(r.uid) && num(r.at) ? { id: String(r.id), me: String(r.me), uid: String(r.uid), at: r.at } : null; };

// 同意记录、记帖开关、需额外可选权限的开关、冷却和操作次数不进备份：换电脑要重新同意和授权，恢复也不能绕过限速
const cleanMode = (v) => (['off', 'mark', 'fold'].includes(v) ? v : 'off');
const cleanAllow = (v) => [...new Set(arr(v).filter((x) => typeof x === 'string' && /^\w{1,15}$/.test(x)).map((x) => x.toLowerCase()))].slice(0, 500);
function cleanClean(v) {
  const c = obj(v);
  const mode = cleanMode(c.mode);
  const allow = cleanAllow(c.allow);
  const rules = globalThis.wlbInvites.clean(c.rules);
  if (rules.added.length || rules.removed.length) return { mode, allow, rules };
  return mode === 'off' && !allow.length ? null : { mode, allow };
}

export function make(saved, posts, replies, at, sent = [], includeReading = false) {
  const accounts = Object.fromEntries(Object.entries(saved).filter(([k]) => /^state_\d+$/.test(k)).map(([k, v]) => [k.slice(6), v]));
  const trails = {}, readings = {}, cleans = {}, cleanRules = {};
  const cleanIds = new Set();
  const libraryIds = new Set();
  for (const [key, value] of Object.entries(saved)) {
    if (includeReading && /^reading_\d{1,25}$/.test(key)) {
      const id = key.slice('reading_'.length);
      readings[id] = normalizeReading(value);
      if (!accounts[id]) libraryIds.add(id);
    }
    const cleanKey = /^wlbClean(?:Allow|Rules)?:(\d{1,25})$/.exec(key);
    if (cleanKey) cleanIds.add(cleanKey[1]);
    if (!/^wlbTrail:\d{1,25}$/.test(key)) continue;
    const id = key.slice('wlbTrail:'.length);
    trails[id] = cleanTrail(value);
    if (!accounts[id]) libraryIds.add(id);
  }
  for (const id of cleanIds) {
    const c = cleanClean({ mode: saved['wlbClean:' + id], allow: saved['wlbCleanAllow:' + id], rules: saved['wlbCleanRules:' + id] });
    if (!c) continue;
    // 只改过规则、没有名册的账号单独保存，避免恢复时用空名册覆盖本机记录。
    if (c.rules && !accounts[id]) cleanRules[id] = c;
    else {
      cleans[id] = c;
      if (!accounts[id]) libraryIds.add(id);
    }
  }
  const { caps, cool, scanCool, lang, analyticsZh, replyCtx, followBtn, idleDays, hotListId, mediaSaveAs, showDays, showReplies, showLastChat, showTags, profileBond } = saved;
  return { app: 'wanglaibu', version: 1, at, settings: { caps, cool, scanCool, lang, analyticsZh, replyCtx, followBtn, idleDays, hotListId, mediaSaveAs, showDays, showReplies, showLastChat, showTags, profileBond }, accounts, posts, replies, sent, trails, readings, cleans,
    ...(libraryIds.size ? { libraryIds: [...libraryIds] } : {}), ...(Object.keys(cleanRules).length ? { cleanRules } : {}) };
}

export function accountIds(data) {
  return [...new Set(['accounts', 'trails', 'readings', 'cleans', 'cleanRules'].flatMap(k => Object.keys(data[k] || {})))];
}

// 不是往来簿的备份，返回 null
export function read(text) {
  let d;
  try { d = obj(JSON.parse(text)); } catch { return null; }
  if (d.app !== 'wanglaibu' || d.version !== 1) return null;
  const accounts = map(d.accounts, cleanState);
  // 可以从未扫过名单的电脑单独带回待回项、专题和设置，不能因此覆盖目的地的名册、断点和保护。
  const libraries = new Set(ids(d.libraryIds));
  const allowed = id => accounts[id] || libraries.has(id);
  const cleans = map(d.cleans, (value, id) => allowed(id) && cleanClean(value));
  Object.assign(cleans, map(d.cleanRules, (value, id) => {
    const c = !accounts[id] && cleanClean(value);
    return c?.rules && c;
  }));
  const readings = map(d.readings, (value, id) => allowed(id) && normalizeReading(value));
  const trails = map(d.trails, (value, id) => allowed(id) && cleanTrail(value));
  if (!accountIds({ accounts, cleans, trails, readings }).length) return null;
  const set = obj(d.settings);
  const settings = {};
  if (set.caps) settings.caps = { follow: cleanCap(obj(set.caps).follow), unfollow: cleanCap(obj(set.caps).unfollow) };
  if (set.cool != null) settings.cool = cleanCool(set.cool);
  if (set.scanCool != null) settings.scanCool = cleanCool(set.scanCool, SCAN_COOL_DEFAULT);
  if (['auto', 'zh', 'en'].includes(set.lang)) settings.lang = set.lang;
  if (typeof set.analyticsZh === 'boolean') settings.analyticsZh = set.analyticsZh;
  if (typeof set.replyCtx === 'boolean') settings.replyCtx = set.replyCtx;
  if (typeof set.followBtn === 'boolean') settings.followBtn = set.followBtn;
  if ([0, 3, 5, 7].includes(set.idleDays)) settings.idleDays = set.idleDays;
  if (ID.test(set.hotListId)) settings.hotListId = set.hotListId;
  if (typeof set.mediaSaveAs === 'boolean') settings.mediaSaveAs = set.mediaSaveAs;
  if (typeof set.showDays === 'boolean') settings.showDays = set.showDays;
  if (typeof set.showReplies === 'boolean') settings.showReplies = set.showReplies;
  if (typeof set.showLastChat === 'boolean') settings.showLastChat = set.showLastChat;
  if (typeof set.showTags === 'boolean') settings.showTags = set.showTags;
  if (typeof set.profileBond === 'boolean') settings.profileBond = set.profileBond;
  const sent = arr(d.sent).map(cleanReply).filter(Boolean).map((r) => ({ ...r, direction: 'out' }));
  return { readings, trails, cleans, sent, at: num(d.at) || 0, accounts, settings, posts: arr(d.posts).map(cleanPost).filter(Boolean), replies: arr(d.replies).map(cleanReply).filter(Boolean) };
}
