// 主页时间线和帖子页（主帖和下面的评论）：每条帖子右上角显示你和作者的关注关系。没关注的能点「关注」「回关」，已关注、已互关只显示。
// 关系来自 X 页面自己加载的数据（页面脚本转过来），不额外请求，不保存。点关注计入每 15 分钟 15 次的限速，结果交给面板记账。
// 同时读取本机已保存的备注、历史取关和改名记录：在悬浮提示和帖子上方轻标签里展示，点击备注可直接修改。
(() => {
  const TEXT = {
    zh: {
      follow: '关注', back: '回关', following: '已关注', mutual: '已互关', requested: '已申请', busy: '…',
      full: '15 分钟内满 15 次了，约 {n} 分钟后再点', failed: '没关注上：{e}',
      tipFollow: '往来簿：你们还没互相关注，点一下关注', tipBack: '往来簿：TA 关注了你，点一下回关', tipFollowing: '往来簿：你关注了 TA，TA 还没回关', tipMutual: '往来簿：你们互相关注', tipRequested: '往来簿：TA 锁了账号，关注申请已发出',
      ratio: '粉丝 {a} / 关注 {b}', unfollowed: '曾取关你 {n} 次', unfollowedTag: '曾取关过你', unfollowedMany: '曾取关 {n} 次',
      renamed: '曾用名：{old}', noteLabel: '备注：{text}', notePlaceholder: '写备注，回车保存', noteTitle: '点击修改往来簿备注',
    },
    en: {
      follow: 'Follow', back: 'Follow back', following: 'Following', mutual: 'Mutual', requested: 'Requested', busy: '…',
      full: '15 follows in 15 minutes reached. Try again in about {n} min', failed: 'Couldn’t follow: {e}',
      tipFollow: 'Wanglaibu: you don’t follow each other. Click to follow', tipBack: 'Wanglaibu: they follow you. Click to follow back', tipFollowing: 'Wanglaibu: you follow them, they don’t follow back', tipMutual: 'Wanglaibu: you follow each other', tipRequested: 'Wanglaibu: protected account, follow request sent',
      ratio: 'Followers {a} / Following {b}', unfollowed: 'Unfollowed you {n}×', unfollowedTag: 'Unfollowed you before', unfollowedMany: 'Unfollowed {n}×',
      renamed: 'Formerly: {old}', noteLabel: 'Note: {text}', notePlaceholder: 'Note, Enter to save', noteTitle: 'Click to edit Wanglaibu note',
    },
  };
  const MARK = 'data-wlb-follow';
  const PROFILE_MARK = 'data-wlb-profile-tag';
  const TAG_MARK = 'data-wlb-tag';
  const rels = new Map(); // 用户名（小写）→ 作者资料和关系
  const locals = new Map(); // 用户 id → { note, outs, prev }
  let on = false, ready = false, lang = 'zh', queued = false;
  let settings = {}, counts = {}, account, syncSeq = 0;
  const handles = new Map();
  let early = []; // 首次读设置前收到的关系消息先暂存，避免刷新页面首屏竞态丢失

  const me = () => decodeURIComponent(document.cookie.match(/(?:^|; )twid=([^;]+)/)?.[1] || '').match(/u=(\d+)/)?.[1] || null;
  const listPage = () => /^\/i\/lists\/\d+\/?$/.test(location.pathname);
  const here = () => location.pathname === '/home' || /^\/\w{1,15}\/status\/\d+\/?$/.test(location.pathname);
  const T = (k, p = {}) => TEXT[lang][k].replace(/\{(\w+)\}/g, (m, x) => p[x] ?? m);
  const dark = () => { const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g); return m ? +m[0] + +m[1] + +m[2] < 200 : false; };
  const stateOf = (u) => (u.iFollow ? (u.followsMe ? 'mutual' : 'following') : u.requested ? 'requested' : u.followsMe ? 'back' : 'follow');
  const TIP = { follow: 'tipFollow', back: 'tipBack', following: 'tipFollowing', mutual: 'tipMutual', requested: 'tipRequested' };
  const fmt = (n) => (n == null ? '—' : n < 1e4 ? String(n) : lang === 'en' ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K' : +(n / 1e4).toFixed(1) + '万');
  const clip = (s, n = 22) => ([...s].length > n ? [...s].slice(0, n).join('') + '…' : s);

  function buildLocalIndex(st) {
    locals.clear();
    handles.clear();
    if (!st || typeof st !== 'object') return;
    const outs = new Map();
    const since = new Map();
    for (const e of st.events || []) {
      if (e.type === 'out' && !(st.lost[e.id]?.at === e.at && !st.lost[e.id].confirmed)) outs.set(e.id, (outs.get(e.id) || 0) + 1);
      if (e.type === 'in' || e.type === 'follow') since.set(e.id, e.at);
    }
    const ids = new Set([...Object.keys(st.users), ...Object.keys(st.notes || {}), ...Object.keys(st.tags || {}), ...Object.keys(st.renames || {}), ...outs.keys()]);
    for (const id of ids) {
      const u = st.users[id];
      if (u) handles.set(u.handle.toLowerCase(), id);
      const note = (settings.followBtn || settings.showTags) ? String(st.notes?.[id] || '').trim() : '';
      const outN = settings.followBtn ? outs.get(id) || 0 : 0;
      const ren = settings.followBtn && st.renames?.[id]?.at(-1);
      const prev = ren ? (ren.fromHandle.toLowerCase() !== ren.toHandle.toLowerCase() ? '@' + ren.fromHandle : ren.fromName) : '';
      const labels = [];
      const groups = settings.showTags ? st.tags?.[id] || [] : [];
      if (settings.showTags) {
        if (st.starred?.[id]) labels.push(lang === 'zh' ? '★ 特别关注' : '★ Starred');
        labels.push(...groups);
      }
      const start = since.get(id) || st.met[id];
      if (settings.showDays && u?.iFollow && st.known[id] && start) {
        const days = Math.floor((Date.now() - start) / 864e5);
        if (days > 0) labels.push(lang === 'zh' ? '互关至少 ' + days + ' 天' : 'Mutual ≥ ' + days + ' d');
      }
      if (note || outN || prev || labels.length) locals.set(id, { note, outs: outN, prev, labels, groups });
    }
  }

  function showProfile(self) {
    const old = document.querySelector('[data-wlb-bond]');
    const handle = location.pathname.match(/^\/(\w{1,15})(?:\/(?:with_replies|media|highlights|articles|likes))?\/?$/)?.[1]?.toLowerCase();
    const name = handle && (settings.profileBond || settings.showTags) && document.querySelector('[data-testid="UserName"]');
    const id = rels.get(handle)?.id || handles.get(handle);
    const tag = document.querySelector(`[${PROFILE_MARK}]`);
    if (!name || !id || id === self) { tag?.remove(); old?.remove(); return; }
    if (settings.showTags) paintTag(document, { id, handle }, true, name);
    else tag?.remove();
    if (!settings.profileBond) { old?.remove(); return; }
    const anchor = name.nextElementSibling?.hasAttribute(PROFILE_MARK) ? name.nextElementSibling : name;
    if (old?.dataset.wlbBond === id && old.previousElementSibling === anchor) return;
    old?.remove();
    const box = document.createElement('div');
    box.dataset.wlbBond = id;
    box.style.cssText = 'font:14px/1.6 system-ui;padding:10px 12px;margin:8px 0;background:rgba(29,155,240,.10);border-radius:12px;white-space:pre-line';
    anchor.after(box);
    chrome.runtime.sendMessage({ type: 'wlbRelationship', viewer: self, id }).then((r) => {
      if (r?.days == null) {
        box.textContent = lang === 'zh' ? '往来簿 · 暂无往来记录' : 'Wanglaibu · No history yet';
        return;
      }
      const zh = lang === 'zh';
      const lines = [
        zh ? '往来簿 · 相识至少 ' + r.days + ' 天' : 'Wanglaibu · Known for ≥ ' + r.days + ' days',
        zh ? '我回复 ' + r.sent + ' 次 · 对方回复 ' + r.received + ' 次' : r.sent + ' sent · ' + r.received + ' received',
      ];
      if (r.leader) lines.push(r.leader === 'me' ? (zh ? '你先关注了对方' : 'You followed first') : (zh ? '对方先关注了你' : 'They followed first'));
      box.textContent = lines.join('\n');
      if (r.first) {
        const link = document.createElement('a');
        link.href = 'https://x.com/i/status/' + r.first.id;
        link.style.color = '#1d9bf0';
        link.textContent = (zh ? '最早记录的回复 · ' : 'First recorded reply · ') + new Date(r.first.at).toLocaleDateString(lang);
        box.append('\n', link);
      }
    }).catch(() => box.remove());
  }

  function tipOf(st, u, loc) {
    const lines = [T(TIP[st])];
    if (u.followers != null || u.following != null) lines.push(T('ratio', { a: fmt(u.followers), b: fmt(u.following) }));
    if (loc?.outs) lines.push(T('unfollowed', { n: loc.outs }));
    if (loc?.prev) lines.push(T('renamed', { old: loc.prev }));
    if (loc?.note) lines.push(T('noteLabel', { text: loc.note }));
    return lines.join('\n');
  }

  function paint(b, u) {
    const st = b.dataset.busy ? 'busy' : stateOf(u);
    const act = st === 'follow' || st === 'back';
    const d = dark();
    const loc = locals.get(u.id);
    if (!b.dataset.note) b.title = st === 'busy' ? '' : tipOf(st, u, loc);
    if (b.dataset.state === st && b.dataset.dark === String(d) && b.dataset.lang === lang) return; // 没变就不动，免得自己触发自己
    b.dataset.dark = String(d);
    b.dataset.lang = lang;
    b.textContent = T(st);
    b.disabled = !act;
    b.dataset.state = st;
    const solid = st === 'back' ? ['#1D9BF0', '#fff', '#1D9BF0'] : st === 'follow' || st === 'busy' ? (d ? ['#EFF3F4', '#0F1419', '#EFF3F4'] : ['#0F1419', '#fff', '#0F1419']) : null;
    const line = st === 'mutual' ? '#00BA7C' : d ? '#71767B' : '#536471';
    const [bg, fg, bd] = solid || ['transparent', line, d ? '#536471' : '#CFD9DE'];
    b.style.cssText = `all:unset;box-sizing:border-box;display:inline-flex;align-items:center;height:26px;padding:0 12px;margin-right:8px;border-radius:9999px;border:1px solid ${bd};background:${bg};color:${fg};font:700 13px/1 -apple-system,"PingFang SC","Segoe UI",sans-serif;white-space:nowrap;cursor:${act ? 'pointer' : 'default'};align-self:center`;
  }

  // 在帖子正文上方渲染轻标签行（绝不碰右上角关注按钮所在的 slot 兄弟顺序）
  function paintTag(art, u, personalOnly, profileName = null) {
    const replies = !personalOnly && settings.showReplies && counts[u.id];
    const local = locals.get(u.id);
    const loc = personalOnly ? { labels: local?.groups || [], note: local?.note }
      : { ...local, labels: local?.labels || [], note: (settings.followBtn || feedPath === '/home') ? local?.note : '' };
    const mark = profileName ? PROFILE_MARK : TAG_MARK;
    let bar = art.querySelector(`[${mark}]`);
    if (bar && profileName && bar.previousElementSibling !== profileName) profileName.after(bar);
    if (!(loc.note || loc.outs || loc.prev || loc.labels.length || replies)) { bar?.remove(); return; }
    const d = dark();
    const sig = JSON.stringify([u.id, lang, d, loc.outs, loc.prev, loc.note, loc.labels, replies]);
    if (bar && bar.dataset.sig === sig) return;
    if (bar?.querySelector('input') && bar.dataset.author === u.id) return;
    // 找到包含名字和右侧菜单的标题行，纯图片帖和引用帖也放在外层作者下方。
    let row = profileName || art.querySelector('[data-testid="User-Name"]');
    const menu = !profileName && art.querySelector('[data-testid="caret"]');
    if (!row) { bar?.remove(); return; }
    while (menu && row.parentElement !== art && !row.contains(menu)) row = row.parentElement;
    if (!bar) {
      bar = document.createElement('div');
      bar.setAttribute(mark, '');
    }
    row.after(bar);
    bar.dataset.author = u.id;
    bar.dataset.sig = sig;
    bar.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:2px 0 4px;font:500 12px/1.3 -apple-system,"PingFang SC","Segoe UI",sans-serif';
    bar.replaceChildren();
    const chip = (tag, text, css, title) => {
      const n = document.createElement(tag);
      n.textContent = text;
      if (title) n.title = title;
      n.style.cssText = `display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;white-space:nowrap;${css}`;
      return n;
    };
    const labels = [...loc.labels];
    if (replies) labels.push(lang === 'zh' ? '回复你 ' + replies + ' 次' : replies + ' replies to you');
    for (const label of labels) bar.append(chip('span', clip(label), d ? 'background:#173346;color:#91D0FF' : 'background:#E7F4FF;color:#095889', label));
    if (loc.outs) {
      const txt = loc.outs > 1 ? T('unfollowedMany', { n: loc.outs }) : T('unfollowedTag');
      bar.append(chip('span', txt, d ? 'background:rgba(244,33,46,.16);color:#FF8B94;border:1px solid rgba(244,33,46,.35);font-weight:700' : 'background:#FDECEC;color:#C0281B;border:1px solid #F5B8B3;font-weight:700', T('unfollowed', { n: loc.outs })));
    }
    if (loc.prev) {
      bar.append(chip('span', T('renamed', { old: clip(loc.prev, 16) }), d ? 'background:rgba(139,148,158,.14);color:#9BA1AA;border:1px solid #30333A' : 'background:#EEF0F3;color:#536471;border:1px solid #CFD9DE', T('renamed', { old: loc.prev })));
    }
    if (loc.note) {
      const btn = chip('button', T('noteLabel', { text: clip(loc.note, 22) }), d ? 'all:unset;cursor:pointer;display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:rgba(199,166,250,.15);color:#D5BAFF;border:1px solid rgba(199,166,250,.35)' : 'all:unset;cursor:pointer;display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:#F4EEFC;color:#6A35B0;border:1px solid #D9C4F7', `${loc.note}\n${T('noteTitle')}`);
      btn.type = 'button';
      btn.addEventListener('click', (e) => editNote(e, u), true);
      bar.append(btn);
    }
  }

  function editNote(e, u) {
    e.preventDefault();
    e.stopPropagation();
    const self = me();
    const btn = e.currentTarget;
    if (!self || self !== account || !chrome.runtime?.id || !btn?.parentElement) return;
    const d = dark();
    const cur = locals.get(u.id)?.note || '';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.maxLength = 500;
    inp.value = cur;
    inp.placeholder = T('notePlaceholder');
    inp.setAttribute('data-wlb-note-input', '');
    inp.style.cssText = `box-sizing:border-box;width:220px;max-width:100%;height:24px;padding:0 8px;border-radius:999px;font:500 12px/1 -apple-system,"PingFang SC","Segoe UI",sans-serif;outline:none;${d ? 'background:#16181C;color:#E7E9EA;border:1px solid #C7A6FA' : 'background:#fff;color:#0F1419;border:1px solid #6A35B0'}`;
    let saved = false;
    const finish = async (commit) => {
      if (saved) return;
      saved = true;
      if (inp.parentElement) delete inp.parentElement.dataset.sig;
      inp.remove();
      if (!commit || self !== me() || self !== account || !on) { later(); return; }
      const clean = inp.value.trim().slice(0, 500);
      const prev = locals.get(u.id) || { note: '', outs: 0, prev: '' };
      if (clean || prev.outs || prev.prev || prev.labels?.length) locals.set(u.id, { ...prev, note: clean });
      else locals.delete(u.id);
      later();
      if (clean === cur) return;
      const qk = 'note_edit_' + self;
      const list = (await chrome.storage.local.get(qk))[qk] || [];
      await chrome.storage.local.set({ [qk]: [...list, { id: u.id, note: clean, at: Date.now(), user: u }].slice(-200) });
    };
    inp.addEventListener('click', (ev) => ev.stopPropagation(), true);
    inp.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    btn.replaceWith(inp);
    inp.focus();
    inp.select();
  }

  // 名字右边那一组（Grok、更多）：从「更多」往上找，找到不含名字的最外层。Grok 可能晚一点才画出来，不能靠数子元素
  function slotOf(art) {
    let n = art.querySelector('[data-testid="caret"]');
    if (!n) return null;
    while (n.parentElement && n.parentElement !== art && !n.parentElement.querySelector('[data-testid="User-Name"]')) n = n.parentElement;
    if (n === art || n.contains(art.querySelector('[data-testid="User-Name"]'))) return null;
    const st = getComputedStyle(n);
    if (st.display !== 'flex' || st.flexDirection !== 'row') Object.assign(n.style, { display: 'flex', flexDirection: 'row', alignItems: 'center' });
    return n;
  }
  function handleOf(art) {
    const href = art.querySelector('[data-testid="User-Name"] a[href^="/"]')?.getAttribute('href') || '';
    return href.match(/^\/(\w{1,15})$/)?.[1]?.toLowerCase() || null;
  }

  let feedPath = '', replyAnchor;
  const composing = () => /^\/compose\/(?:post|tweet)\/?$/.test(location.pathname);
  const postLink = art => art.querySelector('a[href*="/status/"] time')?.closest('a')?.pathname;
  document.addEventListener('click', e => {
    if (!on || !(location.pathname === '/home' || listPage())) return;
    const art = e.target.closest?.('[data-testid="reply"]')?.closest('article[data-testid="tweet"]');
    const link = art && postLink(art);
    if (!link || art.closest('[role="dialog"]')) return;
    replyAnchor = { link, art, path: location.pathname, top: art.getBoundingClientRect().top, start: performance.now() };
  }, true);
  // 用户开始操作时间线时立即放弃校正，评论框内的输入和滚动不影响底层帖子。
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    window.addEventListener(type, e => {
      if (replyAnchor && !composing() && !e.target.closest?.('[role="dialog"]')) replyAnchor = null;
    }, { capture: true, passive: true });
  }

  function restoreReplyPosition() {
    const a = replyAnchor;
    if (!a?.opened || a.restoring) return;
    a.restoring = true;
    const end = performance.now() + 450;
    function check() {
      if (replyAnchor !== a) return;
      if (location.pathname !== a.path || me() !== account || document.hidden || performance.now() > end) {
        replyAnchor = null;
        return;
      }
      if (!a.art?.isConnected || postLink(a.art) !== a.link) {
        a.art = [...document.querySelectorAll('article[data-testid="tweet"]')].find(n => !n.closest('[role="dialog"]') && postLink(n) === a.link);
      }
      const art = a.art;
      if (art && !document.querySelector('[role="dialog"]')) {
        const dy = art.getBoundingClientRect().top - a.top;
        if (Math.abs(dy) >= 1 && Math.abs(dy) <= 120) {
          window.scrollBy({ top: dy, behavior: 'instant' });
          replyAnchor = null;
          return;
        }
      }
      requestAnimationFrame(check);
    }
    check();
  }

  function scan() {
    queued = false;
    if (!on || !chrome.runtime?.id) return;
    const self = me();
    if (self !== account) { clear(); rels.clear(); sync(); return; }
    if (!self) return;
    // 回复框打开时 X 仍会回收、重建底层帖子。沿用原页面的显示规则，跳过弹窗本身。
    const overlay = composing() || !!(replyAnchor && document.querySelector('[role="dialog"] [data-testid^="tweetTextarea_"]'));
    if (replyAnchor && !replyAnchor.opened) {
      if (performance.now() - replyAnchor.start > 3000) replyAnchor = null;
      else if (overlay) replyAnchor.opened = true;
    }
    if (overlay) {
      if (!feedPath) return;
    } else {
      showProfile(self);
      feedPath = here() || (listPage() && settings.showTags) ? location.pathname : '';
    }
    if (!feedPath) {
      for (const n of document.querySelectorAll(`[${MARK}], [${TAG_MARK}]`)) n.remove();
      return;
    }
    const list = feedPath.startsWith('/i/lists/');
    for (const art of document.querySelectorAll('article[data-testid="tweet"]')) {
      if (art.closest('[role="dialog"]')) continue;
      const h = handleOf(art);
      const u = h && rels.get(h);
      let b = art.querySelector(`[${MARK}]`);
      if (b && b.dataset.handle !== h) { b.remove(); b = null; } // X 复用了这个格子
      if (!u || u.id === self) {
        b?.remove();
        art.querySelector(`[${TAG_MARK}]`)?.remove();
        continue;
      }
      paintTag(art, u, list);
      if (list || !settings.followBtn) { b?.remove(); continue; }
      // 帖子页主帖 X 自己带了「关注」，同样是关注就不重复显示；回关、已关注、已互关还有额外信息，照常显示
      const dup = !b?.dataset.busy && stateOf(u) === 'follow' && art.querySelector('[data-testid$="-follow"]');
      if (dup) { b?.remove(); continue; }
      if (!b) {
        const slot = slotOf(art);
        if (!slot) continue;
        b = document.createElement('button');
        b.type = 'button';
        b.setAttribute(MARK, '');
        b.dataset.handle = h;
        b.addEventListener('click', click, true);
        slot.prepend(b);
      }
      else if (b.previousElementSibling) b.parentElement.prepend(b); // Grok 晚画出来插到了前面，挪回最左
      paint(b, u);
    }
    if (!overlay) restoreReplyPosition();
  }
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(scan); } };
  const watch = new MutationObserver(later);

  function note(b, text) {
    b.dataset.note = '1';
    b.title = text;
    setTimeout(() => { delete b.dataset.note; later(); }, 8000);
  }

  async function click(e) {
    e.preventDefault();
    e.stopPropagation(); // 不让 X 打开这条帖子
    const b = e.currentTarget;
    const u = rels.get(b.dataset.handle);
    const self = me();
    if (!u || !self || b.dataset.busy || !['follow', 'back'].includes(stateOf(u)) || !chrome.runtime?.id) return;
    b.dataset.busy = '1';
    const slot = await chrome.runtime.sendMessage({ type: 'reserveAction', viewerId: self }).catch(() => null);
    if (!slot?.ok || self !== me() || !on) {
      delete b.dataset.busy;
      return note(b, slot?.resetAt ? T('full', { n: Math.max(1, Math.ceil((slot.resetAt - Date.now()) / 6e4)) }) : T('failed', { e: 'X' }));
    }
    later();
    const reqId = 'wlb-follow-' + crypto.randomUUID();
    const r = await new Promise((resolve) => {
      const timer = setTimeout(() => done({ ok: false, error: 'X 页面没有响应' }), 20000);
      function done(v) { clearTimeout(timer); window.removeEventListener('message', hear); resolve(v); }
      function hear(m) { if (m.source === window && m.data?.from === 'wanglaibu-page' && m.data.type === 'done' && m.data.reqId === reqId) done(m.data.result || {}); }
      window.addEventListener('message', hear);
      window.postMessage({ from: 'wanglaibu-content', type: 'relation', action: 'follow', id: u.id, viewerId: self, reqId }, location.origin);
    });
    delete b.dataset.busy;
    if (r.ok) {
      if (u.locked) u.requested = true; else u.iFollow = true;
      // 交给面板记进名册：面板开着马上记，没开下次打开时记
      const q = 'outside_' + self;
      const list = (await chrome.storage.local.get(q))[q] || [];
      await chrome.storage.local.set({ [q]: [...list, { id: u.id, action: 'follow', at: Date.now(), user: u }].slice(-500) });
    } else note(b, T('failed', { e: Array.isArray(r.error) ? r.error[0] : r.error || '' }));
    for (const x of document.querySelectorAll(`[${MARK}][data-handle="${b.dataset.handle}"]`)) paint(x, u);
  }

  function ingestRels(users) {
    for (const u of users) {
      if (!/^\d+$/.test(u?.id) || !/^\w{1,15}$/.test(u.handle)) continue;
      const old = rels.get(u.handle.toLowerCase());
      if (old?.iFollow && !u.iFollow && Date.now() - (old.at || 0) < 6e4) continue; // 刚点完关注，X 旧数据还没跟上
      rels.set(u.handle.toLowerCase(), { ...u, at: Date.now() });
    }
    if (rels.size > 5000) rels.delete(rels.keys().next().value);
    later();
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || d?.from !== 'wanglaibu-page' || d.type !== 'rels' || !Array.isArray(d.users)) return;
    if (!ready) { if (early.length < 30) early.push(d.users); return; }
    if (!on) return;
    ingestRels(d.users);
  });

  function clear() {
    feedPath = '';
    replyAnchor = null;
    document.querySelector(`[${PROFILE_MARK}]`)?.remove();
    document.querySelector('[data-wlb-bond]')?.remove();
    for (const n of document.querySelectorAll(`[${MARK}], [${TAG_MARK}]`)) n.remove();
  }
  async function sync() {
    if (!chrome.runtime?.id) return;
    const seq = ++syncSeq;
    const self = (await chrome.storage.local.get('consent')).consent ? me() : null;
    const keys = ['showDays', 'showTags', 'showReplies', 'profileBond', 'consent', 'followBtn', 'lang', ...(self ? ['state_' + self] : [])];
    const got = await chrome.storage.local.get(keys);
    const { consent, followBtn, lang: setting } = got;
    const latest = consent && self && got.showReplies ? await chrome.runtime.sendMessage({ type: 'wlbRelationship', viewer: self }).catch(() => null) : null;
    if (seq !== syncSeq) return;
    counts = latest || {};
    if (account && account !== self) rels.clear();
    account = self;
    settings = { followBtn, showDays: got.showDays, showTags: got.showTags, profileBond: got.profileBond, showReplies: got.showReplies };
    clear();
    lang = ['zh', 'en'].includes(setting) ? setting : /^zh\b/i.test(navigator.language) ? 'zh' : 'en';
    const want = !!(consent && (followBtn || got.showTags || got.showDays || got.showReplies || got.profileBond));
    ready = true;
    const buffered = early;
    early = [];
    if (want) buildLocalIndex(self && got['state_' + self]);
    if (want) {
      on = true;
      watch.observe(document, { childList: true, subtree: true });
      for (const users of buffered) ingestRels(users);
      later();
    } else if (!want && on) {
      on = false;
      watch.disconnect();
      clear();
      rels.clear();
      locals.clear();
    }
  }
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.consent || c.followBtn || c.lang || c.showDays || c.showTags || c.showReplies || c.profileBond) sync();
    const self = on && account;
    if (self && c['state_' + self]) { buildLocalIndex(c['state_' + self].newValue); later(); }
  });
  sync();
})();
