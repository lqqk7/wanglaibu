import { openComment } from './comments.js';
import { discover, ideas } from './discovery.js';
import { cleanFolder, filterIdeas, ideaLibrary, linkAndNotes } from './ideas.js';
import { initIdeaCompare } from './ideas-compare.js';
import { cleanTrail } from './trail.js';

const ID = /^\d{1,25}$/;
const listID = /^(?:(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/i\/lists\/)?(\d{4,25})\/?(?:[?#].*)?$/i;
const cleanText = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';
const idOf = (s) => typeof s === 'string' && ID.test(s) ? s : '';
const validTime = (t) => Number.isSafeInteger(t) && t > 0 && t <= 8640000000000000;
const postHref = (id) => 'https://x.com/i/status/' + id;
function publishedLink(value) {
  const match = cleanText(value, 300).match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:[a-z0-9_]+|i\/web)\/status\/(\d{1,25})\/?(?:[?#].*)?$/i);
  return match ? postHref(match[1]) : '';
}

// 与备份共用白名单。只存主动填写的笔记和出处编号，不延长原帖正文的保留时间。
export function normalizeReading(raw) {
  const result = { topic: cleanText(raw?.topic, 60), hours: [24, 72, 168].includes(raw?.hours) ? raw.hours : 24, lists: [], feedback: {}, ideas: [] };
  const seenLists = new Set(), seenIdeas = new Set();
  for (const item of Array.isArray(raw?.lists) ? raw.lists : []) {
    if (!idOf(item?.id) || item.id.length < 4 || seenLists.has(item.id)) continue;
    seenLists.add(item.id);
    result.lists.push({ id: item.id, topic: cleanText(item.topic, 60) });
  }
  for (const [id, pref] of Object.entries(raw?.feedback || {})) {
    if (ID.test(id) && ['less', 'useful', 'restore'].includes(pref)) result.feedback[id] = pref;
  }
  for (const item of Array.isArray(raw?.ideas) ? raw.ideas : []) {
    const title = cleanText(item?.title, 200);
    if (!idOf(item?.id) || !title || !validTime(item.at) || seenIdeas.has(item.id)) continue;
    seenIdeas.add(item.id);
    result.ideas.push({
      id: item.id, title, folder: cleanFolder(item.folder), note: cleanText(item.note, 4000), at: item.at, updatedAt: validTime(item.updatedAt) ? item.updatedAt : item.at,
      questionId: idOf(item.questionId), relatedId: idOf(item.relatedId), written: item.written === true, link: publishedLink(item.link),
    });
  }
  return result;
}

const topics = [
  ['', 'All topics', '使用体验 复盘', 'lessons learned'],
  ['AI 工具', 'AI tools', 'AI 工具 实测', 'AI tools comparison'],
  ['独立开发', 'Indie development', '独立开发 复盘', 'indie developer retrospective'],
  ['开源项目', 'Open source', '开源项目 使用体验', 'open source case study'],
  ['自媒体运营', 'Content creation', '内容创作 复盘', 'creator retrospective'],
  ['摄影与设计', 'Photography & design', '摄影 技巧', 'photography techniques'],
  ['商业与创业', 'Business & startups', '用户访谈 踩坑', 'customer interview mistakes'],
  ['生活观察', 'Everyday life', '生活 发现', 'everyday observations'],
];
const reasons = {
  '记录了实测或复盘': 'Test or retrospective', '提供了具体做法': 'Practical steps', '有场景和观察': 'Firsthand observation',
  '提出了具体问题': 'Specific question', '提供了不同观点': 'Another perspective', '与你的主题相关': 'Matches your topic',
  '你标记为有用': 'Marked as useful', '你恢复的帖子': 'Restored by you', '主要是互动邀请': 'Mainly asking for engagement',
  '你选择了少看此类': 'You chose to see less of this',
};

export function initReading({ $, el, locale, go, say, viewer, following, getPosts, getIdeaPosts, getCapture, enableCapture, openList, searchTools }) {
  const en = () => locale() === 'en-US';
  const t = (zh, english) => en() ? english : zh;
  const option = (value, textContent) => el('option', { value, textContent });
  const btn = (textContent, className, onclick) => el('button', { type: 'button', textContent, className, onclick });
  const link = (href, textContent) => el('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' });
  const stamp = (ms) => new Date(ms).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const titleFor = (topic) => (en() && topics.find(([term]) => term === topic)?.[1]) || topic || '全部主题';
  const current = () => idOf(viewer()?.viewerId);
  const store = chrome.storage.local;
  let owner = '', view = '', seq = 0, generation = 0, data = normalizeReading(), capture = false;
  let posts = [], initial = null, editor = null, language = '', shown = 30;
  let trailItems = [], ideaPosts = [], editingTrail = false;
  const live = (epoch) => epoch === generation && owner && owner === current();
  const permitted = saved => saved.consent && saved.wlbViewerId === owner;
  const error = () => t('本机读写失败，请重试。', 'Could not access local data. Try again.');
  const compare = initIdeaCompare({ $, el, t, btn, link, postHref, copyNotes, searchTools });
  const folderFilter = el('select', { id: 'ideaFolderFilter' });
  const folders = el('datalist', { id: 'ideaFolders' });
  const folder = el('input', { id: 'ideaFolder', type: 'text', maxLength: 60, autocomplete: 'off' });
  folder.setAttribute('list', folders.id);
  $('ideaSource').after(el('label', { id: 'ideaFolderLabel', htmlFor: folder.id }), folder, folders);
  $('ideaFilters').append(el('div', { className: 'pair' }, folderFilter, $('ideaFilter')));

  function localize() {
    language = locale();
    const labels = {
      readHeading: ['值得读', 'Picks'], readRefresh: ['刷新', 'Refresh'],
      readConsentNote: ['开启后，从你刷到的帖子中挑选实测、方法和观点。帖子只在本机保留 30 天，不会开启足迹。', 'Find experiments, tips and opinions in posts you browse. Posts stay on this device for 30 days. History stays off unless enabled separately.'],
      readEnable: ['开启「在火」记录', 'Enable Hot recording'], readApply: ['应用', 'Apply'],
      readSourcesTitle: ['找更多内容', 'Find more posts'],
      readSourcesNote: ['确认关键词后打开 X 搜索，或为当前主题保存列表。翻阅后点「刷新」。', 'Review the keywords before searching X, or save a list for this topic. Refresh after browsing.'],
      readSearch: ['搜索 X', 'Search X'], readListSave: ['保存列表', 'Save list'], readReset: ['重置推荐反馈', 'Reset feedback'],
      ideaHeading: ['灵感夹', 'Ideas'], ideaRead: ['去找灵感', 'Find ideas'], ideaCancel: ['返回', 'Back'],
      ideaTitleLabel: ['选题', 'Title'], ideaNoteLabel: ['我的笔记', 'My notes'], ideaDoneLabel: ['已写', 'Written'],
      ideaFolderLabel: ['专题（可选）', 'Topic (optional)'],
      ideaLinkLabel: ['成稿链接（可选）', 'Published X post (optional)'], ideaSave: ['保存灵感', 'Save idea'], ideaCopy: ['复制提纲', 'Copy outline'],
    };
    for (const [id, pair] of Object.entries(labels)) $(id).textContent = t(...pair);
    for (const [id, zh, english] of [
      ['readCustom', '自定义关键词，用空格分隔', 'Keywords separated by spaces'], ['readQuery', '搜索关键词', 'Search keywords'],
      ['readListUrl', 'X 列表链接或编号', 'X list URL or ID'], ['ideaSearch', '搜选题、笔记、原帖或作者', 'Search ideas, notes, posts or authors'],
      ['ideaNote', '写下自己的经历、证据或下一步…', 'Your experience, evidence or next step…'],
    ]) $(id).ariaLabel = $(id).placeholder = t(zh, english);
    folder.placeholder = t('输入新专题或选择已有专题', 'Type a new topic or pick one');
    folderFilter.ariaLabel = t('按专题筛选', 'Filter by topic');
    $('ideaLink').placeholder = 'https://x.com/…/status/…';
    $('readTopic').ariaLabel = t('主题', 'Topic');
    $('readHours').ariaLabel = t('时间范围', 'Time range');
    $('ideaFilter').ariaLabel = t('写作状态', 'Writing status');
    $('readTopic').replaceChildren(...topics.map(([topic]) => option(topic, titleFor(topic))), option('__custom', t('自定义…', 'Custom…')));
    $('readHours').replaceChildren(option('24', t('近 24 小时', 'Past 24 hours')), option('72', t('近 3 天', 'Past 3 days')), option('168', t('近 7 天', 'Past 7 days')));
    const filter = $('ideaFilter').value;
    $('ideaFilter').replaceChildren(option('', t('全部状态', 'All states')), option('open', t('待写', 'To write')),
      option('done', t('已写', 'Written')), option('saved', t('本机收藏', 'Saved')));
    $('ideaFilter').value = filter;
    if (initial) syncTopic();
  }
  function reset() {
    $('commentEditor')?.close();
    leaveIdeas();
    ++generation;
    ++seq;
    owner = view = '';
    data = normalizeReading();
    posts = [];
    initial = editor = null;
    shown = 30;
    capture = false;
    if ($('ideaEditor').open) $('ideaEditor').close();
    folderFilter.replaceChildren();
    folders.replaceChildren();
    editingTrail = false;
    $('ideaForm').reset();
    for (const id of ['readList', 'readLists', 'readHiddenList', 'ideaSource', 'ideaList', 'ideaAngles', 'ideaError', 'readCounts', 'readStatus', 'ideaStatus']) $(id).replaceChildren();
    for (const id of ['readTopic', 'readCustom', 'readQuery', 'readListUrl', 'ideaSearch', 'ideaFilter']) $(id).value = '';
    $('readHidden').ontoggle = null;
    showSources(false);
    $('readHidden').open = false;
    $('readControls').hidden = $('ideaControls').hidden = true;
    $('readCustomForm').hidden = true;
  }

  // 同一账号在多个侧栏同时打开时，锁内重读，避免一页的反馈覆盖另一页新写的笔记。
  async function change(apply) {
    const epoch = generation, key = 'reading_' + owner;
    if (!live(epoch)) return false;
    try {
      return await navigator.locks.request(key, async () => {
        if (!live(epoch)) return false;
        const saved = await store.get([key, 'consent', 'wlbViewerId']);
        if (!live(epoch) || !permitted(saved)) return false;
        const next = normalizeReading(saved[key]);
        apply(next);
        await store.set({ [key]: next });
        if (!live(epoch)) return false;
        ++seq;
        data = next;
        paint();
        return true;
      });
    } catch {
      if (live(epoch)) say(error(), true);
      return false;
    }
  }

  function syncTopic() {
    const preset = topics.find(([topic]) => topic === data.topic);
    $('readHours').value = String(data.hours);
    $('readTopic').value = preset ? data.topic : '__custom';
    $('readCustomForm').hidden = !!preset;
    $('readCustom').value = preset ? '' : data.topic;
    $('readQuery').value = preset ? preset[en() ? 3 : 2] : data.topic;
  }
  function sourceText(p) {
    const names = { home: t('首页', 'Home'), search: t('搜索', 'Search'), list: t('列表', 'List'), profile: t('个人页', 'Profile'), detail: t('帖子页', 'Post') };
    const list = (p.sources || []).map((s) => names[s]).filter(Boolean);
    return list.join(' · ') || t('来源未知', 'Unknown source');
  }
  function reference(p, label) {
    return el('div', { className: 'readRef' }, link(postHref(p.id), label + ' · ' + (p.name || '@' + p.handle)), p.text || t('查看原帖媒体', 'See media in the post'), p.truncated ? '…' : '');
  }
  const original = () => t('原帖', 'Source');
  const question = () => t('相关提问', 'Related question');
  const related = () => t('同题补充', 'Related post');
  function mark(id, pref) {
    return change((next) => { if (pref) next.feedback[id] = pref; else delete next.feedback[id]; });
  }
  function showSources(open) {
    $('readSources').hidden = !open;
    $('readSourcesTitle').ariaExpanded = String(open);
  }
  $('readSourcesTitle').onclick = () => showSources($('readSources').hidden);
  function findMore(p) {
    // 搜索框只填少量候选词，去掉网址和账号。用户还要确认后才访问 X。
    const text = p.text.replace(/https?:\/\/\S+|[@＠][\w_]+/gi, ' ');
    const words = [...new Intl.Segmenter(locale(), { granularity: 'word' }).segment(text)]
      .filter((w) => w.isWordLike && w.segment.length > 1 && !/^\d+$|^(怎么|什么|为什么|有人|一个|这个|如何|the|and|for|how|what|why|with)$/i.test(w.segment))
      .map((w) => w.segment);
    const query = [...new Set(words)].slice(0, 3).join(' ');
    showSources(true);
    $('readQuery').value = query.length > 60 || query.trim() === text.trim() ? '' : query;
    $('readQuery').focus();
    $('readQuery').select();
  }
  function comment(post) {
    const epoch = generation;
    if (!live(epoch) || post.viewerId !== owner) return;
    openComment({ post, sourceLink: link(postHref(post.id), post.name || '@' + post.handle), t, el, btn, live: () => live(epoch) });
  }
  function actionsFor(id, primary, secondary) {
    const extra = el('div', { id, className: 'btns readExtra', hidden: true }, ...secondary);
    const more = btn(t('更多', 'More'), 'readOptions', () => {
      extra.hidden = !extra.hidden;
      more.ariaExpanded = String(!extra.hidden);
    });
    more.ariaExpanded = 'false';
    more.setAttribute('aria-controls', id);
    return el('div', { className: 'readActions' }, el('div', { className: 'btns' }, ...primary, more), extra);
  }
  function entry(item, hidden) {
    const { post: p, reason } = item;
    const useful = data.feedback[p.id] === 'useful';
    let actions;
    if (hidden) actions = btn(t('恢复', 'Restore'), 'readRestore', () => mark(p.id, 'restore'));
    else {
      const liked = btn(useful ? t('撤销有用', 'Undo useful') : t('有用', 'Useful'), 'readUseful', () => mark(p.id, useful ? null : 'useful'));
      liked.ariaPressed = String(useful);
      actions = actionsFor('readActions-' + p.id, [
        p.text ? btn(t('写评论', 'Draft reply'), 'readReply', () => comment(p)) : null,
        btn(data.ideas.some((i) => i.id === p.id) ? t('编辑灵感', 'Edit idea') : t('收进专题', 'Save idea'), 'readIdea', () => edit(item)),
      ], [liked, btn(t('少看此类', 'See less'), 'readLess', () => mark(p.id, 'less')),
        btn(t('找相关', 'Search topic'), 'readMore', () => findMore(item.question || p))]);
    }
    const refs = [];
    if (!hidden && item.question) refs.push(reference(item.question, question()));
    if (!hidden && item.related) refs.push(reference(item.related, related()));
    const li = el('li', { className: 'hot' },
      el('div', { className: 'line' }, el('div', {}, el('strong', { textContent: p.name || '@' + p.handle }),
        el('small', { textContent: sourceText(p) + ' · ' + stamp(p.postedAt) })), link(postHref(p.id), t('看原帖', 'Open post'))),
      el('p', { className: 'text', textContent: (p.text || t('打开原帖查看媒体', 'Open the post to see media')) + (p.truncated ? '…' : '') }),
      el('p', { className: 'readWhy', textContent: en() ? reasons[reason] || 'Topic match' : reason }),
      refs.length ? el('details', { className: 'readRelated' },
        el('summary', {}, t('相关帖子', 'Related posts') + ' · ' + refs.length), ...refs) : null,
      actions);
    li.dataset.id = p.id;
    return li;
  }

  function renderLists() {
    $('readLists').replaceChildren(...data.lists.map(({ id, topic }) => {
      const scan = btn(t('翻一遍', 'Scan list'), 'readScan', async () => {
        const epoch = generation;
        if (!live(epoch)) return;
        await openList(id);
        if (live(epoch) && view === 'read') await render('read');
      });
      scan.disabled = !capture;
      return el('li', {}, el('span', {}, titleFor(topic), ' · ', link('https://x.com/i/lists/' + id, id)), scan,
        btn(t('移除', 'Remove'), 'readRemove', () => change((next) => { next.lists = next.lists.filter((l) => l.id !== id); })));
    }));
  }

  function paintRead() {
    $('readControls').hidden = false;
    $('readStatus').textContent = t('本机筛选，每次最多 10 条', 'Up to 10 local picks');
    $('readConsent').hidden = capture;
    $('readEnable').disabled = false;
    $('readFeedback').hidden = !Object.keys(data.feedback).length;
    renderLists();
    const written = new Set(data.ideas.filter((row) => row.written).map((row) => row.id));
    const result = discover(posts, {
      me: owner, now: Date.now(), hours: data.hours, topic: data.topic, feedback: data.feedback,
      following: following?.() ?? null, written, limit: 10,
    });
    const { items, total, hidden, duplicates = 0 } = result;
    const added = posts.reduce((sum, p) => sum + !initial.has(p.id), 0);
    const extra = added ? t('本次新增 ' + added + ' 条 · ', added + ' new · ') : '';
    const merged = duplicates ? t(' · 合并 ' + duplicates + ' 条', ' · ' + duplicates + ' merged') : '';
    $('readCounts').textContent = extra + t(total + ' 条中入选 ' + items.length + ' 条', items.length + ' of ' + total + ' picked') + merged;
    $('readList').replaceChildren(...items.map((item) => entry(item, false)));
    if (!items.length) {
      const empty = !posts.length
        ? capture ? t('还没有帖子。去 X 浏览一会儿，或打开「找更多内容」搜索后刷新。', 'No posts yet. Browse X or use “Find more posts”, then refresh.') : t('还没有已记录的帖子。', 'No recorded posts yet.')
        : !total ? t('这段时间内没有候选帖子，试试扩大时间范围。', 'No candidates in this time range. Try a longer period.')
          : t('暂时没有入选的帖子，试试其他主题或查看已收起的帖子。', 'No picks yet. Try a different topic or review hidden posts.');
      $('readList').append(el('li', { className: 'empty', textContent: empty }));
    }
    $('readHiddenToggle').textContent = t('已收起', 'Hidden') + ' · ' + hidden.length;
    $('readHidden').hidden = !hidden.length;
    // 未展开时不绘制大量被收起的帖子。
    $('readHiddenList').replaceChildren();
    const showHidden = () => {
      const list = $('readHiddenList');
      if (!$('readHidden').open || list.childElementCount) return;
      const appendHidden = () => {
        moreRow.remove();
        const start = list.childElementCount;
        list.append(...hidden.slice(start, start + 30).map((item) => entry(item, true)));
        if (start + 30 < hidden.length) list.append(moreRow);
      };
      const moreRow = el('li', {}, btn(t('显示更多', 'Show more'), 'wide', appendHidden));
      appendHidden();
    };
    $('readHidden').ontoggle = showHidden;
    showHidden();
  }

  function refs(row) {
    const group = el('div', { className: 'readLinks' }, link(postHref(row.id), original()));
    if (row.questionId) group.append(link(postHref(row.questionId), question()));
    if (row.relatedId) group.append(link(postHref(row.relatedId), related()));
    if (row.link) group.append(link(row.link, t('成稿', 'Published post')));
    return group;
  }
  function copy(row) {
    const lines = [row.title, row.note, postHref(row.id), ...[row.questionId, row.relatedId].filter(Boolean).map(postHref), row.link].filter(Boolean);
    return writeText(lines.join('\n\n'), t('提纲已复制', 'Outline copied'), $('ideaEditor').open ? $('ideaError') : null);
  }
  function copyNotes(rows, status) {
    return writeText(linkAndNotes(rows), rows.some(row => row.idea?.note)
      ? t('已复制原帖链接和笔记', 'Links and notes copied') : t('已复制原帖链接', 'Links copied'), status);
  }
  async function writeText(text, msg, status) {
    const epoch = generation;
    if (!live(epoch)) return;
    let failed = false;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      failed = true;
      msg = t('复制失败，请重试。', 'Copy failed. Try again.');
    }
    if (!live(epoch)) return;
    if (status) status.textContent = msg;
    else say(msg, failed);
  }

  function paintIdeas() {
    $('ideaControls').hidden = false;
    const library = ideaLibrary(data.ideas, trailItems, ideaPosts, owner);
    const counts = new Map();
    for (const { idea } of library) {
      const name = idea?.folder || '';
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    const prev = folderFilter.value;
    // 全部专题用空值，未分类用单个空格。用户输入的专题名称已经去除两端空白。
    folderFilter.replaceChildren(option('', t('全部专题', 'All topics') + ' · ' + library.length),
      ...[...counts].map(([name, count]) => option(name || ' ', (name || t('未分类', 'Unsorted')) + ' · ' + count)));
    if (prev && counts.has(prev.trim())) folderFilter.value = prev;
    const rows = filterIdeas(library, $('ideaSearch').value, $('ideaFilter').value, folderFilter.value ? folderFilter.value.trim() : null);
    const pending = data.ideas.filter((row) => !row.written).length;
    $('ideaFilters').hidden = !library.length;
    $('ideaStatus').textContent = t('待写 ' + pending + ' · 已写 ' + (data.ideas.length - pending), pending + ' to write · ' + (data.ideas.length - pending) + ' written') +
      (library.length > data.ideas.length ? t(' · 仅收藏 ', ' · Saved only ') + (library.length - data.ideas.length) : '');
    const list = $('ideaList');
    list.replaceChildren(...rows.slice(0, shown).map((entry) => {
      const { id, post, idea: row } = entry;
      const links = refs(row || { id });
      links.append(btn(row?.note ? t('复制链接和笔记', 'Copy link & notes') : t('复制链接', 'Copy link'), 'ideaCopyNotes', () => copyNotes([entry])));
      const editButton = row
        ? btn(t('编辑', 'Edit'), 'ideaEdit', () => edit(post ? { post } : null, row, !!post && !post.viewerId))
        : btn(t('收进专题', 'Save idea'), 'ideaCollect', () => edit({ post }, null, true));
      const match = btn(t('找相似', 'Find similar'), 'ideaSimilar', () => compare.show(entry, library, owner));
      const actions = row ? actionsFor('ideaActions-' + id, [editButton, match], ideaActions(row, entry.saved))
        : el('div', { className: 'readActions' }, el('div', { className: 'btns' }, editButton, match));
      const card = el('li', { className: 'hot' },
        el('div', { className: 'line' },
          el('b', { className: !row || row.written ? 'off' : 'up' }, !row ? t('仅收藏', 'Saved only') : row.written ? t('已写', 'Written') : t('待写', 'To write')),
          row?.folder && el('span', { className: 'ideaTopic' }, row.folder),
          el('small', {}, stamp(row?.at || post.seenAt))),
        row && el('h2', { className: 'text' }, row.title),
        post && el('p', { className: 'ideaExcerpt' }, el('strong', {}, '@' + post.handle + ' '), post.text || t('查看原帖媒体', 'Open media')),
        row?.note && el('p', { className: 'readNotes' }, row.note), links, actions);
      card.dataset.id = id;
      return card;
    }));
    if (rows.length > shown) list.append(el('li', {}, btn(t('显示更多', 'Show more'), 'wide', () => { shown += 30; paintIdeas(); })));
    if (!rows.length) list.append(el('li', { className: 'empty', textContent: library.length
      ? t('没有匹配的灵感。', 'No matching ideas.')
      : t('在「值得读」或「足迹」里选一条帖子收进专题。本机收藏也会显示在这里。', 'Save an idea from Picks or History. Saved posts appear here too.') }));
  }
  function ideaActions(row, saved) {
    const label = saved ? t('删除灵感', 'Delete idea') : t('删除', 'Delete');
    const remove = btn(label, 'ideaDelete danger', async () => {
      if (!remove.dataset.confirm) {
        remove.dataset.confirm = '1';
        remove.textContent = t('确认删除', 'Confirm deletion');
        return;
      }
      const ok = await change((next) => { next.ideas = next.ideas.filter((i) => i.id !== row.id); });
      if (ok && saved) say(t('已删除灵感，本机收藏仍保留。', 'Idea deleted. The post is still in Saved.'));
    });
    remove.onblur = () => { delete remove.dataset.confirm; remove.textContent = label; };
    const toggle = btn(row.written ? t('改回待写', 'Mark unwritten') : t('标为已写', 'Mark written'), 'ideaWritten', () => change((next) => {
      const item = next.ideas.find((i) => i.id === row.id);
      if (item) { item.written = !item.written; item.updatedAt = Date.now(); }
    }));
    return [btn(t('复制提纲', 'Copy outline'), 'ideaCopy', () => copy(row)), toggle, remove];
  }

  // 从足迹弹出编辑框，保留原有查询、滚动位置和搜索结果。重读账号下的最新记录。
  async function openIdea(post, viewerId) {
    if (!idOf(post?.id) || !idOf(viewerId) || viewerId !== current() || $('ideaEditor').open) return;
    if (owner !== viewerId) reset();
    if (language !== locale()) localize();
    owner = viewerId;
    view = '';
    const seqNo = ++seq, epoch = generation, key = 'reading_' + owner, trailKey = 'wlbTrail:' + owner;
    try {
      const saved = await store.get([key, trailKey, 'consent', 'wlbViewerId']);
      if (seqNo !== seq || !live(epoch) || $('view-trail').hidden || !permitted(saved)) return;
      const source = cleanTrail(saved[trailKey], true).items.find(p => p.id === post.id);
      if (!source) return say(t('这条足迹已移除。', 'This post is no longer in History.'), true);
      data = normalizeReading(saved[key]);
      edit({ post: source }, null, true);
    } catch {
      if (seqNo === seq && live(epoch)) say(error(), true);
    }
  }
  function edit(item, existing, fromTrail = false) {
    if (!live(generation)) return;
    const row = existing || data.ideas.find((i) => i.id === item.post.id);
    const post = item?.post;
    editingTrail = fromTrail;
    editor = row || { id: post.id, questionId: idOf(item.question?.id), relatedId: idOf(item.related?.id) };
    $('ideaEditorHeading').textContent = row ? t('编辑灵感', 'Edit idea') : t('收进专题', 'Save idea');
    $('ideaError').textContent = '';
    $('ideaSource').replaceChildren(...(post ? [reference(post, original())] : [refs(row)]));
    if (item?.question) $('ideaSource').append(reference(item.question, question()));
    if (item?.related) $('ideaSource').append(reference(item.related, related()));
    folders.replaceChildren(...[...new Set(data.ideas.map(i => i.folder).filter(Boolean))].map(name => option(name, name)));
    folder.value = row?.folder || '';
    $('ideaTitle').value = row?.title || '';
    $('ideaNote').value = row?.note || '';
    $('ideaLink').value = row?.link || '';
    $('ideaDone').checked = !!row?.written;
    $('ideaAngles').replaceChildren();
    if (post) {
      const choices = ideas(post, item.question, en() ? 'en' : 'zh');
      const labels = [t('做个实测', 'Test it'), t('讲段经历', 'Tell a story'), t('换个角度', 'Rethink it')];
      // 新收藏的笔记留白。可主动选一个写作角度，再点一次可回到自己的想法。
      if (!row) $('ideaTitle').value = choices[0].title;
      const own = { title: $('ideaTitle').value, action: $('ideaNote').value };
      let selected = -1;
      choices.forEach((_, index) => {
        const button = btn(labels[index], 'ideaAngle', () => {
          Object.assign(choices[selected] || own, { title: $('ideaTitle').value, action: $('ideaNote').value });
          selected = selected === index ? -1 : index;
          const choice = choices[selected] || own;
          $('ideaTitle').value = choice.title.slice(0, 200);
          $('ideaNote').value = choice.action.slice(0, 4000);
          for (const b of $('ideaAngles').children) b.ariaPressed = String(selected >= 0 && b === button);
        });
        button.ariaPressed = 'false';
        $('ideaAngles').append(button);
      });
    }
    $('ideaEditor').showModal();
    $('ideaEditor').scrollTop = 0;
  }
  function readEditor() {
    return { ...editor, title: $('ideaTitle').value.trim(), folder: cleanFolder(folder.value), note: $('ideaNote').value.trim(),
      written: $('ideaDone').checked, link: publishedLink($('ideaLink').value) };
  }
  $('ideaCopy').onclick = () => copy(readEditor());
  $('ideaCancel').onclick = () => $('ideaEditor').close();
  // close 事件异步送达，快速重开时不能清掉下一份编辑状态。
  $('ideaEditor').onclose = () => {
    if ($('ideaEditor').open) return;
    editor = null;
    editingTrail = false;
    $('ideaForm').reset();
    for (const id of ['ideaFolders', 'ideaAngles', 'ideaSource']) $(id).replaceChildren();
  };
  $('ideaForm').onsubmit = async (ev) => {
    ev.preventDefault();
    if (!editor || !live(generation)) return;
    const row = readEditor();
    if (!row.title) return $('ideaError').textContent = t('请填写选题。', 'Enter a title.');
    if ($('ideaLink').value.trim() && !row.link) return $('ideaError').textContent = t('请填写有效的 X 帖子链接。', 'Enter a valid X post URL.');
    const editing = editor;
    $('ideaSave').disabled = true;
    const ok = await change((next) => {
      const now = Date.now();
      next.ideas = [{ ...row, at: row.at || now, updatedAt: now }, ...next.ideas.filter((i) => i.id !== row.id)];
    });
    $('ideaSave').disabled = false;
    if (editing !== editor) return;
    if (!ok) return $('ideaError').textContent = error();
    $('ideaEditor').close();
    say(t('已存入灵感夹', 'Saved to Ideas'));
  };

  function paint() {
    if (!live(generation)) return;
    if (view === 'ideas') paintIdeas();
    if (view === 'read') paintRead();
  }
  function leaveIdeas() {
    if (view !== 'ideas') return;
    ++seq;
    view = '';
    compare.close();
    trailItems = [];
    ideaPosts = [];
    $('ideaList').replaceChildren();
    $('ideaControls').hidden = true;
  }
  function sources(raw, ids) {
    return cleanTrail(raw, true).items.filter(post => post.saved || ids.has(post.id));
  }
  // 另一侧栏删除足迹时，正在查看的对照、编辑器和模型缓存也要释放相应的正文。
  store.onChanged.addListener(changes => {
    if (!owner) return;
    if ((changes.consent && !changes.consent.newValue) || (changes.wlbViewerId && changes.wlbViewerId.newValue !== owner)) {
      reset();
      searchTools?.release();
      return;
    }
    const reading = changes['reading_' + owner];
    if (reading && view === 'ideas') {
      const next = normalizeReading(reading.newValue);
      const byId = new Map(next.ideas.map(i => [i.id, i]));
      if (normalizeReading(reading.oldValue).ideas.some(i => i.title !== byId.get(i.id)?.title || i.note !== byId.get(i.id)?.note)) {
        compare.close();
        searchTools?.release();
      }
      data = next;
      paint();
    }
    const trail = changes['wlbTrail:' + owner];
    if (!trail || (view !== 'ideas' && !editingTrail)) return;
    const ids = new Set(data.ideas.map(i => i.id));
    if (editingTrail && editor) ids.add(editor.id);
    const next = sources(trail.newValue, ids);
    if (editingTrail && editor && !next.some(p => p.id === editor.id)) {
      $('ideaSource').replaceChildren(refs(editor));
      $('ideaAngles').replaceChildren();
      editingTrail = false;
    }
    if (view !== 'ideas') return;
    const byId = new Map(next.map(p => [p.id, p]));
    if (trailItems.length === next.length && trailItems.every(p => {
      const item = byId.get(p.id);
      return item && p.saved === item.saved && p.text === item.text && p.name === item.name && p.handle === item.handle;
    })) return;
    compare.close();
    if (trailItems.some(p => !byId.has(p.id))) searchTools?.release();
    trailItems = next;
    paint();
  });
  async function render(nextView) {
    const id = current();
    if (id !== owner) reset();
    const changedLanguage = language !== locale();
    if (changedLanguage) { compare.close(); localize(); }
    view = nextView;
    const seqNo = ++seq, key = 'reading_' + id;
    const status = view === 'read' ? $('readStatus') : $('ideaStatus');
    $('readRefresh').disabled = !id;
    if (!id) {
      status.textContent = t('请先登录 X。', 'Sign in to X first.');
      return;
    }
    owner = id;
    const epoch = generation;
    if (!status.textContent) status.textContent = t('正在读取本机记录…', 'Reading local posts…');
    try {
      const trailKey = 'wlbTrail:' + id;
      const [saved, enabled, localPosts] = await Promise.all([
        store.get([key, 'consent', 'wlbViewerId', ...(view === 'ideas' ? [trailKey] : [])]), getCapture(), view === 'read' ? getPosts(id) : null,
      ]);
      if (seqNo !== seq || !live(epoch)) return;
      if (!permitted(saved)) return reset();
      const next = normalizeReading(saved[key]);
      const refreshTopic = !initial || next.topic !== data.topic || next.hours !== data.hours;
      data = next;
      if (view === 'ideas') {
        const ids = new Set(next.ideas.map(i => i.id));
        // 异步取「在火」正文期间，足迹可能被清空。此后不能再回写旧的足迹快照。
        trailItems = sources(saved[trailKey], ids);
        let local = [];
        try {
          if (ids.size) local = await getIdeaPosts(id, ids);
        } catch {
          if (seqNo === seq && live(epoch)) say(t('部分原帖读取失败，已保留笔记和链接。', 'Some posts could not be read. Notes and links are still available.'), true);
        }
        if (seqNo !== seq || !live(epoch)) return;
        ideaPosts = local;
      }
      capture = enabled;
      if (localPosts) {
        posts = localPosts;
        if (!initial) initial = new Set(posts.map((p) => p.id));
      }
      if (refreshTopic) syncTopic();
      paint();
    } catch {
      if (seqNo === seq && live(epoch)) status.textContent = error();
    }
  }
  $('readRefresh').onclick = () => render('read');
  $('readEnable').onclick = async () => {
    const epoch = generation;
    if (!live(epoch)) return;
    $('readEnable').disabled = true;
    try {
      await enableCapture();
      if (live(epoch)) await render(view);
    } catch {
      if (live(epoch)) say(error(), true);
    } finally { $('readEnable').disabled = false; }
  };
  $('readTopic').onchange = async () => {
    const topic = $('readTopic').value;
    if (topic === '__custom') {
      $('readCustomForm').hidden = false;
      $('readCustom').focus();
    } else if (await change((next) => { next.topic = topic; })) syncTopic();
  };
  $('readHours').onchange = () => {
    const hours = Number($('readHours').value);
    change((next) => { next.hours = hours; });
  };
  $('readCustomForm').onsubmit = async (e) => {
    e.preventDefault();
    const topic = $('readCustom').value.trim();
    if (!topic) return say(t('请输入关键词。', 'Enter keywords.'), true);
    if (await change((next) => { next.topic = topic; })) syncTopic();
  };
  $('readSearchForm').onsubmit = async (e) => {
    e.preventDefault();
    const query = $('readQuery').value.trim();
    if (!query || !live(generation)) return;
    await chrome.tabs.create({ url: 'https://x.com/search?q=' + encodeURIComponent(query) }).catch(() => say(t('打不开 X 搜索。', 'Could not open X search.'), true));
  };
  $('readListForm').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('readListUrl').value.trim().match(listID)?.[1];
    if (!id) return say(t('请粘贴 X 列表链接或编号。', 'Paste an X list URL or number.'), true);
    if (await change((next) => { next.lists = [{ id, topic: next.topic }, ...next.lists.filter((l) => l.id !== id)]; })) $('readListUrl').value = '';
  };
  $('readReset').onclick = () => change((next) => { next.feedback = {}; });
  $('ideaRead').onclick = () => go('read', true);
  folderFilter.onchange = $('ideaFilter').onchange = $('ideaSearch').oninput = () => { shown = 30; paintIdeas(); };
  localize();
  return { render, reset, openIdea, leaveIdeas };
}
