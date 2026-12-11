// 离屏文档：仅用于批量打包 ZIP 时创建 Blob URL（MV3 Service Worker 无 URL.createObjectURL）。
// 与后台共享扩展来源，仅拉取白名单内的 X 媒体直链并在下载结束后立即释放 Blob。
import { buildZipParts } from './lib/zip.js';

const ALLOWED_MEDIA = /^https:\/\/(?:pbs|video)\.twimg\.com\//;
const SAFE_BASE = /^[A-Za-z0-9_-]{1,80}\.(?:jpg|jpeg|png|webp|mp4)$/;
const activeUrls = new Set();

async function fetchMediaEntries(files) {
  const entries = new Array(files.length);
  let next = 0, lastErr = '';
  const worker = async () => {
    while (next < files.length) {
      const idx = next++;
      const f = files[idx];
      try {
        const res = await fetch(f.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        entries[idx] = { name: f.base, data: buf };
      } catch (e) {
        lastErr = String(e?.message || e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker));
  return { entries: entries.filter(Boolean), lastErr };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg?.target !== 'offscreen') return;
  if (msg.type === 'zip-create' && Array.isArray(msg.files)) {
    (async () => {
      const list = msg.files
        .map((f) => ({ url: String(f?.url || ''), base: String(f?.base || '') }))
        .filter((f) => ALLOWED_MEDIA.test(f.url) && SAFE_BASE.test(f.base));
      if (!list.length) return { ok: false, error: 'invalid' };
      const { entries, lastErr } = await fetchMediaEntries(list);
      if (!entries.length) return { ok: false, error: lastErr || 'failed' };
      const parts = buildZipParts(entries);
      const blob = new Blob(parts, { type: 'application/zip' });
      const blobUrl = URL.createObjectURL(blob);
      activeUrls.add(blobUrl);
      return { ok: true, blobUrl, count: entries.length, total: list.length, failed: list.length - entries.length };
    })().then(reply).catch((err) => reply({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  if (msg.type === 'zip-revoke') {
    if (msg.blobUrl && activeUrls.has(msg.blobUrl)) {
      URL.revokeObjectURL(msg.blobUrl);
      activeUrls.delete(msg.blobUrl);
    }
    reply({ ok: true, active: activeUrls.size });
    return false;
  }
});
