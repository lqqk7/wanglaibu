// 只在本机已加载的帖子中筛选。原文用于展示，所有归一化和评分都只在本轮生效。
const variants = {
  關: '关', 贊: '赞', 讚: '赞', 帳: '账', 號: '号', 區: '区', 見: '见', 認: '认', 識: '识', 評: '评', 論: '论',
  來: '来', 線: '线', 個: '个', 獎: '奖', 領: '领', 轉: '转', 發: '发', 開: '开', 項: '项', 獨: '独', 業: '业',
  實: '实', 測: '测', 統: '统', 計: '计', 後: '后', 滿: '满', 現: '现', 結: '结', 體: '体', 經: '经', 驗: '验',
  問: '问', 題: '题', 麼: '么', 嗎: '吗', 為: '为', 從: '从', 對: '对', 換: '换', 閱: '阅', 觀: '观', 點: '点',
  媽: '妈', 給: '给', 們: '们', 務: '务', 這: '这', 漲: '涨', 絲: '丝', 與: '与', 變: '变', 刪: '删', 調: '调',
  運: '运', 營: '营', 攝: '摄', 設: '设', 創: '创', 碼: '码', 數: '数', 據: '据', 寫: '写', 說: '说', 輸: '输',
};
const fold = (s) => s.normalize('NFKC').toLowerCase().replace(/[\u3400-\u9fff]/g, (c) => variants[c] || c);
const plain = (s) => s.replace(/https?:\/\/[^\s，。！？]+|@[a-z0-9_]+/gi, ' ').trim();
const compact = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '');

const topics = {
  'AI 工具': /\b(?:ai|llm|gpt\w*|chatgpt|qwen\w*|claude|gemini|deepseek|codex|webgpu|agent)\b|模型|大语言|智能体|人工智能|提示词|机器学习|生成式/,
  '独立开发': /独立开发|程序员|插件|扩展|开发者|写代码|产品上线|冷启动|用户访谈|indie hacker|saas/,
  '开源项目': /开源|github|gitlab|仓库|代码库|open.source/,
  '自媒体运营': /自媒体|创作|运营|粉丝|涨粉|互关|取关|留存|曝光|发帖|写作|选题|阅读量|转化率|订阅者/,
  '摄影与设计': /拍照|摄影|照片|镜头|拍摄|构图|曝光|设计|调色|排版|光圈|快门|插画|相机|figma/,
  '商业与创业': /商业|创业|收入|营收|用户访谈|客户|付费|定价|盈利|成本|利润|生意|startup|saas/,
  '生活观察': /生活|观察|今天|昨天|周末|妈妈|我妈|孩子|猫|狗|做饭|散步|通勤|家人|朋友说|旅行/,
};
function theme(topic) {
  if (Object.hasOwn(topics, topic)) return (s) => topics[topic].test(s);
  const words = fold(topic).split(/[\s,、;|]+/).filter(Boolean);
  return (s) => words.some((w) => s.includes(w));
}

function linkKey(link) {
  try {
    const url = new URL(link);
    if (!/^https?:$/.test(url.protocol)) return '';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href;
  } catch { return ''; }
}

const invite = /互(?:关|粉|赞|fo(?:llow)?|推|暖|访|助涨粉)|互助.{0,8}点赞|(?:转发|点赞|收藏|回复|评论)抽奖|回关|有关必回|有粉必回|关必回|交友帖|来交朋友|认识新朋友|交个朋友|扩列|涨粉群|扣个?1|打个?1|在线的?集合|关注.{0,8}(?:领取|福利|抽奖|私信|必回)|评论区.{0,8}(?:留下|报到|签到)|followback|follow4follow|f4f/;
const caution = /[「『“"”』」]|(?:别|不|反对|拒绝|停止|讨厌|所谓|禁止|不要).{0,6}(?:互|回关|关注)|真是|讽刺|可笑|难道|居然/;
const trials = /实测|复盘|统计了|统计过|对照|对比了|测试了|试了|测了|追踪了|记录了|访谈了|运行了|跑了|花了|做了\s*\d+\s*(?:次|轮|天)|\b(?:tested|compared|measured|benchmark|experiment)\b/;
const method = /先.{2,40}(?:然后|接着|再|最后)|把.{2,32}(?:换成|改成|调整|设为|放在|改为)|(?:解决办法|解决方法|具体步骤|做法是|步骤一|只需|可以试试)|\b(?:first .{2,70}then|step 1|how to)\b/;
const observation = /我(?:妈|爸|家|的孩子|女儿|儿子|朋友|同事).{0,25}(?:说|问|想|需要)|我发现|结果却|才发现|只剩|还剩|只留下|后来只|人中有|还在.{0,6}回复|发现.{2,32}(?:都|却|只有|没有|还|比|不)|原来.{2,30}(?:现在|后来|结果)|从.{1,16}(?:降到|降至|涨到|涨至|提高到|变成|缩短到)|\bi (?:noticed|found|learned|discovered)\b/;
const contrast = /(?:虽然|以为|原本|原来|本来|看似|翻倍|增加|减少).{1,50}(?:但|其实|却|结果|反而)|不是.{1,50}而是|完全相反|反过来|我不同意|我认为.{2,45}因为|\b(?:instead of|contrary to)\b/;
// 过程帖常只有“做了什么、接着怎么做”，不一定出现“教程”“实测”。
const steps = /(?:把|将|固定|我按|我用|我给|我在|我保存|我断开|先用|每次|前后).{2,50}(?:转成|分组|拆分|存下|列出|列成|对比|对齐|打乱|重启|检查|核对|验证|比对|试试|逐个|改用|再按|重新|即可|就按|盲评)|(?:试试|逐个|分别|改问|改用|检查|核对|比对|分组).{3,28}[,，。].{3,36}(?:就|发现|对比|回看|检查|改为|可以|结果)|\b(?:i switched|i replaced|i tried|i used|i built)\b/;
const ask = /[?？]|怎么|如何|为什么|请教|求助|有没有办法|能不能|怎么办|\b(?:how|why|what|can anyone)\b/;

// 邀请后仍有可独立阅读的内容时不收起。转述、缺上下文、图文和截断只做保守处理。
function inspect(post, match, feedback) {
  const raw = (post.text || '').slice(0, 600), text = fold(plain(raw)), flat = compact(text);
  const mark = feedback[post.id];
  const asking = ask.test(text) && flat.length >= (post.replyToPost ? 3 : 5);
  const observed = observation.test(text);
  const opposed = contrast.test(text);
  const tested = trials.test(text);
  const tip = method.test(text) || steps.test(text);
  const trading = invite.test(flat);
  const evidence = tested || observed || opposed || tip;
  const topic = match && match(text);
  const details = post.quoted || post.hasMedia || post.truncated || post.replyToPost || post.replyTo || raw.length >= 600 || caution.test(text);
  const pitch = /关注.{0,8}(?:领取|私信|福利|抽奖)|私信.{0,8}(?:领|发你)|评论区.{0,6}(?:打个?1|扣个?1)/.test(flat);
  const invitation = !details && trading && !/(怎么|如何|为什么|请教|求助|办法|判断)/.test(text) &&
    (!evidence || (pitch && !observed && !opposed && !tip && !/结果|用时|耗时|快了|慢了/.test(text))) && flat.length <= 44;
  let reason, quality;
  if (mark === 'less') reason = '你选择了少看此类';
  else if (mark === 'restore') { reason = '你恢复的帖子'; quality = 8; }
  else if (mark === 'useful') { reason = '你标记为有用'; quality = 9; }
  else if (invitation) reason = '主要是互动邀请';
  else if (tested && flat.length >= 9) { reason = '记录了实测或复盘'; quality = 5; }
  else if (tip) { reason = '提供了具体做法'; quality = 4; }
  else if (opposed) { reason = '提供了不同观点'; quality = 4; }
  else if (observed) { reason = '有场景和观察'; quality = 4; }
  else if (asking && (!trading || /怎么|如何|为什么|判断/.test(text))) { reason = '提出了具体问题'; quality = 3; }
  else if (topic && !trading && flat.length >= 6) { reason = '与你的主题相关'; quality = 2; }
  if (!reason) return null;
  const link = post.links?.[0] || raw.match(/https?:\/\/[^\s，。！？]+/)?.[0];
  const saved = post.views > 0 && post.bookmarks != null ? Math.min(0.5, 8 * post.bookmarks / (post.views + 150)) : 0;
  return { post, reason, text, flat, link: link ? linkKey(link) : '', topic, asking: asking && !evidence,
    score: quality ? quality + saved + (evidence && /\d/.test(flat) ? 0.25 : 0) : 0 };
}

// 只与入选的少量候选逐一比较，避免在整段历史里两两比对。
function fragments(row) {
  if (!row.grams) {
    const grams = new Set();
    for (let i = 1; i < row.flat.length; i++) grams.add(row.flat.slice(i - 1, i + 1));
    row.grams = grams;
  }
  return row.grams;
}
function overlap(a, b) {
  const xs = fragments(a), ys = fragments(b);
  const small = xs.size < ys.size ? xs : ys, large = small === xs ? ys : xs;
  let count = 0;
  for (const token of small) if (large.has(token)) count++;
  return { count, share: count / Math.max(1, small.size), similarity: 2 * count / Math.max(1, small.size + large.size) };
}

function compare(a, b) {
  const direct = a.post.replyToPost === b.post.id || b.post.replyToPost === a.post.id;
  const linked = a.link && a.link === b.link;
  if (a.flat && a.flat === b.flat && (!a.link || !b.link || linked)) return 'duplicate';
  const { count, share, similarity } = overlap(a, b);
  if (similarity >= 0.85 && count >= 8 && !(a.link && b.link && !linked) &&
      a.flat.match(/\d+|不|无|没|反对|相反|失败|成功|却/g)?.join() === b.flat.match(/\d+|不|无|没|反对|相反|失败|成功|却/g)?.join()) return 'duplicate';
  if (direct) return 3;
  if (linked) return 2;
  return count >= 4 && share >= 0.3 ? share : 0;
}

// 只用当前时间窗内的显式反馈小幅调整同主题排序。撤销后立即恢复，作者本人不受处罚。
function preferences(byId, feedback) {
  const weights = new Map();
  for (const [id, value] of Object.entries(feedback)) {
    const post = byId.get(id);
    if (!post || (value !== 'useful' && value !== 'less')) continue;
    const text = fold(plain((post.text || '').slice(0, 600)));
    for (const pattern of Object.values(topics)) {
      if (pattern.test(text)) weights.set(pattern, (weights.get(pattern) || 0) + (value === 'useful' ? 1 : -1));
    }
  }
  return (text) => {
    let bias = 0;
    for (const [pattern, weight] of weights) if (pattern.test(text)) bias += weight;
    return Math.max(-1, Math.min(1, bias)) * 0.75;
  };
}

const item = ({ post, reason }) => ({ post, reason, related: null, question: null });

export function discover(posts, { now = Date.now(), hours = 24, me = '', topic = '', feedback = {}, written, following, limit = 10 } = {}) {
  const byId = new Map(), match = topic.trim() ? theme(topic.trim()) : null;
  const windowMs = hours * 36e5;
  for (const p of posts) {
    if (!p?.id || (me && (p.viewerId !== me || p.uid === me)) || !(p.postedAt <= now && p.postedAt >= now - windowMs)) continue;
    if (!byId.has(p.id) || p.seenAt > byId.get(p.id).seenAt) byId.set(p.id, p);
  }
  const hidden = [], rows = [], preference = preferences(byId, feedback);
  for (const p of byId.values()) {
    const row = inspect(p, match, feedback);
    if (!row) continue;
    if (!row.score) { if (!match || row.topic) hidden.push(item(row)); continue; }
    row.score += preference(row.text) - (written?.has(p.id) ? 0.25 : 0) + 0.4 * (1 - (now - p.postedAt) / Math.max(1, windowMs));
    rows.push(row);
  }
  rows.sort((a, b) => b.score - a.score || b.post.postedAt - a.post.postedAt || a.post.id.localeCompare(b.post.id));
  const selected = [], authors = new Set(), consumed = new Set();
  // 仅在有新鲜、完整的关注名单时留探索位。只用已经有内容依据的帖子，不用凑数。
  const eligible = (r) => (!match || r.topic) && !consumed.has(r) && (!r.post.uid || !authors.has(r.post.uid));
  const explore = (r) => following && r.post.uid && !following.has(r.post.uid) && r.score >= 3.5;
  let duplicates = 0, reserved = following ? Math.min(2, Math.floor(limit / 5)) : 0;
  while (selected.length < limit) {
    const next = reserved > 0 && selected.length + reserved >= limit && rows.find((r) => eligible(r) && explore(r));
    const row = next || rows.find(eligible);
    if (!row) break;
    if (reserved && explore(row)) reserved--;
    const entry = item(row);
    let question, related, best = 0, bestRelated = 0;
    for (const other of rows) {
      if (row === other || consumed.has(other)) continue;
      const rank = compare(row, other);
      if (!rank) continue;
      if (rank === 'duplicate') {
        consumed.add(other);
        if (!match || other.topic) duplicates++;
      } else if (!row.asking && other.asking && rank > best) {
        question = other;
        best = rank;
      } else if (!other.asking && rank >= 0.55 && rank > bestRelated) {
        related = other;
        bestRelated = rank;
      }
    }
    consumed.add(row);
    authors.add(row.post.uid);
    selected.push(entry);
    if (question) { entry.question = question.post; consumed.add(question); }
    if (related) { entry.related = related.post; consumed.add(related); }
  }
  return { items: selected, hidden, total: byId.size, duplicates };
}

// 先取完整句或分句。没有合适停顿时，在词边界截断，避免把数字和单位拆开。
function headline(text, en) {
  const first = text.replace(/\s+/g, ' ').split(/[。！？?!]|\.\s/)[0].trim();
  const width = en ? 38 : 17;
  if (first.length <= width) return first;
  const part = first.slice(0, width + 1).match(/^(.{5,})[,，、；;：:]/u)?.[1];
  if (part) return part;
  let label = '';
  for (const { segment } of new Intl.Segmenter(en ? 'en' : 'zh', { granularity: 'word' }).segment(first)) {
    if (label.length + segment.length > width) break;
    label += segment;
  }
  return label.trim().replace(/[\s,，、；;：:]+$/u, '').replace(/\d+$/, '') + '…';
}

export function ideas(post, question, lang = 'zh') {
  const en = lang === 'en';
  const prompt = plain(question?.text || '');
  const text = prompt || plain(post.text || '');
  const source = fold(text);
  if (!prompt && /互关|互粉|mutual follow/.test(source) && /交流|来往|互动|聊天|回复|回覆|统计|留存|repl(?:y|ies)|talk/.test(source)) {
    return en ? [
      { title: 'How many mutuals still talk to me?', action: 'Pick one week of new mutuals. Count who still follows you and who exchanged replies with you in the past seven days. Note any gaps in your records.' },
      { title: 'What got us talking after we followed each other?', action: 'Find the earliest exchange you recorded. Describe the question or shared interest that kept the conversation going, without names or screenshots of private messages.' },
      { title: 'Can quiet connections still matter?', action: 'Compare one frequent exchange with a rare but useful one. What did each help you do?' },
    ] : [
      { title: '互关之后，还有多少人和我聊过天？', action: '选同一周认识的一批推友，分别数有多少人仍在互关、多少人最近七天与你双向回复。注明本机记录不完整的时段。' },
      { title: '从互关到聊起来，第一句话说了什么？', action: '翻出本机记录里最早的一次对话，看看当时在解决什么问题、为什么后来又聊了起来。分享前隐去身份信息。' },
      { title: '很少回复的推友，就一定不熟吗？', action: '对比一段高频寒暄和一次难得但有帮助的交流，写写各自给你带来了什么。' },
    ];
  }
  const subject = headline(text, en);
  const lead = subject && subject !== '…' ? (en ? '“' + subject + '”' : '「' + subject + '」') : (en ? 'this post' : '这个话题');
  const social = /互关|留存|取关|涨粉|新粉|回关|粉丝|follow(er|ing|s)?\b/.test(source);
  return en ? [
    { title: 'How could I test ' + lead + '?', action: social ? 'Pick a group from the same day. Count how many still follow you and how many exchanged replies with you in the last week.' : 'Try two approaches on the same example. Change just one thing and record the result and time for each.' },
    { title: 'What happened when I encountered ' + lead + '?', action: 'Find one note or screenshot. Describe what you expected, what happened and what you changed next. Remove identifying details.' },
    { title: 'When might ' + lead + ' look different?', action: 'Find a counterexample. Compare the audience, timing and constraints, then explain which difference could matter.' },
  ] : [
    { title: lead + '，我能怎么验证？', action: social ? '选同一天认识的一批推友，分别数一数还有多少人关注你、多少人最近一周与你双向回复。' : '用同一个案例试两种做法，只改变一个条件，分别记下耗时和实际结果。' },
    { title: lead + '，我遇到过什么？', action: '找一条当时的笔记或截图，写下预期、实际发生的事和后来的调整。公开前去掉身份信息。' },
    { title: lead + '，换个条件会怎样？', action: '找一个结果不同的例子，对照对象、时间和限制，指出哪项差异值得再验证。' },
  ];
}
