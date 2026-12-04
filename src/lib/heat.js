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

export function hotPosts(posts, { hours = 24, sort = 'views', maxFollowers = 0, now }) {
  const speed = (p) => (p.views || 0) / Math.max(1, (p.seenAt - p.postedAt) / 36e5);
  const key = { views: (p) => p.views || 0, bookmarks: (p) => p.bookmarks, speed }[sort];
  return posts
    .filter((p) => now - p.postedAt <= hours * 36e5 && (!maxFollowers || (p.followers != null && p.followers <= maxFollowers)))
    .map((p) => ({ ...p, trend: trend(p) }))
    .sort((a, b) => key(b) - key(a));
}
