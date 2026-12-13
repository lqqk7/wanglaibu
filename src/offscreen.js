// 单个 GIF 和 ZIP 内的 GIF 共用本地转码，普通视频保留原始字节。
// 与后台共享扩展来源，仅拉取白名单内的 X 媒体直链并在下载结束后立即释放 Blob。
import { videoToGif } from './lib/video-gif.js';
import { buildZipParts } from './lib/zip.js';

const ALLOWED_MEDIA = /^https:\/\/(?:pbs|video)\.twimg\.com\//;
const SAFE_BASE = /^[A-Za-z0-9_-]{1,80}\.(?:jpg|jpeg|png|webp|gif|mp4)$/;
const activeUrls = new Set();

// 连续点击或混合打包时只保留一个解码器，避免大动图同时占用多份画布和编码缓冲区。
let encoding = Promise.resolve();
function encodeGif(blob) {
  const result = encoding.then(() => videoToGif(blob));
  encoding = result.then(() => {}, () => {});
  return result;
}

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
        const buf = f.base.endsWith('.gif')
          ? await encodeGif(await res.blob())
          : new Uint8Array(await res.arrayBuffer());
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
  const zip = msg.type === 'zip-create';
  if ((zip || msg.type === 'gif-create') && Array.isArray(msg.files)) {
    (async () => {
      const list = msg.files
        .map((f) => ({ url: String(f?.url || ''), base: String(f?.base || '') }))
        .filter((f) => ALLOWED_MEDIA.test(f.url) && SAFE_BASE.test(f.base));
      if (!list.length || (!zip && (list.length !== 1 || !list[0].base.endsWith('.gif')))) return { ok: false, error: 'invalid' };
      const { entries, lastErr } = await fetchMediaEntries(list);
      if (!entries.length) return { ok: false, error: lastErr || 'failed' };
      const blob = zip
        ? new Blob(buildZipParts(entries), { type: 'application/zip' })
        : new Blob([entries[0].data], { type: 'image/gif' });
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
