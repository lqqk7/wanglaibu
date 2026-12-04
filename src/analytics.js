// 把 X 分析页没翻的英文换成中文。只改页面上显示的字，不读数据，不发请求，不保存。
(() => {
  const tr = globalThis.wlbAnalyticsZh;
  const ATTRS = ['aria-label', 'placeholder', 'title', 'alt'];
  const SKIP = 'header[role=banner],script,style,textarea,[contenteditable],[dir=auto],[data-testid=tweetText],[data-testid=User-Name]'; // 侧栏和用户写的内容不动
  const texts = new WeakMap(); // 节点 → [原文, 译文]，关掉开关时还原
  const attrs = new WeakMap();
  let on = false, here = false;

  function text(n) {
    if (n.parentElement?.closest(SKIP)) return;
    const zh = tr(n.data);
    if (zh != null) { texts.set(n, [n.data, zh]); n.data = zh; }
  }
  function attr(el, a) {
    const v = el.getAttribute(a);
    const zh = v && !el.closest(SKIP) && tr(v);
    if (!zh) return;
    attrs.set(el, { ...attrs.get(el), [a]: [v, zh] });
    el.setAttribute(a, zh);
  }
  function walk(root, onText, onAttr) {
    if (root.nodeType === 3) return onText(root);
    if (root.nodeType !== 1) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = root; n; n = w.nextNode()) if (n.nodeType === 3) onText(n); else for (const a of ATTRS) if (n.hasAttribute(a)) onAttr(n, a);
  }
  // X 换页不刷新，每次页面有变化时看一眼地址
  const seen = new MutationObserver((list) => {
    const was = here;
    here = /^\/i\/account_analytics(\/|$)/.test(location.pathname);
    if (!here) return;
    if (!was) return walk(document.body, text, attr);
    for (const m of list) {
      if (m.type === 'characterData') text(m.target);
      else if (m.type === 'attributes') attr(m.target, m.attributeName);
      else for (const n of m.addedNodes) if (n.isConnected) walk(n, text, attr);
    }
  });
  function start() {
    seen.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    here = /^\/i\/account_analytics(\/|$)/.test(location.pathname);
    if (here && document.body) walk(document.body, text, attr);
  }
  function stop() {
    seen.disconnect();
    here = false;
    if (document.body) walk(document.body, (n) => { const t = texts.get(n); if (t && n.data === t[1]) n.data = t[0]; }, (el, a) => { const t = attrs.get(el)?.[a]; if (t && el.getAttribute(a) === t[1]) el.setAttribute(a, t[0]); });
  }
  async function sync() {
    const { consent, analyticsZh } = await chrome.storage.local.get(['consent', 'analyticsZh']);
    const want = !!(consent && analyticsZh);
    if (want !== on) (on = want) ? start() : stop();
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && (c.consent || c.analyticsZh) && sync());
  sync();
})();
