// 回复日志保留双方和时间。正文只能从同一浏览账号下、发布时间匹配的帖子取。
export const POST_KEEP = 30 * 864e5;
export const chatId = id => typeof id === 'string' && /^\d{1,25}$/.test(id);

export function latestReply(received, sent) {
  if (!received) return sent;
  if (!sent) return received;
  if (sent.at !== received.at) return sent.at > received.at ? sent : received;
  // X 的发布时间只精确到秒。同秒的回复用完整的十进制帖子编号比较。
  return BigInt(sent.id) > BigInt(received.id) ? sent : received;
}

// 入口只读索引键。点开后重查最近的一条，至多沿两次直接回复回溯，不猜测缺失的上文。
export async function lastChat(viewer, uid, last, read, detail, now) {
  if (!last || !chatId(last.id) || !chatId(viewer) || !chatId(uid) || viewer === uid ||
      !Number.isFinite(last.at) || last.at <= 0 || last.at > now) return null;
  const lines = [{ mine: last.mine, id: last.id, at: last.at }];
  let kind = 'reply';
  let id = last.id, at = last.at, mine = last.mine;
  for (let i = 0; i < (detail ? 3 : 2) && at > now - POST_KEEP; i++) {
    const p = await read(id);
    const other = mine ? uid : viewer;
    if (p?.viewerId !== viewer || p.id !== id || p.uid !== (mine ? viewer : uid) ||
        !Number.isFinite(p.postedAt) || p.postedAt <= now - POST_KEEP || p.postedAt > at ||
        (!i && (p.postedAt !== at || p.replyTo !== other))) break;
    if (detail) {
      if (typeof p.text !== 'string' || !p.text.trim()) break;
      const line = { mine, id, at: p.postedAt, text: p.text.slice(0, 600), truncated: !!p.truncated || p.text.length >= 600 };
      if (i) lines.unshift(line);
      else lines[0] = line;
    }
    // 对方的原帖可以作为上文，但单向回复不能标成双方聊过。
    if (p.replyTo !== other) break;
    if (i === 1) kind = 'chat';
    if (!chatId(p.replyToPost) || p.replyToPost === last.id || p.replyToPost === id) break;
    id = p.replyToPost;
    at = p.postedAt;
    mine = !mine;
  }
  return detail ? { kind, lines } : { uid, kind };
}
