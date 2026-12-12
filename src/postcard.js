// 只在用户点击后读取当前帖子、请求图片并在本机绘图。预览和导出共用同一张画布。
(() => {
  const ARTICLE = 'article[data-testid="tweet"]';
  const PHOTO = '[data-testid="tweetPhoto"]';
  const FAMILY = 'system-ui, "PingFang SC", "Segoe UI", sans-serif';
  const SEGMENTS = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let enabled = false, english = false, pending = false, editor;
  const t = (zh, en) => english ? en : zh;

  function node(tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  }

  function button(label, act) {
    const b = node('button', label);
    b.type = 'button';
    for (const event of ['pointerdown', 'mousedown', 'touchstart']) b.addEventListener(event, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      act(b);
    });
    return b;
  }

  function original(src) {
    if (!/^https:\/\/pbs\.twimg\.com\/media\/[\w-]+(?:\.(?:png|jpe?g|webp))?(?:\?|$)/i.test(src)) return '';
    const url = new URL(src);
    const ext = url.searchParams.get('format') || url.pathname.split('.')[1] || 'jpg';
    if (!/^(png|jpe?g|webp)$/i.test(ext)) return '';
    url.pathname = url.pathname.split('.')[0];
    url.search = new URLSearchParams({ format: ext.toLowerCase().replace('jpeg', 'jpg'), name: 'orig' });
    return url.href;
  }

  async function image(url) {
    if (!enabled || !chrome.runtime?.id || !/^https:\/\/pbs\.twimg\.com\//.test(url)) throw new Error('image');
    const { dataUrl } = await chrome.runtime.sendMessage({ type: 'wlbImage', url });
    if (!dataUrl || !enabled) throw new Error('image');
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    return img;
  }

  function png(canvas) {
    return new Promise((ok, fail) => canvas.toBlob((blob) => blob ? ok(blob) : fail(new Error('png')), 'image/png'));
  }

  const copy = (data) => navigator.clipboard.write([new ClipboardItem({ 'image/png': data })]);

  async function originalPng(src) {
    const img = await image(src);
    const canvas = node('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    return png(canvas);
  }

  async function copyPhoto(b, host) {
    const src = original(host.querySelector('img[src*="pbs.twimg.com/media/"]')?.src);
    if (!enabled || !src || b.disabled) return;
    const label = b.textContent;
    b.disabled = true;
    b.textContent = t('复制中…', 'Copying…');
    try {
      // 在点击事件内交给剪贴板，原图取回较慢也不会错过用户手势。
      await copy(originalPng(src));
      b.textContent = t('已复制', 'Copied');
    } catch {
      b.textContent = t('复制失败', 'Copy failed');
    }
    setTimeout(() => { b.textContent = label; b.disabled = false; }, 2000);
  }

  // X 把部分表情显示成 img，innerText 会漏掉它们。
  function plain(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    for (const img of clone.querySelectorAll('img')) img.replaceWith(img.alt);
    for (const br of clone.querySelectorAll('br')) br.replaceWith('\n');
    return clone.textContent.trim();
  }

  function readPost(root, exclude) {
    const find = (selector) => [...root.querySelectorAll(selector)].filter((n) => !exclude?.contains(n));
    const user = find('[data-testid="User-Name"]')[0];
    const author = user?.querySelector('a[href^="/"]');
    const handle = author?.getAttribute('href').match(/^\/(\w{1,15})\/?$/)?.[1] || user?.textContent.match(/@(\w{1,15})/)?.[1];
    const time = find('time')[0];
    const permalink = time?.closest('a') || find('a[href*="/status/"]')[0];
    const summary = find('[role="group"][aria-label]')[0]?.getAttribute('aria-label');
    const displayName = plain(author || user?.querySelector('span'));
    return {
      id: permalink?.getAttribute('href')?.match(/\/status\/(\d+)/)?.[1],
      name: displayName === '@' + handle ? '' : displayName,
      handle: handle ? '@' + handle : '',
      date: time?.getAttribute('title') || time?.dateTime?.slice(0, 10) || time?.textContent || '',
      avatar: find('img[src*="pbs.twimg.com/profile_images/"], img[src*="pbs.twimg.com/sticky/default_profile_images/"]')[0]?.src,
      text: plain(find('[data-testid="tweetText"], [data-testid="twitterArticleReadView"]')[0]),
      stats: summary || find('[data-testid="reply"], [data-testid="retweet"], [data-testid="like"], a[href$="/analytics"]')
        .map((el) => el.getAttribute('aria-label')).filter(Boolean).join('   ·   '),
      photos: find(PHOTO + ' img[src*="pbs.twimg.com/media/"]').map((img) => img.src),
      video: find('video, [data-testid="videoPlayer"]').length > 0,
      clipped: find('[data-testid="tweet-text-show-more-link"]').length > 0,
    };
  }

  function quoteOf(art) {
    const explicit = art.querySelector('[data-testid="quoteTweet"], [data-testid="quotedTweet"], ' + ARTICLE);
    if (explicit) return explicit;
    // 网页版的引用可能是一个含第二组作者信息的 link 容器。
    const second = art.querySelectorAll('[data-testid="User-Name"]')[1];
    const link = second?.closest('[role="link"]');
    return link && link !== art && art.contains(link) ? link : null;
  }

  function contextOptions(art, post) {
    const choices = [];
    for (const link of [...art.querySelectorAll('[data-wlb-ctx] a')].reverse()) {
      choices.push({ id: link.href.match(/\/status\/(\d+)/)?.[1], text: link.title.split('\n').slice(1).join('\n'), handle: link.pathname.split('/')[1] ? '@' + link.pathname.split('/')[1] : '', photos: [] });
    }
    for (const other of document.querySelectorAll(ARTICLE)) {
      if (other === art || other.closest('[data-testid="placementTracking"]') || other.parentElement.closest(ARTICLE)) continue;
      const item = readPost(other, quoteOf(other));
      if (!item.id || item.id === post.id || choices.some((c) => c.id === item.id)) continue;
      if (item.text || item.photos.length) choices.push(item);
    }
    return choices;
  }

  // 先按实际字宽换行，测得完整高度后再画。超长单词及中日韩字符按字素断行。
  function lines(ctx, text, width) {
    const result = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const part of paragraph.match(/\s+|[a-zA-Z0-9]+|[^\sa-zA-Z0-9]+/gu) || []) {
        const chunks = ctx.measureText(part).width <= width && /^[\sa-z0-9]+$/i.test(part)
          ? [part] : Array.from(SEGMENTS.segment(part), (x) => x.segment);
        for (const chunk of chunks) {
          if (line && ctx.measureText(line + chunk).width > width) {
            result.push(line.trimEnd());
            line = '';
          }
          if (line || chunk.trim()) line += chunk;
        }
      }
      result.push(line.trimEnd());
    }
    return result;
  }

  function rounded(ctx, x, y, w, h, radius, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function paint(canvas, posts, prefs, loaded) {
    const ctx = canvas.getContext('2d');
    const dark = prefs.theme === 'dark';
    const paper = dark ? '#202631' : '#fff';
    const ink = dark ? '#edf2fa' : '#172033';
    const muted = dark ? '#b5c0d1' : '#5b687a';
    const edge = dark ? '#3d4757' : '#e2e8f0';
    const width = 720, margin = 36, padding = 34;
    const textWidth = width - 2 * (margin + padding);
    const x = margin + padding;
    const pieces = [];
    let y = margin + padding;
    function paragraph(value, size, weight, color, left = x, max = textWidth) {
      if (!value) return;
      const font = weight + ' ' + size + 'px ' + FAMILY;
      ctx.font = font;
      for (const line of lines(ctx, value, max)) {
        const top = y;
        pieces.push(() => {
          ctx.font = font;
          ctx.fillStyle = color;
          ctx.fillText(line, left, top + size);
        });
        y += Math.ceil(size * 1.5);
      }
    }
    for (const [index, post] of posts.entries()) {
      if (index) {
        const top = y + 6;
        pieces.push(() => { ctx.fillStyle = edge; ctx.fillRect(x, top, textWidth, 1); });
        y += 28;
      }
      const secondary = post.kind !== 'main';
      if (secondary) {
        paragraph(post.kind === 'quote' ? t('引用', 'Quoted post') : t('上文', 'Context'), 16, 600, muted);
        y += 8;
      }
      const avatar = prefs.avatar && loaded.get(post.avatar);
      const offset = avatar ? 68 : 0;
      const top = y;
      if (avatar) {
        pieces.push(() => {
          ctx.save();
          ctx.beginPath();
          ctx.arc(x + 26, top + 26, 26, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(avatar, x, top, 52, 52);
          ctx.restore();
        });
      }
      if (prefs.name) paragraph(post.name, 20, 700, ink, x + offset, textWidth - offset);
      paragraph([prefs.handle && post.handle, post.date].filter(Boolean).join('  ·  '), 16, 400, muted, x + offset, textWidth - offset);
      if (avatar) y = Math.max(y, top + 52);
      if (y > top) y += 14;
      paragraph(post.text, secondary ? 20 : 24, 400, ink);
      if (post.video) paragraph(t('［视频］', '[Video]'), 17, 500, muted);
      const photos = post.photos.map((src) => loaded.get(src)).filter(Boolean);
      const columns = photos.length > 1 ? 2 : 1;
      const cell = (textWidth - (columns - 1) * 10) / columns;
      for (let row = 0; row < photos.length; row += columns) {
        const group = photos.slice(row, row + columns);
        const h = Math.min(columns === 1 ? 620 : 320, Math.max(...group.map((img) => cell * img.naturalHeight / img.naturalWidth)));
        const top = y + 10;
        group.forEach((img, i) => {
          const left = x + i * (cell + 10);
          const scale = Math.min(cell / img.naturalWidth, h / img.naturalHeight);
          const w = img.naturalWidth * scale, height = img.naturalHeight * scale;
          pieces.push(() => {
            ctx.save();
            rounded(ctx, left, top, cell, h, 14, edge);
            ctx.clip();
            ctx.drawImage(img, left + (cell - w) / 2, top + (h - height) / 2, w, height);
            ctx.restore();
          });
        });
        y = top + h;
      }
      if (prefs.stats && post.stats) {
        y += 14;
        paragraph(post.stats, 16, 400, muted);
      }
    }
    const height = Math.ceil(y + padding + margin);
    const ratio = { square: 1, portrait: 4 / 3 }[prefs.ratio];
    // 固定比例时整张卡片等比缩放，任何正文都不截断。
    const scale = ratio ? Math.min(1, (width * ratio - 2 * margin) / (height - 2 * margin)) : 1;
    if (height > 8192) throw new Error('long');
    canvas.width = width * 2;
    canvas.height = ratio ? width * 2 * ratio : 2 * height;
    ctx.scale(2, 2);
    const gradient = ctx.createLinearGradient(0, 0, width, canvas.height / 2);
    gradient.addColorStop(0, '#9ed9ec');
    gradient.addColorStop(0.58, '#c3b8f1');
    gradient.addColorStop(1, '#ffc5ad');
    ctx.fillStyle = { light: '#ebf0f7', dark: '#101622', solid: prefs.color, gradient }[prefs.theme];
    ctx.fillRect(0, 0, width, canvas.height / 2);
    ctx.translate((width - width * scale) / 2, (canvas.height / 2 - height * scale) / 2);
    ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(16,31,64,.14)';
    ctx.shadowBlur = 38;
    ctx.shadowOffsetY = 12;
    rounded(ctx, margin, margin, width - margin * 2, height - margin * 2, 24, paper);
    ctx.shadowColor = 'transparent';
    for (const draw of pieces) draw();
  }

  const styles = `
    :host { all: initial }
    * { box-sizing: border-box }
    dialog { width: min(950px, 95vw); max-height: 94vh; border: 0; border-radius: 16px; color: #182339; background: #fff; padding: 0; font: 14px/1.5 ${FAMILY}; overscroll-behavior: contain }
    dialog::backdrop { background: #09122299 }
    header, footer, .row { display: flex; align-items: center; gap: 10px }
    header { justify-content: space-between; padding: 14px 20px; font-size: 18px; font-weight: 700; border-bottom: 1px solid #dbe1ea }
    main { display: grid; grid-template-columns: minmax(0, 1fr) 310px }
    section { display: grid; place-items: center; padding: 24px; min-height: 260px; background: #f2f5fa; overflow: auto; max-height: 75vh; overscroll-behavior: contain }
    canvas { width: auto; max-width: 100%; height: auto; display: block; box-shadow: 0 4px 15px #0d1a3815 }
    canvas.fit { max-height: calc(75vh - 48px) }
    aside { display: flex; flex-direction: column; gap: 16px; padding: 20px; min-width: 0 }
    label { display: flex; gap: 7px; align-items: center; cursor: pointer }
    .options { display: grid; grid-template-columns: 1fr 1fr; gap: 10px }
    input { accent-color: #1b55c4; margin: 0; width: 16px; height: 16px }
    input[type=color] { width: 42px; height: 36px; border: none; padding: 0 }
    .row label { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) }
    select, button { font: inherit; color: inherit; border: 1px solid #cad3e1; background: #fff; border-radius: 8px; padding: 8px 10px; cursor: pointer; min-width: 0 }
    button { font-weight: 600 }
    button:disabled { opacity: .45; cursor: default }
    header button { border: 0; line-height: 1; font-size: 22px }
    footer { margin-top: auto }
    footer button { flex: 1; min-height: 42px }
    [data-save] { background: #1b55c4; color: white; border-color: #1b55c4 }
    output, small { font-size: 13px; color: #52627c; overflow-wrap: anywhere }
    [hidden] { display: none }
    @media(max-width: 690px) {
      main { grid-template-columns: minmax(0, 1fr) }
      section { max-height: 44vh; padding: 12px; min-height: 120px }
      canvas { max-width: min(400px, 100%) }
      canvas.fit { max-height: calc(44vh - 24px) }
      aside { padding: 16px; gap: 12px }
    }
  `;

  function openEditor(art) {
    if (!enabled || editor) return;
    const quoteEl = quoteOf(art);
    const post = { ...readPost(art, quoteEl), kind: 'main' };
    const quote = quoteEl && { ...readPost(quoteEl), kind: 'quote' };
    const contexts = contextOptions(art, post);
    const host = node('div');
    host.dataset.wlbEditor = '';
    const shadow = host.attachShadow({ mode: 'open' });
    const dialog = node('dialog');
    const title = t('帖子截图', 'Post image');
    dialog.setAttribute('aria-label', title);
    const header = node('header', title);
    const close = button('×', () => dialog.close());
    close.setAttribute('aria-label', t('关闭', 'Close'));
    header.append(close);
    const main = node('main'), preview = node('section'), canvas = node('canvas');
    const controls = node('aside'), options = node('div'), footer = node('footer');
    const status = node('output'), warning = node('small');
    options.className = 'options';
    canvas.setAttribute('aria-label', t('截图预览', 'Image preview'));
    const fields = {};

    function choice(name, title, values) {
      const row = node('div'), label = node('label', title), select = node('select');
      row.className = 'row';
      select.name = name;
      for (const [value, text] of values) select.add(new Option(text, value));
      fields[name] = select;
      label.append(select);
      row.append(label);
      controls.append(row);
      return row;
    }
    function toggle(name, label, available = true) {
      const box = node('input');
      box.type = 'checkbox';
      box.name = name;
      box.checked = available;
      box.disabled = !available;
      fields[name] = box;
      const wrap = node('label');
      wrap.append(box, label);
      options.append(wrap);
    }
    const row = choice('theme', t('背景', 'Background'), [
      ['gradient', t('渐变', 'Gradient')], ['light', t('浅色', 'Light')], ['dark', t('深色', 'Dark')], ['solid', t('自选纯色', 'Solid color')],
    ]);
    const color = node('input');
    color.type = 'color';
    color.value = '#d3e6dc';
    color.name = 'color';
    color.setAttribute('aria-label', t('背景颜色', 'Background color'));
    fields.color = color;
    row.append(color);
    choice('ratio', t('画幅', 'Size'), [
      ['auto', t('随内容', 'Fit content')], ['square', t('正方形 1:1', 'Square 1:1')], ['portrait', t('竖版 3:4', 'Portrait 3:4')],
    ]);
    const contextChoices = [['', t('不包含上文', 'None')]];
    for (const [i, c] of contexts.entries()) {
      const summary = [c.handle, c.text || t('图片', 'Photo')].filter(Boolean).join(' · ');
      contextChoices.push([String(i), summary.slice(0, 85)]);
    }
    choice('context', t('从当前页面选择上文', 'Context from this page'), contextChoices);
    fields.context.disabled = !contexts.length;
    toggle('name', t('昵称', 'Name'));
    toggle('handle', t('用户名', 'Handle'));
    toggle('avatar', t('头像', 'Avatar'));
    toggle('stats', t('互动数据', 'Metrics'));
    toggle('quote', t('引用帖子', 'Quoted post'), !!quote);
    toggle('photos', t('图片', 'Photos'));

    const copyButton = button(t('复制图片', 'Copy PNG'), async () => {
      try {
        await copy(png(canvas));
        status.textContent = t('图片已复制', 'Image copied');
      } catch {
        status.textContent = t('复制失败，请下载图片', 'Cannot copy. Download the image instead.');
      }
    });
    copyButton.dataset.copy = '';
    const save = button(t('下载图片', 'Save PNG'), async () => {
      try {
        const link = node('a');
        link.href = URL.createObjectURL(await png(canvas));
        link.download = 'wanglaibu-' + (post.id || Date.now()) + '.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      } catch {
        status.textContent = t('图片导出失败', 'Export failed');
      }
    });
    save.dataset.save = '';
    footer.append(copyButton, save);
    controls.append(options, warning, status, footer);
    preview.append(canvas);
    main.append(preview, controls);
    dialog.append(header, main);
    shadow.append(node('style', styles), dialog);
    document.body.append(host);
    editor = dialog;
    dialog.addEventListener('close', () => {
      host.remove();
      editor = null;
    });
    dialog.addEventListener('click', (e) => {
      if (e.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dialog.close();
    });

    const cache = new Map();
    let revision = 0;
    async function render() {
      const current = ++revision;
      const prefs = {};
      for (const [name, field] of Object.entries(fields)) prefs[name] = field.type === 'checkbox' ? field.checked : field.value;
      color.hidden = prefs.theme !== 'solid';
      const context = contexts[prefs.context];
      const posts = [context, post, prefs.quote && quote].filter(Boolean);
      const urls = new Set();
      for (const p of posts) {
        if (prefs.avatar && p.avatar) urls.add(p.avatar);
        if (prefs.photos) for (const src of p.photos) urls.add(src);
      }
      save.disabled = copyButton.disabled = true;
      canvas.hidden = true;
      warning.textContent = '';
      status.textContent = t('正在生成…', 'Rendering…');
      const loaded = new Map(), queue = [...urls];
      async function loadNext() {
        while (queue.length && current === revision && dialog.open) {
          const url = queue.shift();
          if (!cache.has(url)) cache.set(url, image(url).catch(() => null));
          const img = await cache.get(url);
          if (img) loaded.set(url, img);
        }
      }
      await Promise.all(Array.from({ length: Math.min(queue.length, 3) }, loadNext));
      if (current !== revision || !dialog.open) return;
      if (!posts.some((p) => p.text || p.video || p.photos.some((src) => loaded.has(src)))) {
        status.textContent = t('未取得正文或图片，请检查图片权限或展开帖子后重试。', 'No text or photos available. Check image access or expand the post.');
        return;
      }
      try {
        paint(canvas, posts, prefs, loaded);
        canvas.classList.toggle('fit', canvas.height <= 2 * canvas.width);
      } catch {
        status.textContent = t('内容过长，请减少上文或图片后重试。', 'Too long. Try removing context or photos.');
        return;
      }
      const warnings = [];
      if (loaded.size < urls.size) warnings.push(t('部分图片未载入，已从预览中略去。', 'Some images could not load and were omitted.'));
      if (posts.some((p) => p.clipped)) warnings.push(t('当前仅含已显示的正文，可先展开原帖。', 'Only visible text is included. Expand the original post for more.'));
      warning.textContent = warnings.join(' ');
      status.textContent = canvas.width + ' × ' + canvas.height + ' PNG';
      canvas.hidden = false;
      save.disabled = copyButton.disabled = false;
    }
    controls.addEventListener('change', render);
    dialog.showModal();
    render();
  }

  function scan() {
    pending = false;
    if (!enabled || !chrome.runtime?.id) return;
    for (const art of document.querySelectorAll(ARTICLE)) {
      if (art.parentElement.closest(ARTICLE) || art.closest('[data-testid="placementTracking"]') || art.querySelector('[data-testid="promotedIndicator"]')) continue;
      if (!art.querySelector('[data-wlb-postcard]')) {
        const actions = art.querySelector('[role="group"]');
        const anchor = art.querySelector('[data-testid="caret"]');
        const b = button(t('截图', 'Image'), () => openEditor(art));
        b.dataset.wlbPostcard = '';
        b.title = t('往来簿 · 生成帖子截图', 'Wanglaibu · Create a post image');
        b.style.cssText = 'flex:none;cursor:pointer;white-space:nowrap;background:none;color:inherit;font:600 12px/24px system-ui;border:1px solid #8190a866;border-radius:14px;padding:0 8px';
        if (actions) actions.append(b);
        else if (anchor) anchor.before(b);
        else art.append(b);
      }
      for (const host of art.querySelectorAll(PHOTO)) {
        const src = host.querySelector('img[src*="pbs.twimg.com/media/"]')?.src;
        const previous = host.querySelector('[data-wlb-copy-photo]');
        if (!original(src)) { previous?.remove(); continue; }
        if (previous) continue;
        const b = button(t('复制原图', 'Copy photo'), (el) => copyPhoto(el, host));
        b.dataset.wlbCopyPhoto = '';
        b.style.cssText = 'position:absolute;bottom:8px;left:8px;z-index:20;cursor:pointer;white-space:nowrap;background:#0f1419c9;color:white;font:600 12px/24px system-ui;border:1px solid #ffffff40;border-radius:14px;padding:0 9px';
        if (getComputedStyle(host).position === 'static') {
          b.dataset.restorePosition = host.style.position;
          host.style.position = 'relative';
        }
        host.append(b);
      }
    }
  }
  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(scan);
    }
  }
  const observer = new MutationObserver(schedule);
  async function sync() {
    if (!chrome.runtime?.id) return;
    const { consent, postcardBtn, lang } = await chrome.storage.local.get(['consent', 'postcardBtn', 'lang']);
    enabled = !!(consent && postcardBtn);
    english = lang === 'en' || (lang !== 'zh' && !/^zh\b/i.test(navigator.language));
    observer.disconnect();
    editor?.close();
    for (const b of document.querySelectorAll('[data-wlb-postcard], [data-wlb-copy-photo]')) {
      if (b.dataset.restorePosition != null && !b.parentElement.querySelector('[data-wlb-media-pin]')) b.parentElement.style.position = b.dataset.restorePosition;
      b.remove();
    }
    if (enabled) {
      observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
      schedule();
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.consent || changes.postcardBtn || changes.lang)) sync();
  });
  sync();
})();
