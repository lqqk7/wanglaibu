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
    return now - p.seenAt < 30 * DAY && ++ordinary <= 2000;
  });
}

// 导入备份不能代替本人授权。只有读取已存在的本地设置才使用 local=true。
export function cleanTrail(value, local = false, now = Date.now()) {
  const items = new Map();
  for (const row of Array.isArray(value?.items) ? value.items : []) {
    const post = cleanPost(row);
    if (!post || !Number.isSafeInteger(row.seenAt) || row.seenAt <= 0 || row.seenAt > now || items.has(post.id)) continue;
    items.set(post.id, { ...post, seenAt: row.seenAt, saved: !!row.saved, later: !!row.later, position: cleanPosition(row.position) });
  }
  return {
    enabled: local && value?.enabled === true, dim: value?.dim === true, keywords: clip(value?.keywords, 300),
    items: trimItems([...items.values()], now),
  };
}

export function updateTrail(value, msg, now = Date.now()) {
  const data = cleanTrail(value, true, now);
  const byId = new Map(data.items.map((p) => [p.id, p]));
  const remember = (row) => {
    const p = cleanPost(row);
    if (!p) return;
    const old = byId.get(p.id);
    if (old?.text.length > p.text.length) p.text = old.text;
    if (old) p.types = [...new Set([...old.types, ...p.types])];
    byId.set(p.id, { ...old, ...p, seenAt: now });
  };
  switch (msg.action) {
    case 'enable': data.enabled = msg.value === true; break;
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
      if (msg.post && data.enabled) remember(msg.post);
      const item = byId.get(msg.id);
      if (!item) return data;
      if (!pinned(item) && msg.value && data.items.filter(pinned).length >= PIN_LIMIT) throw new Error('full');
      item[msg.action] = msg.value === true;
      break;
    }
    case 'remove': byId.delete(msg.id); break;
    case 'clear':
      for (const p of data.items) if (msg.all || !pinned(p)) byId.delete(p.id);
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
        if (stored?.items?.some((p) => !pinned(p) && Date.now() - p.seenAt >= 30 * DAY)) {
          await write({ viewer: key.slice(9), action: 'prune' }, false);
        }
      }
    }).catch(console.error);
  });
  async function write(msg, fromPage) {
    const key = keyFor(msg.viewer);
    const store = chrome.storage.local;
    const state = await store.get(['consent', 'capture', key]);
    if (!state.consent) return { ok: false };
    if (fromPage && (!['record', 'later'].includes(msg.action) || !state.capture || !state[key]?.enabled)) return { ok: false };
    const data = updateTrail(state[key], msg);
    const patch = { [key]: data };
    if (msg.action === 'enable' && data.enabled) patch.capture = true;
    await store.set(patch);
    return { ok: true };
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== 'trail' || !ID.test(msg.viewer)) return;
    const page = sender.origin === 'https://x.com';
    if (!page && sender.url !== chrome.runtime.getURL('src/panel.html')) return;
    pending = pending.then(() => write(msg, page)).catch((e) => ({ ok: false, full: e.message === 'full' }));
    pending.then(reply).catch(() => {});
    return true;
  });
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
export function renderTrail({ me, en }) {
  const viewer = me?.viewerId;
  const box = document.getElementById('trail');
  const t = (zh, english) => en ? english : zh;
  if (current && current.viewer === viewer && current.en === en && box.contains(current.heading)) return current.refresh();
  current?.dispose();
  current = null;
  const heading = el('h1', { tabIndex: -1, textContent: t('足迹', 'History') });
  box.replaceChildren(el('header', { className: 'top' }, heading));
  if (!ID.test(viewer)) {
    box.append(el('p', { className: 'empty', textContent: t('请先登录 X。', 'Sign in to X first.') }));
    return;
  }
  const key = keyFor(viewer);
  let data = cleanTrail(), limit = 40, generation = 0;
  const status = el('p', { role: 'status', className: 'trail-status' });
  async function change(action, details = {}) {
    const result = await chrome.runtime.sendMessage({ type: 'trail', viewer, action, ...details }).catch(() => null);
    if (result?.ok) status.textContent = '';
    else {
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
    el('summary', { textContent: t('时间线设置', 'Timeline settings') }),
    el('label', { className: 'check' }, dim, t('淡化重复出现的帖子', 'Dim posts seen before')),
    el('div', { className: 'pair' }, words, saveWords));
  const description = el('small', { textContent: t(
    '开启后也会打开「在火」记录。在本机保存可见帖子的作者、正文摘录、媒体类型、浏览时间和阅读位置。近 30 天最多 2,000 条，收藏与稍后再回共 500 条，长期保留。',
    'Also turns on recording in Hot. On this device, save authors, excerpts, media types, viewing times and reading positions of visible posts. Up to 2,000 posts for 30 days. Saved and Later keep up to 500 posts together until removed.') });
  const kinds = {
    photo: t('图片', 'Photos'), video: t('视频', 'Videos'), long: t('长文', 'Long reads'), link: t('外链', 'Links'),
  };
  const query = el('input', {
    type: 'search', id: 'trailSearch', placeholder: t('搜正文、昵称或 @用户名', 'Search text, name or @handle'),
    ariaLabel: t('搜索足迹', 'Search history'),
  });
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
  box.append(el('div', { className: 'block sheet' }, el('label', { className: 'check' }, enable, t('记录浏览足迹', 'Record history')), description, options, status),
    el('div', { className: 'block' }, query, el('div', { className: 'btns' }, tab, kind, period, date), count),
    results, more, el('div', { className: 'block btns' }, clearRecent, clearAll));
  for (const field of [query, tab, kind, period, date]) field.oninput = () => {
    limit = 40;
    date.hidden = period.value !== 'date';
    draw();
  };
  const stamp = new Intl.DateTimeFormat(en ? 'en' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  function row(p) {
    const toggle = (action, label, active) => {
      const b = button(p[action] ? active : label, () => change(action, { id: p.id, value: !p[action] }));
      b.setAttribute('aria-pressed', String(!!p[action]));
      return b;
    };
    const saved = toggle('saved', t('收藏', 'Save'), t('已收藏', 'Saved'));
    const later = toggle('later', t('稍后再回', 'Later'), t('已加入待回', 'In Later'));
    const remove = button(t('删除', 'Delete'), () => change('remove', { id: p.id }));
    const title = link((p.name || '') + ' @' + p.handle, p);
    const actions = el('div', { className: 'btns' }, saved, later, remove);
    if (p.position) {
      const resume = link(t('继续阅读', 'Resume'), p.position);
      if (p.position.id === p.id) resume.href += '#wlb-resume';
      actions.append(resume);
    }
    const text = el('p', { textContent: p.text || t('查看原帖', 'Open original') });
    return el('li', { className: 'hot' }, title, el('small', { textContent: [stamp.format(p.seenAt), ...p.types.map((k) => kinds[k])].join(' · ') }), text, actions);
  }
  function draw() {
    const shown = filterTrail(data.items, { tab: tab.value, search: query.value, kind: kind.value, period: period.value, date: date.value });
    count.textContent = t(shown.length + ' 条', shown.length + (shown.length === 1 ? ' post' : ' posts'));
    results.replaceChildren(...shown.slice(0, limit).map(row));
    if (!shown.length) results.append(el('li', { className: 'empty', textContent: data.items.length ? t('没有匹配的足迹', 'No matches') : t('开启后，在 X 停留看过的帖子会出现在这里。', 'After enabling history, posts you pause on will appear here.') }));
    more.hidden = shown.length <= limit;
    clearAll.disabled = !data.items.length;
    clearRecent.disabled = !data.items.some((p) => !pinned(p));
  }
  async function refresh() {
    const seq = ++generation;
    const stored = await chrome.storage.local.get([key, 'capture']);
    if (seq !== generation) return;
    data = cleanTrail(stored[key], true);
    enable.checked = !!stored.capture && data.enabled;
    dim.checked = data.dim;
    if (document.activeElement !== words) words.value = data.keywords;
    draw();
    if (stored[key]?.items?.length > data.items.length) change('prune');
  }
  const onChange = (changes, area) => {
    if (area !== 'local') return;
    if ((changes.consent && !changes.consent.newValue) || (changes.wlbViewerId && changes.wlbViewerId.newValue !== viewer)) {
      current?.dispose();
      current = null;
      box.replaceChildren();
    } else if ((changes[key] || changes.capture) && !box.closest('[hidden]')) refresh();
  };
  chrome.storage.onChanged.addListener(onChange);
  current = { viewer, en, heading, refresh, dispose: () => { generation++; chrome.storage.onChanged.removeListener(onChange); } };
  return refresh();
}
