import { recordDiagnostic } from './diagnostics.js';

export function call(tabId, msg, { onProgress, onCheckpoint, timeout } = {}) {
  let port, cancel;
  const done = new Promise((resolve) => {
    let timer;
    const end = (r) => { clearTimeout(timer); resolve(r); port.disconnect(); };
    if (onCheckpoint) cancel = () => end({ ok: false, stopped: true });
    const watch = () => {
      if (!timeout) return;
      clearTimeout(timer);
      timer = setTimeout(() => end({ ok: false, lost: true, error: 'X 页面没有响应' }), timeout);
    };
    watch();
    port = chrome.tabs.connect(tabId, { name: 'panel', frameId: 0 });
    port.onMessage.addListener((m) => {
      if (m.type === 'httpIssue') {
        const op = msg.type === 'relation' ? msg.action : msg.type === 'checkRelation' ? 'checkRelation' : msg.op;
        if (op && op === m.op && ['scanPosition', 'following', 'scroll', 'checkRelation', 'relation'].includes(msg.type)) {
          recordDiagnostic(m.limited === true ? 'RATE_LIMIT' : 'API_ERROR', { op, status: m.status, reason: !m.status ? 'network' : undefined });
        }
      } else if (m.type === 'done') end(m.result);
      else if (m.type === 'checkpoint') onCheckpoint?.(m);
      else if (m.type === 'progress') { watch(); onProgress?.(m); }
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      clearTimeout(timer);
      resolve({ ok: false, lost: true, error: 'X 页面刷新或关闭了' });
    });
    port.postMessage(msg);
  });
  return { done, stop: () => { try { port.postMessage({ type: 'stop' }); } catch { /* 已断开 */ } cancel?.(); } };
}
export const ask = (tabId, msg, timeout = 3000) => call(tabId, msg, { timeout }).done;

