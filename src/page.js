// 页面环境：读取 X 自己加载的数据；按面板的指令翻页、滚动、关注、取关。
(() => {
  if (window.__wanglaibuLoaded) return;
  window.__wanglaibuLoaded = true;
  const { isRetryLabel, normUser, parseUserPage, parseInitialViewer, parsePosts, parsePostViews, parseOverview, parseCount, isEarned, parseByIds, findQuery, parseUsers, parseMedia } = globalThis.__wanglaibuParse;

  // X 网页版对所有访客公开的固定值，不是谁的私钥；抓到页面自己用的就换成那个
  let bearer = 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const source = { HomeTimeline: 'home', HomeLatestTimeline: 'home', SearchTimeline: 'search', UserTweets: 'profile', UserTweetsAndReplies: 'profile', TweetDetail: 'detail', ListLatestTweetsTimeline: 'list' };
  const FEEDS = new Set(Object.keys(source));
  const seen = { Followers: new Map(), Following: new Map() };
  const meta = { Followers: { version: 0 }, Following: { version: 0 } };
  let seed = null;
  let profile = null, initial = null, identityOwner = null, awaitingProfile = false;
  let probes = {}, viewerConflict = false;
  let selfProbe = null, checked = null, identityRevision = 0;
  // 账号冲突后，即使又切回原账号，也不能复用先前的核验或仍在等待的结果。
  function invalidateIdentity() {
    checked = null;
    identityRevision++;
  }
  const validName = name => typeof name === 'string' && /^[a-z0-9_]{1,15}$/i.test(name);
  const countsFor = (id) => profile?.id === id ? profile.counts : null;
  // 先读网页变量，页面清理后再读内联数据。明确的账号冲突不能用旧缓存覆盖。
  function initialViewer(id, info = {}) {
    const current = parseInitialViewer(window.__INITIAL_STATE__, id, info);
    if (current || info.initState === 'mismatch') return current;
    if (initial?.id === id) {
      info.initState = initial.initState;
      return initial.value;
    }
    const script = [...document.scripts].find(s => /^\s*window\.__INITIAL_STATE__\s*=/.test(s.textContent));
    const value = script && parseInitialViewer(script.textContent, id, info);
    if (value) initial = { id, value, initState: info.initState };
    return value;
  }
  const initialCounts = (id) => initialViewer(id)?.counts ?? null;
  // 只认与当前登录 ID 严格匹配的本人资料或专用导航，不从 URL、昵称、帖子或名单猜测。
  function viewerHandle(id, info = {}) {
    if (!id) return null;
    const current = profile?.id === id;
    const data = initialViewer(id, info);
    const links = document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]');
    Object.assign(info, { nav: !!links.length, initial: !!data?.handle, profile: current,
      source: 'none', byName: 'unseen', byId: 'unseen', viewer: 'unseen', ...probes });
    let name = current ? profile.handle : data?.handle;
    if (info.initState === 'mismatch' || viewerConflict ||
        (data?.handle != null && (!validName(data.handle) || (current && data.handle.toLowerCase() !== name.toLowerCase())))) {
      info.conflict = true;
      return null;
    }
    for (const link of links) {
      const nav = link.pathname.match(/^\/([a-z0-9_]{1,15})\/?$/i)?.[1];
      if (link.origin !== location.origin || !nav || (name && name.toLowerCase() !== nav.toLowerCase())) {
        info.conflict = true;
        return null;
      }
      name = nav;
    }
    if (name) info.source = current ? profile.source : data?.handle ? 'initial' : 'nav';
    return name || null;
  }

  function readProfile(op, status, body) {
    const id = viewerId();
    const source = op === 'Viewer' ? 'viewer' : op === 'UserByRestId' ? 'byId' : 'byName';
    if (status !== 200) { probes[source] = status === 429 ? 'rate' : 'httpError'; return; }
    let json;
    try { json = body(); } catch { /* 下方仅记录解析状态 */ }
    if (!json || typeof json !== 'object') { probes[source] = 'unreadable'; return; }
    if (rateError(json)) { probes[source] = 'rate'; return; }
    const data = json.data;
    const result = op === 'Viewer'
      ? data?.viewer?.user_results?.result ?? data?.viewer?.user?.result ?? data?.viewer?.user
      : data?.user?.result;
    const raw = result?.__typename === 'UserWithVisibilityResults' ? result.user : result;
    if (!raw) { probes[source] = 'noUser'; return; }
    if (typeof raw.rest_id !== 'string' || !/^\d{1,25}$/.test(raw.rest_id)) { probes[source] = 'invalidId'; return; }
    const mismatch = [raw.id_str, raw.legacy?.id_str].some(other => other != null && other !== raw.rest_id);
    // 登录用户查询只应返回本人。其他资料查询可能来自浏览别人主页，不可据此判断切号。
    if (op === 'Viewer' && (mismatch || raw.rest_id !== id)) {
      viewerConflict = true;
      invalidateIdentity();
    }
    if (mismatch) {
      probes[source] = 'mismatch';
      return;
    }
    const u = normUser(raw);
    if (u && relOn && op === 'UserByScreenName') send('rels', { users: [u] });
    if (!id || raw.rest_id !== id) { probes[source] = 'other'; return; }
    if (!u || !validName(u.handle)) { probes[source] = u ? 'invalidName' : 'noName'; return; }
    if (op === 'Viewer') viewerConflict = false;
    probes[source] = 'found';
    const old = countsFor(id);
    profile = { id, handle: u.handle, source, counts: {
      followers: u.followers ?? old?.followers ?? null, following: u.following ?? old?.following ?? null,
    } };
    if (u.createdAt) {
      registration = { id, createdAt: u.createdAt };
      send('registration', registration);
    }
    if (awaitingProfile) {
      awaitingProfile = false;
      send('identityReady');
    }
  }
  function listCounts(id, initial) {
    const current = countsFor(id);
    const followers = current?.followers ?? initial?.followers;
    return Number.isSafeInteger(followers) && followers >= 0 ? { followers, following: current?.following ?? initial?.following ?? null } : null;
  }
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
  function viewerId() {
    let id = null;
    try { id = decodeURIComponent(cookie('twid')).match(/^"?u=(\d{1,25})"?$/)?.[1] || null; }
    catch { /* 无法识别的登录状态 */ }
    if (identityOwner !== id) {
      identityOwner = id;
      invalidateIdentity();
      selfProbe = { tries: 0, until: 0, busy: false };
      profile = initial = registration = null;
      probes = {};
      viewerConflict = false;
      awaitingProfile = false;
    }
    return id;
  }
  const send = (type, data) => window.postMessage({ from: 'wanglaibu-page', type, ...data }, location.origin);

  // 以本次响应为准。Retry-After 可以是秒数或 HTTP 日期，不能用本地冷却时间截短服务端要求。
  function resetAt(header, rate = true) {
    const now = Date.now();
    const retry = header('retry-after')?.trim();
    const after = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
    const reset = rate ? Number(header('x-rate-limit-reset')) * 1000 : 0;
    const time = Math.max(...[after, reset, 0].filter((n) => Number.isFinite(n) && n <= 8640000000000000));
    return time > now ? time + 2000 : 0;
  }
  const exhausted = (header) => header('x-rate-limit-remaining') === '0' ? resetAt(header) || Date.now() + 60000 : 0;
  const rateError = (json) => Array.isArray(json?.errors) && json.errors.some((e) => Number(e?.code) === 88 || e?.extensions?.code === 'RATE_LIMIT_EXCEEDED');
  const retryDelay = (m) => [3000, 9000, 27000, 0][Math.min(m.attempts || 0, 3)];
  const backoff = (attempt) => 60000 * 2 ** Math.min(attempt, 2);

  // 只在当前扩展请求的连接上报告失败类别和状态码，不传入请求或响应对象。
  function reportHttp(reqId, op, status, limited = false) {
    if (reqId && (limited || !status || status >= 400)) send('httpIssue', { reqId, op, status, limited });
  }

  function onResponse(url, status, header, body) {
    const op = url.match(/\/graphql\/[^/]+\/(\w+)/)?.[1];
    if (!op) return;
    if (Object.hasOwn(seen, op)) {
      const { userId: owner, cursor } = JSON.parse(new URL(url, location.origin).searchParams.get('variables') || '{}');
      if (!owner || owner !== viewerId()) return;
      const m = meta[op];
      if (cursor && (m.owner !== owner || m.cursor !== cursor)) { m.error = 'X 返回的名单不完整'; return; }
      let json;
      if (status === 200) try { json = body(); } catch { /* 无法解析时按异常页处理 */ }
      const rate = status === 429 || rateError(json);
      m.httpStatus = status;
      if (job?.op === op) reportHttp(job.reqId, op, status, rate);
      const remaining = header('x-rate-limit-remaining');
      m.remaining = rate ? 0 : /^\d+$/.test(remaining) ? Number(remaining) : null;
      if (rate || status === 408 || (status >= 500 && status <= 599)) {
        m.problem = rate ? 'rate' : 'temporary';
        m.until = rate ? resetAt(header) || Date.now() + backoff(m.attempts || 0)
          : Math.max(resetAt(header, false), Date.now() + retryDelay(m));
        if (job?.op === op && live(job)) job.record?.([]);
        return;
      }
      if (status !== 200) { m.error = ['X 返回 {n}', { n: status }]; return; }
      if (!cursor) {
        if (m.seed) { m.error = 'X 返回的名单不完整'; return; }
        if (job?.compact && job.op === op && m.cursor) { m.error = 'X 返回的名单不完整'; return; }
        seen[op].clear();
        if (m.resumed && job?.op === op) { m.error = 'X 返回的名单不完整'; return; }
        Object.assign(m, { owner, cursor: null, end: false, error: null, cursors: new Set(), skipped: 0, jump: null, resumed: false });
      }
      const page = parseUserPage(json, op);
      if (!page.cursor || (!page.end && !page.users.length)) { m.error = 'X 返回的名单不完整'; return; }
      if (m.cursors.has(page.cursor)) { m.error = 'X 重复返回同一页'; return; }
      m.cursors.add(page.cursor);
      m.jump = null;
      m.cursor = page.cursor;
      for (const u of page.users) if (u.id !== owner) seen[op].set(u.id, u);
      m.end = page.end;
      m.problem = null;
      m.attempts = 0;
      m.until = exhausted(header);
      m.version++;
      if (job?.op === op && live(job) && !m.end) job.record?.(page.users.filter((u) => u.id !== owner));
    } else if (op === 'UserByScreenName' || op === 'UserByRestId' || op === 'Viewer') {
      readProfile(op, status, body);
    } else if (op === 'accountOverviewDailyQuery') {
      overview = parseOverview(body(), JSON.parse(new URL(url, location.origin).searchParams.get('variables') || '{}')) || overview;
    } else {
      // 按返回的帖子结构补查看数。FEEDS 只决定哪些来源允许进入帖子库。
      const showViews = !/^\/(?:messages|i\/chat)(?:\/|$)/.test(location.pathname) &&
        !/^(?:Dm|Chat|ConversationHistory)/i.test(op) && /tweet|timeline|profile|bookmark|likes|search|communit|feed/i.test(op);
      const json = (ctxOn || relOn || mediaOn || capture || showViews) ? body() : null;
      if (!json) return;
      if (mediaOn) {
        const items = parseMedia(json);
        if (items.length) send('media', { items });
      }
      if (showViews) {
        const items = parsePostViews(json);
        if (items.length) send('views', { items, viewerId: viewerId() });
      }
      if (!FEEDS.has(op) && op !== 'NotificationsTimeline') return;
      const rows = ctxOn || capture ? parsePosts(json) : [];
      if (ctxOn) for (const p of rows) remember(p);
      if (relOn && FEEDS.has(op)) { const users = parseUsers(json); if (users.length) send('rels', { users }); }
      if (!capture || !FEEDS.has(op)) return;
      const me = viewerId();
      if (!me) return;
      const posts = rows.map((p) => ({ ...p, sources: [source[op]], viewerId: me, toMe: p.replyTo === me ? me : '' }));
      for (const p of posts) fed.add(p.id);
      if (posts.length) fedNewest = Math.max(...posts.map((p) => p.postedAt));
      if (posts.length) send('posts', { posts });
    }
  }
  const safely = (f) => { try { f(); } catch { /* 不能影响 X 页面本身 */ } };
  // 没同意就不读；还不知道同没同意，先压着
  const gate = (f) => { if (agreed) safely(f); else if (agreed === null && early.length < 50) early.push(f); };

  // 重启后，名单页仍从首页开始。仅在已核对的扫描中，把这一次向下翻页的位置换成断点。
  // 仍由网页发起请求。失败重试沿用同一位置，成功后完全交还给网页。
  function resumeUrl(method, url) {
    // 后台文档无布局更新时，只给本人的首次粉丝请求接上已核验的下一页位置。
    if (seed && agreed && method === 'GET' && seed.url === location.href && seed.viewerId === viewerId() &&
        !meta.Followers.version && !meta.Followers.seed && !job) {
      try {
        const u = new URL(url, location.origin);
        if (u.origin === location.origin && /^\/i\/api\/graphql\/[^/]+\/Followers$/.test(u.pathname)) {
          const vars = JSON.parse(u.searchParams.get('variables'));
          if (vars?.userId !== seed.viewerId || vars.cursor) return;
          u.searchParams.set('variables', JSON.stringify({ ...vars, cursor: seed.cursor }));
          Object.assign(meta.Followers, { seed: seed.cursor, cursor: seed.cursor, owner: seed.viewerId, cursors: new Set([seed.cursor]) });
          seed = null;
          return u.href;
        }
      } catch { return; }
    }
    const op = job?.op;
    const m = meta[op];
    if (!m?.jump || method !== 'GET' || !live(job) || (document.hidden && !job.background) || m.error || Date.now() < m.until) return;
    try {
      const u = new URL(url, location.origin);
      if (u.origin !== location.origin || !/^\/i\/api\/graphql\/[^/]+\/(Followers|Following)$/.test(u.pathname) || !u.pathname.endsWith('/' + op)) return;
      const vars = JSON.parse(u.searchParams.get('variables'));
      if (vars?.userId !== job.owner || vars.cursor !== m.jump) return;
      u.searchParams.set('variables', JSON.stringify({ ...vars, cursor: m.cursor }));
      return u.href;
    } catch { /* 其他请求原样交给网页 */ }
  }
  const { open, setRequestHeader } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, url) {
    const next = resumeUrl(method, url);
    if (next) arguments[1] = next;
    const u = next || String(url);
    if (u.includes('/graphql/'))
      this.addEventListener('load', () =>
        gate(() => onResponse(u, this.status, (key) => this.getResponseHeader(key), () => (this.responseType === 'json' ? this.response : JSON.parse(this.responseText))))
      );
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (/^authorization$/i.test(k) && /^Bearer /.test(v)) bearer = v;
    return setRequestHeader.apply(this, arguments);
  };
  const rawFetch = window.fetch;
  window.fetch = async function (input, init) {
    const next = resumeUrl(init?.method || input?.method || 'GET', input?.url || input);
    if (next) arguments[0] = input?.url ? new Request(next, input) : next;
    const res = await rawFetch.apply(this, arguments);
    const u = next || String(input?.url || input);
    if (agreed !== false && u.includes('/graphql/'))
      res.clone().json().catch(() => null).then((j) => gate(() => onResponse(u, res.status, (key) => res.headers.get(key), () => j)));
    return res;
  };

  const headers = () => ({
    authorization: bearer,
    'x-csrf-token': cookie('ct0'),
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-active-user': 'yes',
  });

  const ownFollowers = () => {
    const id = viewerId(), info = {};
    let handle = viewerHandle(id, info);
    // 仅本次后台任务的专用文档允许用任务中的用户名核对路径。仍须逐次核对登录 ID。
    if (!handle && !info.conflict && id && id === job?.owner && job.checkpoint &&
        /^#wlb-[0-9a-f-]{36}$/.test(location.hash) && validName(job.handle)) handle = job.handle;
    return !!handle && location.pathname.toLowerCase() === '/' + handle.toLowerCase() + '/followers';
  };
  function sameViewer(id, expectedHandle) {
    if (!agreed || !id || viewerId() !== id || viewerConflict) return false;
    const info = {};
    const name = viewerHandle(id, info);
    return !info.conflict && (!expectedHandle || !name || name.toLowerCase() === expectedHandle.toLowerCase());
  }
  const live = (me) => !me.stop && agreed && viewerId() === me.owner && me.revision === identityRevision &&
    (!me.path || location.pathname === me.path) &&
    (!me.compact || ownFollowers());
  async function queryInfo(op, signal) {
    for (const s of document.querySelectorAll('script[src*="client-web"]')) {
      if (signal?.aborted) return null;
      const q = findQuery(await rawFetch(s.src, { signal }).then((r) => r.text()).catch(() => ''), op);
      if (q) return q;
    }
    return null;
  }

  // 被动来源都缺失时，页面加载完后主动查询登录用户资料。结果仍交给 readProfile 按登录 ID 核验。
  // 每个登录 ID 最多查 3 次，失败或限流后退避，避免反复请求。
  let selfQuery = null;
  async function probeSelf(id) {
    const probe = selfProbe;
    if (!agreed || !id || probe.busy || probe.tries >= 3 || Date.now() < probe.until ||
        profile?.id === id || viewerConflict) return;
    probe.busy = true;
    probe.tries++;
    let wait = 60000 * 2 ** (probe.tries - 1);
    try {
      selfQuery ||= await queryInfo('Viewer');
      if (viewerId() !== id || selfProbe !== probe || !agreed) return;
      if (!selfQuery) { probes.viewer = 'noQuery'; return; }
      const features = Object.fromEntries(selfQuery.features.map((k) => [k, true]));
      const res = await rawFetch(`/i/api/graphql/${selfQuery.id}/Viewer?variables=${encodeURIComponent(JSON.stringify({ withCommunitiesMemberships: true }))}&features=${encodeURIComponent(JSON.stringify(features))}`,
        { credentials: 'include', headers: headers() }).catch(() => null);
      if (viewerId() !== id || selfProbe !== probe || !agreed) return;
      if (!res) { probes.viewer = 'httpError'; return; }
      const json = await res.json().catch(() => null);
      if (viewerId() !== id || selfProbe !== probe || !agreed) return;
      if (res.status === 429 || rateError(json)) wait = Math.max(wait, resetAt((k) => res.headers.get(k)) - Date.now());
      readProfile('Viewer', res.status, () => json);
    } finally {
      probe.until = Date.now() + wait;
      probe.busy = false;
    }
  }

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
  async function readFollowing(me, resume) {
    const owner = me.owner;
    const initial = initialCounts(owner);
    const totals = () => listCounts(owner, initial);
    const users = new Map();
    const cursors = new Set();
    const fail = (error, stale = false) => ({ ok: false, error, stale: stale && !!resume?.cursor, users: [...users.values()] });
    const signal = me.abort.signal;
    const qid = (await queryInfo('Following', signal))?.id;
    if (!qid && live(me)) return fail('找不到接口编号');
    let cursor = resume?.cursor || undefined;
    if (cursor) cursors.add(cursor);
    const offset = resume?.got || 0;
    const record = (rows) => {
      if (me.checkpoint) send('checkpoint', { reqId: me.reqId, users: rows, cursor, got: offset + users.size, waitUntil, total: totals()?.following });
    };
    let errors = 0, limits = 0, waitUntil = 0, temporary = false;
    while (live(me)) {
      if (me.background && !temporary && Date.now() < waitUntil) {
        return { ok: true, waiting: true, waitUntil, end: false, terminal: false, users: [...users.values()], counts: totals() };
      }
      while (live(me) && Date.now() < waitUntil) {
        send('progress', { reqId: me.reqId, got: offset + users.size, waitUntil, temporary });
        await sleep(1000);
      }
      if (!live(me)) break;
      const vars = { userId: owner, count: 100, includePromotedContent: false, ...(cursor && { cursor }) };
      const res = await rawFetch(`/i/api/graphql/${qid}/Following?variables=${encodeURIComponent(JSON.stringify(vars))}&features=%7B%7D`, { credentials: 'include', headers: headers(), signal }).catch(() => null);
      if (!live(me)) break;
      const json = res?.ok ? await res.json().catch(() => null) : null;
      if (!live(me)) break;
      reportHttp(me.reqId, 'Following', res?.status, res?.status === 429 || rateError(json));
      const header = (key) => res?.headers?.get(key);
      if (res?.status === 429 || rateError(json)) {
        if (limits >= 3) return fail('X 持续限流，请稍后再试');
        temporary = false;
        waitUntil = resetAt(header) || Date.now() + backoff(limits);
        limits++;
        record([]);
        continue;
      }
      if (!json?.data) {
        if (++errors >= 3 || (res && res.status >= 400 && res.status < 500)) return fail(res ? ['X 返回 {n}', { n: res.status }] : '网络请求失败', res?.status === 400);
        temporary = true;
        waitUntil = Math.max(resetAt(header, false), Date.now() + 1500 * errors);
        continue;
      }
      temporary = false;
      errors = limits = 0;
      waitUntil = exhausted(header);
      const page = parseUserPage(json, 'Following');
      if (!page.cursor || (!page.end && !page.users.length)) return fail('X 返回的名单不完整', true);
      if (cursors.has(page.cursor)) return fail('X 重复返回同一页', true);
      cursors.add(page.cursor);
      for (const u of page.users) if (u.id !== owner) users.set(u.id, u);
      send('progress', { reqId: me.reqId, got: offset + users.size });
      if (page.end) return { ok: true, end: true, users: [...users.values()], counts: totals() };
      cursor = page.cursor;
      record(page.users.filter((u) => u.id !== owner));
      await sleep(400 + Math.random() * 500);
    }
    return { ok: true, end: false, stopped: true, users: [...users.values()], counts: totals() };
  }

  function retryButton() {
    // 只认名单区域里明确标为重试的按钮，不能按位置猜，避免操作到用户行。
    const candidates = [...document.querySelectorAll('[data-testid="primaryColumn"] section :is(button,[role="button"])')].filter((b) => {
      if (b.disabled || b.hidden || b.getAttribute('aria-disabled') === 'true' || b.closest('[data-testid="UserCell"],article') || !b.checkVisibility()) return false;
      return isRetryLabel(b.innerText || b.textContent || b.getAttribute('aria-label') || '');
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  // 轮询 scrollY 会强制排版，把网页的字体 CSP 告警归到扩展。改用浏览器排版后的根元素位置。
  function watchListTop(me) {
    const root = document.documentElement;
    const observer = new IntersectionObserver(entries => {
      me.atTop = entries.at(-1).boundingClientRect.top === 0;
    });
    // 根元素很长，滚动时交叉比例可能不变。重新观察一次，确认位置前暂停折叠。
    const moved = () => {
      me.atTop = null;
      observer.unobserve(root);
      observer.observe(root);
    };
    // 后台专用页默认从顶部打开，隐藏时可能没有首次绘制通知。
    me.atTop = document.hidden ? true : null;
    observer.observe(root);
    window.addEventListener('scroll', moved, { passive: true });
    me.unwatch = () => {
      window.removeEventListener('scroll', moved);
      observer.disconnect();
    };
  }

  // 只收起本人名单中已收到的单人行。X 的虚拟列表会补绘剩下的行，自行决定何时请求下一页。
  function foldReadRows(me, list) {
    if (!me.unfold) {
      const style = document.createElement('style');
      style.textContent = '[data-wlb-folded]{height:1px!important;max-height:1px!important;min-height:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important}';
      (document.head || document.documentElement).append(style);
      const leave = () => { me.stop = true; me.abort.abort(); };
      const clear = () => {
        style.remove();
        for (const row of document.querySelectorAll('[data-wlb-folded]')) row.removeAttribute('data-wlb-folded');
        window.removeEventListener('pagehide', leave);
        me.unfold = null;
      };
      window.addEventListener('pagehide', leave);
      me.abort.signal.addEventListener('abort', clear, { once: true });
      me.unfold = clear;
    }
    const read = new Set([...list.values()].map(u => '/' + u.handle.toLowerCase()));
    let folded = false;
    for (const cell of document.querySelectorAll('[data-testid="primaryColumn"] section [data-testid="UserCell"]')) {
      const row = cell.closest('[data-testid="cellInnerDiv"]') || cell.closest('[style*="translateY("]');
      if (!row || row.hasAttribute('data-wlb-folded') || row.querySelectorAll('[data-testid="UserCell"]').length !== 1) continue;
      if (![...cell.querySelectorAll('a[href^="/"]')].some(a => read.has(a.getAttribute('href')?.toLowerCase()))) continue;
      row.setAttribute('data-wlb-folded', '');
      folded = true;
    }
    return folded;
  }

  // 读取名单页，数据由 X 自己加载，上面的监听负责读取
  // known：已知的粉丝。新的排在前面，连着碰到 40 个老粉丝，后面就不用翻了
  async function scrollList(me, op, known, resume) {
    const list = seen[op];
    const m = meta[op];
    me.path = location.pathname;
    if (!me.path.endsWith('/' + op.toLowerCase()) || (me.compact && !ownFollowers())) return { ok: false, error: '名单页已切换，请重新扫描' };
    if (m.owner && m.owner !== me.owner) return { ok: false, error: 'X 登录账号变了，请重新扫描' };
    let lastPage = Date.now();
    const initial = initialCounts(me.owner);
    const totals = () => listCounts(me.owner, initial);
    const total = () => totals()?.[op.toLowerCase()];
    const anchorPages = resume ? m.version : 0;
    if (resume) {
      if (!me.checkpoint || !resume.cursor || m.owner !== me.owner || m.cursor !== resume.from || m.end || m.error ||
          list.size !== resume.size || list.size > resume.got || (resume.total != null && total() !== resume.total)) {
        return { ok: false, stale: true };
      }
      if (list.size < resume.got) {
        if (m.cursors.has(resume.cursor)) return { ok: false, stale: true };
        m.resumed = true;
        m.skipped = resume.got - list.size;
        m.jump = m.cursor;
        m.cursor = resume.cursor;
        m.cursors.add(m.cursor);
      }
    }
    const got = () => list.size + (m.skipped || 0);
    const progress = (extra = {}) => send('progress', { reqId: me.reqId, got: got(), total: total(), ...extra });
    if (me.checkpoint) {
      me.op = op;
      me.record = (users) => send('checkpoint', {
        reqId: me.reqId, users, cursor: m.cursor || '', got: got(), total: total(),
        waitUntil: m.problem === 'temporary' ? 0 : m.until || 0,
      });
      // 进入扫描前，X 可能已经载入了首屏；重新连接原文档时补齐暂停期间加载的页。
      if (!m.error && !m.end && (!m.jump || m.until) && (list.size || m.until)) me.record([...list.values()]);
    }
    const old = known && new Set(known);
    const caught = () => { const tail = old ? [...list.keys()].slice(-40) : []; return tail.length === 40 && tail.every((id) => old.has(id)); };
    let nudge = false, manualUntil = 0, lastVersion = m.version;
    let foldAt = 0, passes = 0, partial;
    if (me.compact) watchListTop(me);
    while (live(me) && !m.error && !m.end && !caught()) {
      if (lastVersion !== m.version) {
        lastVersion = m.version;
        lastPage = Date.now();
        manualUntil = 0;
        nudge = false;
        if (me.compact) { progress(); passes = 0; foldAt = lastPage + 3500; }
      }
      if (me.compact) {
        // 释放标签和页面内存，交给后台按断点重建文档。限流优先于分段。
        if (m.problem !== 'temporary' && Date.now() < m.until) { partial = { waiting: true, waitUntil: m.until }; break; }
        if (m.version - anchorPages >= 8) { partial = { segment: true }; break; }
      }
      if (document.hidden && !me.background) {
        progress({ hidden: true });
        await sleep(500);
        lastPage = Date.now();
        continue;
      }
      if (me.compact) {
        // 隐藏页可能不触发布局通知。只轮询已经补绘的行，超时交还前台，不滚动、不激活标签。
        const now = Date.now();
        if (me.atTop === false || now - lastPage >= (document.hidden ? 15000 : 35000)) {
          if (!document.hidden) return { ok: false, error: 'X 返回的名单不完整' };
          partial = { foreground: true };
          break;
        }
        if (me.atTop && m.cursor && !m.problem && passes < 4 && now >= foldAt) {
          if (foldReadRows(me, list)) passes++;
          foldAt = now + 900;
        }
        await sleep(300);
        continue;
      }
      // 同一窗口的额度用完时，成功页也可能已带有下一次可读取的时间。
      if (Date.now() < m.until) {
        progress({ waitUntil: m.until, temporary: m.problem === 'temporary' });
        await sleep(1000);
        lastPage = Date.now();
        continue;
      }
      const button = retryButton();
      if (button && !m.problem) {
        // 网络断开等情况可能没有 HTTP 响应，只能从页面的重试提示发现。
        m.problem = 'temporary';
        m.until = Date.now() + retryDelay(m);
        continue;
      }
      if (manualUntil || (m.problem && m.attempts >= 3) || (m.attempts && Date.now() - lastPage >= 35000)) {
        // 不反复自动点击。保留已读名单，允许用户在同一页面手动恢复。
        manualUntil ||= Date.now() + 10 * 60e3;
        if (Date.now() >= manualUntil) return { ok: false, error: '名单加载多次失败，本次未扫完' };
        progress({ manual: true, manualUntil });
        await sleep(1000);
        continue;
      }
      const v = m.version;
      if (m.problem) {
        m.attempts = (m.attempts || 0) + 1;
        m.problem = null;
      }
      if (button) {
        button.click();
      } else {
        if (nudge) { window.scrollBy(0, -800); await sleep(150); }
        if (!live(me) || m.end || m.error || caught()) break;
        if (document.hidden || Date.now() < m.until || m.version !== v) continue;
        window.scrollTo(0, document.documentElement.scrollHeight);
      }
      const until = Date.now() + 3000;
      while (live(me) && !document.hidden && !m.error && m.version === v && !(Date.now() < m.until) && Date.now() < until) await sleep(150);
      if (!live(me) || m.error) break;
      nudge = m.version === v;
      if (!nudge) lastPage = Date.now();
      if (document.hidden || Date.now() < m.until) continue;
      progress();
      if (!m.attempts && Date.now() - lastPage >= 35000) return { ok: false, error: 'X 返回的名单不完整' };
      if (m.end || caught()) break;
      await sleep(400 + Math.random() * 600);
    }
    if (m.error) return { ok: false, error: m.error, stale: !!m.resumed && (!Array.isArray(m.error) || m.error[1].n === 400) };
    const counts = totals();
    const terminal = !me.stop && !!m.end;
    const end = terminal && (op !== 'Followers' || (!!counts && (counts.followers === 0 || list.size > 0)));
    return { ok: true, end, terminal, caught: caught(), stopped: me.stop, users: [...list.values()], counts, resumed: !!m.resumed,
      ...(terminal && m.until > Date.now() && { waitUntil: m.until }), ...partial };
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
    if (job?.stop) await waitFor(() => !job || null, 1200);
    if (job) return { ok: false, error: '已经有一个扫描在跑', users: [] };
    const owner = viewerId();
    const changed = { ok: false, error: 'X 登录账号变了，请重新扫描', users: [] };
    if ((d.viewerId && owner !== d.viewerId) || !sameViewer(owner, d.handle)) return changed;
    const me = (job = { reqId: d.reqId, stop: false, owner, revision: identityRevision, checkpoint: !!d.checkpoint, abort: new AbortController() });
    try {
      if (d.type === 'feed') return await scrollFeed(me, Math.min(30, d.screens || 15), d.hours || 168);
      if (d.type === 'following') me.background = me.checkpoint && d.background === true;
      if (d.type === 'scroll' && d.compact === true) {
        if (d.op !== 'Followers' || !me.checkpoint) return { ok: false, error: '名单页已切换，请重新扫描' };
        me.compact = true;
        me.handle = d.handle;
        me.background = d.background === true;
      }
      const r = d.type === 'following' ? await readFollowing(me, d.resume) : await scrollList(me, d.op === 'Following' ? 'Following' : 'Followers', d.known, d.resume);
      if (!sameViewer(owner, d.handle) || me.revision !== identityRevision) return changed;
      if (me.path && (me.path !== location.pathname || (me.compact && !ownFollowers()))) return { ok: false, error: '名单页已切换，请重新扫描' };
      return r;
    } finally {
      me.unwatch?.();
      me.unfold?.();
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

  // 批量操作把核验与写入拆成两个指令，等待核验时用户仍可取消。仅保留一次短时有效的核验结果。
  async function checkRelation(d) {
    checked = null;
    const halt = { ok: false, halt: true };
    if (!sameViewer(d.viewerId, d.handle) || !/^\d{1,25}$/.test(d.id) || !d.expected) return halt;
    const revision = identityRevision;
    const res = await rawFetch(`/i/api/1.1/friendships/show.json?source_id=${d.viewerId}&target_id=${d.id}`, {
      credentials: 'include', headers: headers(), cache: 'no-store',
    }).catch(() => null);
    reportHttp(d.reqId, 'checkRelation', res?.status, res?.status === 429);
    const json = await res?.json().catch(() => null);
    if (!sameViewer(d.viewerId, d.handle) || revision !== identityRevision) return halt;
    if (d.idle && (res?.status === 429 || rateError(json))) {
      const until = resetAt(k => res?.headers?.get(k));
      return { ok: false, waitUntil: until > Date.now() ? until : Date.now() + 60000 };
    }
    const { source, target } = json?.relationship || {};
    if ((source?.id_str && source.id_str !== d.viewerId) || (target?.id_str && target.id_str !== d.id)) return halt;
    if (!res?.ok || json?.errors?.length || source?.id_str !== d.viewerId || target?.id_str !== d.id ||
        typeof source.following !== 'boolean' || typeof source.followed_by !== 'boolean') {
      const unavailable = [50, 63, 108].includes(json?.errors?.[0]?.code);
      return d.idle && (!res || res.ok || res.status === 404 || res.status >= 500 || unavailable)
        ? { ok: false, skipped: true } : halt;
    }
    if (source.following !== d.expected.iFollow || source.followed_by !== d.expected.followsMe ||
        source.blocking || source.blocked_by || source.follow_request_sent) return { ok: false, skipped: true };
    checked = { id: d.id, owner: d.viewerId, at: Date.now(), iFollow: source.following, followsMe: source.followed_by };
    return { ok: true };
  }

  async function relation(d) {
    if (!sameViewer(d.viewerId, d.handle)) {
      checked = null;
      return { ok: false, halt: true, error: 'X 登录账号变了，请重新扫描' };
    }
    if (d.expected) {
      const verified = checked;
      checked = null;
      if (!verified || verified.id !== d.id || verified.owner !== d.viewerId || Date.now() - verified.at > 15000 ||
          verified.iFollow !== d.expected.iFollow || verified.followsMe !== d.expected.followsMe ||
          d.action !== (verified.iFollow ? 'unfollow' : 'follow')) return { ok: false, halt: true };
    }
    const res = await rawFetch(`/i/api/1.1/friendships/${d.action === 'follow' ? 'create' : 'destroy'}.json`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...headers(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user_id: d.id }),
    }).catch(() => null);
    reportHttp(d.reqId, d.action, res?.status, res?.status === 429);
    if (!res) return { ok: false, error: '网络请求失败' };
    const json = await res.json().catch(() => null);
    if (res.ok && json?.id_str === d.id) return { ok: true };
    // 108 / 50 / 63：对方账号不存在或被冻结，跳过即可；其余错误一律停下，不硬闯
    const e = json?.errors?.[0];
    return { ok: false, halt: ![50, 63, 108].includes(e?.code), error: e?.message || ['X 返回 {n}', { n: res.status }] };
  }

  const handlers = {
    hello: () => {
      const id = viewerId();
      const diagnostic = { loaded: document.readyState === 'complete' };
      // 首次绘制前读 innerWidth 会强制排版，让网页的字体 CSP 错误归到扩展。这里只需判断断点。
      if (window.matchMedia) diagnostic.layout = window.matchMedia('(width < 768px)').matches ? 'narrow' : 'wide';
      const handle = viewerHandle(id, diagnostic);
      awaitingProfile = !!id && !handle;
      if (awaitingProfile && diagnostic.loaded && !diagnostic.conflict) probeSelf(id).catch(() => {});
      return { ok: true, createdAt: registration?.id === id ? registration.createdAt : null, viewerId: id,
        handle, diagnostic, counts: countsFor(id) };
    },
    scanPosition: async (d) => {
      if (job?.stop) await waitFor(() => !job || null, 1200);
      const op = d.op === 'Following' ? 'Following' : 'Followers';
      const m = meta[op];
      const owner = viewerId(), revision = identityRevision;
      if ((d.viewerId && d.viewerId !== owner) || !sameViewer(owner, d.handle)) return { ok: false, viewerId: null };
      if (d.head) {
        await waitFor(() => m.version || m.error || m.problem || viewerConflict || null, 10000);
        if (!sameViewer(owner, d.handle) || revision !== identityRevision || (m.owner && m.owner !== owner)) return { ok: false, viewerId: null };
        const pending = !m.version && !m.error && !m.problem;
        if (m.httpStatus != null) reportHttp(d.reqId, op, m.httpStatus, m.problem === 'rate');
        return { ok: !pending && !job && !m.error && !m.problem && !!m.cursor && m.owner === viewerId(), pending, viewerId: viewerId(),
          seed: m.seed || '', counts: listCounts(owner, initialCounts(owner)), ids: [...seen[op].keys()], users: [...seen[op].values()], cursor: m.cursor, terminal: !!m.end,
          total: listCounts(owner, initialCounts(owner))?.[op.toLowerCase()] ?? null, remaining: m.remaining ?? null,
          waitUntil: m.until || 0, error: m.error };
      }
      return { ok: !job && !m.error && (!m.owner || m.owner === viewerId()) && seen[op].size + (m.skipped || 0) >= d.got &&
        (!d.cursor || m.cursors?.has(d.cursor)), viewerId: viewerId() };
    },
    following: runScan,
    scroll: runScan,
    feed: runScan,
    checkRelation, relation,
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
      if (agreed && d.seed && /^#wlb-[0-9a-f-]{36}$/.test(location.hash) && location.pathname.endsWith('/followers') &&
          d.seed.url === location.href && typeof d.seed.cursor === 'string' && d.seed.cursor.length <= 2048) seed = d.seed;
      if (!agreed) { seed = null; invalidateIdentity(); probes = {}; viewerConflict = awaitingProfile = false; identityOwner = selfProbe = null; }
      capture = agreed && !!d.capture;
      ctxOn = agreed && !!d.ctx;
      relOn = agreed && !!d.follow;
      mediaOn = agreed && !!d.media;
      if (!ctxOn) { ctxPosts.clear(); ctxAsked.clear(); ctxWant.clear(); ctxFailed.clear(); }
      for (const f of early.splice(0)) gate(f);
      if (!agreed) {
        if (job) { job.stop = true; job.abort.abort(); }
        initial = profile = overview = registration = null;
        for (const op of Object.keys(seen)) { seen[op].clear(); meta[op] = { version: 0 }; }
      }
    } else if (d.type === 'stop') { if (job?.reqId === d.reqId) { job.stop = true; job.abort.abort(); } }
    else if (agreed && Object.hasOwn(handlers, d.type)) {
      const r = await Promise.resolve(handlers[d.type](d)).catch((err) => ({ ok: false, halt: true, error: String(err) }));
      send('done', { reqId: d.reqId, result: r });
    }
  });
  send('ready');
})();
