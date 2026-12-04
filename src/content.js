// 扩展环境：在面板和页面脚本之间转发消息。
(() => {
  const ports = new Map();
  const toPage = (msg) => window.postMessage({ from: 'wanglaibu-content', ...msg }, location.origin);

  async function syncCapture() {
    const { capture } = await chrome.storage.local.get('capture');
    toPage({ type: 'capture', on: !!capture });
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && c.capture && syncCapture());

  // 每个指令一条连接；面板关掉，连接断开，扫描随之停止
  chrome.runtime.onConnect.addListener((port) => {
    const reqId = crypto.randomUUID();
    ports.set(reqId, port);
    port.onMessage.addListener((msg) => toPage({ ...msg, reqId }));
    port.onDisconnect.addListener(() => { ports.delete(reqId); toPage({ type: 'stop', reqId }); });
  });

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || d?.from !== 'wanglaibu-page') return;
    if (d.type === 'ready') syncCapture();
    else if (d.type === 'posts') chrome.runtime?.sendMessage({ type: 'posts', posts: d.posts }).catch(() => {});
    else ports.get(d.reqId)?.postMessage(d);
  });
  syncCapture();
})();
