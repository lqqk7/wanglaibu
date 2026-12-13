// 帖子媒体保存：在每个 X 图片、视频、GIF 右上角浮出独立保存按钮（多图/多视频可单张下载也可一键全部保存），不占额外空间；
// 帖子里带 YouTube、B 站等外部视频链接时，在卡片右上角或正文下方提供「复制 yt-dlp 命令」和「复制链接」。
// 媒体直链来自 X 页面自己加载的 GraphQL 返回及屏幕上已渲染的 DOM 原图，不额外请求 X，也不访问其他任何视频网站。
(() => {
  const TEXT = {
    zh: {
      photo: '保存', video: '保存视频', gif: '保存 GIF', all: '打包 ({n})',
      saving: '保存中…', packing: '打包中…', saved: '已保存', savedAll: '已保存 {n}', savedPart: '已保存 {ok}/{total}',
      packedAll: '已打包 {n}', packedPart: '已打包 {ok}/{total}', noPerm: '需授权下载', dirPerm: '需重新授权目录', failed: '失败',
      ytdlp: '复制 yt-dlp（{site}）', copyUrl: '复制链接', copiedCmd: '已复制命令', copiedUrl: '已复制链接', copyFail: '复制失败',
      tipSave: '往来簿：保存原图、GIF 动图或最高画质视频',
      tipAll: '往来簿：将这条帖子的全部 {n} 个媒体打包成一个 ZIP 下载',
      tipYtdlp: '往来簿：复制 yt-dlp 下载命令到剪贴板，贴进终端即可下载',
      tipUrl: '往来簿：复制这条外部视频的原链接',
    },
    en: {
      photo: 'Save', video: 'Save video', gif: 'Save GIF', all: 'ZIP ({n})',
      saving: 'Saving…', packing: 'Zipping…', saved: 'Saved', savedAll: 'Saved {n}', savedPart: 'Saved {ok}/{total}',
      packedAll: 'Zipped {n}', packedPart: 'Zipped {ok}/{total}', noPerm: 'Enable downloads', dirPerm: 'Re-grant folder', failed: 'Failed',
      ytdlp: 'Copy yt-dlp ({site})', copyUrl: 'Copy link', copiedCmd: 'Copied', copiedUrl: 'Link copied', copyFail: 'Failed',
      tipSave: 'Wanglaibu: save the original photo, animated GIF or highest-quality video',
      tipAll: 'Wanglaibu: download all {n} media items in this post as one ZIP',
      tipYtdlp: 'Wanglaibu: copy a yt-dlp command to paste in your terminal',
      tipUrl: 'Wanglaibu: copy the external video link',
    },
  };
  const PIN_MARK = 'data-wlb-media-pin';
  const LINK_MARK = 'data-wlb-media-links';
  const cache = new Map(); // tweetId -> { id, handle, items, links }
  let on = false, ready = false, lang = 'zh', queued = false;
  let early = [];

  const T = (k, p = {}) => TEXT[lang][k].replace(/\{(\w+)\}/g, (m, x) => p[x] ?? m);
  const dark = () => { const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g); return m ? +m[0] + +m[1] + +m[2] < 200 : false; };
  const ytdlpCmd = (url) => {
    const s = String(url || '').trim();
    if (!/^https?:\/\/\S+$/.test(s) || /[\r\n]/.test(s)) return '';
    return `yt-dlp '${s.replace(/'/g, "'\\''")}'`;
  };
  const filenameOf = (handle, id, idx, total, ext) => {
    const h = String(handle || 'x').replace(/[^\w-]/g, '').slice(0, 30) || 'x';
    const tid = String(id || '0').replace(/\D/g, '').slice(0, 25) || '0';
    const e = /^(jpg|jpeg|png|webp|gif|mp4)$/.test(ext) ? ext : 'mp4';
    return `${h}_${tid}${total > 1 ? `_${idx + 1}` : ''}.${e}`;
  };
  const zipNameOf = (handle, id) => {
    const h = String(handle || 'x').replace(/[^\w-]/g, '').slice(0, 30) || 'x';
    const tid = String(id || '0').replace(/\D/g, '').slice(0, 25) || '0';
    return `${h}_${tid}.zip`;
  };
  function origPhoto(url) {
    if (!/^https:\/\/pbs\.twimg\.com\/media\//.test(url || '')) return null;
    try {
      const u = new URL(url);
      const m = u.pathname.match(/\.([a-z0-9]+)$/i);
      const ext = (u.searchParams.get('format') || m?.[1] || 'jpg').toLowerCase();
      if (!/^(jpg|jpeg|png|webp)$/.test(ext)) return null;
      if (m) u.pathname = u.pathname.slice(0, -m[0].length);
      u.searchParams.set('format', ext === 'jpeg' ? 'jpg' : ext);
      u.searchParams.set('name', 'orig');
      return { kind: 'photo', url: u.toString(), ext: ext === 'jpeg' ? 'jpg' : ext };
    } catch { return null; }
  }
  const photoKey = (url) => String(url || '').match(/\/media\/([A-Za-z0-9_-]+)/)?.[1] || '';

  async function copyText(str) {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = str;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch { return false; }
    }
  }

  function flash(btn, text, ms = 2200) {
    const orig = btn.dataset.label || btn.textContent;
    btn.dataset.label = orig;
    btn.textContent = text;
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = orig; }, ms);
  }

  function tweetIdOf(art) {
    for (const a of art.querySelectorAll('a[href*="/status/"]')) {
      if (a.querySelector('time')) {
        const m = a.getAttribute('href')?.match(/\/status\/(\d+)/);
        if (m) return m[1];
      }
    }
    const pageId = location.pathname.match(/^\/\w{1,15}\/status\/(\d+)/)?.[1];
    if (pageId && art === document.querySelector('article[data-testid="tweet"]')) return pageId;
    const first = art.querySelector('a[href*="/status/"]')?.getAttribute('href')?.match(/\/status\/(\d+)/);
    return first ? first[1] : null;
  }
  function handleOf(art) {
    const href = art.querySelector('[data-testid="User-Name"] a[href^="/"]')?.getAttribute('href') || '';
    return href.match(/^\/(\w{1,15})$/)?.[1] || 'x';
  }

  function stopEvents(el) {
    for (const ev of ['pointerdown', 'mousedown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation(), true);
  }
  function stopClick(el) {
    stopEvents(el);
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
  }

  function makePinBtn(label, title, primary, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.label = label;
    b.title = title;
    const bg = primary ? 'rgba(15,20,25,.78)' : 'rgba(29,155,240,.88)';
    const bd = primary ? 'rgba(255,255,255,.24)' : 'rgba(255,255,255,.32)';
    b.style.cssText = `all:unset;box-sizing:border-box;display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:9999px;background:${bg};color:#fff;border:1px solid ${bd};backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 2px 8px rgba(0,0,0,.28);font:600 12px/1 -apple-system,"PingFang SC","Segoe UI",sans-serif;white-space:nowrap;cursor:pointer`;
    stopEvents(b);
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(b); }, true);
    return b;
  }

  function makeInlineBtn(label, title, d, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.label = label;
    b.title = title;
    const style = d
      ? 'background:rgba(139,148,158,.14);color:#C9CDD3;border:1px solid #30333A'
      : 'background:#F4F5F7;color:#3B4048;border:1px solid #D5DAE0';
    b.style.cssText = `all:unset;box-sizing:border-box;display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:9999px;font:600 12px/1 -apple-system,"PingFang SC","Segoe UI",sans-serif;white-space:nowrap;cursor:pointer;${style}`;
    stopEvents(b);
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(b); }, true);
    return b;
  }

  async function triggerDownload(btn, files, zipName = '') {
    if (btn.dataset.busy || !chrome.runtime?.id) return;
    btn.dataset.busy = '1';
    btn.textContent = zipName ? T('packing') : T('saving');
    const payload = zipName ? { type: 'download', files, zipName } : { type: 'download', files };
    const r = await chrome.runtime.sendMessage(payload).catch((err) => ({ ok: false, error: String(err) }));
    delete btn.dataset.busy;
    if (r?.ok) {
      const total = r.total || files.length;
      const ok = r.count ?? total;
      const msg = r.zip
        ? (ok < total ? T('packedPart', { ok, total }) : T('packedAll', { n: ok }))
        : total > 1 ? (ok < total ? T('savedPart', { ok, total }) : T('savedAll', { n: ok })) : T('saved');
      flash(btn, msg, ok < total ? 3500 : 2200);
    } else flash(btn, r?.error === 'no-permission' ? T('noPerm') : r?.error === 'dir-permission' ? T('dirPerm') : T('failed'), 3500);
  }

  function ensurePinContainer(host, sig) {
    let pin = [...host.children].find((n) => n.hasAttribute?.(PIN_MARK));
    if (pin && pin.dataset.sig === sig) return null; // 无需重绘
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    if (!pin) {
      pin = document.createElement('div');
      pin.setAttribute(PIN_MARK, '');
      stopClick(pin);
      host.append(pin);
    }
    pin.dataset.sig = sig;
    pin.style.cssText = 'position:absolute;top:8px;right:8px;z-index:20;display:inline-flex;align-items:center;gap:6px;pointer-events:auto';
    pin.replaceChildren();
    return pin;
  }

  function kindLabel(kind) {
    return T(kind === 'photo' ? 'photo' : kind === 'gif' ? 'gif' : 'video');
  }

  // 把每条帖子的媒体逐个挂到对应 DOM 媒体容器右上角
  function paintMediaPins(art, id, rec) {
    const handle = rec?.handle || handleOf(art);
    const items = rec?.items ? [...rec.items] : [];
    const byPhotoKey = new Map(items.filter((x) => x.kind === 'photo').map((x) => [photoKey(x.url), x]));
    const videos = items.filter((x) => x.kind === 'video' || x.kind === 'gif');

    // 收集独立的视频/GIF 容器与非视频内部的图片容器
    const videoHosts = [];
    for (const el of art.querySelectorAll('[data-testid="videoPlayer"], [data-testid="videoComponent"]')) {
      if (videoHosts.some((h) => h.contains(el) || el.contains(h))) continue;
      videoHosts.push(el);
    }
    if (!videoHosts.length && videos.length) {
      for (const v of art.querySelectorAll('video')) {
        const host = v.parentElement;
        if (host && !videoHosts.some((h) => h.contains(host) || host.contains(h))) videoHosts.push(host);
      }
    }
    const photoHosts = [...art.querySelectorAll('[data-testid="tweetPhoto"]')].filter((el) => !videoHosts.some((v) => v.contains(el)));

    const pairs = []; // { host, item }
    const seenUrls = new Set();
    for (const host of photoHosts) {
      const img = host.querySelector('img[src*="pbs.twimg.com/media/"]');
      const src = img?.getAttribute('src') || '';
      const matched = byPhotoKey.get(photoKey(src)) || origPhoto(src);
      if (matched) {
        pairs.push({ host, item: matched });
        seenUrls.add(matched.url);
      }
    }
    let vi = 0;
    for (const host of videoHosts) {
      const matched = videos[vi++];
      if (matched) {
        pairs.push({ host, item: matched });
        seenUrls.add(matched.url);
      }
    }

    // 合并全部可下载列表（支持多图单独点 + 第一个媒体旁带「全部 (N)」）
    const allItems = pairs.length ? pairs.map((p) => p.item) : items;
    const allFiles = allItems.map((it, idx) => ({ url: it.url, filename: filenameOf(handle, id, idx, allItems.length, it.ext) }));

    // 清理不再有效的 pin
    const validHosts = new Set(pairs.map((p) => p.host));
    for (const oldPin of art.querySelectorAll(`[${PIN_MARK}]`)) {
      if (!validHosts.has(oldPin.parentElement)) oldPin.remove();
    }

    pairs.forEach(({ host, item }, idx) => {
      const isFirstMulti = idx === 0 && allItems.length > 1;
      const sig = `${id}|${lang}|${item.url}|${allItems.length}|${isFirstMulti}`;
      const pin = ensurePinContainer(host, sig);
      if (!pin) return;
      const singleFile = [{ url: item.url, filename: filenameOf(handle, id, idx, allItems.length, item.ext) }];
      pin.append(makePinBtn(kindLabel(item.kind), T('tipSave'), true, (b) => triggerDownload(b, singleFile)));
      if (isFirstMulti) {
        pin.append(makePinBtn(T('all', { n: allItems.length }), T('tipAll', { n: allItems.length }), false, (b) => triggerDownload(b, allFiles, zipNameOf(handle, id))));
      }
    });
  }

  // 外链视频（YouTube / B 站等）：有外链卡片浮在卡片右上角，否则跟在正文下方，绝不碰底部操作栏和「相关」排序栏
  function paintExternalLinks(art, id, links) {
    let bar = art.querySelector(`[${LINK_MARK}]`);
    if (!links?.length) { bar?.remove(); return; }
    const d = dark();
    const card = art.querySelector('[data-testid="card.wrapper"]');
    const sig = `${id}|${lang}|${d}|${!!card}|${links.map((l) => l.url).join(',')}`;
    if (bar && bar.dataset.sig === sig) return;
    if (card) {
      if (bar && bar.parentElement !== card) { bar.remove(); bar = null; }
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      if (!bar) {
        bar = document.createElement('div');
        bar.setAttribute(LINK_MARK, '');
        stopEvents(bar);
        card.append(bar);
      }
      bar.dataset.sig = sig;
      bar.style.cssText = 'position:absolute;top:8px;right:8px;z-index:20;display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;pointer-events:auto';
    } else {
      const textBox = art.querySelector('[data-testid="tweetText"]');
      const anchor = textBox || art.querySelector('[data-testid="User-Name"]')?.parentElement;
      if (!anchor?.parentElement) { bar?.remove(); return; }
      if (bar && bar.parentElement !== anchor.parentElement) { bar.remove(); bar = null; }
      if (!bar) {
        bar = document.createElement('div');
        bar.setAttribute(LINK_MARK, '');
        anchor.parentElement.insertBefore(bar, anchor.nextSibling);
      }
      bar.dataset.sig = sig;
      bar.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 4px';
    }
    bar.replaceChildren();
    const btnFn = card ? (label, title, cb) => makePinBtn(label, title, true, cb) : (label, title, cb) => makeInlineBtn(label, title, d, cb);
    for (const lk of links.slice(0, 2)) {
      const cmd = ytdlpCmd(lk.url);
      if (cmd) {
        bar.append(btnFn(T('ytdlp', { site: lk.site }), `${T('tipYtdlp')}\n${cmd}`, async (b) => {
          const ok = await copyText(cmd);
          flash(b, T(ok ? 'copiedCmd' : 'copyFail'));
        }));
      }
      bar.append(btnFn(T('copyUrl'), `${T('tipUrl')}\n${lk.url}`, async (b) => {
        const ok = await copyText(lk.url);
        flash(b, T(ok ? 'copiedUrl' : 'copyFail'));
      }));
    }
  }

  function scan() {
    queued = false;
    if (!on) return;
    for (const art of document.querySelectorAll('article[data-testid="tweet"]')) {
      const id = tweetIdOf(art) || '0';
      const rec = cache.get(id) || null;
      paintMediaPins(art, id, rec);
      paintExternalLinks(art, id, rec?.links || []);
    }
  }
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  const watch = new MutationObserver(later);

  function ingest(items) {
    for (const m of items) {
      if (!m?.id) continue;
      cache.delete(m.id);
      cache.set(m.id, m);
    }
    while (cache.size > 1500) cache.delete(cache.keys().next().value);
    later();
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || d?.from !== 'wanglaibu-page' || d.type !== 'media' || !Array.isArray(d.items)) return;
    if (!ready) { if (early.length < 30) early.push(d.items); return; }
    if (!on) return;
    ingest(d.items);
  });

  function clear() {
    for (const n of document.querySelectorAll(`[${PIN_MARK}], [${LINK_MARK}]`)) n.remove();
  }
  async function sync() {
    if (!chrome.runtime?.id) return;
    const { consent, mediaBtn, lang: setting } = await chrome.storage.local.get(['consent', 'mediaBtn', 'lang']);
    const was = lang;
    lang = ['zh', 'en'].includes(setting) ? setting : /^zh\b/i.test(navigator.language) ? 'zh' : 'en';
    const want = !!(consent && mediaBtn);
    ready = true;
    const buffered = early;
    early = [];
    if (want && (!on || was !== lang)) {
      clear();
      on = true;
      watch.observe(document, { childList: true, subtree: true });
      for (const items of buffered) ingest(items);
      later();
    } else if (!want && on) {
      on = false;
      watch.disconnect();
      clear();
      cache.clear();
    }
  }
  chrome.storage.onChanged.addListener((c, area) => area === 'local' && (c.consent || c.mediaBtn || c.lang) && sync());
  sync();
})();
