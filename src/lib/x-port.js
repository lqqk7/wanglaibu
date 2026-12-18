import { recordConnection, recordDiagnostic } from './diagnostics.js';

// 只用于已检查归属的任务页。页面加载完也缺用户名时，必须再次匹配同一登录 ID，不能覆盖页面给出的身份或冲突。
export function taskIdentity(hi, job, scope, attempt = 1) {
  const d = hi?.diagnostic;
  if (hi?.ok && hi.documentId && typeof hi.viewerId === 'string' && /^\d{1,25}$/.test(hi.viewerId) &&
      hi.viewerId === job.viewerId && hi.handle === null && d?.loaded === true && d.source === 'none' &&
      d.nav === false && d.initial === false && d.profile === false && !d.conflict &&
      !['mismatch', 'invalidName'].includes(d.initState) && !['other', 'mismatch', 'invalidName'].includes(d.viewer) &&
      typeof job.handle === 'string' && /^[a-z0-9_]{1,15}$/i.test(job.handle)) {
    hi = { ...hi, handle: job.handle, diagnostic: { ...d, source: 'task' } };
  }
  if ((d && (attempt === 1 || hi.handle || d.conflict)) || (attempt === 24 && !hi?.handle)) {
    recordConnection(hi, true, scope, attempt);
  }
  return hi;
}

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

