import { ideas } from './discovery.js';
import { POST_KEEP } from './last-chat.js';
import { memoryClues, recallPosts } from './recall.js';

export const cleanFolder = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 60).trim() : '';
const fold = text => text.normalize('NFKC').toLowerCase();

// 正文只用于当前视图。收藏独立保留，给它加笔记不复制原帖，也不改变足迹的收藏标记。
export function ideaLibrary(ideas, trailItems, posts, viewer, now = Date.now()) {
  const rows = new Map(ideas.map(idea => [idea.id, { id: idea.id, idea }]));
  for (const post of trailItems) {
    if (!post.saved && !rows.has(post.id)) continue;
    const row = rows.get(post.id) || { id: post.id };
    row.post = post;
    row.saved = post.saved;
    rows.set(post.id, row);
  }
  for (const post of posts) {
    const row = rows.get(post?.id);
    if (!row || !viewer || post.viewerId !== viewer || !(post.postedAt <= now && post.postedAt > now - POST_KEEP)) continue;
    if (!row.post || (post.text || '').length > row.post.text.length) row.post = post;
  }
  return [...rows.values()];
}

export function filterIdeas(rows, query, status, folder) {
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  return rows.filter(({ idea, post, saved }) => {
    if (status === 'saved' && !saved) return false;
    if (status === 'open' && (!idea || idea.written)) return false;
    if (status === 'done' && !idea?.written) return false;
    if (folder !== null && (idea?.folder || '') !== folder) return false;
    if (!words.length) return true;
    const text = fold([idea?.folder, idea?.title, idea?.note, post?.text, post?.name, post?.handle && '@' + post.handle].join('\n'));
    return words.every(word => text.includes(word));
  });
}

// 旧灵感可能直接存了写作模板。复用三类提示，排除未编辑的通用笔记和题目中的固定问法。
const prompts = new Set(['zh', 'en'].flatMap(lang => ['', '互关', '互关交流'].flatMap(text =>
  ideas({ text }, null, lang).map(choice => choice.action))));
function topicText({ idea, post }) {
  const title = idea?.title
    .replace(/^「(.+)」，(?:我能怎么验证|我遇到过什么|换个条件会怎样)？$/u, '$1')
    .replace(/^(?:How could I test|What happened when I encountered|When might) “(.+)”(?: look different)?\?$/u, '$1');
  const note = prompts.has(idea?.note) ? '' : idea?.note;
  return [title, note, post?.text].filter(Boolean).join('\n').replace(/https?:\/\/\S+|@\w+/gi, ' ').trim();
}

export function ideaMatches(source, rows) {
  const others = rows.filter(row => row.id !== source.id);
  const posts = others.map(row => ({
    id: row.id, text: topicText(row), handle: '', seenAt: row.idea?.updatedAt || row.post?.seenAt, row,
  }));
  const clues = memoryClues(topicText(source));
  // 足迹搜索里的短词是用户主动输入的。这里从整段话自动取词，单个数字、代词和虚词常会误配。
  const incidental = /^(?:\d{1,2}|[我你他她它]们?[把在有也是要会都不和跟]?|推荐|分享|今天|昨天|最近|发现|这个|那个|一下|is|in|to|it|if|as|an|on|or|at|be|of|we|me|by|my|so|are|has|had|our|its|but|not|any|was|have|they|your|will|just|into)$/iu;
  clues.terms = clues.terms.filter(term => !incidental.test(term));
  const folder = source.idea?.folder;
  const sameFolder = row => !!folder && row.idea?.folder === folder;
  function rank(scores = []) {
    const matches = clues.text ? recallPosts(posts, clues, scores) : [];
    const found = new Set(matches.map(m => m.post.id));
    // 专题本身也是用户给出的线索，正文过期时仍可用。
    for (const post of posts) {
      if (sameFolder(post.row) && !found.has(post.id)) matches.push({ post, reason: 'folder', hits: [] });
    }
    return matches.map(({ post, reason, hits }) => ({ row: post.row, reason, hits }));
  }
  return { query: clues.text, posts: posts.filter(p => p.text).map(({ id, text }) => ({ id, text })), rank };
}

export function linkAndNotes(rows) {
  return rows.map(({ id, idea }) => ['https://x.com/i/status/' + id, idea?.note].filter(Boolean).join('\n')).join('\n\n');
}
