import { memoryClues, memoryScope, previewRanks, recallPosts } from './recall.js';
import { directReplies, replyFor, answersItem, reminderTime } from './inbox-data.js';

// 足迹只使用进入过可视区的帖子。与「在火」收到的整页接口数据分开保存。
const DAY = 864e5;
const ID = /^\d{1,25}$/;
const HANDLE = /^\w{1,30}$/;
const PIN_LIMIT = 500;
const types = ['photo', 'video', 'long', 'link'];
const clip = (s, n) => typeof s === 'string' ? s.slice(0, n) : '';
const pinned = (p) => p.saved || p.later;
const keyFor = (viewer) => 'wlbTrail:' + viewer;

function cleanPost(p) {
  if (!ID.test(p?.id) || !HANDLE.test(p.handle || '')) return null;
  return {
    id: String(p.id), handle: String(p.handle), name: clip(p.name, 100), text: clip(p.text, 800),
    types: types.filter((k) => Array.isArray(p.types) && p.types.includes(k)),
  };
}

function cleanPosition(pos) {
  if (!ID.test(pos?.id) || !HANDLE.test(pos.handle || '') || !Number.isFinite(pos.offset)) return null;
  return { id: String(pos.id), handle: String(pos.handle), offset: Math.min(1, Math.max(0, pos.offset)) };
}

function trimItems(items, now) {
  let ordinary = 0, pins = 0;
  return items.sort((a, b) => b.seenAt - a.seenAt).filter((p) => {
    if (pinned(p)) return ++pins <= PIN_LIMIT;
    return now - Math.max(p.seenAt, p.repliedAt || 0) < 30 * DAY && ++ordinary <= 2000;
  });
}

// 导入备份不能代替本人授权。只有读取已存在的本地设置才使用 local=true。
export function cleanTrail(value, local = false, now = Date.now()) {
  const items = new Map();
  const past = at => Number.isSafeInteger(at) && at > 0 && at <= now;
  for (const row of Array.isArray(value?.items) ? value.items : []) {
    const post = cleanPost(row);
    if (!post || !Number.isSafeInteger(row.seenAt) || row.seenAt <= 0 || row.seenAt > now || items.has(post.id)) continue;
    if (row.manual === true) post.manual = true;
    if (ID.test(row.uid)) post.uid = String(row.uid);
    if (row.later) {
      post.laterAt = past(row.laterAt) ? row.laterAt : row.seenAt;
      if (past(row.reopenedAt)) post.reopenedAt = row.reopenedAt;
      if (local && Number.isSafeInteger(row.remindAt) && row.remindAt > 0 && row.remindAt <= now + 2 * DAY) {
        post.remindAt = row.remindAt;
        if (row.notified === row.remindAt) post.notified = row.notified;
      }
    } else if (past(row.repliedAt) && row.repliedAt > now - 30 * DAY) {
      post.repliedAt = row.repliedAt;
      if (row.byHand) post.byHand = true;
    }
    items.set(post.id, { ...post, seenAt: row.seenAt, saved: !!row.saved, later: !!row.later, position: cleanPosition(row.position) });
  }
  const data = {
    enabled: local && value?.enabled === true, dim: value?.dim === true, keywords: clip(value?.keywords, 300),
    items: trimItems([...items.values()], now),
  };
  if (local && typeof value?.laterButton === 'boolean') data.laterButton = value.laterButton;
  if (local && Array.isArray(value?.ignored)) {
    data.ignored = value.ignored.filter(row => ID.test(row?.id) && past(row?.at) && row.at > now - 7 * DAY)
      .slice(-500).map(row => ({ id: String(row.id), at: row.at }));
  }
  return data;
}

export function updateTrail(value, msg, now = Date.now()) {
  const data = cleanTrail(value, true, now);
  const byId = new Map(data.items.map((p) => [p.id, p]));
  const remember = (row, manual = false) => {
    const p = cleanPost(row);
    if (!p) return;
    const old = byId.get(p.id);
    if (old?.text.length > p.text.length) p.text = old.text;
    if (old) p.types = [...new Set([...old.types, ...p.types])];
    const item = { saved: false, later: false, position: null, ...old, ...p, seenAt: manual && old ? old.seenAt : now };
    if (manual && !old) item.manual = true;
    if (!manual) delete item.manual;
    if (ID.test(row.uid)) item.uid = String(row.uid);
    byId.set(p.id, item);
  };
  const finish = (item, at, byHand = false) => {
    item.later = false;
    delete item.remindAt;
    delete item.notified;
    delete item.laterAt;
    delete item.reopenedAt;
    item.repliedAt = at;
    item.byHand = byHand;
  };
  switch (msg.action) {
    case 'enable': data.enabled = msg.value === true; break;
    case 'laterButton': data.laterButton = msg.value === true; break;
    case 'dim': data.dim = msg.value === true; break;
    case 'keywords': data.keywords = clip(msg.value, 300); break;
    case 'record': {
      if (!data.enabled) return data;
      for (const row of msg.rows || []) remember(row);
      const root = byId.get(msg.root);
      const position = cleanPosition(msg.position);
      if (root && position) root.position = position;
      break;
    }
    case 'later':
    case 'saved': {
      if (msg.value === true && msg.action === 'later' && msg.post?.id === msg.id) remember(msg.post, true);
      const item = byId.get(msg.id);
      if (!item) throw new Error('missing');
      if (!pinned(item) && msg.value && data.items.filter(pinned).length >= PIN_LIMIT) throw new Error('full');
      if (msg.action === 'later' && item.later !== msg.value) {
        if (msg.value) {
          item.laterAt = now;
          if (item.repliedAt || msg.reopen) item.reopenedAt = now;
          delete item.repliedAt;
          delete item.byHand;
          if (data.ignored) data.ignored = data.ignored.filter(p => p.id !== msg.id);
        } else {
          delete item.remindAt;
          delete item.notified;
          delete item.laterAt;
          delete item.reopenedAt;
        }
      }
      item[msg.action] = msg.value === true;
      if (!pinned(item) && item.manual && !item.repliedAt) byId.delete(item.id);
      break;
    }
    case 'remind': {
      const item = byId.get(msg.id);
      if (!item?.later) throw new Error('missing');
      const at = reminderTime(msg.choice, now);
      if (at) item.remindAt = at;
      else if (msg.choice === 'cancel') delete item.remindAt;
      else throw new Error('expired');
      delete item.notified;
      break;
    }
    case 'notified':
      for (const [id, at] of msg.delivered) {
        const item = byId.get(id);
        if (item?.later && item.remindAt === at && at <= now) item.notified = at;
      }
      break;
    case 'answered': {
      if (!byId.has(msg.id) && msg.post?.id === msg.id) remember(msg.post, true);
      const item = byId.get(msg.id);
      if (!item) throw new Error('missing');
      finish(item, now, true);
      break;
    }
    case 'archive': {
      const sent = directReplies(msg.viewer, msg.rows, now);
      for (const id of sent.keys()) {
        const item = byId.get(id);
        if (!item?.later) continue;
        const reply = replyFor(sent, item);
        if (answersItem(reply, item)) finish(item, reply.postedAt);
      }
      break;
    }
    case 'ignore': {
      if (!ID.test(msg.id)) throw new Error('missing');
      data.ignored = (data.ignored || []).filter(p => p.id !== msg.id);
      if (msg.value) data.ignored.push({ id: msg.id, at: now });
      data.ignored = data.ignored.slice(-500);
      break;
    }
    case 'remove': byId.delete(msg.id); break;
    case 'clear':
      for (const p of data.items) if (msg.all || !pinned(p)) byId.delete(p.id);
      if (msg.all) delete data.ignored;
      break;
  }
  data.items = trimItems([...byId.values()], now);
  return data;
}

// 标签页和侧栏共用一条写入队列，防止滚动采集覆盖刚设置的收藏。
export function installTrail() {
  let pending = Promise.resolve();
  chrome.runtime.onStartup?.addListener(() => {
    pending = pending.then(async () => {
      const store = chrome.storage.local;
      const keys = store.getKeys ? await store.getKeys() : Object.keys(await store.get(null));
      for (const key of keys.filter((k) => /^wlbTrail:\d+$/.test(k))) {
        const stored = (await store.get(key))[key];
        if (stored?.ignored?.length || stored?.items?.some((p) => !pinned(p) && Date.now() - p.seenAt >= 30 * DAY)) {
          await write({ viewer: key.slice(9), action: 'prune' }, false);
        }
      }
    }).catch(console.error);
  });
  async function write(msg, fromPage) {
    const key = keyFor(msg.viewer);
    const store = chrome.storage.local;
    const state = await store.get(['consent', 'capture', 'wlbViewerId', key]);
    if (!state.consent) return { ok: false };
    if (msg.action !== 'prune' && state.wlbViewerId && state.wlbViewerId !== msg.viewer) return { ok: false };
    if (fromPage) {
      const capture = !!state.capture && !!state[key]?.enabled;
      if (msg.action === 'record' ? !capture : msg.action !== 'later' || !(state[key]?.laterButton ?? capture)) return { ok: false };
    }
    if (msg.action === 'archive') {
      const sent = directReplies(msg.viewer, msg.rows);
      if (!state[key]?.items?.some(p => p.later && answersItem(replyFor(sent, p), p))) return { ok: true };
    }
    const data = updateTrail(state[key], msg);
    const patch = { [key]: data };
    if (msg.action === 'enable' && data.enabled) patch.capture = true;
    await store.set(patch);
    return { ok: true };
  }
  function enqueue(msg, page = false) {
    pending = pending.then(() => write(msg, page)).catch((e) => ({ ok: false, full: e.message === 'full' }));
    return pending;
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== 'trail' || !ID.test(msg.viewer)) return;
    const page = sender.origin === 'https://x.com';
    if (!page && sender.url !== chrome.runtime.getURL('src/panel.html')) return;
    if (msg.action === 'notified') return;
    enqueue(msg, page).then(reply).catch(() => {});
    return true;
  });
  return enqueue;
}

function dateString(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function filterTrail(items, { search, kind, tab, period, date }, now = new Date()) {
  const terms = search.trim().toLowerCase().split(/\s+/);
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'week') first.setDate(first.getDate() - 6);
  if (period === 'yesterday') first.setDate(first.getDate() - 1);
  return items.filter((p) => {
    if (tab && !p[tab]) return false;
    if (kind && !p.types.includes(kind)) return false;
    if (period === 'date' && date && dateString(new Date(p.seenAt)) !== date) return false;
    if (period === 'yesterday' && dateString(new Date(p.seenAt)) !== dateString(first)) return false;
    if (['today', 'week'].includes(period) && p.seenAt < +first) return false;
    const text = [p.name, '@' + p.handle, p.text].join(' ').toLowerCase();
    return terms.every((word) => word.startsWith('@') ? ('@' + p.handle).toLowerCase().includes(word) : text.includes(word));
  });
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick });
const original = (p) => 'https://x.com/' + p.handle + '/status/' + p.id;
const link = (textContent, p) => el('a', { href: original(p), target: '_blank', rel: 'noopener', textContent });

let current;
export function resetTrail(keepModel = false) {
  current?.dispose(keepModel);
  current = null;
  document.getElementById('trail').replaceChildren();
}

export function renderTrail({ me, en, searchTools, openIdea }) {
  const viewer = me?.viewerId;
  const box = document.getElementById('trail');
  const t = (zh, english) => en ? english : zh;
  searchTools.cancelRelease?.();
  if (current && current.viewer === viewer && current.en === en && box.contains(current.heading)) return current.refresh();
  resetTrail();
  const heading = el('h1', { tabIndex: -1, textContent: t('足迹', 'History') });
  const header = el('header', { className: 'top' }, heading);
  box.replaceChildren(header);
  if (!ID.test(viewer)) {
    box.append(el('p', { className: 'empty', textContent: t('请先登录 X。', 'Sign in to X first.') }));
    return;
  }
  const key = keyFor(viewer);
  let data = cleanTrail(), limit = 40, generation = 0;
  const status = el('p', { role: 'status', className: 'trail-status' });
  async function change(action, details = {}) {
    const result = await chrome.runtime.sendMessage({ type: 'trail', viewer, action, ...details }).catch(() => null);
    if (result?.ok) {
      status.textContent = '';
      if (action === 'remove' || action === 'clear') {
        stop();
        searchTools.release();
      }
    } else {
      status.textContent = result?.full ? t('收藏和稍后再回已满，请先移除几条。', 'Saved and Later are full. Remove some posts first.') :
        t('保存失败，请重新打开侧栏。', 'Could not save. Reopen the side panel.');
      refresh();
    }
    return result?.ok;
  }
  const enable = el('input', { id: 'trailEnabled', type: 'checkbox', onchange: () => change('enable', { value: enable.checked }) });
  const dim = el('input', { id: 'trailDim', type: 'checkbox', onchange: () => change('dim', { value: dim.checked }) });
  const words = el('input', {
    id: 'trailWords', type: 'text', maxLength: 300, ariaLabel: t('高亮关键词', 'Highlight keywords'),
    placeholder: t('高亮关键词，用逗号分隔', 'Highlight keywords, comma separated'),
  });
  const saveWords = button(t('保存', 'Save'), async () => {
    if (await change('keywords', { value: words.value.trim() })) status.textContent = t('已保存关键词', 'Keywords saved');
  });
  words.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) saveWords.click(); };
  const options = el('details', {},
    el('summary', { textContent: t('记录范围与设置', 'Recording & settings') }),
    el('label', { className: 'check' }, dim, t('淡化重复出现的帖子', 'Dim posts seen before')),
    el('div', { className: 'pair' }, words, saveWords));
  const description = el('small', { textContent: t(
    '仅在本机保存看过的帖子，包括作者、正文摘录、媒体类型、浏览时间和阅读位置。近 30 天最多 2,000 条，收藏与稍后再回共 500 条，长期保留。关闭足迹不会关闭「在火」。',
    'Authors, excerpts, media types, view times and reading positions stay on this device. Up to 2,000 posts for 30 days, plus 500 in Saved and Later until removed. Turning History off leaves Hot unchanged.') });
  options.firstChild.after(description);
  const consentNote = el('small', { className: 'dim', textContent: t('开启时同步打开「在火」记录', 'Also enables recording in Hot') });
  const kinds = {
    photo: t('图片', 'Photos'), video: t('视频', 'Videos'), long: t('长文', 'Long reads'), link: t('外链', 'Links'),
  };
  const placeholder = t('搜正文、昵称或 @用户名', 'Search text, name or @handle');
  const query = el('input', { type: 'search', id: 'trailSearch', maxLength: 240, autocomplete: 'off',
    placeholder, ariaLabel: t('搜索足迹', 'Search history') });
  const exact = button(t('关键词', 'Keywords'), () => switchMode(false));
  const memory = button(t('凭记忆找', 'By memory'), () => switchMode(true));
  exact.id = 'trailExact';
  memory.id = 'trailMemory';
  const modes = el('div', { className: 'trailModes', role: 'group', ariaLabel: t('搜索方式', 'Search mode') }, exact, memory);
  const find = button(t('查找', 'Find'), findPosts);
  find.id = 'trailFind';
  find.className = 'solid';
  const cancel = button(t('取消', 'Cancel'), () => { stop(t('已停止比对，保留当前候选。', 'Stopped. Keeping results so far.'), true); draw(); });
  cancel.id = 'trailCancel';
  const tip = el('small', { className: 'dim' });
  const message = el('small', { role: 'status', className: 'trailMessage' });
  const bar = el('progress', { hidden: true, ariaLabel: t('足迹检索进度', 'History search progress') });
  const helper = el('div', { className: 'trailHelper' }, tip);
  let byMemory = false, searched = false, scores = [], task;
  const manage = button('', searchTools.open);
  manage.id = 'trailManage';
  helper.append(manage);
  const unsubscribe = searchTools.subscribe(() => {
    manage.textContent = searchTools.label;
    hint();
  });
  function hint() {
    tip.textContent = searchTools.available
      ? t('用自己的话描述。首次查找会在本机逐条比对，可先缩小日期范围。', 'Describe it in your own words. First search compares posts locally. Filter by date to speed it up.')
      : t('输入记得的几个词，顺序不限。可加 @用户名 限定作者。', 'Try a few words in any order. Add @handle to limit the author.');
  }
  const select = (id, entries) => el('select', { id, ariaLabel: entries[''] },
    ...Object.entries(entries).map(([value, textContent]) => el('option', { value, textContent })));
  const tab = select('trailTab', { '': t('全部足迹', 'All history'), saved: t('本地收藏', 'Saved'), later: t('稍后再回', 'Later') });
  const kind = select('trailKind', { '': t('所有类型', 'All types'), ...kinds });
  const period = select('trailPeriod', { '': t('所有日期', 'All dates'), today: t('今天', 'Today'), yesterday: t('昨天', 'Yesterday'), week: t('近 7 天', 'Last 7 days'), date: t('指定日期', 'Pick a date') });
  const date = el('input', { type: 'date', hidden: true, ariaLabel: t('浏览日期', 'Viewing date'), max: dateString(new Date()) });
  const results = el('ul', { id: 'trailList', className: 'sheet' });
  const count = el('small');
  const more = button(t('显示更多', 'Show more'), () => { limit += 40; draw(); });
  more.className = 'wide';
  function clear(all) {
    const question = all ? t('删除当前账号全部足迹，包括收藏和稍后再回？', 'Delete all history for this account, including Saved and Later?') :
      t('清除当前账号普通足迹？收藏和稍后再回会保留。', 'Clear history for this account? Saved and Later will stay.');
    if (confirm(question)) change('clear', { all });
  }
  const clearRecent = button(t('清除普通足迹', 'Clear unpinned'), () => clear(false));
  const clearAll = button(t('全部清空', 'Clear all'), () => clear(true));
  clearAll.className = 'danger';
  const filters = el('div', { className: 'btns trailFilters' }, tab, kind, period, date);
  header.append(el('label', { className: 'check' }, enable, t('记录浏览足迹', 'Record history')));
  box.append(el('div', { className: 'trailRecording' }, consentNote, options, status),
    el('div', { className: 'block trailSearchBox' }, modes, el('div', { className: 'pair' }, query, find, cancel),
      filters, helper, bar, el('div', { className: 'trailCount' }, count, message)), results, more,
    el('div', { className: 'block btns' }, clearRecent, clearAll));
  function controls() {
    tip.hidden = searched;
    find.hidden = !byMemory || !!task;
    find.disabled = !query.value.trim() || !data.items.length;
    cancel.hidden = !task;
    bar.hidden = !task;
  }
  function stop(note = '', keep = false) {
    const previous = task;
    task = null;
    previous?.abort();
    if (!keep) scores = [];
    message.textContent = note;
    controls();
  }
  function switchMode(active) {
    byMemory = active;
    exact.ariaPressed = String(!active);
    memory.ariaPressed = String(active);
    query.placeholder = active ? t('比如，独立开发的工具怎么定价', 'e.g. pricing an indie app') : placeholder;
    helper.hidden = !active;
    hint();
    resetSearch();
  }
  function resetSearch() {
    limit = 40;
    date.hidden = period.value !== 'date';
    stop();
    searched = false;
    draw();
  }
  for (const field of [query, tab, kind, period, date]) field.oninput = resetSearch;
  query.onkeydown = e => {
    if (byMemory && e.key === 'Enter' && !e.isComposing && !task) find.click();
    if (task && e.key === 'Escape') { e.preventDefault(); cancel.click(); }
  };
  function scoped() {
    return filterTrail(data.items, { tab: tab.value, search: byMemory ? '' : query.value, kind: kind.value, period: period.value, date: date.value });
  }
  async function findPosts() {
    if (!byMemory || !query.value.trim() || task) return;
    const clues = memoryClues(query.value);
    const posts = memoryScope(scoped(), clues);
    scores = [];
    searched = true;
    limit = 40;
    message.textContent = '';
    const hasHan = /\p{Script=Han}/u.test(clues.text);
    const semantic = searchTools.available && hasHan && posts.some(p => p.text.trim());
    const batch = semantic ? new AbortController() : null;
    task = batch;
    if (searchTools.available && clues.text && !hasHan) {
      message.textContent = t('当前 BGE 仅支持中文语义比对，已按文字线索匹配。', 'BGE matches Chinese by meaning; showing text clues.');
    }
    draw(); // 先给出文字命中的帖子。推理只由用户点击或回车触发。
    if (!batch) return;
    bar.removeAttribute('value');
    let best = [], lastDraw = -Infinity, lastNote = -Infinity;
    message.textContent = t('正准备本机搜索…', 'Preparing local search…');
    try {
      const ranks = await searchTools.searchHistory({
        viewer, query: clues.text, posts, signal: batch.signal, onProgress: ({ done, total, scores: partial }) => {
          if (task !== batch) return;
          bar.max = total;
          bar.value = done;
          const now = performance.now();
          if (done && now - lastNote >= 400) {
            message.textContent = t('正在比对 ', 'Comparing ') + done + ' / ' + total;
            lastNote = now;
          }
          if (!partial || done === total) return;
          best = previewRanks(best, partial);
          // 第一批命中立刻显示，后续限制重排频率，避免用户点选时移动结果。
          if (now - lastDraw < 1200 || results.contains(document.activeElement) || results.querySelector('.hot:hover')) return;
          if (best.length === scores.length && best.every((p, i) => p.id === scores[i].id)) return;
          scores = best;
          lastDraw = now;
          draw();
        },
      });
      if (task !== batch) return;
      scores = ranks;
      message.textContent = t('已在本机比对 ' + ranks.length + ' 条正文', 'Compared ' + ranks.length + ' posts locally');
    } catch (error) {
      if (task !== batch) return;
      scores = [];
      message.textContent = error.name === 'AbortError'
        ? t('语义搜索已停止，保留文字线索的结果。', 'Search stopped. Showing text matches.')
        : t('语义搜索不可用，保留文字线索的结果。', 'Semantic search unavailable. Showing text matches.');
    } finally {
      if (task === batch) { task = null; draw(); }
    }
  }
  const stamp = new Intl.DateTimeFormat(en ? 'en' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  function row(p, match) {
    const toggle = (action, label, active) => {
      const b = button(p[action] ? active : label, () => change(action, { id: p.id, value: !p[action] }));
      b.setAttribute('aria-pressed', String(!!p[action]));
      return b;
    };
    const saved = toggle('saved', t('收藏', 'Save'), t('已收藏', 'Saved'));
    const later = toggle('later', t('稍后再回', 'Later'), t('已加入待回', 'In Later'));
    const remove = button(t('删除', 'Delete'), () => change('remove', { id: p.id }));
    const title = link((p.name || '') + ' @' + p.handle, p);
    const idea = button(t('记灵感', 'Add note'), () => openIdea(p, viewer));
    const actions = el('div', { className: 'btns' }, saved, later, idea, remove);
    if (p.position) {
      const resume = link(t('继续阅读', 'Resume'), p.position);
      if (p.position.id === p.id) resume.href += '#wlb-resume';
      actions.append(resume);
    }
    const text = el('p', { textContent: p.text || t('查看原帖', 'Open original') });
    const item = el('li', { className: 'hot' }, title,
      el('small', { textContent: [stamp.format(p.seenAt), ...p.types.map(k => kinds[k])].join(' · ') }));
    if (match) {
      const label = match.reason === 'similar' ? t('话题相近', 'Similar topic') :
        match.reason === 'literal' ? t('字面匹配', 'Exact text') :
        match.reason === 'all' ? t('全部线索命中 · ', 'All terms · ') + match.hits.slice(0, 3).join(en ? ', ' : '、') :
        match.reason === 'author' ? t('作者匹配', 'Author match') :
        t('线索 · ', 'Clues · ') + match.hits.slice(0, 3).join(en ? ', ' : '、');
      const badge = el('span', { className: 'trailReason', textContent: label });
      badge.dataset.match = match.reason;
      item.querySelector('small').append(' ', badge);
    }
    item.append(text, actions);
    return item;
  }
  function draw() {
    let shown = scoped();
    const pending = byMemory && !!query.value.trim() && !searched && !!data.items.length;
    let matches;
    if (byMemory && searched) {
      const clues = memoryClues(query.value);
      matches = recallPosts(memoryScope(shown, clues), clues, scores);
      shown = matches.map(m => m.post);
    }
    count.textContent = pending ? '' : matches ? t('候选 ' + shown.length + ' 条', shown.length + (shown.length === 1 ? ' candidate' : ' candidates'))
      : t(shown.length + ' 条', shown.length + (shown.length === 1 ? ' post' : ' posts'));
    results.replaceChildren();
    if (pending) results.append(el('li', { className: 'empty', textContent: t('点击「查找」或按回车搜索当前范围', 'Press Find or Enter to search this selection') }));
    else if (shown.length) {
      let related = false;
      for (const [i, post] of shown.slice(0, limit).entries()) {
        const match = matches?.[i];
        if (!related && match && (match.reason === 'clues' || match.reason === 'similar')) {
          related = true;
          results.append(el('li', { className: 'trailRelated' },
            el('strong', { textContent: t('可能相关', 'Possibly related') }),
            el('small', { textContent: task ? t('仍在比对，结果会更新', 'Comparing more posts…') : t('仅供查找，请核对原帖', 'Check the original post') })));
        }
        results.append(row(post, match));
      }
    }
    else if (task) results.append(el('li', { className: 'empty', textContent: t('暂未找到相同的文字，正在比对话题…', 'No text matches yet. Comparing topics…') }));
    else results.append(el('li', { className: 'empty', textContent: data.items.length ?
      t('没有匹配的足迹，试试换个说法或放宽筛选。', 'No matches. Try other words or fewer filters.') :
      t('开启后，在 X 停留看过的帖子会出现在这里。', 'After enabling history, posts you pause on will appear here.') }));
    more.hidden = !!pending || shown.length <= limit;
    controls();
    clearAll.disabled = !data.items.length;
    clearRecent.disabled = !data.items.some((p) => !pinned(p));
  }
  async function refresh() {
    const seq = ++generation;
    const stored = await chrome.storage.local.get([key, 'capture', 'consent', 'wlbViewerId']);
    if (seq !== generation) return;
    if (!stored.consent || (stored.wlbViewerId && stored.wlbViewerId !== viewer)) return resetTrail();
    const next = cleanTrail(stored[key], true);
    if (data.items.length && !next.items.length) {
      stop();
      searchTools.release();
    }
    data = next;
    enable.checked = !!stored.capture && data.enabled;
    consentNote.hidden = !!stored.capture;
    dim.checked = data.dim;
    if (document.activeElement !== words) words.value = data.keywords;
    draw();
    if (stored[key]?.items?.length > data.items.length) change('prune');
  }
  const onChange = (changes, area) => {
    if (area !== 'local') return;
    if ((changes.consent && !changes.consent.newValue) || (changes.wlbViewerId && changes.wlbViewerId.newValue !== viewer)) {
      resetTrail();
    } else if ((changes[key] || changes.capture) && !box.closest('[hidden]')) refresh();
  };
  chrome.storage.onChanged.addListener(onChange);
  current = { viewer, en, heading, refresh, dispose(keepModel = false) {
    generation++;
    chrome.storage.onChanged.removeListener(onChange);
    unsubscribe();
    stop();
    if (keepModel && searchTools.deferRelease) searchTools.deferRelease();
    else searchTools.release();
  } };
  switchMode(false);
  return refresh();
}
