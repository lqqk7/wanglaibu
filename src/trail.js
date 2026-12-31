// X 只提供了加载列表；足迹以可见时长为准，隐藏标签页、预加载和私信不计入。
(() => {
  const POST = 'article[data-testid="tweet"]';
  const LATER = '[data-wlb-later]';
  const tools = globalThis.wlbPostTools;
  const MIN_TIME = 650;
  const HIGHLIGHT = 'wlb-keywords';
  let viewer, active = false, en = false, dim = false, words = [];
  let recording = false, showLater = false, capture = false;
  let frame, timeout, positionTimer, syncSeq = 0, pagePath = '', resume, moved = false;
  let history = new Map();
  const mounted = new Map();
  const style = document.createElement('style');
  style.textContent = `
    ::highlight(wlb-keywords) { background: #ffe16e; color: #171615; }
    [data-wlb-seen]:not(:hover):not(:focus-within) { opacity: .45 !important; }
  `;

  function account() {
    const raw = document.cookie.match(/(?:^|; *)twid=([^;]+)/)?.[1];
    return raw ? raw.match(/u(?:=|%3D)(\d+)/i)?.[1] : null;
  }
  const status = (href) => {
    const parts = href?.match(/^\/(\w{1,30})\/status\/(\d{1,25})(?:$|[/?#])/);
    return parts && { handle: parts[1], id: parts[2] };
  };
  // X 的时间和分析链接本身也有 role="link"，只把包住引用帖的非锚点容器当作边界。
  const owner = el => el.closest('article, [role="link"]:not(a)');
  function identity(art) {
    if (art.closest('[data-testid="placementTracking"],[data-testid="DMDrawer"],[data-testid="DM_Conversation"]') ||
        art.querySelector('[data-testid="placementTracking"]')) return;
    const time = [...art.querySelectorAll('a[href*="/status/"] time')].find(t => owner(t) === art);
    const post = status(time?.closest('a')?.getAttribute('href'));
    if (post) return post;
    const main = status(location.pathname);
    if (main && art.querySelector('[data-testid="tweetDetail"], time') && art === document.querySelector(POST)) return main;
  }
  // 新版时间线把 Grok 放在操作栏。仅用当前页返回的查看数，独立于足迹记录开关。
  const views = new Map();
  const viewStyle = document.createElement('style');
  viewStyle.textContent = `
    article[data-testid="tweet"] [role="group"] > :is(div:has(button[aria-label*="Grok" i]),button[aria-label*="Grok" i]) { align-self: center; }
    [data-wlb-views] { display: inline-flex; align-items: center; align-self: center; gap: 4px; margin-inline-end: 8px;
      font: 13px system-ui; white-space: nowrap; pointer-events: none; }
    [data-wlb-views]::before { content: ''; width: 14px; height: 14px; background: currentColor;
      clip-path: polygon(0 100%,0 50%,14% 50%,14% 100%,28% 100%,28% 0,42% 0,42% 100%,56% 100%,56% 30%,70% 30%,70% 100%,84% 100%,84% 60%,98% 60%,98% 100%); }
  `;
  let viewFrame, viewOwner;
  const viewObserver = new MutationObserver(scheduleViews);
  function scheduleViews() {
    if (!viewFrame) viewFrame = requestAnimationFrame(renderViews);
  }
  function renderViews() {
    viewFrame = null;
    if (!chrome.runtime?.id || viewOwner !== account()) return resetViews();
    for (const art of document.querySelectorAll(POST)) {
      const old = art.querySelector('[data-wlb-views]');
      const post = identity(art);
      const n = views.get(post?.id);
      if (n == null) { old?.remove(); continue; }
      // 引用卡片可以带自己的时间和分析链接，不能用它们替代外层帖子。
      const native = [...art.querySelectorAll('a[href*="/analytics"]')].some(a =>
        owner(a) === art && status(a.pathname)?.id === post.id);
      if (native) { old?.remove(); continue; }
      const group = [...art.querySelectorAll('[role="group"]')].find(g =>
        owner(g) === art && g.querySelector('[data-testid="like"], [data-testid="unlike"], [data-testid="reply"], button[aria-label*="Grok" i]'));
      let slot = group?.querySelector('button[aria-label*="Grok" i], [data-testid="bookmark"], [data-testid="removeBookmark"]');
      while (slot && slot.parentElement !== group) slot = slot.parentElement;
      if (!slot) { old?.remove(); continue; }
      const zh = document.documentElement.lang.startsWith('zh') || (!document.documentElement.lang && /^zh/i.test(navigator.language));
      const key = post.id + '/' + n + '/' + zh;
      if (old?.dataset.wlbViews === key && old.nextElementSibling === slot) continue;
      const badge = old || document.createElement('span');
      badge.dataset.wlbViews = key;
      badge.textContent = new Intl.NumberFormat(zh ? 'zh-CN' : 'en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
      badge.title = badge.ariaLabel = n + (zh ? ' 次查看' : ' views');
      badge.style.color = getComputedStyle(slot.querySelector('svg') || slot).color;
      slot.before(badge);
    }
  }
  function resetViews() {
    viewObserver.disconnect();
    views.clear();
    viewOwner = null;
    viewStyle.remove();
    document.querySelectorAll('[data-wlb-views]').forEach(el => el.remove());
  }
  window.addEventListener('message', e => {
    const d = e.data;
    if (e.source !== window || d?.from !== 'wanglaibu-page' || !chrome.runtime?.id) return;
    if (d.type !== 'views' || !Array.isArray(d.items) || !d.items.length) return;
    const id = account();
    if (!id || d.viewerId !== id) return;
    if (viewOwner !== id) {
      resetViews();
      viewOwner = id;
      (document.head || document.documentElement).append(viewStyle);
      viewObserver.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    }
    for (const row of d.items) {
      if (!/^\d{1,25}$/.test(row?.id)) continue;
      views.delete(row.id);
      if (Number.isSafeInteger(row.views) && row.views >= 0) views.set(row.id, row.views);
      if (views.size > 1000) views.delete(views.keys().next().value);
    }
    scheduleViews();
  });
  function read(art, post) {
    const own = selector => [...art.querySelectorAll(selector)].find(n => owner(n) === art);
    const name = own('[data-testid="User-Name"] a')?.innerText.trim().slice(0, 100) || '';
    const body = own('[data-testid="tweetText"],[data-testid="twitterArticleReadView"]');
    const text = body?.innerText || '';
    const types = [];
    if (art.querySelector('[data-testid="tweetPhoto"] img[src*="/media/"]')) types.push('photo');
    if (art.querySelector('video, [data-testid="videoPlayer"]')) types.push('video');
    if (text.length > 280 || art.querySelector('[data-testid="tweet-text-show-more-link"],[data-testid="twitterArticleReadView"]')) types.push('long');
    const external = [...(body?.querySelectorAll('a[href]') || [])].some((a) =>
      /^https?:$/.test(a.protocol) && !/(^|\.)(twitter|x)\.com$/i.test(a.hostname));
    if (external || art.querySelector('[data-testid="card.wrapper"]')) types.push('link');
    return { ...post, name, text: text.slice(0, 800), types };
  }
  async function send(action, params) {
    if (!active || !chrome.runtime?.id || viewer !== account()) return;
    return chrome.runtime.sendMessage({ type: 'trail', viewer, action, ...params }).catch(() => null);
  }

  function laterButton(art, post) {
    const slot = tools.slot(art, en);
    if (!slot) return;
    let b = slot.querySelector(LATER);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.dataset.wlbLater = post.id;
      b.addEventListener('click', async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!event.isTrusted || !showLater || b.disabled || identity(art)?.id !== post.id ||
            viewer !== account() || /^\/(?:messages|i\/chat)(?:\/|$)/.test(location.pathname)) return;
        b.disabled = true;
        const value = !history.get(post.id)?.later;
        const result = await send('later', { id: post.id, post: value ? read(art, post) : undefined, value });
        b.disabled = false;
        if (!result?.ok) {
          b.dataset.error = '';
          b.title = result?.full ? (en ? 'Saved and Later are full' : '收藏和稍后再回已满') : (en ? 'Could not save' : '保存失败');
        }
      }, true);
      tools.add(slot, b);
    }
    const marked = !!history.get(post.id)?.later;
    const label = marked ? (en ? 'Remove from Later' : '移出稍后再回') : (en ? 'Reply later' : '稍后再回');
    if (b.title === label) return;
    delete b.dataset.error;
    b.ariaLabel = b.title = label;
    b.setAttribute('aria-pressed', String(marked));
  }

  // 使用浏览器原生文字高亮，避免改动 X 的 React 文本节点。
  function highlight() {
    if (!CSS.highlights) return;
    CSS.highlights.delete(HIGHLIGHT);
    if (!words.length) return;
    const marks = new Highlight();
    const escaped = words.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(escaped.join('|'), 'giu');
    for (const art of mounted.keys()) {
      const body = art.querySelector('[data-testid="tweetText"],[data-testid="twitterArticleReadView"]');
      if (!body) continue;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        for (const match of node.data.matchAll(pattern)) {
          const range = new Range();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          marks.add(range);
        }
      }
    }
    CSS.highlights.set(HIGHLIGHT, marks);
  }

  function offerResume(root, art) {
    const pos = history.get(root.id)?.position;
    if (!pos || moved || resume || (pos.id === root.id && pos.offset < 0.03)) return;
    const direct = location.hash === '#wlb-resume' && pos.id === root.id;
    if (direct && art.getBoundingClientRect().height < innerHeight) return;
    resume = document.createElement('button');
    resume.type = 'button';
    resume.dataset.wlbResume = root.id;
    resume.style.cssText = 'position:fixed;bottom:72px;right:20px;z-index:2000;padding:9px 15px;border:0;border-radius:999px;color:white;background:#1b55c4;font:600 14px system-ui;cursor:pointer';
    resume.textContent = en ? 'Resume reading' : '继续阅读';
    resume.onclick = () => {
      moved = true;
      resume.remove();
      const target = [...mounted].find(([, p]) => p.id === pos.id)?.[0];
      if (!target) {
        location.assign('/' + pos.handle + '/status/' + pos.id);
        return;
      }
      const rect = target.getBoundingClientRect();
      window.scrollBy({ top: rect.top + rect.height * pos.offset - 80, behavior: 'instant' });
    };
    if (direct) resume.click();
    else document.body.append(resume);
  }
  function recordPosition() {
    const root = status(location.pathname);
    if (!root || !active || !recording || document.hidden || !history.has(root.id)) return;
    // X 的长串回复会回收已滚出屏幕的节点。记住所读帖子 ID 和帖内相对位置。
    for (const [art, item] of mounted) {
      const rect = art.getBoundingClientRect();
      if (rect.bottom < 80 || rect.top > innerHeight / 2 || !item.read) continue;
      const offset = Math.round(Math.max(0, 80 - rect.top) / rect.height * 1000) / 1000;
      const old = history.get(root.id)?.position;
      if (old?.id === item.id && old.offset === offset) return;
      if (item.id === root.id && offset < 0.03 && !old) return;
      moved = true;
      resume?.remove();
      send('record', { rows: [], root: root.id, position: { id: item.id, handle: item.handle, offset } });
      return;
    }
  }

  function forget(art) {
    art.removeAttribute('data-wlb-seen');
    tools.remove(art.querySelector(LATER));
    mounted.delete(art);
  }
  function clearPage() {
    for (const art of mounted.keys()) forget(art);
    CSS.highlights?.delete(HIGHLIGHT);
    resume?.remove();
    resume = null;
    moved = false;
    clearTimeout(positionTimer);
    clearTimeout(timeout);
  }
  let dirty = true;
  function scan() {
    frame = null;
    if (!active) return;
    if (!chrome.runtime?.id) return stop();
    if (viewer !== account()) { stop(); sync(); return; }
    if (pagePath !== location.pathname) {
      clearPage();
      pagePath = location.pathname;
      dirty = true;
    }
    if (/^\/(?:messages|i\/chat)(?:\/|$)/.test(pagePath)) return;
    if (document.hidden) {
      for (const item of mounted.values()) item.since = 0;
      return;
    }
    if (dirty) {
      dirty = false;
      for (const [art, item] of mounted) if (!art.isConnected || identity(art)?.id !== item.id) forget(art);
      const root = status(pagePath);
      for (const art of document.querySelectorAll(POST)) {
        const post = identity(art);
        if (!post) continue;
        if (!mounted.has(art)) mounted.set(art, { ...post, repeat: history.has(post.id), since: 0, read: false });
        const item = mounted.get(art);
        art.toggleAttribute('data-wlb-seen', dim && !root && !art.hasAttribute('data-wlb-folded') && item.repeat && history.has(post.id));
        if (showLater) laterButton(art, post);
        if (recording && root && post.id === root.id) offerResume(root, art);
      }
      highlight();
    }
    // 单独开启稍后再回时，仅挂载按钮。用户点击之前既不读取正文，也不记录停留或阅读进度。
    if (!recording) return;
    const rows = [];
    const now = performance.now();
    let delay = Infinity;
    for (const [art, item] of mounted) {
      if (item.read) continue;
      // 折叠提示占据屏幕不等于看过原文。展开后重新累计可见时间。
      if (art.hasAttribute('data-wlb-folded')) { item.since = 0; continue; }
      const rect = art.getBoundingClientRect();
      const height = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
      if (rect.width <= 0 || rect.right <= 0 || rect.left >= innerWidth || height <= 0 || height < Math.min(innerHeight, rect.height) * .45 ||
          !art.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
        item.since = 0;
        continue;
      }
      if (!item.since) item.since = now;
      const left = MIN_TIME - (now - item.since);
      if (left > 0) { delay = Math.min(delay, left); continue; }
      rows.push(read(art, { id: item.id, handle: item.handle }));
      item.read = true;
    }
    if (rows.length) send('record', { rows });
    clearTimeout(timeout);
    if (Number.isFinite(delay)) timeout = setTimeout(schedule, delay + 10);
  }
  function schedule() {
    if (active && !frame) frame = requestAnimationFrame(scan);
  }
  function repaint() { dirty = true; schedule(); }
  function scroll() {
    if (!recording) return;
    schedule();
    clearTimeout(positionTimer);
    if (status(location.pathname)) positionTimer = setTimeout(recordPosition, 850);
  }
  function visibility() {
    if (document.hidden) for (const item of mounted.values()) item.since = 0;
    else repaint();
  }
  const observer = new MutationObserver(repaint);
  function start() {
    active = true;
    (document.head || document.documentElement).append(style);
    observer.observe(document, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['href', 'data-wlb-folded'] });
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', repaint);
    repaint();
  }
  function stop() {
    active = false;
    observer.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('scroll', scroll);
    window.removeEventListener('resize', repaint);
    style.remove();
    clearPage();
    history.clear();
  }
  function load(data) {
    const track = !!(capture && data?.enabled);
    const later = data?.laterButton ?? track;
    if (!track && !later) return stop();
    if (recording !== track || showLater !== later) clearPage();
    recording = track;
    showLater = later;
    dim = recording && !!data.dim;
    words = recording ? (data.keywords || '').split(/[,，\n]/).map((s) => s.trim()).filter(Boolean).sort((a, b) => b.length - a.length) : [];
    history = new Map((data.items || []).filter((p) => p.later || (recording && (p.saved || Date.now() - p.seenAt < 30 * 864e5))).map((p) => [p.id, p]));
    if (resume && !history.get(resume.dataset.wlbResume)?.position) resume.remove();
    if (active) repaint();
    else start();
  }
  async function sync() {
    if (!chrome.runtime?.id) return stop();
    const seq = ++syncSeq;
    const state = await chrome.storage.local.get(['consent', 'capture', 'lang', 'wlbViewerId']);
    if (seq !== syncSeq) return;
    if (!state.consent) return stop();
    capture = !!state.capture;
    const id = account();
    if (viewer !== id) stop();
    viewer = id;
    if (!/^\d{1,25}$/.test(id) || (state.wlbViewerId && state.wlbViewerId !== id)) return stop();
    en = state.lang === 'en' || (state.lang !== 'zh' && !/^zh\b/i.test(chrome.i18n.getUILanguage()));
    const key = 'wlbTrail:' + viewer;
    const saved = await chrome.storage.local.get(key);
    if (seq === syncSeq && account() === id) load(saved[key]);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.consent && !changes.consent.newValue) { resetViews(); stop(); }
    const local = changes['wlbTrail:' + viewer];
    if (changes.consent || changes.capture || changes.lang || changes.wlbViewerId || (local && !active)) sync();
    else if (local) load(local.newValue);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, { once: true });
  else sync();
})();
