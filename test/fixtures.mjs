// 字段结构取自 2026-12-04 X 网页版的真实返回，账号都是编的。
export const user = (id, o = {}) => ({
  __typename: 'User', rest_id: String(id), is_blue_verified: !!o.blue, follow_request_sent: false,
  avatar: { image_url: '' }, core: { created_at: 'Mon Jan 01 00:00:00 +0000 2024', name: o.name || `用户${id}`, screen_name: o.handle || `user${id}` },
  profile_bio: { description: o.bio || '' }, profile_metadata: { profile_interstitial_type: o.notice || '' },
  relationship_counts: { followers: o.followers ?? id * 10, following: o.following ?? 100 },
  relationship_perspectives: { followed_by: !!o.followsMe, following: !!o.iFollow, blocking: false, muting: false },
  ...(o.posts != null && { legacy: { statuses_count: o.posts } }),
});
const entry = (u) => ({ entryId: 'user-' + u.rest_id, content: { itemContent: { itemType: 'TimelineUser', user_results: { result: u } } } });
export const userPage = (users, cursor) => ({
  data: { user: { result: { timeline: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [...users.map(entry),
    { content: { cursorType: 'Bottom', value: cursor } }, { content: { cursorType: 'Top', value: '-1|1' } }] }] } } } } },
});
export const post = (id, author, o = {}) => ({
  __typename: 'Tweet', rest_id: String(id), core: { user_results: { result: author } }, views: { count: String(o.views ?? 1000), state: 'EnabledWithCount' },
  legacy: { created_at: new Date(o.at ?? Date.now() - 36e5).toString(), full_text: o.text || '正文', favorite_count: 10, retweet_count: 1, quote_count: 1, reply_count: 2, bookmark_count: o.bookmarks ?? 5, lang: 'zh', ...o.legacy },
});
export const feed = (posts, ads = []) => ({
  data: { home: { instructions: [{ entries: [...posts.map((p) => ({ content: { itemContent: { tweet_results: { result: p } } } })),
    ...ads.map((p) => ({ content: { itemContent: { promotedMetadata: { x: 1 }, tweet_results: { result: p } } } }))] }] } },
});
