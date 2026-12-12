// 页面环境：读取 X 自己加载的数据；按面板的指令翻页、滚动、关注、取关。
(() => {
  if (window.__wanglaibuLoaded) return;
  window.__wanglaibuLoaded = true;
  const { normUser, parseUserPage, parseInitialCounts, parsePosts, parseOverview, parseCount, isEarned, parseByIds, findQuery, parseUsers, parseMedia } = globalThis.__wanglaibuParse;

  // X 网页版对所有访客公开的固定值，不是谁的私钥；抓到页面自己用的就换成那个
  let bearer = 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const FEEDS = new Set(['HomeTimeline', 'HomeLatestTimeline', 'SearchTimeline', 'UserTweets', 'UserTweetsAndReplies', 'TweetDetail', 'ListLatestTweetsTimeline']);
  const seen = { Followers: new Map(), Following: new Map() };
  const meta = { Followers: { version: 0 }, Following: { version: 0 } };
  let limitedUntil = 0;
  let counts = null;
  let registration = null;
  let overview = null; // X 分析页的每日数据，面板来要才交出去
  let agreed = null; // 用户同意过数据说明没有。null：还没传过来，先压着不读
  let capture = false;
  let early = [];
  let job = null; // 当前扫描的 { reqId, stop }
  const fed = new Set(); // 这个页面打开后记下的帖子，翻列表时报数
  let fedNewest = Infinity; // 最近一页里最新那条的发帖时间
  // 通知页的回复上下文：只在这个页面的内存里，不保存
  let ctxOn = false;
  const ctxPosts = new Map(); // 帖子编号 → 精简的帖子；null 是取过但看不到
  const ctxAsked = new Set(); // 通知页上等着补上下文的回复
  const ctxWant = new Set(); // 要向 X 取的帖子
  const ctxFailed = new Set();
  let ctxTimer = null, ctxBusy = false, ctxQuery, ctxPausedUntil = 0; // 取帖限流单独算，不耽误扫描
  let relOn = false; // 时间线上的关注按钮：把帖子作者和你的关注关系报给按钮脚本，不保存
  let mediaOn = false; // 帖子媒体保存：把帖子原生媒体直链与外链视频地址报给按钮脚本，不保存

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cookie = (k) => document.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]+)'))?.[1] || '';
  const viewerId = () => decodeURIComponent(cookie('twid')).match(/u=(\d+)/)?.[1] || null;
  const send = (type, data) => window.postMessage({ from: 'wanglaibu-page', type, ...data }, location.origin);

  function noteLimit(reset) {
    const t = Number(reset) * 1000;
    limitedUntil = t > Date.now() ? Math.min(t + 2000, Date.now() + 16 * 60e3) : Date.now() + 60e3;
  }

  function onResponse(url, status, reset, body) {
    const op = url.match(/\/graphql\/[^/]+\/(\w+)/)?.[1];
    if (!op) return;
    if (seen[op]) {
      if (status === 429) return noteLimit(reset);
      const owner = JSON.parse(new URL(url, location.origin).searchParams.get('variables') || '{}').userId;
      const json = owner === viewerId() && body();
      if (!json?.data) return;
      const page = parseUserPage(json);
      for (const u of page.users) if (u.id !== owner) seen[op].set(u.id, u);
      if (page.end) meta[op].end = true;
      meta[op].version++;
    } else if (op === 'UserByScreenName') {
      const u = normUser(body()?.data?.user?.result);
      if (u && relOn) send('rels', { users: [u] });
      if (u && u.id === viewerId()) {
        counts = { followers: u.followers, following: u.following };
        if (u.createdAt) {
          registration = { id: u.id, createdAt: u.createdAt };
          send('registration', registration);
        }
      }
    } else if (op === 'accountOverviewDailyQuery') {
      overview = parseOverview(body(), JSON.parse(new URL(url, location.origin).searchParams.get('variables') || '{}')) || overview;
    } else {
      const json = (ctxOn || relOn || mediaOn || capture) ? body() : null;
      if (!json) return;
      if (mediaOn) {
        const items = parseMedia(json);
        if (items.length) send('media', { items });
      }
      if (!FEEDS.has(op) && op !== 'NotificationsTimeline') return;
      if (ctxOn) for (const p of parsePosts(json)) remember(p);
      if (relOn && FEEDS.has(op)) { const users = parseUsers(json); if (users.length) send('rels', { users }); }
      if (!capture || !FEEDS.has(op)) return;
      const me = viewerId();
      if (!me) return;
      const posts = parsePosts(json).map((p) => ({ ...p, viewerId: me, toMe: p.replyTo === me ? me : '' }));
      for (const p of posts) fed.add(p.id);
      if (posts.length) fedNewest = Math.max(...posts.map((p) => p.postedAt));
      if (posts.length) send('posts', { posts });
    }
  }
  const safely = (f) => { try { f(); } catch { /* 不能影响 X 页面本身 */ } };
  // 没同意就不读；还不知道同没同意，先压着
  const gate = (f) => { if (agreed) safely(f); else if (agreed === null && early.length < 50) early.push(f); };

  const { open, setRequestHeader } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, url) {
    const u = String(url);
    if (u.includes('/graphql/'))
      this.addEventListener('load', () =>
        gate(() => onResponse(u, this.status, this.getResponseHeader('x-rate-limit-reset'), () => (this.responseType === 'json' ? this.response : JSON.parse(this.responseText))))
      );
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (/^authorization$/i.test(k) && /^Bearer /.test(v)) bearer = v;
    return setRequestHeader.apply(this, arguments);
  };
  const rawFetch = window.fetch;
  window.fetch = async function (input) {
    const res = await rawFetch.apply(this, arguments);
    const u = String(input?.url || input);
    if (agreed !== false && u.includes('/graphql/'))
      res.clone().json().catch(() => null).then((j) => gate(() => onResponse(u, res.status, res.headers.get('x-rate-limit-reset'), () => j)));
    return res;
  };

  const headers = () => ({
    authorization: bearer,
    'x-csrf-token': cookie('ct0'),
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-active-user': 'yes',
  });

  async function waitLimit(me, got) {
    while (!me.stop && Date.now() < limitedUntil) {
      send('progress', { reqId: me.reqId, got, waitUntil: limitedUntil });
      await sleep(1000);
    }
  }

  async function queryInfo(op) {
    for (const s of document.querySelectorAll('script[src*="client-web"]')) {
      const q = findQuery(await rawFetch(s.src).then((r) => r.text()).catch(() => ''), op);
      if (q) return q;
    }
    return null;
  }
  const queryId = async (op) => (await queryInfo(op))?.id || null;

  // ---------- 回复上下文 ----------
  const slim = (p) => p && { id: p.id, uid: p.uid, handle: p.handle, name: p.name, text: p.text.slice(0, 300), postedAt: p.postedAt, replyToPost: p.replyToPost };
  function remember(p) {
    ctxPosts.delete(p.id);
    ctxPosts.set(p.id, slim(p));
    if (ctxPosts.size > 3000) ctxPosts.delete(ctxPosts.keys().next().value);
  }
  function want(id) {
    if (ctxFailed.has(id)) return false;
    ctxWant.add(id);
    ctxTimer ||= setTimeout(flushCtx, 300);
    return true;
  }
  // 往上找两层：回复的是哪条，那条又回的是哪条。缺的先去取，取回来再报
  function resolveCtx() {
    const items = [];
    for (const id of ctxAsked) {
      const r = ctxPosts.get(id);
      const parent = r?.replyToPost && ctxPosts.get(r.replyToPost);
      const gp = parent?.replyToPost && ctxPosts.get(parent.replyToPost);
      const missing = r === undefined ? id : r && r.replyToPost && parent === undefined ? r.replyToPost : parent?.replyToPost && gp === undefined ? parent.replyToPost : null;
      if (missing && want(missing)) continue;
      ctxAsked.delete(id);
      items.push(r?.replyToPost && !missing ? { id, parent: parent || null, gp: gp || null } : { id, none: true }); // none：不是回复，或者取不到
    }
    if (items.length) send('ctx', { items });
  }
  async function flushCtx() {
    ctxTimer = null;
    if (ctxBusy || !ctxOn || !ctxWant.size) return;
    if (Date.now() < ctxPausedUntil) { ctxTimer = setTimeout(flushCtx, ctxPausedUntil - Date.now()); return; }
    ctxBusy = true;
    const ids = [...ctxWant].slice(0, 50);
    for (const id of ids) ctxWant.delete(id);
    try {
      if (ctxQuery === undefined) ctxQuery = await queryInfo('TweetResultsByRestIds');
      if (!ctxQuery) throw new Error('no query');
      const vars = { tweetIds: ids, withCommunity: false, includePromotedContent: false, withVoice: false };
      const features = Object.fromEntries(ctxQuery.features.map((k) => [k, true]));
      const res = await rawFetch(`/i/api/graphql/${ctxQuery.id}/TweetResultsByRestIds?variables=${encodeURIComponent(JSON.stringify(vars))}&features=${encodeURIComponent(JSON.stringify(features))}`, { credentials: 'include', headers: headers() });
      if (res.status === 429) { const t = Number(res.headers.get('x-rate-limit-reset')) * 1000; ctxPausedUntil = t > Date.now() ? Math.min(t + 2000, Date.now() + 16 * 60e3) : Date.now() + 60e3; for (const id of ids) ctxWant.add(id); }
      else if (!res.ok) throw new Error(res.status);
      else {
        const got = parseByIds(await res.json().catch(() => null));
        if (!ctxOn) return;
        for (const p of got) if (p) remember(p);
        for (const id of ids) if (!ctxPosts.has(id)) ctxPosts.set(id, null); // 删了、锁了或者看不到
      }
    } catch {
      for (const id of ids) ctxFailed.add(id);
    } finally {
      ctxBusy = false;
    }
    resolveCtx();
    if (ctxWant.size) ctxTimer ||= setTimeout(flushCtx, 1000);
  }

  // 直接翻页读「正在关注」
  async function readFollowing(me) {
    const owner = viewerId();
    const users = new Map();
    const fail = (error) => ({ ok: false, error, users: [...users.values()] });
    const qid = await queryId('Following');
    if (!qid) return fail('找不到接口编号');
    let cursor;
    let errors = 0;
    while (!me.stop) {
      await waitLimit(me, users.size);
      if (me.stop) break;
      const vars = { userId: owner, count: 100, includePromotedContent: false, ...(cursor && { cursor }) };
      const res = await rawFetch(`/i/api/graphql/${qid}/Following?variables=${encodeURIComponent(JSON.stringify(vars))}&features=%7B%7D`, { credentials: 'include', headers: headers() }).catch(() => null);
      if (res?.status === 429) { noteLimit(res.headers.get('x-rate-limit-reset')); continue; }
      const json = res?.ok ? await res.json().catch(() => null) : null;
      if (!json?.data) {
        if (++errors >= 3 || (res && res.status >= 400 && res.status < 500)) return fail(res ? ['X 返回 {n}', { n: res.status }] : '网络请求失败');
        await sleep(1500 * errors);
        continue;
      }
      errors = 0;
      const page = parseUserPage(json);
      for (const u of page.users) if (u.id !== owner) users.set(u.id, u);
      send('progress', { reqId: me.reqId, got: users.size });
      if (page.end) return { ok: true, end: true, users: [...users.values()], counts };
      if (page.cursor === cursor) return fail('X 重复返回同一页');
      cursor = page.cursor;
      await sleep(400 + Math.random() * 500);
    }
    return { ok: true, end: false, stopped: true, users: [...users.values()], counts };
  }

  // 滚动列表页，数据由 X 自己加载，上面的监听负责读取
  // known：已知的粉丝。新的排在前面，连着碰到 40 个老粉丝，后面就不用翻了
  async function scrollList(me, op, known) {
    const list = seen[op];
    const m = meta[op];
    let idle = 0;
    // 粉丝页不一定单独请求自己的资料，那就用网页自带的
    counts ||= parseInitialCounts([...document.scripts].find((s) => s.textContent.startsWith('window.__INITIAL_STATE__'))?.textContent || '', viewerId());
    const old = known && new Set(known);
    const caught = () => { const tail = old ? [...list.keys()].slice(-40) : []; return tail.length === 40 && tail.every((id) => old.has(id)); };
    while (!me.stop && !m.end && idle < 10 && !caught()) {
      // 页面不在屏幕上时 X 不加载，停下来等，不算翻到底
      if (document.hidden) {
        send('progress', { reqId: me.reqId, got: list.size, total: op === 'Followers' ? counts?.followers : counts?.following, hidden: true });
        idle = 0;
        await sleep(500);
        continue;
      }
      if (Date.now() < limitedUntil) {
        await waitLimit(me, list.size);
        // 限流后 X 会停在「重试」按钮上
        [...document.querySelectorAll('[data-testid="primaryColumn"] section button')].filter((b) => !b.closest('[data-testid="UserCell"]')).at(-1)?.click();
        idle = 0;
      }
      const v = m.version;
      if (idle) window.scrollBy(0, -800);
      await sleep(150);
      window.scrollTo(0, document.documentElement.scrollHeight);
      for (let i = 0; i < 30 && !me.stop && m.version === v && Date.now() >= limitedUntil; i++) await sleep(100);
      idle = m.version === v ? idle + 1 : 0;
      send('progress', { reqId: me.reqId, got: list.size, total: op === 'Followers' ? counts?.followers : counts?.following });
      await sleep(400 + Math.random() * 600);
    }
    return { ok: true, end: !!m.end, caught: caught(), stopped: me.stop, users: [...list.values()], counts };
  }

  // 往下翻列表页，帖子由上面的监听记下。最多翻 screens 屏；连着 3 屏没新帖，或者新读到的一页全是 hours 小时以前的，就停
  async function scrollFeed(me, screens, hours) {
    if (!capture) return { ok: false, error: '先勾选记录开关' };
    let idle = 0;
    for (let i = 0; i < screens && idle < 3 && !me.stop && Date.now() - fedNewest < hours * 36e5;) {
      if (document.hidden) { send('progress', { reqId: me.reqId, got: fed.size, hidden: true }); await sleep(500); continue; }
      const n = fed.size;
      window.scrollTo(0, document.documentElement.scrollHeight);
      for (let k = 0; k < 30 && fed.size === n && !me.stop; k++) await sleep(100);
      idle = fed.size === n ? idle + 1 : 0;
      i++;
      send('progress', { reqId: me.reqId, got: fed.size });
      await sleep(500 + Math.random() * 600);
    }
    return { ok: true, n: fed.size, stopped: me.stop };
  }

  async function runScan(d) {
    if (job) return { ok: false, error: '已经有一个扫描在跑', users: [] };
    const me = (job = { reqId: d.reqId, stop: false });
    try {
      if (d.type === 'feed') return await scrollFeed(me, Math.min(30, d.screens || 15), d.hours || 168);
      return d.type === 'following' ? await readFollowing(me) : await scrollList(me, d.op === 'Following' ? 'Following' : 'Followers', d.known);
    } finally {
      job = null;
    }
  }

  async function waitFor(get, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { const v = get(); if (v != null) return v; }
    return null;
  }
  // 创作者页「90 天内 50 万次」那条进度的数字。页面上可能还有已验证粉丝的进度，按旁边的说明区分
  function progressOnPage() {
    for (const p of document.querySelectorAll('p')) {
      const n = parseCount(p.textContent);
      if (n == null) continue;
      let box = p;
      while (box && box.textContent.trim().length < p.textContent.trim().length + 8) box = box.parentElement;
      if (isEarned(box?.textContent || '')) return n;
    }
    return null;
  }

  async function relation(d) {
    if (viewerId() !== d.viewerId) return { ok: false, halt: true, error: 'X 登录账号变了，请重新扫描' };
    const res = await rawFetch(`/i/api/1.1/friendships/${d.action === 'follow' ? 'create' : 'destroy'}.json`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...headers(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user_id: d.id }),
    }).catch(() => null);
    if (!res) return { ok: false, error: '网络请求失败' };
    const json = await res.json().catch(() => null);
    if (res.ok && json?.id_str === d.id) return { ok: true };
    // 108 / 50 / 63：对方账号不存在或被冻结，跳过即可；其余错误一律停下，不硬闯
    const e = json?.errors?.[0];
    return { ok: false, halt: ![50, 63, 108].includes(e?.code), error: e?.message || ['X 返回 {n}', { n: res.status }] };
  }

  const handlers = {
    hello: () => ({ ok: true, createdAt: registration?.id === viewerId() ? registration.createdAt : null, viewerId: viewerId(), handle: document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.slice(1) || null, counts }),
    following: runScan,
    scroll: runScan,
    feed: runScan,
    relation,
    overview: async () => ({ ok: true, days: await waitFor(() => overview, 15000) }),
    earned: async () => ({ ok: true, n: await waitFor(progressOnPage, 10000) }),
  };
  window.addEventListener('message', async (e) => {
    const d = e.data;
    if (e.source !== window) return;
    if (d?.from === 'wanglaibu-ctx' && d.type === 'need' && ctxOn && Array.isArray(d.ids)) {
      for (const id of d.ids.slice(0, 100)) if (/^\d{1,25}$/.test(id)) ctxAsked.add(id);
      return resolveCtx();
    }
    if (d?.from !== 'wanglaibu-content') return;
    if (d.type === 'allow') {
      agreed = !!d.agreed;
      capture = agreed && !!d.capture;
      ctxOn = agreed && !!d.ctx;
      relOn = agreed && !!d.follow;
      mediaOn = agreed && !!d.media;
      if (!ctxOn) { ctxPosts.clear(); ctxAsked.clear(); ctxWant.clear(); ctxFailed.clear(); }
      for (const f of early.splice(0)) gate(f);
      if (!agreed) { overview = null; for (const list of Object.values(seen)) list.clear(); }
    } else if (d.type === 'stop') { if (job?.reqId === d.reqId) job.stop = true; }
    else if (agreed && Object.hasOwn(handlers, d.type)) {
      const r = await Promise.resolve(handlers[d.type](d)).catch((err) => ({ ok: false, halt: true, error: String(err) }));
      send('done', { reqId: d.reqId, result: r });
    }
  });
  send('ready');
})();
