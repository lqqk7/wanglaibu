// 扩展环境：在面板和页面脚本之间转发消息。
(() => {
  const ports = new Map();
  // 同一个标签刷新后会更换标识，不能只按标签编号恢复页面内的翻页状态。
  const documentId = crypto.randomUUID();
  const toPage = (msg) => window.postMessage({ from: 'wanglaibu-content', ...msg }, location.origin);

  // 扩展更新或重新加载后，没刷新的标签页里还是旧脚本，已经连不上扩展：让页面停止读取
  const gone = () => !chrome.runtime?.id && (toPage({ type: 'allow', agreed: false }), true);

  // 仅后台创建的专用名单页允许带着已保存的位置加载，不在 URL 中放账号编号或游标。
  const seed = /^#wlb-[0-9a-f-]{36}$/.test(location.hash) && location.pathname.endsWith('/followers')
    ? chrome.runtime.sendMessage({ type: 'scanSeed' }).catch(() => null) : null;
  async function syncAllow() {
    if (gone()) return;
    const { consent, capture, replyCtx, followBtn, mediaBtn, showTags, showDays, showReplies, showLastChat, profileBond } =
      await chrome.storage.local.get(['consent', 'capture', 'replyCtx', 'followBtn', 'mediaBtn', 'showTags', 'showDays', 'showReplies', 'showLastChat', 'profileBond']);
    toPage({ type: 'allow', seed: consent && seed ? await seed : null, agreed: !!consent, capture: !!capture, ctx: !!replyCtx, follow: !!(followBtn || showTags || showDays || showReplies || showLastChat || profileBond), media: !!mediaBtn });
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && (c.consent || c.capture || c.replyCtx || c.followBtn || c.mediaBtn || c.showDays || c.showTags || c.showReplies || c.showLastChat || c.profileBond) && syncAllow());

  // 只认开关自己的名称。设置页还包含其他过滤选项，不能按位置或整页文案猜测。
  const qualityLabels = new Set([
    '质量过滤', '质量过滤器', '品質篩選', '品質篩選器', '品質過濾', '品質過濾器',
    'quality filter', 'クオリティフィルター', '퀄리티 필터', 'filtro de calidad',
    'filtre de qualité', 'qualitätsfilter', 'filtro de qualidade', 'filtro qualità',
  ]);
  function qualityName(el) {
    const ids = el.getAttribute('aria-labelledby')?.trim();
    if (ids) return ids.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ');
    const name = el.getAttribute('aria-label')?.trim();
    if (name) return name;
    if (el.labels?.length === 1) return el.labels[0].innerText.trim().split('\n')[0];
    return '';
  }

  function qualityState() {
    const controls = document.querySelectorAll(':is(main, [role="main"]) :is(input[type="checkbox"], [role="checkbox"], [role="switch"])');
    // X 用透明的原生 checkbox 覆盖自绘开关，不能用 opacity 判断是否隐藏。
    const matches = [...controls].filter(el => el.checkVisibility({ visibilityProperty: true })
      && !el.closest('[hidden], [aria-hidden="true"]')
      && qualityLabels.has(qualityName(el).trim().replace(/\s+/g, ' ').toLowerCase()));
    if (matches.length !== 1) return;
    const el = matches[0];
    if (el.disabled || el.indeterminate || el.closest('[aria-busy="true"], [aria-disabled="true"]')) return;
    const aria = el.getAttribute('aria-checked');
    if (el.matches('input[type="checkbox"]')) {
      if (aria === null || aria === String(el.checked)) return el.checked;
    } else if (aria === 'true' || aria === 'false') return aria === 'true';
  }

  async function readQualityFilter({ viewerId, handle, documentId: expected }) {
    if (expected !== documentId || !viewerId || typeof handle !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return { ok: false };
    if (!(await chrome.storage.local.get('consent')).consent) return { ok: false };
    handle = handle.toLowerCase();
    const deadline = Date.now() + 6000;
    let previous, previousLinks;
    while (Date.now() < deadline) {
      if (location.origin !== 'https://x.com' || !/^\/settings\/notifications\/filters\/?$/.test(location.pathname)) break;
      // 后台已在此文档中核实用户名。等待开关稳定期间仍要防止切号或导航显示其他账号。
      const twid = document.cookie.match(/(?:^|;\s*)twid=([^;]+)/)?.[1];
      if (!twid || decodeURIComponent(twid).replace(/^"|"$/g, '') !== 'u=' + viewerId) break;
      const profiles = document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]');
      if ([...profiles].some(a => a.origin !== location.origin || a.pathname.replace(/\/$/, '').toLowerCase() !== '/' + handle)) break;
      const enabled = qualityState();
      // 等待账号与开关一起渲染稳定，不能把加载中的默认值当作已关闭。
      if (typeof enabled === 'boolean' && enabled === previous && profiles.length === previousLinks) return { ok: true, enabled, handle };
      previous = enabled;
      previousLinks = profiles.length;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return { ok: false };
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type !== 'qualityFilter' || !chrome.runtime.id || sender.id !== chrome.runtime.id) return;
    readQualityFilter(msg).then(reply, () => reply({ ok: false }));
    return true;
  });

  // 每个指令一条连接。完整扫描由后台持有连接，关闭侧栏不会断开。
  chrome.runtime.onConnect.addListener((port) => {
    const reqId = crypto.randomUUID();
    ports.set(reqId, port);
    // 刚点完同意就来的指令，要等页面那边先知道已同意
    port.onMessage.addListener(async (msg) => { if (msg.type === 'hello') await syncAllow(); toPage({ ...msg, reqId }); });
    port.onDisconnect.addListener(() => { ports.delete(reqId); toPage({ type: 'stop', reqId }); });
  });

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || d?.from !== 'wanglaibu-page' || gone()) return;
    if (d.type === 'ready') syncAllow();
    else if (d.type === 'identityReady') chrome.runtime.sendMessage({ type: 'identityReady' }).catch(() => {});
    else if (d.type === 'registration') {
      chrome.runtime.sendMessage({ type: 'registration', id: d.id, createdAt: d.createdAt }).catch(() => {});
    }
    else if (d.type === 'posts') chrome.runtime.sendMessage({ type: 'posts', posts: d.posts }).catch(() => {});
    else if (d.type === 'checkpoint') ports.get(d.reqId)?.postMessage({ ...d, documentId });
    else if (d.type === 'done' && d.result?.viewerId) ports.get(d.reqId)?.postMessage({ ...d, result: { ...d.result, documentId } });
    else ports.get(d.reqId)?.postMessage(d);
  });
  syncAllow();
})();
