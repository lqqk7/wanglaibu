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

  globalThis.__wanglaibuParse = { normUser, parseUserPage, parsePosts };
})();
