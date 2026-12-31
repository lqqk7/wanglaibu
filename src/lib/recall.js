// “凭记忆找”只对调用方筛过的本机足迹排序，不保存搜索词或索引。
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const filler = /^(?:之前|刚才|上次|看到|看过|记得|说过|好像|那个|一个|这条|那条|帖子|推文|作者|博主|关于|有个|什么|怎么|怎样|如何|为什么|哪些|可以|这个|有没有|有人|还有|已经|觉得|自己|一下|里面|时候|通过|就是|还是|或者|the|of|was|this|that|about|post|saw|for|how|and|with|from|what|when|some|who|you|can)$/i;
let segmenter;

export function memoryClues(input) {
  const authors = new Set();
  const text = normalize(normalize(input).replace(/(?<![\w@])@(\w{1,30})(?!\w)/g, (_, handle) => {
    authors.add(handle);
    return ' ';
  }));
  segmenter ??= new Intl.Segmenter('zh', { granularity: 'word' });
  const terms = new Set();
  // 保留用户主动分开的短词。中文分词有时会把「买断」「水碗」拆成没有辨识度的单字。
  for (const word of text.split(/[\s,，。、!?！？;；:：]+/u)) {
    if (/^(?:\p{Script=Han}|[\p{L}\p{N}+#_-]{2,12})$/u.test(word) && !filler.test(word)) terms.add(word);
    if (terms.size === 20) break;
  }
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (terms.size === 20) break;
    if (!isWordLike || filler.test(segment)) continue;
    if (segment.length > 1 || /\d/.test(segment)) terms.add(segment);
  }
  return { text, authors, terms: [...terms] };
}

export function memoryScope(items, { authors }) {
  return authors.size ? items.filter(p => authors.has(p.handle.toLowerCase())) : items;
}

const MIN_SCORE = .52;
const NEIGHBORS = 5;

// 每次只合并一批和上一批的最佳候选，不反复排序数千条，也不引用正文。
export function previewRanks(previous, batch) {
  return [...previous, ...batch].filter(p => Number.isFinite(p.score) && p.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score).slice(0, NEIGHBORS);
}

// 字面命中优先。语义仅补充得分足够且靠近首位的少量候选，不把相似度当成概率。
export function recallPosts(items, { text, terms }, ranks = []) {
  if (!text) return items.map(post => ({ post, reason: 'author' }));
  const allowed = new Set(items.map(p => p.id));
  const similar = new Map();
  let floor = MIN_SCORE;
  for (const { id, score } of ranks) {
    if (!allowed.has(id) || !Number.isFinite(score) || score < floor) continue;
    if (!similar.size) floor = Math.max(floor, score - .08);
    similar.set(id, score);
    if (similar.size === NEIGHBORS) break;
  }
  const frequency = new Map();
  const candidates = [];
  for (const post of items) {
    const fields = [post.text, post.name || '', post.handle].map(normalize);
    const exact = fields.some(s => s.includes(text));
    const hits = terms.filter(word => fields.some(s => s.includes(word)));
    const score = similar.get(post.id) || 0;
    if (!exact && !score && !hits.length) continue;
    for (const word of hits) frequency.set(word, (frequency.get(word) || 0) + 1);
    candidates.push({ post, hits, score, exact });
  }
  const weight = word => 1 + Math.log((items.length + 1) / (frequency.get(word) + 1));
  for (const c of candidates) {
    const clues = c.hits.reduce((sum, word) => sum + weight(word), 0);
    // 输入的线索可以出现在不同位置。语义结果陆续到达时，不能把这些确定命中挤下去。
    const all = terms.length >= 2 && c.hits.length === terms.length;
    c.reason = c.exact ? 'literal' : all ? 'all' : c.score ? 'similar' : 'clues';
    c.priority = c.exact ? 4 : all ? 3 : c.score ? 2 : 1;
    c.order = c.exact || all ? 0 : c.score || clues;
  }
  return candidates.sort((a, b) => b.priority - a.priority || b.order - a.order || b.post.seenAt - a.post.seenAt);
}
