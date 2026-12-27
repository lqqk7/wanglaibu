// 只读取首页已经显示的内容。单帖展开状态留在当前页面，例外按当前账号和作者用户名保存。
(() => {
  const POST = 'article[data-testid="tweet"]';
  const EXCLUDE = 'dialog,[role="dialog"],[aria-modal="true"],[data-testid="placementTracking"],[data-testid="DMDrawer"],[data-testid="DM_Conversation"]';
  const OTHER = [
    'article', 'blockquote', 'video', 'audio', 'iframe',
    'img[src*="/media/"]', '[data-testid="tweetPhoto"]', '[data-testid="videoPlayer"]',
    '[data-testid="quoteTweet"]', '[data-testid="quotedTweet"]', '[data-testid="promotedIndicator"]',
    '[data-testid="tweetDetail"]', '[data-testid="tweet-text-show-more-link"]',
    '[data-testid="twitterArticleReadView"]', '[data-testid^="card."]', '[data-testid*="poll" i]',
    '[data-testid="replyingTo"]', EXCLUDE,
  ].join(',');
  let viewer, mode = 'off', en = false, allowed = new Set(), frame, seq = 0, undo, classify;
  const mounted = new Map(), overrides = new Map();
  const style = document.createElement('style');
  style.textContent = `
    article[data-wlb-folded]:has(> [data-wlb-clean]) > :not([data-wlb-clean]) { display:none!important }
    article[data-wlb-folded] { opacity:1!important }
    [data-wlb-clean] { display:flex; align-items:center; flex-wrap:wrap; gap:2px 12px; box-sizing:border-box;
      width:100%; min-width:0; padding:3px 0; font:13px/1.45 system-ui,sans-serif; overflow-wrap:anywhere;
      color:#495965; cursor:default; --wlb-action:#075da5 }
    article[data-wlb-folded] > [data-wlb-clean] { padding-block:8px }
    [data-wlb-clean][data-dark] { color:#c4d2dc; --wlb-action:#89ceff }
    [data-wlb-clean] > strong { color:inherit; font-weight:600 }
    [data-wlb-clean] > button { all:unset; box-sizing:border-box; cursor:pointer; min-height:30px;
      color:var(--wlb-action); font-weight:600 }
    [data-wlb-clean] > button:hover { text-decoration:underline }
    [data-wlb-clean] > button:focus-visible { outline:2px solid currentColor; outline-offset:2px }
    [data-wlb-clean] > span { flex-basis:100% }
    [data-wlb-clean] > span[hidden] { display:none }
  `;

  function account() {
    const raw = document.cookie.match(/(?:^|;\s*)twid=([^;]+)/)?.[1];
    return raw?.match(/^(?:"|%22)?u(?:=|%3D)(\d{1,25})(?:"|%22)?$/i)?.[1];
  }
  function selfHandle() {
    const profiles = document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"]');
    const path = profiles[0]?.getAttribute('href')?.match(/^\/(\w{1,15})\/?$/)?.[1];
    if (path && profiles.length === 1) return path.toLowerCase();
  }
  function identify(art, self) {
    if (!self || !art.closest('[data-testid="primaryColumn"]') || art.closest(EXCLUDE) || art.parentElement.closest('article')) return;
    const bodies = art.querySelectorAll('[data-testid="tweetText"]');
    const body = bodies[0];
    if (bodies.length !== 1 || body.querySelector('[hidden], [aria-hidden="true"]')) return;
    const isHashtag = (link) => {
      const href = link.getAttribute('href') || '';
      const text = link.textContent.trim();
      return /^\/hashtag\/[^/?#]+/i.test(href) && /^[#＃]\S+/.test(text);
    };
    for (const link of body.querySelectorAll('a')) if (!isHashtag(link)) return;
    // X 会把问号等表情转成图片。不能让 textContent 静默丢掉这些字符。
    const emojis = body.querySelectorAll('img');
    if ([...emojis].some(img => !/^[❤💕🤝👏👍🙌👋\uFE0F]+$/u.test(img.alt))) return;
    const reason = classify(body.textContent);
    if (!reason || art.querySelector(OTHER)) return;
    const names = art.querySelectorAll('[data-testid="User-Name"]');
    const times = art.querySelectorAll('a[href*="/status/"] time');
    if (names.length !== 1 || times.length !== 1) return;
    // 只有明确的转帖提示可带另一人的主页链接。作者、例外和展开状态始终取原帖。
    const contexts = art.querySelectorAll('[data-testid="socialContext"]');
    const context = contexts[0];
    if (context && (contexts.length !== 1 || context.contains(body) || body.contains(context) ||
        context.contains(names[0]) || names[0].contains(context) ||
        !/(?:已[转轉][帖貼发發推]|\b(?:reposted|retweeted))$/i.test(context.textContent.trim()))) return;
    const status = times[0].closest('a').getAttribute('href').match(/^\/(\w{1,15})\/status\/(\d{1,25})\/?$/);
    const author = status?.[1].toLowerCase();
    if (!author || author === self) return;
    const profile = '/' + author;
    const url = profile + '/status/' + status[2];
    let verified = false;
    for (const link of art.querySelectorAll('a[href], [role="link"]:not(a)')) {
      if (body.contains(link) && link.matches('a') && isHashtag(link)) continue;
      const href = link.getAttribute('href')?.replace(/\/$/, '').toLowerCase();
      if (context && (context.contains(link) || link.contains(context))) {
        if (href !== undefined && !/^\/\w{1,15}$/.test(href)) return;
        // 非锚点的 role=link 也可能是引用帖，只放行仅包裹转帖提示的容器。
        if (link.contains(names[0]) || link.contains(body) ||
            (!link.matches('a') && link.contains(context) && link.textContent.trim() !== context.textContent.trim())) return;
        continue;
      }
      if (!link.matches('a')) return;
      if (href === profile) {
        if (names[0].contains(link)) verified = true;
      } else if (href !== url && href !== url + '/analytics') return;
    }
    if (verified) return { body, author, id: status[2], reason };
  }

  function forget(art) {
    mounted.get(art)?.bar.remove();
    mounted.delete(art);
    art.removeAttribute('data-wlb-folded');
  }
  function clear() {
    for (const art of mounted.keys()) forget(art);
    overrides.clear();
    undo = null;
  }
  function valid(art, post) {
    if (!chrome.runtime?.id || viewer !== account() || mode === 'off' || location.pathname !== '/home' ||
        !art.isConnected || mounted.get(art)?.post !== post) return false;
    const current = identify(art, selfHandle());
    return current?.id === post.id && current.author === post.author && current.body === post.body;
  }
  async function exception(art, post, add, button) {
    const key = 'wlbCleanAllow:' + viewer;
    button.disabled = true;
    try {
      const state = await chrome.storage.local.get(['consent', key, 'wlbClean:' + viewer]);
      if (!state.consent || !valid(art, post) || state['wlbClean:' + viewer] !== mode) return;
      const list = new Set(Array.isArray(state[key]) ? state[key] : []);
      if (add) list.add(post.author);
      else list.delete(post.author);
      undo = add ? post.id : null;
      await chrome.storage.local.set({ [key]: [...list] });
      if (valid(art, post)) sync();
    } catch {
      if (valid(art, post)) button.textContent = en ? 'Save failed · Retry' : '保存失败，重试';
    } finally {
      button.disabled = false;
    }
  }

  function paint(art, post, dark) {
    const { author, id, body, reason } = post;
    const exempt = allowed.has(author);
    if (exempt && undo !== id) return forget(art);
    const folded = !exempt && (overrides.get(id) ?? mode === 'fold');
    const prev = mounted.get(art);
    const key = [author, id, reason, folded, exempt, en].join('/');
    if (prev?.key === key && prev.post.body === body && prev.bar.parentNode === (folded ? art : body.parentNode)) {
      prev.bar.toggleAttribute('data-dark', dark);
      return;
    }
    const focused = prev?.bar.contains(document.activeElement);
    forget(art);
    const bar = document.createElement('div');
    bar.dataset.wlbClean = '';
    bar.toggleAttribute('data-dark', dark);
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup', 'click']) {
      bar.addEventListener(type, e => e.stopPropagation());
    }
    function button(label, action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = event => {
        event.preventDefault();
        if (event.isTrusted && valid(art, post)) action(b);
      };
      bar.append(b);
      return b;
    }
    const why = reason === 'mutual' ? (en ? 'Follow or like exchange' : '互关、互赞邀约')
      : reason === 'social' ? (en ? 'Check-in or friend request' : '报到、交友邀约')
      : (en ? 'Custom rule' : '自定义规则');
    const title = document.createElement('strong');
    bar.append(title);
    let focus;
    if (exempt) {
      title.textContent = (en ? 'Always showing @' : '已始终显示 @') + author;
      focus = button(en ? 'Undo' : '撤销', b => exception(art, post, false, b));
    } else {
      title.textContent = folded ? '@' + author + ' · ' + why
        : reason === 'custom' ? why : (en ? 'Invitation' : '互动邀请');
      const detail = document.createElement('span');
      if (!folded) {
        detail.hidden = true;
        detail.textContent = en
          ? (reason === 'custom' ? 'Matched a custom rule.' : 'Matched the ' + why.toLowerCase() + ' rule.')
          : '匹配了' + why + (reason === 'custom' ? '。' : '规则。');
        const explain = button(en ? 'Why?' : '为什么标记', b => {
          detail.hidden = !detail.hidden;
          b.ariaExpanded = String(!detail.hidden);
          b.textContent = detail.hidden ? (en ? 'Why?' : '为什么标记') : (en ? 'Hide reason' : '隐藏原因');
        });
        explain.ariaExpanded = 'false';
      }
      focus = button(folded ? (en ? 'Show post' : '展开这条') : (en ? 'Collapse' : '收起这条'), () => {
        if (folded === (mode === 'fold')) overrides.set(id, !folded);
        else overrides.delete(id);
        scan();
      });
      focus.ariaExpanded = String(!folded);
      button(en ? 'Always show this author' : '始终显示此人', b => exception(art, post, true, b));
      if (!folded) bar.append(detail);
    }
    mounted.set(art, { key, bar, post });
    if (folded) art.prepend(bar);
    else body.before(bar);
    art.toggleAttribute('data-wlb-folded', folded);
    if (focused) focus.focus({ preventScroll: true });
  }

  function scan() {
    frame = null;
    if (mode === 'off') return;
    if (!chrome.runtime?.id) return stop();
    if (viewer !== account()) { stop(); sync(); return; }
    if (location.pathname !== '/home') return clear();
    const self = selfHandle();
    if (!self) return clear();
    const rgb = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    const dark = !!rgb && +rgb[0] + +rgb[1] + +rgb[2] < 280 && rgb[3] !== '0';
    for (const art of mounted.keys()) if (!art.isConnected || !art.matches(POST)) forget(art);
    for (const art of document.querySelectorAll(POST)) {
      // X 可能复制整帖或只替换内部节点，副本中的旧按钮已丢失事件监听。
      const prev = mounted.get(art);
      if ((!prev || !art.contains(prev.bar)) && art.querySelector('[data-wlb-clean]')) {
        for (const old of art.querySelectorAll('[data-wlb-clean]')) if (old.closest('article') === art) old.remove();
        art.removeAttribute('data-wlb-folded');
      }
      const post = identify(art, self);
      if (post) paint(art, post, dark);
      else if (mounted.has(art)) forget(art);
    }
  }
  function schedule() {
    if (mode !== 'off' && !frame) frame = requestAnimationFrame(scan);
  }
  const observer = new MutationObserver(records => {
    if (location.pathname !== '/home' && !mounted.size) return;
    if (records.some(r => !r.target.closest?.('[data-wlb-clean]'))) schedule();
  });
  function stop() {
    observer.disconnect();
    cancelAnimationFrame(frame);
    frame = null;
    mode = 'off';
    clear();
    style.remove();
    allowed.clear();
    classify = null;
  }
  async function sync() {
    const n = ++seq;
    if (!chrome.runtime?.id) return stop();
    try {
      const { consent } = await chrome.storage.local.get('consent');
      if (n !== seq) return;
      const id = consent && account();
      if (!id || id !== viewer) stop();
      viewer = id;
      if (!id) return;
      const key = 'wlbClean:' + id, list = 'wlbCleanAllow:' + id, rules = 'wlbCleanRules:' + id;
      const state = await chrome.storage.local.get(['consent', 'lang', key, list, rules]);
      if (n !== seq) return;
      if (!state.consent || id !== account() || !['mark', 'fold'].includes(state[key])) return stop();
      if (mode !== state[key]) clear();
      classify = globalThis.wlbInvites.compile(state[rules]);
      mode = state[key];
      en = state.lang === 'en' || (state.lang !== 'zh' && !/^zh\b/i.test(chrome.i18n.getUILanguage()));
      allowed = new Set(Array.isArray(state[list]) ? state[list] : []);
      if (!style.isConnected) (document.head || document.documentElement).append(style);
      observer.observe(document, { childList: true, characterData: true, subtree: true, attributes: true,
        attributeFilter: ['href', 'data-testid', 'role', 'aria-modal', 'alt', 'src', 'hidden', 'aria-hidden'] });
      observer.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
      schedule();
    } catch {
      if (n === seq) stop();
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.consent && !changes.consent.newValue) { ++seq; stop(); viewer = null; return; }
    if (changes['wlbCleanRules:' + viewer]) { stop(); sync(); return; }
    if (changes.consent || changes.lang || changes.wlbViewerId || changes['wlbClean:' + viewer] ||
        changes['wlbCleanAllow:' + viewer]) sync();
  });
  window.navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('pageshow', sync);
  window.addEventListener('focus', sync);
  globalThis.cookieStore?.addEventListener('change', e => {
    if ([...e.changed, ...e.deleted].some(c => c.name === 'twid')) sync();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, { once: true });
  else sync();
})();
