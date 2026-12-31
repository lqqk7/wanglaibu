// 本机能看见的只是部分公开回复。只有本人的直接回复可以让待回项自动归档。
const day = 864e5;
const id = value => typeof value === 'string' && /^\d{1,25}$/.test(value);

export function reminderTime(choice, now = Date.now()) {
  if (choice === 'hour') return now + 36e5;
  const d = new Date(now);
  if (choice === 'tomorrow') {
    d.setDate(d.getDate() + 1);
    return d.setHours(9, 0, 0, 0);
  }
  if (choice === 'tonight' && d.setHours(20, 0, 0, 0) > now) return +d;
  return 0;
}

export function directReplies(viewer, posts, now = Date.now()) {
  const sent = new Map();
  if (!id(viewer)) return sent;
  for (const p of posts) {
    if (p?.viewerId !== viewer || p.uid !== viewer || !id(p.id) || !id(p.replyToPost) ||
        !id(p.replyTo) || p.replyTo === viewer || p.replyToPost === p.id ||
        !Number.isSafeInteger(p.postedAt) || p.postedAt > now || p.postedAt <= now - 30 * day) continue;
    const authors = sent.get(p.replyToPost) || new Map();
    if (p.postedAt > (authors.get(p.replyTo)?.postedAt || 0)) authors.set(p.replyTo, p);
    sent.set(p.replyToPost, authors);
  }
  return sent;
}

export function replyFor(sent, item) {
  const authors = sent.get(item.id);
  // 仅从页面手动保存时可能只有用户名。证据冲突则保留待回，避免误归档。
  if (item.uid) return authors?.get(item.uid);
  return authors?.size === 1 ? authors.values().next().value : undefined;
}

export function answersItem(reply, item) {
  // X 的发布时间只精确到秒。重新加入待回后，旧回复不应再次把它移走。
  return !!reply && (!item.uid || reply.replyTo === item.uid) &&
    reply.postedAt >= Math.floor((item.laterAt || item.seenAt) / 1000) * 1000 &&
    (!item.reopenedAt || reply.postedAt > item.reopenedAt);
}

export function inboxRows(viewer, trail, posts, now = Date.now()) {
  const sent = directReplies(viewer, posts, now);
  const pending = [], missed = [], done = [], archive = [];
  const seen = new Set();
  const ignored = new Set((trail.ignored || []).filter(p => p.at > now - 7 * day).map(p => p.id));
  for (const p of trail.items) {
    if (p.later) {
      const reply = replyFor(sent, p);
      if (answersItem(reply, p)) {
        done.push({ ...p, repliedAt: reply.postedAt });
        archive.push(reply);
      } else pending.push(p);
    } else if (p.repliedAt > now - 30 * day) done.push(p);
    else continue;
    seen.add(p.id);
  }
  for (const p of posts) {
    if (!id(viewer) || p?.viewerId !== viewer || !id(p.id) || !id(p.uid) || p.uid === viewer ||
        !id(p.replyToPost) || p.replyToPost === p.id || p.replyTo !== viewer ||
        !/^\w{1,30}$/.test(p.handle || '') || !Number.isSafeInteger(p.postedAt) ||
        p.postedAt > now || p.postedAt <= now - 30 * day || seen.has(p.id) || ignored.has(p.id)) continue;
    const r = replyFor(sent, p);
    if (r && r.replyTo === p.uid && r.postedAt >= p.postedAt) done.push({ ...p, repliedAt: r.postedAt });
    else if (p.postedAt > now - 7 * day) missed.push(p);
    seen.add(p.id);
  }
  pending.sort((a, b) => (a.remindAt || Infinity) - (b.remindAt || Infinity) || (b.laterAt || b.seenAt) - (a.laterAt || a.seenAt));
  missed.sort((a, b) => b.postedAt - a.postedAt);
  done.sort((a, b) => b.repliedAt - a.repliedAt);
  return { pending, missed, done, archive, due: pending.filter(p => p.remindAt && p.remindAt <= now).length };
}
