// 主页时间线和帖子页（主帖和下面的评论）：每条帖子右上角显示你和作者的关注关系。没关注的能点「关注」「回关」，已关注、已互关只显示。
// 关系来自 X 页面自己加载的数据（页面脚本转过来），不额外请求，不保存。点关注计入每 15 分钟 15 次的限速，结果交给面板记账。
(() => {
  const TEXT = {
    zh: { follow: '关注', back: '回关', following: '已关注', mutual: '已互关', requested: '已申请', busy: '…', full: '15 分钟内满 15 次了，约 {n} 分钟后再点', failed: '没关注上：{e}', tipFollow: '往来簿：你们还没互相关注，点一下关注', tipBack: '往来簿：TA 关注了你，点一下回关', tipFollowing: '往来簿：你关注了 TA，TA 还没回关', tipMutual: '往来簿：你们互相关注', tipRequested: '往来簿：TA 锁了账号，关注申请已发出' },
    en: { follow: 'Follow', back: 'Follow back', following: 'Following', mutual: 'Mutual', requested: 'Requested', busy: '…', full: '15 follows in 15 minutes reached. Try again in about {n} min', failed: 'Couldn’t follow: {e}', tipFollow: 'Wanglaibu: you don’t follow each other. Click to follow', tipBack: 'Wanglaibu: they follow you. Click to follow back', tipFollowing: 'Wanglaibu: you follow them, they don’t follow back', tipMutual: 'Wanglaibu: you follow each other', tipRequested: 'Wanglaibu: protected account, follow request sent' },
  };
  const MARK = 'data-wlb-follow';
  const WINDOW = 15 * 60e3, LIMIT = 15;
  const rels = new Map(); // 用户名（小写）→ 作者资料和关系
  let on = false, lang = 'zh', queued = false;

  const me = () => decodeURIComponent(document.cookie.match(/(?:^|; )twid=([^;]+)/)?.[1] || '').match(/u=(\d+)/)?.[1] || null;
  const here = () => location.pathname === '/home' || /^\/\w{1,15}\/status\/\d+\/?$/.test(location.pathname);
  const T = (k, p = {}) => TEXT[lang][k].replace(/\{(\w+)\}/g, (m, x) => p[x] ?? m);
  const dark = () => { const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g); return m ? +m[0] + +m[1] + +m[2] < 200 : false; };
  const stateOf = (u) => (u.iFollow ? (u.followsMe ? 'mutual' : 'following') : u.requested ? 'requested' : u.followsMe ? 'back' : 'follow');
  const TIP = { follow: 'tipFollow', back: 'tipBack', following: 'tipFollowing', mutual: 'tipMutual', requested: 'tipRequested' };

  function paint(b, u) {
    const st = b.dataset.busy ? 'busy' : stateOf(u);
    const act = st === 'follow' || st === 'back';
    const d = dark();
    if (!b.dataset.note) b.title = st === 'busy' ? '' : T(TIP[st]);
    if (b.dataset.state === st && b.dataset.dark === String(d) && b.dataset.lang === lang) return; // 没变就不动，免得自己触发自己
    b.dataset.dark = String(d);
    b.dataset.lang = lang;
    b.textContent = T(st);
    b.disabled = !act;
    b.dataset.state = st;
    const solid = st === 'back' ? ['#1D9BF0', '#fff', '#1D9BF0'] : st === 'follow' || st === 'busy' ? (d ? ['#EFF3F4', '#0F1419', '#EFF3F4'] : ['#0F1419', '#fff', '#0F1419']) : null;
    const line = st === 'mutual' ? '#00BA7C' : d ? '#71767B' : '#536471';
    const [bg, fg, bd] = solid || ['transparent', line, d ? '#536471' : '#CFD9DE'];
    b.style.cssText = `all:unset;box-sizing:border-box;display:inline-flex;align-items:center;height:26px;padding:0 12px;margin-right:8px;border-radius:9999px;border:1px solid ${bd};background:${bg};color:${fg};font:700 13px/1 -apple-system,"PingFang SC","Segoe UI",sans-serif;white-space:nowrap;cursor:${act ? 'pointer' : 'default'};align-self:center`;
  }

  // 名字右边那一组（Grok、更多）：从「更多」往上找，找到不含名字的最外层。Grok 可能晚一点才画出来，不能靠数子元素
  function slotOf(art) {
    let n = art.querySelector('[data-testid="caret"]');
    if (!n) return null;
    while (n.parentElement && n.parentElement !== art && !n.parentElement.querySelector('[data-testid="User-Name"]')) n = n.parentElement;
    if (n === art || n.contains(art.querySelector('[data-testid="User-Name"]'))) return null;
    const st = getComputedStyle(n);
    if (st.display !== 'flex' || st.flexDirection !== 'row') Object.assign(n.style, { display: 'flex', flexDirection: 'row', alignItems: 'center' });
    return n;
  }
  function handleOf(art) {
    const href = art.querySelector('[data-testid="User-Name"] a[href^="/"]')?.getAttribute('href') || '';
    return href.match(/^\/(\w{1,15})$/)?.[1]?.toLowerCase() || null;
  }

  function scan() {
    queued = false;
    if (!on || !here()) return;
    const self = me();
    for (const art of document.querySelectorAll('article[data-testid="tweet"]')) {
      const h = handleOf(art);
      const u = h && rels.get(h);
      let b = art.querySelector(`[${MARK}]`);
      if (b && b.dataset.handle !== h) { b.remove(); b = null; } // X 复用了这个格子
      // 帖子页主帖 X 自己带了「关注」，同样是关注就不重复显示；回关、已关注、已互关还有额外信息，照常显示
      const dup = !b?.dataset.busy && stateOf(u || {}) === 'follow' && art.querySelector('[data-testid$="-follow"]');
      if (!u || u.id === self || dup) { b?.remove(); continue; }
      if (!b) {
        const slot = slotOf(art);
        if (!slot) continue;
        b = document.createElement('button');
        b.type = 'button';
        b.setAttribute(MARK, '');
        b.dataset.handle = h;
        b.addEventListener('click', click, true);
        slot.prepend(b);
      }
      else if (b.previousElementSibling) b.parentElement.prepend(b); // Grok 晚画出来插到了前面，挪回最左
      paint(b, u);
    }
  }
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  const watch = new MutationObserver(later);

  function note(b, text) {
    b.dataset.note = '1';
    b.title = text;
    setTimeout(() => { delete b.dataset.note; later(); }, 8000);
  }

  async function click(e) {
    e.preventDefault();
    e.stopPropagation(); // 不让 X 打开这条帖子
    const b = e.currentTarget;
    const u = rels.get(b.dataset.handle);
    const self = me();
    if (!u || !self || b.dataset.busy || !['follow', 'back'].includes(stateOf(u)) || !chrome.runtime?.id) return;
    const key = 'actions_' + self;
    const now = Date.now();
    const recent = ((await chrome.storage.local.get(key))[key] || []).filter((t) => now - t < WINDOW).sort((a, b) => a - b);
    if (recent.length >= LIMIT) return note(b, T('full', { n: Math.max(1, Math.ceil((recent[0] + WINDOW - now) / 6e4)) }));
    await chrome.storage.local.set({ [key]: [...recent, now] }); // 先记账再动手，失败也算一次
    b.dataset.busy = '1';
    later();
    const reqId = 'wlb-follow-' + crypto.randomUUID();
    const r = await new Promise((resolve) => {
      const timer = setTimeout(() => done({ ok: false, error: 'X 页面没有响应' }), 20000);
      function done(v) { clearTimeout(timer); window.removeEventListener('message', hear); resolve(v); }
      function hear(m) { if (m.source === window && m.data?.from === 'wanglaibu-page' && m.data.type === 'done' && m.data.reqId === reqId) done(m.data.result || {}); }
      window.addEventListener('message', hear);
      window.postMessage({ from: 'wanglaibu-content', type: 'relation', action: 'follow', id: u.id, viewerId: self, reqId }, location.origin);
    });
    delete b.dataset.busy;
    if (r.ok) {
      if (u.locked) u.requested = true; else u.iFollow = true;
      // 交给面板记进名册：面板开着马上记，没开下次打开时记
      const q = 'outside_' + self;
      const list = (await chrome.storage.local.get(q))[q] || [];
      await chrome.storage.local.set({ [q]: [...list, { id: u.id, action: 'follow', at: Date.now(), user: u }].slice(-500) });
    } else note(b, T('failed', { e: Array.isArray(r.error) ? r.error[0] : r.error || '' }));
    for (const x of document.querySelectorAll(`[${MARK}][data-handle="${b.dataset.handle}"]`)) paint(x, u);
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!on || e.source !== window || d?.from !== 'wanglaibu-page' || d.type !== 'rels' || !Array.isArray(d.users)) return;
    for (const u of d.users) {
      if (!/^\d+$/.test(u?.id) || !/^\w{1,15}$/.test(u.handle)) continue;
      const old = rels.get(u.handle.toLowerCase());
      if (old?.iFollow && !u.iFollow && Date.now() - (old.at || 0) < 6e4) continue; // 刚点完关注，X 旧数据还没跟上
      rels.set(u.handle.toLowerCase(), { ...u, at: Date.now() });
    }
    if (rels.size > 5000) rels.delete(rels.keys().next().value);
    later();
  });

  function clear() { for (const n of document.querySelectorAll(`[${MARK}]`)) n.remove(); }
  async function sync() {
    if (!chrome.runtime?.id) return;
    const { consent, followBtn, lang: setting } = await chrome.storage.local.get(['consent', 'followBtn', 'lang']);
    const was = lang;
    lang = ['zh', 'en'].includes(setting) ? setting : /^zh\b/i.test(navigator.language) ? 'zh' : 'en';
    const want = !!(consent && followBtn);
    if (want && (!on || was !== lang)) { clear(); on = true; watch.observe(document, { childList: true, subtree: true }); later(); }
    else if (!want && on) { on = false; watch.disconnect(); clear(); rels.clear(); }
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && (c.consent || c.followBtn || c.lang) && sync());
  sync();
})();
