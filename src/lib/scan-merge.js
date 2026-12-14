import * as R from './relations.js';
import * as S from './stats.js';
import { sampleRetention } from './social-data.js';

function uniqueIds(users) {
  if (!Array.isArray(users)) return null;
  const ids = new Set();
  for (const u of users) {
    if (typeof u?.id !== 'string' || !/^\d{1,25}$/.test(u.id) || ids.has(u.id)) return null;
    ids.add(u.id);
  }
  return ids;
}

// 续扫时用本轮首页更新旧资料，只有确认新旧名单衔接的位置才能复用后段。
export function alignHead(previous, head) {
  const fresh = uniqueIds(head);
  if (!fresh || !uniqueIds(previous)) return null;
  if (!previous.length) return head.slice();
  if (!head.length) return null;
  if (head.every((u, i) => u.id === previous[i]?.id)) return head.concat(previous.slice(head.length));
  if (previous.length < head.length) {
    // 新首页覆盖了整个短断点，不必拼接。旧名单顺序仍须一致。
    let i = 0;
    for (const u of head) if (previous[i]?.id === u.id) i++;
    return i === previous.length ? head.slice() : null;
  }

  // 实测首段变动时只在旧首页附近寻找锚点，避免误接到更深的分页。
  const last = previous.findIndex(u => u.id === head.at(-1).id);
  if (previous.length < 100 || last < 29 || last > 90) return null;
  for (let i = 0; i < 30; i++) if (previous[last - i].id !== head.at(-1 - i)?.id) return null;
  const tail = previous.slice(last + 1);
  if (tail.some(u => fresh.has(u.id))) return null;
  return head.concat(tail);
}

export function finishScan(prev, following, followers, counts, now) {
  const fans = uniqueIds(followers);
  if (!fans || fans.size !== counts?.followers || !uniqueIds(following)) return null;
  const complete = counts.following == null || counts.following === following.length;
  // 两张名单的读取时间不同。先核对正向证据，避免先记为取关、随后同一轮又记为回关。
  let state = R.applyFollowing(prev, following.map(u => ({
    ...u, iFollow: true, followsMe: fans.has(u.id) || u.followsMe,
  })), { complete, now });
  // 关注总数不符时 applyFollowing 保留未核实的旧关注，粉丝页的缺省字段不能覆盖它。
  const followed = new Set(state.followingIds);
  state = R.applyFollowers(state, followers.map(u => ({
    ...u, followsMe: true, iFollow: followed.has(u.id),
  })), { complete: true, now });
  state = R.reconcile(state, counts.followers, true);
  if (complete) state.retention = sampleRetention(state, now);
  state.counts = { ...counts };
  state.history = S.noteTotal(state.history, now, counts.followers);
  return state;
}
