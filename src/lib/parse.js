// 解析 X 网页接口的返回。普通脚本，挂在 globalThis 上：页面脚本和单元测试共用。
(() => {
  // 匹配 X 网页原有按钮的标签，和扩展自身的界面语言无关。
  const isRetryLabel = (label) => /^(重试|重試|重新尝试|再試一次|retry|try again)$/i.test(label.trim());
  const AVATAR = /^https:\/\/pbs\.twimg\.com\//;
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  function normUser(r) {
    if (r?.__typename === 'UserWithVisibilityResults') r = r.user;
    if (!r?.rest_id) return null;
    const L = r.legacy || {};
    const C = r.core || {};
    const P = r.relationship_perspectives || L;
    const N = r.relationship_counts || {};
    const avatar = r.avatar?.image_url || L.profile_image_url_https || '';
    const handle = C.screen_name || L.screen_name || '';
    if (!handle) return null;
    return {
      id: String(r.rest_id),
      handle,
      createdAt: Date.parse(C.created_at || L.created_at) || null,
      name: C.name || L.name || handle,
      avatar: AVATAR.test(avatar) ? avatar : '',
      blue: !!r.is_blue_verified,
      followers: num(N.followers ?? L.followers_count),
      following: num(N.following ?? L.friends_count),
      posts: num(L.statuses_count),
      bio: String(r.profile_bio?.description || L.description || '').slice(0, 160),
      followsMe: !!(P.followed_by ?? L.followed_by),
      iFollow: !!P.following,
      requested: !!(r.follow_request_sent ?? L.follow_request_sent),
      locked: !!(r.privacy?.protected ?? L.protected),
      notice: r.profile_metadata?.profile_interstitial_type || L.profile_interstitial_type || '',
    };
  }

  function walk(o, visit) {
    if (!o || typeof o !== 'object') return;
    if (visit(o) === false) return;
    for (const k in o) walk(o[k], visit);
  }

  // 关注 / 粉丝列表的一页
  function parseUserPage(json, op) {
    const users = new Map();
    let cursor = null;
    let invalid = !json?.data || !!json.errors?.length;
    walk(json, (o) => {
      if (o.cursorType === 'Bottom') {
        if (typeof o.value !== 'string' || !o.value.trim() || (cursor && cursor !== o.value)) invalid = true;
        else cursor = o.value;
      }
      if (o.user_results?.result) {
        const result = o.user_results.result;
        const u = normUser(result);
        const raw = result.__typename === 'UserWithVisibilityResults' ? result.user : result;
        // 关注名单缺少关系字段时不能把未知关系当成取关。
        if (op === 'Following' && u && typeof (raw.relationship_perspectives?.followed_by ?? raw.legacy?.followed_by) !== 'boolean') invalid = true;
        if (u) users.set(u.id, u);
        return false;
      }
    });
    // 只有明确的结束游标才算到底。异常空页或没有游标时，不能据此判定取关。
    if (invalid) cursor = null;
    const end = !!cursor?.startsWith('0|');
    return { users: [...users.values()], cursor, end };
  }

  // 任意接口返回里出现的人（帖子作者、引用、转帖），带着双方的关注关系
  function parseUsers(json) {
    const users = new Map();
    walk(json, (o) => {
      if (o.user_results?.result) {
        const u = normUser(o.user_results.result);
        if (u) users.set(u.id, u);
      }
    });
    return [...users.values()];
  }

  // 用登录账号的完整字符串 ID 查找本人，不能把其他用户的资料或计数当成自己的。
  function parseInitialViewer(state, id, info = {}) {
    info.initState = state == null ? 'absent' : 'unreadable';
    if (state == null) return null;
    if (typeof id !== 'string' || !/^\d{1,25}$/.test(id)) return null;
    try {
      if (typeof state === 'string') {
        const data = state.match(/^\s*window\.__INITIAL_STATE__\s*=\s*(\{.*?\})\s*;?\s*(?:window\.|$)/s)?.[1];
        if (!data) return null;
        state = JSON.parse(data);
      }
      const user = state?.entities?.users?.entities?.[id];
      const session = state?.session;
      const matches = v => v == null || v === id || (Number.isSafeInteger(v) && String(v) === id);
      // 大整数经过 JSON 解析会舍入。只有同一会话还提供完全匹配的字符串 ID，才能忽略它的舍入副本。
      const rounded = typeof session?.user_id === 'number' && !Number.isSafeInteger(session.user_id) &&
        session.user_id === Number(id);
      if ((!rounded && !matches(session?.user_id)) || !matches(session?.user_id_str) ||
          !matches(user?.id_str) || !matches(user?.rest_id)) {
        info.initState = 'mismatch';
        return null;
      }
      if (rounded && session.user_id_str !== id) { info.initState = 'unsafeId'; return null; }
      if (!user) { info.initState = 'noUser'; return null; }
      const handle = user.screen_name || user.core?.screen_name || user.legacy?.screen_name;
      info.initState = handle == null ? 'noName' : typeof handle === 'string' && /^[a-zA-Z0-9_]{1,15}$/.test(handle) ? 'found' : 'invalidName';
      const pick = (v) => Number.isSafeInteger(v) && v >= 0 ? v : null;
      const followers = pick(user.followers_count);
      const counts = followers == null ? null : { followers, following: pick(user.friends_count) };
      return { handle, counts };
    } catch { return null; }
  }

  function normPost(t) {
    if (t?.__typename === 'TweetWithVisibilityResults') t = t.tweet;
    const original = t?.legacy?.retweeted_status_result?.result;
    if (original) return normPost(original);
    const L = t?.legacy;
    const author = normUser(t?.core?.user_results?.result);
    const postedAt = Date.parse(L?.created_at);
    if (!t?.rest_id || !L || !author || !postedAt) return null;
    const note = t.note_tweet?.note_tweet_results?.result;
    const text = String(note?.text || L.full_text || '');
    const urls = note?.entity_set?.urls || L.entities?.urls;
    const links = (Array.isArray(urls) ? urls : []).map((item) => item?.expanded_url)
      .filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url) && url.length <= 2048).slice(0, 8);
    return {
      id: String(t.rest_id),
      text: text.slice(0, 600), truncated: text.length > 600 || (!note?.text && !!L.truncated),
      quoted: !!(L.is_quote_status || L.quoted_status_id_str || t.quoted_status_result),
      hasMedia: !!(L.extended_entities?.media?.length || L.entities?.media?.length || note?.media?.inline_media?.length),
      links,
      postedAt,
      replyTo: L.in_reply_to_user_id_str || '',
      replyToPost: L.in_reply_to_status_id_str || '',
      views: num(t.views?.count),
      likes: num(L.favorite_count) || 0,
      reposts: (num(L.retweet_count) || 0) + (num(L.quote_count) || 0),
      replies: num(L.reply_count) || 0,
      bookmarks: num(L.bookmark_count) || 0,
      uid: author.id,
      handle: author.handle,
      name: author.name,
      avatar: author.avatar,
      blue: author.blue,
      followers: author.followers,
    };
  }

  // 查看数只按帖子自己的 ID 取值，不依赖完整作者资料或时间线外层结构。
  function parsePostViews(json) {
    const seen = new Map();
    walk(json, o => {
      if (o.promotedMetadata || o.promoted_metadata) return false;
      if (!o.views || !(o.__typename === 'Tweet' || o.legacy?.created_at || o.core?.user_results)) return;
      const id = o.rest_id ?? o.legacy?.id_str;
      const count = o.views.count;
      if (typeof id !== 'string' || !/^\d{1,25}$/.test(id) || !/^\d+$/.test(count) ||
          !Number.isSafeInteger(Number(count)) || o.views.state === 'Disabled') return;
      seen.set(id, { id, views: Number(count) });
    });
    return [...seen.values()];
  }

  function parsePosts(json) {
    const posts = new Map();
    walk(json, (o) => {
      if (o.promotedMetadata || o.promoted_metadata) return false; // 广告不记
      if (o.tweet_results?.result) {
        const p = normPost(o.tweet_results.result);
        if (p) posts.set(p.id, p);
        return false;
      }
    });
    return [...posts.values()];
  }

  // X 分析页的每日数据，按 UTC 分天。最近两天在 hourly_backfill 里更新更快，但不分蓝 V
  function parseOverview(json, vars) {
    const r = json?.data?.viewer_v2?.user_results?.result;
    if (!Array.isArray(r?.current_time_series) || !(vars?.current_from < vars?.current_to)) return null;
    const DAY = 864e5;
    const key = (t) => new Date(Math.floor(t / DAY) * DAY).toISOString().slice(0, 10);
    const days = {};
    for (let t = vars.current_from; t < vars.current_to; t += DAY) days[key(t)] = { posts: 0, replies: 0, views: 0, blue: null, in: 0, out: 0 };
    const FIELD = { TweetCreate: 'posts', QuoteCreate: 'posts', ReplyCreate: 'replies', Displayed: 'views', Follow: 'in', Unfollow: 'out' };
    const sum = (list) => {
      const by = {};
      for (const p of list || []) {
        const f = FIELD[p.engagement_type];
        const k = f && key(p.timestamp);
        if (!days[k]) continue;
        const d = (by[k] ||= {});
        d[f] = (d[f] || 0) + (num(p.count) || 0);
        if (f === 'views') d.blue = (d.blue || 0) + (String(p.is_engaging_user_verified) === 'true' ? num(p.count) || 0 : 0);
      }
      return by;
    };
    for (const [k, d] of Object.entries(sum(r.current_time_series))) Object.assign(days[k], d);
    for (const [k, { blue, ...d }] of Object.entries(sum(r.hourly_backfill))) Object.assign(days[k], d);
    // 关注和取关以 X 图表用的这份为准
    for (const m of r.legacy_current_metrics || []) {
      const d = days[key(Date.parse(m.timestamp?.iso8601_time) || 0)];
      for (const v of (d && m.metric_values) || []) if (v.metric_type === 'Follows') d.in = num(v.metric_value) || 0; else if (v.metric_type === 'Unfollows') d.out = num(v.metric_value) || 0;
    }
    return days;
  }

  // 6.1K、12 万、1,234 这类写法
  function parseCount(text) {
    const m = String(text).trim().match(/^(\d[\d.,]*)\s*(K|M|B|万|萬|亿|億)?$/i);
    if (!m) return null;
    const unit = { K: 1e3, M: 1e6, B: 1e9, 万: 1e4, 萬: 1e4, 亿: 1e8, 億: 1e8 }[m[2]?.toUpperCase()];
    const n = Number(unit ? m[1].replace(/,(?=\d{3}\b)/g, '').replace(',', '.') : m[1].replace(/[.,]/g, ''));
    return Number.isFinite(n) ? Math.round(n * (unit || 1)) : null;
  }

  // 创作者页上一格文字，是不是「90 天内 50 万次曝光」那条。粉丝数那条不算
  const isEarned = (text) => /曝光|impression|\b90\b/i.test(text);

  // 按编号批量取帖（TweetResultsByRestIds）的返回。删了、锁了、看不到的那条给 null
  function parseByIds(json) {
    return (Array.isArray(json?.data?.tweetResult) ? json.data.tweetResult : []).map((x) => normPost(x?.result));
  }

  // X 网页脚本里某个接口的编号和它要的开关名
  function findQuery(js, op) {
    const m = String(js).match(new RegExp(`queryId:"([^"]+)",operationName:"${op}"[^}]*?featureSwitches:\\[([^\\]]*)\\]`)) || String(js).match(new RegExp(`queryId:"([^"]+)",operationName:"${op}"`));
    return m ? { id: m[1], features: (m[2] || '').replace(/"/g, '').split(',').filter(Boolean) } : null;
  }

  // 回复正文开头 X 自动带上的一串 @，显示上下文时去掉
  const stripMentions = (text) => String(text).replace(/^(@\w+\s+)+/, '').trim();

  // 帖子里的 X 原生媒体（原图、最高画质 MP4、GIF）以及常见外部视频网站链接（仅识别并生成 yt-dlp 命令，不请求外站）
  const VIDEO_HOSTS = [
    ['YouTube', /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?[^#\s]*v=|shorts\/|live\/)|youtu\.be\/)[\w-]+/i],
    ['Bilibili', /^https?:\/\/(?:(?:www|m)\.)?(?:bilibili\.com\/video\/(?:BV[\w]+|av\d+)|b23\.tv\/[\w]+)/i],
    ['Vimeo', /^https?:\/\/(?:www\.)?vimeo\.com\/\d+/i],
    ['TikTok', /^https?:\/\/(?:(?:www|m|vm|vt)\.)?tiktok\.com\/(?:@[\w.-]+\/video\/\d+|[\w-]+\/?)/i],
    ['Douyin', /^https?:\/\/(?:(?:www|v)\.)?douyin\.com\/(?:video\/\d+|[\w-]+\/?)/i],
    ['Twitch', /^https?:\/\/(?:(?:www|m|clips)\.)?twitch\.tv\/(?:videos\/\d+|[\w-]+)/i],
    ['Niconico', /^https?:\/\/(?:(?:www|sp)\.)?nicovideo\.jp\/watch\/[a-z]{2}\d+/i],
  ];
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
      return { url: u.toString(), ext: ext === 'jpeg' ? 'jpg' : ext };
    } catch { return null; }
  }
  function bestVideo(m) {
    const list = (m?.video_info?.variants || [])
      .filter((v) => v?.content_type === 'video/mp4' && /^https:\/\/video\.twimg\.com\//.test(v.url || ''))
      .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    return list[0]?.url || null;
  }
  function matchVideoLink(raw) {
    const url = String(raw || '').trim();
    if (!url || url.length > 500) return null;
    for (const [site, re] of VIDEO_HOSTS) if (re.test(url)) return { site, url };
    return null;
  }
  function normMedia(t) {
    if (t?.__typename === 'TweetWithVisibilityResults') t = t.tweet;
    const original = t?.legacy?.retweeted_status_result?.result;
    if (original) return normMedia(original);
    const L = t?.legacy;
    const id = t?.rest_id ? String(t.rest_id) : '';
    if (!id || !L) return null;
    const author = normUser(t?.core?.user_results?.result);
    const handle = author?.handle || 'x';
    const rawMedia = L.extended_entities?.media || L.entities?.media || [];
    const items = [];
    const seenUrl = new Set();
    for (const m of rawMedia) {
      if (m?.type === 'photo') {
        const p = origPhoto(m.media_url_https);
        if (p && !seenUrl.has(p.url)) { seenUrl.add(p.url); items.push({ kind: 'photo', url: p.url, ext: p.ext }); }
      } else if (m?.type === 'video' || m?.type === 'animated_gif') {
        const u = bestVideo(m);
        if (u && !seenUrl.has(u)) {
          seenUrl.add(u);
          const gif = m.type === 'animated_gif';
          items.push({ kind: gif ? 'gif' : 'video', url: u, ext: gif ? 'gif' : 'mp4' });
        }
      }
    }
    const links = [];
    const seenLink = new Set();
    const tryLink = (u) => {
      const hit = matchVideoLink(u);
      if (hit && !seenLink.has(hit.url)) { seenLink.add(hit.url); links.push(hit); }
    };
    for (const u of L.entities?.urls || []) tryLink(u?.expanded_url || u?.unwound_url);
    for (const b of t?.card?.legacy?.binding_values || []) {
      const sv = b?.value?.string_value;
      if (sv && /^https?:\/\//.test(sv)) tryLink(sv);
    }
    if (!items.length && !links.length) return null;
    return { id, handle, items, links };
  }
  function parseMedia(json) {
    const out = new Map();
    walk(json, (o) => {
      if (o.promotedMetadata || o.promoted_metadata) return false;
      if (o.tweet_results?.result) {
        const m = normMedia(o.tweet_results.result);
        if (m) out.set(m.id, m);
      }
    });
    return [...out.values()];
  }
  function ytdlpCmd(url) {
    const s = String(url || '').trim();
    if (!/^https?:\/\/\S+$/.test(s) || /[\r\n]/.test(s)) return '';
    return `yt-dlp '${s.replace(/'/g, "'\\''")}'`;
  }
  function mediaFilename(handle, id, index, total, ext) {
    const h = String(handle || 'x').replace(/[^\w-]/g, '').slice(0, 30) || 'x';
    const tid = String(id || '0').replace(/\D/g, '').slice(0, 25) || '0';
    const e = /^(jpg|jpeg|png|webp|gif|mp4)$/.test(ext) ? ext : 'mp4';
    const suffix = total > 1 ? `_${index + 1}` : '';
    return `${h}_${tid}${suffix}.${e}`;
  }

  globalThis.__wanglaibuParse = { isRetryLabel, normUser, parseUserPage, parseInitialViewer, parsePosts, parsePostViews, parseOverview, parseCount, isEarned, parseByIds, findQuery, stripMentions, parseUsers, parseMedia, ytdlpCmd, mediaFilename };
})();
