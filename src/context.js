// 通知页里，给每条回复补一行「回的是哪条」。帖子由页面脚本向 X 取，这里只负责显示。不保存。
(() => {
  const TEXT = {
    zh: { you: '你', toYou: '↪ 回的是你说的：', toOther: '↪ 回的是 {who} 说的：', upYou: '{who}当时回的是你：', upOther: '{who}当时回的是 {up}：', gone: '↪ 回的那条看不到了，可能删了或者设了保护', media: '[图片或视频]', open: '打开这条帖子' },
    en: { you: 'You', toYou: '↪ Replying to your post: ', toOther: '↪ Replying to {who}: ', upYou: '{who} was replying to you: ', upOther: '{who} was replying to {up}: ', gone: '↪ The post it replies to is unavailable. It may be deleted or protected', media: '[Photo or video]', open: 'Open this post' },
  };
  const MARK = 'data-wlb-ctx';
  const data = new Map(); // 回复编号 → { parent, gp }
  const asked = new Map(); // 回复编号 → 问的时间。页面脚本没回话的，过 15 秒再问
  let on = false, lang = 'zh', queued = false;

  const me = () => decodeURIComponent(document.cookie.match(/(?:^|; )twid=([^;]+)/)?.[1] || '').match(/u=(\d+)/)?.[1] || null;
  const here = () => /^\/notifications(\/|$)/.test(location.pathname);
  const T = (k, p = {}) => TEXT[lang][k].replace(/\{(\w+)\}/g, (m, x) => p[x] ?? m);
  const idOf = (art) => art.querySelector('a[href*="/status/"] time')?.closest('a')?.getAttribute('href')?.match(/\/status\/(\d+)/)?.[1];
  const snippet = (p, max) => {
    const t = String(p.text || '').replace(/^(@\w+\s+)+/, '').replace(/https:\/\/t\.co\/\w+$/, '').replace(/\s+/g, ' ').trim();
    return t ? (t.length > max ? t.slice(0, max) + '…' : t) : T('media');
  };
  const day = (t) => new Date(t).toLocaleDateString(lang === 'en' ? 'en-US' : 'zh-CN', new Date(t).getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });
  const who = (p, cap) => (p.uid === me() ? (cap ? T('you') : lang === 'en' ? 'you' : T('you')) : '@' + p.handle);

  function line(label, p, max) {
    const a = document.createElement(p ? 'a' : 'div');
    a.style.cssText = 'display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:inherit;text-decoration:none';
    a.textContent = p ? `${label}「${snippet(p, max)}」 · ${day(p.postedAt)}` : label;
    if (p) {
      a.href = `/${encodeURIComponent(p.handle)}/status/${p.id}`;
      a.title = `${T('open')}\n${String(p.text || '').slice(0, 300)}`;
      a.addEventListener('click', (e) => e.stopPropagation()); // 不让 X 打开下面那条回复
    }
    return a;
  }
  function render(art, d) {
    const text = art.querySelector('[data-testid="tweetText"]');
    if (!text || art.querySelector(`[${MARK}]`)) return;
    const box = document.createElement('div');
    box.setAttribute(MARK, '');
    box.style.cssText = 'color:rgb(113,118,123);font-size:14px;line-height:20px;margin:2px 0 6px;padding-left:8px;border-left:2px solid rgba(113,118,123,.45)';
    const { parent: p, gp } = d;
    if (!p) box.append(line(T('gone')));
    else {
      box.append(line(p.uid === me() ? T('toYou') : T('toOther', { who: who(p) }), p, 80));
      if (gp) box.append(line(gp.uid === me() ? T('upYou', { who: who(p, true) }) : T('upOther', { who: who(p, true), up: who(gp) }), gp, 60));
    }
    text.before(box);
  }
  function scan() {
    queued = false;
    if (!on || !here()) return;
    const ask = [];
    for (const art of document.querySelectorAll('article[data-testid="tweet"]')) {
      const id = idOf(art);
      if (!id || art.querySelector(`[${MARK}]`)) continue;
      if (data.has(id)) { if (data.get(id)) render(art, data.get(id)); }
      else if (!(Date.now() - asked.get(id) < 15e3)) { asked.set(id, Date.now()); ask.push(id); }
    }
    if (ask.length) window.postMessage({ from: 'wanglaibu-ctx', type: 'need', ids: ask }, location.origin);
  }
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  const watch = new MutationObserver(later);

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!on || e.source !== window || d?.from !== 'wanglaibu-page' || d.type !== 'ctx' || !Array.isArray(d.items)) return;
    for (const it of d.items) if (/^\d+$/.test(it?.id)) data.set(it.id, it.none ? null : { parent: it.parent || null, gp: it.gp || null });
    later();
  });

  function clear() { for (const n of document.querySelectorAll(`[${MARK}]`)) n.remove(); }
  async function sync() {
    if (!chrome.runtime?.id) return;
    const { consent, replyCtx, lang: setting } = await chrome.storage.local.get(['consent', 'replyCtx', 'lang']);
    const was = lang;
    lang = ['zh', 'en'].includes(setting) ? setting : /^zh\b/i.test(navigator.language) ? 'zh' : 'en';
    const want = !!(consent && replyCtx);
    if (want && (!on || was !== lang)) { clear(); on = true; watch.observe(document, { childList: true, subtree: true }); later(); }
    else if (!want && on) { on = false; watch.disconnect(); clear(); data.clear(); asked.clear(); }
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && (c.consent || c.replyCtx || c.lang) && sync());
  sync();
})();
