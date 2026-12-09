// 解析 X 网页接口的返回。普通脚本，挂在 globalThis 上：页面脚本和单元测试共用。
(() => {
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
      name: C.name || L.name || handle,
      avatar: AVATAR.test(avatar) ? avatar : '',
      blue: !!r.is_blue_verified,
      followers: num(N.followers ?? L.followers_count),
      following: num(N.following ?? L.friends_count),
      posts: num(L.statuses_count),
      bio: String(r.profile_bio?.description || L.description || '').slice(0, 160),
      followsMe: !!P.followed_by,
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
  function parseUserPage(json) {
    const users = new Map();
    let cursor = null;
    walk(json, (o) => {
      if (o.cursorType === 'Bottom' && o.value) cursor = o.value;
      if (o.user_results?.result) {
        const u = normUser(o.user_results.result);
        if (u) users.set(u.id, u);
        return false;
      }
    });
    // 列表到底时 X 仍会给游标，但以 "0|" 开头，或者这一页没有人
    const end = !!json?.data && (users.size === 0 || !cursor || cursor.startsWith('0|'));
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

  // X 写在网页里的初始数据，带着登录账号自己的关注数和粉丝数。字符串里的引号都有转义，不会误中简介
  function parseInitialCounts(text, id) {
    const at = text.indexOf(`"${id}":{`);
    const pick = (k) => num(at < 0 ? null : text.slice(at).match(new RegExp(`"${k}":(\\d+)`))?.[1]);
    const followers = pick('followers_count');
    return followers == null ? null : { followers, following: pick('friends_count') };
  }

  function normPost(t) {
    if (t?.__typename === 'TweetWithVisibilityResults') t = t.tweet;
    const original = t?.legacy?.retweeted_status_result?.result;
    if (original) return normPost(original);
    const L = t?.legacy;
    const author = normUser(t?.core?.user_results?.result);
    const postedAt = Date.parse(L?.created_at);
    if (!t?.rest_id || !L || !author || !postedAt) return null;
    return {
      id: String(t.rest_id),
      text: String(t.note_tweet?.note_tweet_results?.result?.text || L.full_text || '').slice(0, 600),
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

  globalThis.__wanglaibuParse = { normUser, parseUserPage, parseInitialCounts, parsePosts, parseOverview, parseCount, isEarned, parseByIds, findQuery, stripMentions, parseUsers };
})();
