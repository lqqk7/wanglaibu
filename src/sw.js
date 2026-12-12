import { installTrail } from './lib/trail.js';
import { bond } from './lib/social-data.js';
import { savePosts, prune, getKV, repliesFrom, sentReplies, repliesSince } from './lib/db.js';
import { buildZipParts } from './lib/zip.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
chrome.runtime.onStartup.addListener(() => prune().catch(console.error));

const ALLOWED_MEDIA = /^https:\/\/(?:pbs|video)\.twimg\.com\//;
const SAFE_BASE = /^[A-Za-z0-9_-]{1,80}\.(?:jpg|jpeg|png|webp|mp4)$/;
const SAFE_ZIP = /^[A-Za-z0-9_-]{1,80}\.zip$/;
const MAX_BATCH = 200;
const OFFSCREEN_URL = 'src/offscreen.html';

const pendingBlobs = new Map(); // downloadId -> { blobUrl, timer }
let dlWatched = false;

async function fetchMediaEntries(list) {
  const entries = new Array(list.length);
  let next = 0, lastErr = '';
  const worker = async () => {
    while (next < list.length) {
      const idx = next++;
      const f = list[idx];
      try {
        const res = await fetch(f.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        entries[idx] = { name: f.base, data: new Uint8Array(await res.arrayBuffer()) };
      } catch (e) {
        lastErr = String(e?.message || e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
  return { entries: entries.filter(Boolean), lastErr };
}

async function saveToPickedDir(dir, list) {
  const perm = await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied');
  if (perm !== 'granted') return { ok: false, error: 'dir-permission' };
  let count = 0, failed = 0, next = 0, lastErr = '';
  const worker = async () => {
    while (next < list.length) {
      const f = list[next++];
      try {
        const res = await fetch(f.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const fh = await dir.getFileHandle(f.base, { create: true });
        const w = await fh.createWritable();
        try {
          if (res.body && w.write) await res.body.pipeTo(w);
          else { await w.write(await res.blob()); await w.close(); }
        } catch (e) {
          await w.abort?.().catch(() => {});
          throw e;
        }
        count++;
      } catch (e) {
        failed++;
        lastErr = String(e?.message || e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
  return count ? { ok: true, count, total: list.length, failed } : { ok: false, error: lastErr || 'failed' };
}

async function saveZipToPickedDir(dir, list, zipName) {
  const perm = await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied');
  if (perm !== 'granted') return { ok: false, error: 'dir-permission' };
  const { entries, lastErr } = await fetchMediaEntries(list);
  if (!entries.length) return { ok: false, error: lastErr || 'failed' };
  const parts = buildZipParts(entries);
  const fh = await dir.getFileHandle(zipName, { create: true });
  const w = await fh.createWritable();
  try {
    for (const part of parts) await w.write(part);
    await w.close();
  } catch (e) {
    await w.abort?.().catch(() => {});
    throw e;
  }
  return { ok: true, zip: true, count: entries.length, total: list.length, failed: list.length - entries.length };
}

async function ensureOffscreen() {
  if (chrome.runtime.getContexts) {
    const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] }).catch(() => []);
    if (existing.length) return;
  }
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['BLOBS'],
    justification: 'Package multiple post media files into one ZIP download',
  }).catch((e) => {
    if (!/single offscreen/i.test(String(e?.message || e))) throw e;
  });
}

async function releaseOffscreenBlob(blobUrl) {
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'zip-revoke', blobUrl }).catch(() => null);
  if ((!res || res.active === 0) && pendingBlobs.size === 0) {
    await chrome.offscreen?.closeDocument?.().catch(() => {});
  }
}

function watchDownloads() {
  if (dlWatched || !chrome.downloads?.onChanged?.addListener) return;
  dlWatched = true;
  chrome.downloads.onChanged.addListener((delta) => {
    const rec = pendingBlobs.get(delta.id);
    if (!rec) return;
    if (delta.state?.current === 'complete' || delta.state?.current === 'interrupted') {
      clearTimeout(rec.timer);
      pendingBlobs.delete(delta.id);
      releaseOffscreenBlob(rec.blobUrl);
    }
  });
}
watchDownloads();

async function downloadZipViaOffscreen(list, zipName, saveAs) {
  if (!chrome.offscreen?.createDocument) return null;
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'zip-create', files: list });
  if (!res?.ok || !res.blobUrl) return { ok: false, error: res?.error || 'zip-failed' };
  watchDownloads();
  try {
    const dlId = await chrome.downloads.download({ url: res.blobUrl, filename: zipName, saveAs });
    const timer = setTimeout(() => {
      if (pendingBlobs.delete(dlId)) releaseOffscreenBlob(res.blobUrl);
    }, 5 * 60 * 1000);
    pendingBlobs.set(dlId, { blobUrl: res.blobUrl, timer });
    return { ok: true, zip: true, count: res.count, total: res.total, failed: res.failed };
  } catch (e) {
    await releaseOffscreenBlob(res.blobUrl);
    return { ok: false, error: String(e?.message || e) };
  }
}

installTrail();

async function postcardImage(url) {
  const { consent, postcardBtn } = await chrome.storage.local.get(['consent', 'postcardBtn']);
  if (!consent || !postcardBtn || !/^https:\/\/pbs\.twimg\.com\/(media|profile_images|sticky)\//.test(url)) return { error: 'disabled' };
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) return { error: 'unavailable' };
  const blob = await response.blob();
  if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type) || blob.size > 20 * 1024 * 1024) return { error: 'invalid' };
  const reader = new FileReader();
  return new Promise((resolve) => {
    reader.onload = () => resolve({ dataUrl: reader.result });
    reader.onerror = () => resolve({ error: 'read' });
    reader.readAsDataURL(blob);
  });
}

async function relationshipInfo({ viewer, id }) {
  if (!/^\d{1,25}$/.test(viewer)) return {};
  const key = 'state_' + viewer;
  const data = await chrome.storage.local.get(['consent', 'profileBond', 'showReplies', ...(id ? [key] : [])]);
  if (!data.consent) return {};
  if (!id && data.showReplies) {
    const counts = {};
    for (const r of await repliesSince(viewer, 0)) counts[r.uid] = (counts[r.uid] || 0) + 1;
    return counts;
  }
  if (!data.profileBond || !/^\d{1,25}$/.test(id)) return {};
  const state = data[key] || { events: [], met: {} };
  const received = await repliesFrom(viewer, id);
  const sent = (await sentReplies(viewer)).filter((r) => r.uid === id);
  const first = [...received, ...sent].sort((a, b) => a.at - b.at)[0];
  return {
    ...bond(state, id, { first: first?.at }, Date.now()),
    first, received: received.length, sent: sent.length,
  };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg?.target === 'offscreen') return;
  if (msg?.type === 'wlbImage' || msg?.type === 'wlbRelationship') {
    if (sender.origin !== 'https://x.com') return;
    const response = msg.type === 'wlbImage' ? postcardImage(msg.url) : relationshipInfo(msg);
    response.then(reply, () => reply({ error: 'failed' }));
    return true;
  }
  if (msg?.type === 'posts' && Array.isArray(msg.posts)) {
    (async () => {
      const { consent, capture } = await chrome.storage.local.get(['consent', 'capture']);
      if (consent && capture) await savePosts(msg.posts.slice(0, 200));
    })().catch(console.error).finally(() => reply(true));
    return true;
  }
  if (msg?.type === 'download' && Array.isArray(msg.files)) {
    (async () => {
      const { consent, mediaBtn, mediaSaveAs } = await chrome.storage.local.get(['consent', 'mediaBtn', 'mediaSaveAs']);
      if (!consent || !mediaBtn) return { ok: false, error: 'disabled' };
      const list = msg.files.slice(0, MAX_BATCH)
        .map((f) => ({ url: f?.url || '', base: String(f?.filename || '').replace(/^.*\//, '') }))
        .filter((f) => ALLOWED_MEDIA.test(f.url) && SAFE_BASE.test(f.base));
      if (!list.length) return { ok: false, error: 'invalid' };
      const zipName = typeof msg.zipName === 'string' ? msg.zipName.replace(/^.*\//, '') : '';
      const wantZip = list.length > 1 && SAFE_ZIP.test(zipName);
      const saveAs = !!mediaSaveAs;
      // 选择默认路径模式且已自选本机文件夹：直接写进用户选定的文件夹，不套子文件夹
      if (!saveAs) {
        const dir = await getKV('mediaDirHandle').catch(() => null);
        if (dir) return wantZip ? await saveZipToPickedDir(dir, list, zipName) : await saveToPickedDir(dir, list);
      }
      const has = await chrome.permissions?.contains({ permissions: ['downloads'] }).catch(() => false);
      if (!has || !chrome.downloads?.download) return { ok: false, error: 'no-permission' };
      if (wantZip) {
        const zipped = await downloadZipViaOffscreen(list, zipName, saveAs);
        if (zipped) return zipped;
      }
      let count = 0, lastErr = '';
      for (const f of list) {
        try {
          await chrome.downloads.download({ url: f.url, filename: f.base, saveAs });
          count++;
        } catch (e) {
          lastErr = String(e?.message || e);
          if (saveAs) break; // 每次询问模式下用户取消，停止继续弹剩余保存框
        }
      }
      return count ? { ok: true, count, total: list.length, failed: list.length - count } : { ok: false, error: lastErr || 'failed' };
    })().then(reply).catch((err) => reply({ ok: false, error: String(err?.message || err) }));
    return true;
  }
});
