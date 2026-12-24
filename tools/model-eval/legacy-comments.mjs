// 归档 0.3.3 的评论基线，仅供离线对照，不随扩展发行。
// 只提供可以追问的问题。原文和检索结果不会自动写入草稿。
export function replyAngles(text, t) {
  const s = text.replace(/https?:\/\/\S+|@[\w_]+/gi, ' ').normalize('NFKC');
  if (/互[关關粉]|互相[关關]注|mutuals?\b|follow(?:ing|ed)? each other/i.test(s)) return [
    t('你说的交流，互关当天打个招呼也算，还是后来又聊过才算？', 'Do you count a quick hello on day one, or only conversations that continued later?'),
    t('后来还能聊起来的人，最早是因为哪条帖子认识的？', 'For the people who kept talking, which post started the conversation?'),
  ];
  if (/收藏|书签|書籤|bookmarks?/i.test(s)) return [
    t('有没有读者回来告诉你，收藏之后实际用上了哪一部分？', 'Has anyone come back to tell you which part they used after bookmarking it?'),
    t('大家最常收藏的内容，和最愿意留言聊的内容一样吗？', 'Do people comment on the same things they bookmark?'),
  ];
  if (/耗时|用时|延迟|\d\s*(?:毫秒|秒|ms\b)|latency|load time/i.test(s)) return [
    t('第一次跑和第二次跑，耗时差多少？', 'How much did the timing change between the first and second runs?'),
    t('如果把数据量翻一倍，最先慢下来的是哪一步？', 'If you doubled the amount of data, which step would slow down first?'),
  ];
  if (/\d+(?:\.\d+)?\s*%|转化率|留存率|retention|conversion/i.test(s)) return [
    t('方便说下这组数据一共统计了多少个样本吗？', 'How many observations went into this figure?'),
    t('把观察时间拉长一倍，结果还会这么明显吗？', 'Would the pattern hold over twice the observation period?'),
  ];
  if (/[?？]|怎么|如何|求助/.test(s)) return [
    t('你已经试过哪些办法，具体卡在哪一步？', 'What have you tried so far, and where did you get stuck?'),
    t('如果只能先解决一个问题，你最想先解决哪个？', 'If you could solve just one part first, which would it be?'),
  ];
  if (/步骤|先.+再|分组|做法|改成|first.+then|step \d/i.test(s)) return [
    t('第一次照着做，哪一步最容易出错？', 'Which step is easiest to get wrong on the first try?'),
    t('如果只保留一个步骤，你会留下哪一步？', 'If you kept just one step, which would it be?'),
  ];
  return [
    t('有没有一个具体的瞬间，让你开始这么想？', 'Was there a particular moment that led you to think this?'),
    t('有没有遇到过刚好相反的例子？当时有什么不同？', 'Have you seen the opposite happen? What was different then?'),
  ];
}

// 仅将有明确中文或英文线索的帖子纳入中英检索。链接、账号和纯数字不参与判断。
export function replyLanguage(text) {
  const s = text.replace(/https?:\/\/\S+|@[\w_]+/gi, ' ');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(s)) return '';
  if (/\p{Script=Han}/u.test(s)) return 'zh';
  return /\b(?:the|this|that|with|how|what|when|why|and|for|was|my|we|i|you|in|to|of|is|on|are|it|a|an|your|their|at|or|from|each|after|than|then|our|more|into|up|can|by|will|without)\b/i.test(s) ? 'en' : '';
}

const invite = /有关必回|回关必|互赞|关注.{0,8}(?:领|私信|福利|抽奖)|评论区.{0,6}(?:留|扣|打)|(?:互关|互粉).{0,8}(?:必回|交友|涨粉)|^(?:来|求)?互[关粉][！!。]*$/i;
const pitch = /\b(?:follow (?:for|and|me|us|back)|dm (?:me|for)|f4f|join (?:my|our)|drop your contact|(?:like|repost) and (?:share|follow|dm)|giveaway|link in (?:my )?bio|comment for|(?:visit|tap) my profile)\b/i;

export function commentPool(posts, source, owner, feedback, target, now = Date.now()) {
  if (!owner || source.viewerId !== owner) return [];
  const seen = new Set([source.text.trim()]);
  const candidates = [];
  for (const p of posts.filter((p) => p.viewerId === owner && p.uid !== owner && p.id !== source.id &&
    /^\d{1,25}$/.test(p.id) && p.postedAt <= now && p.postedAt >= now - 7 * 86400000 &&
    feedback[p.id] !== 'less' && p.text?.trim()).sort((a, b) => b.postedAt - a.postedAt)) {
    const text = p.text.trim();
    if (seen.has(text) || replyLanguage(text) !== target) continue;
    if (invite.test(text) || pitch.test(text)) continue;
    seen.add(text);
    candidates.push(p);
    if (candidates.length === 48) break;
  }
  return candidates;
}
