// 扩展环境：在面板和页面脚本之间转发消息。
(() => {
  const ports = new Map();
  const toPage = (msg) => window.postMessage({ from: 'wanglaibu-content', ...msg }, location.origin);

  // 扩展更新或重新加载后，没刷新的标签页里还是旧脚本，已经连不上扩展：让页面停止读取
  const gone = () => !chrome.runtime?.id && (toPage({ type: 'allow', agreed: false }), true);

  async function syncAllow() {
    if (gone()) return;
    const { consent, capture, replyCtx, followBtn, mediaBtn, showTags, showDays, showReplies, profileBond } =
      await chrome.storage.local.get(['consent', 'capture', 'replyCtx', 'followBtn', 'mediaBtn', 'showTags', 'showDays', 'showReplies', 'profileBond']);
    toPage({ type: 'allow', agreed: !!consent, capture: !!capture, ctx: !!replyCtx, follow: !!(followBtn || showTags || showDays || showReplies || profileBond), media: !!mediaBtn });
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && (c.consent || c.capture || c.replyCtx || c.followBtn || c.mediaBtn || c.showDays || c.showTags || c.showReplies || c.profileBond) && syncAllow());

  // 每个指令一条连接；面板关掉，连接断开，扫描随之停止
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
    else if (d.type === 'registration') {
      chrome.runtime.sendMessage({ type: 'registration', id: d.id, createdAt: d.createdAt }).catch(() => {});
    }
    else if (d.type === 'posts') chrome.runtime.sendMessage({ type: 'posts', posts: d.posts }).catch(() => {});
    else ports.get(d.reqId)?.postMessage(d);
  });
  syncAllow();
})();
