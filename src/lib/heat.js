// 帖子热度，纯函数。snaps 是每次刷到时的 { t, v }。
const GAP = 15 * 60e3;

export function addSnap(snaps = [], t, v) {
  if (v == null) return snaps;
  const last = snaps.at(-1);
  if (last && t - last.t < GAP) return snaps; // 隔太近算不出增速
  return [...snaps, { t, v }].slice(-12);
}

// 最近增速和峰值比：七成以上还在涨，两成以下算过了。只刷到过一次的判断不了
export function trend(p) {
  const pts = [{ t: p.postedAt, v: 0 }, ...(p.snaps || [])];
  if (pts.length < 3) return 'unknown';
  // 刚发几秒就刷到时，间隔太短会算出虚高的峰值，所以至少按 15 分钟算
  const speeds = pts.slice(1).map((x, i) => Math.max(0, x.v - pts[i].v) / Math.max(GAP, x.t - pts[i].t));
  const peak = Math.max(...speeds);
  const r = peak ? speeds.at(-1) / peak : 0;
  return r >= 0.7 ? 'up' : r >= 0.2 ? 'top' : 'off';
}

const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// 作者平时一条帖子多少曝光：同一个作者刷到过 3 条以上才算
export function usualViews(posts) {
  const by = new Map();
  for (const p of posts) if (p.views != null) { if (!by.has(p.uid)) by.set(p.uid, []); by.get(p.uid).push(p.views); }
  return new Map([...by].filter(([, v]) => v.length >= 3).map(([k, v]) => [k, median(v)]));
}

// me：我的账号编号，用来认出我回复过哪些帖子。unreplied：只留我还没回复、也不是我发的
export function hotPosts(posts, { hours = 24, sort = 'views', maxFollowers = 0, now, me = '', unreplied = false }) {
  const usual = usualViews(posts);
  const replied = new Set(me ? posts.filter((p) => p.uid === me && p.replyToPost).map((p) => p.replyToPost) : []);
  const speed = (p) => (p.views || 0) / Math.max(1, (p.seenAt - p.postedAt) / 36e5);
  const key = { recent: (p) => p.postedAt, views: (p) => p.views || 0, bookmarks: (p) => p.bookmarks, speed, breakout: (p) => p.times }[sort];
  return posts
    .filter((p) => now - p.postedAt <= hours * 36e5 && (!maxFollowers || (p.followers != null && p.followers <= maxFollowers)))
    .map((p) => ({ ...p, trend: trend(p), replied: replied.has(p.id), times: usual.get(p.uid) ? (p.views || 0) / usual.get(p.uid) : null }))
    .filter((p) => (!unreplied || (!p.replied && p.uid !== me)) && (sort !== 'breakout' || p.times != null))
    .sort((a, b) => key(b) - key(a));
}
