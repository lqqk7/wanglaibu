import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/lib/parse.js';
import * as R from '../src/lib/relations.js';
import * as S from '../src/lib/stats.js';
import * as B from '../src/lib/backup.js';
import { addSnap, hotPosts, trend } from '../src/lib/heat.js';
import { user, userPage, post, feed } from './fixtures.mjs';

const { normUser, parseUserPage, parseInitialViewer, parsePosts, parsePostViews, parseOverview, parseCount, isEarned, parseByIds, findQuery, stripMentions } = globalThis.__wanglaibuParse;
const U = (id, o) => normUser(user(id, o));
const full = (now) => ({ complete: true, now });
const types = (s) => s.events.map((e) => e.type + e.id);
const ids = (l) => l.map((u) => u.id);

test('解析名单页：关系、游标、到底标志', () => {
  const p = parseUserPage(userPage([user(1, { followsMe: true, iFollow: true }), user(2)], 'abc|1'));
  assert.deepEqual(p.users.map((u) => [u.id, u.followsMe, u.iFollow]), [['1', true, true], ['2', false, false]]);
  assert.equal(p.end, false);
  assert.equal(parseUserPage(userPage([user(1)], '0|9')).end, true);
  const unknown = user(3, { iFollow: true });
  delete unknown.relationship_perspectives.followed_by;
  assert.equal(parseUserPage(userPage([unknown], '0|1'), 'Following').cursor, null, '关系不明不能当作未回关');
  unknown.legacy = { followed_by: true };
  assert.equal(parseUserPage(userPage([unknown], '0|1'), 'Following').users[0].followsMe, true);
  assert.equal(parseUserPage({ errors: [{ message: 'x' }] }).end, false, '报错不能当成到底');
});

test('网页初始数据：只取登录账号自己的关注数和粉丝数', () => {
  const page = 'window.__INITIAL_STATE__=' + JSON.stringify({ entities: { users: { entities: { 9: { id_str: '9', description: '"followers_count":1', followers_count: 1847, friends_count: 1746 } } } } }) + ';window.x={}';
  assert.deepEqual(parseInitialViewer(page, '9').counts, { followers: 1847, following: 1746 });
  assert.equal(parseInitialViewer(page, '8'), null);
  assert.equal(parseInitialViewer('', null), null);
});

test('识别本人用户名不依赖粉丝数，按完整字符串 ID 匹配；拒绝冲突的账号和无效脚本', () => {
  const id = '1000000000000000001', other = '1000000000000000000';
  const page = (user, session = id) => ' \nwindow.__INITIAL_STATE__ = ' + JSON.stringify({
    session: { user_id: session },
    entities: { users: { entities: { [other]: { screen_name: 'someone_else' }, [id]: user } } },
  }) + ';window.x={}';
  for (const user of [{ screen_name: 'Me' }, { core: { screen_name: 'Me' } }, { legacy: { screen_name: 'Me' } }]) {
    assert.deepEqual(parseInitialViewer(page(user), id), { handle: 'Me', counts: null });
  }
  assert.equal(parseInitialViewer(page({ id_str: other }), id), null);
  assert.equal(parseInitialViewer(page({ rest_id: other }), id), null);
  assert.equal(parseInitialViewer(page({}, other), id), null);
  assert.equal(parseInitialViewer(page({}), Number(id)), null);
  assert.equal(Number(id), Number(other));
  const info = {};
  const state = { session: { user_id: Number(id) }, entities: { users: { entities: { [id]: { screen_name: 'Me' } } } } };
  assert.equal(parseInitialViewer(state, id, info), null);
  assert.equal(info.initState, 'unsafeId');
  state.session.user_id_str = other;
  assert.equal(parseInitialViewer(state, id, info), null);
  assert.equal(info.initState, 'mismatch');
  state.session.user_id_str = id;
  assert.equal(parseInitialViewer(state, id, info).handle, 'Me');
  assert.equal(info.initState, 'found');
  assert.equal(parseInitialViewer('window.__INITIAL_STATE__={broken}', id), null);
});

test('解析帖子：跳过广告，转帖取原帖，带上回复对象', () => {
  const orig = post(9, user(7), { text: '原帖', views: 8000, legacy: { in_reply_to_user_id_str: '42', in_reply_to_status_id_str: '41' } });
  const rt = post(10, user(8), { legacy: { retweeted_status_result: { result: orig } } });
  const hidden = post(12, user(6));
  delete hidden.views;
  assert.deepEqual(parsePostViews(feed([rt, hidden])), [{ id: '10', views: 1000 }, { id: '9', views: 8000 }]);
  assert.deepEqual(parsePosts(feed([rt], [post(11, user(6))])).map((p) => [p.id, p.uid, p.views, p.replyTo, p.replyToPost]), [['9', '7', 8000, '42', '41']]);
});

test('查看数按帖子编号独立提取，支持引用、精简结果、零次，不混入广告或视频播放量', () => {
  const card = (rest_id, count) => ({ __typename: 'Tweet', rest_id, views: { count } });
  const item = { ...card('20', '34'), quoted_status_result: { result: card('21', '0') } };
  const profile = { data: { user: { result: { timeline_v2: { instructions: [
    { itemContent: { tweetResult: { result: { __typename: 'TweetWithVisibilityResults', tweet: item } } } },
    { promotedMetadata: {}, tweet: card('22', '5000') },
    { __typename: 'Video', rest_id: '23', views: { count: '12' } },
    card('24', 'NaN'), card('25', '-2'), card('26', null), card('27', '9007199254740992'),
  ] } } } } };
  assert.deepEqual(parsePostViews(profile), [{ id: '20', views: 34 }, { id: '21', views: 0 }]);
  assert.deepEqual(parsePosts(profile), []);
});

test('查看数保留长编号，按同一帖子去重，忽略已禁用的计数', () => {
  const id = '2132483190761894177';
  const tweet = { __typename: 'Tweet', legacy: { id_str: id }, views: { count: '18' } };
  assert.deepEqual(parsePostViews([
    tweet,
    { ...tweet, rest_id: id, views: { count: 22 } },
    { ...tweet, rest_id: '2132483190761894178', views: { state: 'Disabled', count: '200' } },
  ]), [{ id, views: 22 }]);
});

test('首次扫描只记现状，不算谁来了', () => {
  let s = R.applyFollowing(R.emptyState(), [U(1, { followsMe: true, iFollow: true }), U(2, { iFollow: true })], full(1));
  s = R.applyFollowers(s, [U(1, { followsMe: true, iFollow: true }), U(3, { followsMe: true })], full(2));
  assert.deepEqual(s.events, []);
  const l = R.lists(s);
  assert.deepEqual([ids(l.lost), ids(l.noback), ids(l.fan), ids(l.mutual)], [[], ['2'], ['3'], ['1']]);
});

test('之后新出现的粉丝算来了，只记一次', () => {
  let s = R.applyFollowers(R.emptyState(), [U(1, { followsMe: true })], full(1));
  s = R.applyFollowers(s, [U(1, { followsMe: true }), U(2, { followsMe: true })], full(2));
  s = R.applyFollowers(s, [U(1, { followsMe: true }), U(2, { followsMe: true })], full(3));
  assert.deepEqual(types(s), ['in2']);
});

test('我关注的人取关我：直接确认；回来算来了，并算出隔了几天', () => {
  let s = R.applyFollowing(R.emptyState(), [U(1, { followsMe: true, iFollow: true })], full(1));
  s = R.applyFollowing(s, [U(1, { iFollow: true })], { complete: false, now: 2 });
  assert.deepEqual(s.lost['1'], { at: 2, confirmed: true });
  assert.deepEqual(ids(R.lists(s).noback), ['1']);
  s = R.applyFollowing(s, [U(1, { followsMe: true, iFollow: true })], full(2 + 3 * 864e5));
  assert.deepEqual([s.lost, types(s)], [{}, ['out1', 'in1']]);
  assert.equal(R.awayDays(s, s.events[1]), 3);
});

test('粉丝不见了：没扫全不算，第一次待确认，第二次确认，虚惊一场就撤掉记录', () => {
  const a = U(1, { followsMe: true }), b = U(2, { followsMe: true });
  const base = R.applyFollowers(R.emptyState(), [a, b], full(1));
  assert.deepEqual(R.applyFollowers(base, [a], { complete: false, now: 2 }).events, []);
  const once = R.applyFollowers(base, [a], full(2));
  assert.equal(once.lost['2'].confirmed, false);
  assert.deepEqual(types(once), ['out2']);
  const twice = R.applyFollowers(once, [a], full(3));
  assert.equal(twice.lost['2'].confirmed, true);
  assert.deepEqual(types(twice), ['out2'], '确认时不重复记');
  assert.deepEqual(types(R.applyFollowers(once, [a, b], full(3))), []);
  assert.equal(R.lists(twice).lost[0].handle, 'user2', '资料要留着');
});

test('我关注的人没出现在粉丝列表，不据此判取关', () => {
  let s = R.applyFollowing(R.emptyState(), [U(1, { followsMe: true, iFollow: true })], full(1));
  s = R.applyFollowers(s, [], full(2));
  assert.deepEqual([s.lost, s.events], [{}, []]);
});

test('按天分页，近的在前', () => {
  const d = (n) => new Date(2026, 11, n, 12).getTime();
  const s = { ...R.emptyState(), events: [{ id: '1', at: d(3), type: 'in' }, { id: '2', at: d(4), type: 'out' }, { id: '3', at: d(4), type: 'follow' }, { id: '4', at: d(4), type: 'in' }] };
  assert.deepEqual(R.days(s).map((x) => [x.day, ids(x.in), ids(x.out)]), [['2026-12-04', ['4'], ['2']], ['2026-12-03', ['1'], []]]);
});

test('关注和取关后的状态；锁推账号只算申请', () => {
  let s = R.applyFollowers(R.emptyState(), [U(1, { followsMe: true }), { ...U(2, { followsMe: true }), locked: true }], full(1));
  s = R.afterAction(R.afterAction(s, '1', 'follow', 2), '2', 'follow', 2);
  assert.deepEqual([ids(R.lists(s).fan), ids(R.lists(s).mutual)], [[], ['1']]);
  s = R.afterAction(s, '1', 'unfollow', 3);
  assert.deepEqual(ids(R.lists(s).fan), ['1']);
});

test('批量能对谁动手：跳过名单和没关注的人不能取关', () => {
  let s = R.applyFollowing(R.emptyState(), [U(1, { iFollow: true }), U(2, { iFollow: true })], full(1));
  s.keep['2'] = true;
  assert.deepEqual(['1', '2', '3'].map((i) => R.actionFor(s, 'noback', i)), ['unfollow', null, null]);
  assert.equal(R.actionFor(s, 'fan', '3'), 'follow');
});

test('单次上限：乱填回到默认，超了压到 200', () => {
  assert.deepEqual(['30', '1', '0', '-5', '', 'abc', '7.9', '9999'].map(R.cleanCap), [30, 1, 15, 15, 15, 15, 7, 200]);
});

test('15 分钟 15 次，预计用时', () => {
  const now = 1e9;
  const log = Array.from({ length: 15 }, (_, i) => now - i * 1000);
  assert.equal(R.quota(log, now).left, 0);
  assert.equal(R.quota(log, now + R.ACTION_WINDOW - 14000).left, 1);
  assert.deepEqual([R.estimate(1, 15), R.estimate(10, 15), R.estimate(15, 15), R.estimate(30, 15), R.estimate(5, 0)], [1, 1, 2, 17, 16]);
});

test('CSV 防公式注入', () => assert.equal(R.toCsv([['=1+1', 'a"b']]), '﻿"\'=1+1","a""b"'));

test('热度判断：只刷到一次不下结论', () => {
  const h = 36e5;
  const P = (...v) => ({ postedAt: 0, snaps: v.map((x, i) => ({ t: (i + 1) * h, v: x })) });
  assert.deepEqual([P(1000), P(1000, 2000), P(1000, 1400), P(1000, 1050)].map(trend), ['unknown', 'up', 'top', 'off']);
  assert.equal(trend({ postedAt: 0, snaps: [{ t: 1e4, v: 50 }, { t: h, v: 5000 }] }), 'up', '刚发就刷到，不能误判成过了');
  const one = addSnap([], 0, 5);
  assert.equal(addSnap(one, 6e4, 9), one, '一分钟内再刷到不加点');
  assert.equal(addSnap(one, h, 9).length, 2);
});

test('在火：时间、粉丝筛选和排序', () => {
  const now = Date.now();
  const P = (id, views, followers, hrs) => ({ id, views, followers, bookmarks: 1, postedAt: now - hrs * 36e5, seenAt: now });
  const posts = [P('big', 9000, 1e6, 20), P('small', 5000, 900, 2), P('old', 99999, 10, 50)];
  assert.deepEqual(ids(hotPosts(posts, { now })), ['big', 'small']);
  assert.deepEqual(ids(hotPosts(posts, { now, sort: 'speed' })), ['small', 'big']);
  assert.deepEqual(ids(hotPosts(posts, { now, maxFollowers: 5000 })), ['small']);
});

test('在火：比作者平时火、只看没回复的', () => {
  const now = Date.now();
  const P = (id, uid, views, o = {}) => ({ id, uid, views, followers: 1, bookmarks: 0, postedAt: now - 36e5, seenAt: now, ...o });
  const posts = [
    P('a1', 'a', 100), P('a2', 'a', 200), P('a3', 'a', 3000), // a 平时 200，a3 是 15 倍
    P('b1', 'b', 9000), P('b2', 'b', 10000), P('b3', 'b', 11000), // b 平时 10000，b3 只有 1.1 倍
    P('c1', 'c', 99999), // c 只刷到一条，比不了
    P('m1', 'me', 50, { replyToPost: 'b3' }),
  ];
  const top = hotPosts(posts, { now, sort: 'breakout' });
  assert.deepEqual(ids(top).slice(0, 2), ['a3', 'b3']);
  assert.equal(top[0].times, 15);
  assert.ok(!ids(top).includes('c1'), '只刷到一条的作者不排');
  assert.ok(hotPosts(posts, { now, me: 'me' }).find((p) => p.id === 'b3').replied);
  const left = ids(hotPosts(posts, { now, me: 'me', unreplied: true }));
  assert.ok(!left.includes('b3') && !left.includes('m1') && left.includes('a3'), '回复过的和自己的都去掉');
});

test('取关了我里的「我还关注着」按当前关注名单筛选，保留受保护账号，支持组合筛选', () => {
  const s = R.emptyState();
  s.users = { 1: U(1, { blue: true }), 2: U(2, { iFollow: true }), 3: U(3), 4: U(4) };
  s.followingIds = ['1', '3', '4'];
  s.lost = { 1: { at: 1, confirmed: true }, 2: { at: 2, confirmed: true }, 3: { at: 3, confirmed: true } };
  s.keep['1'] = true;
  const filtered = (state, extra = {}) => ids(R.filterUsers(R.lists(state).lost, {
    kind: 'following', followingIds: state.followingIds, ...extra,
  }));
  assert.deepEqual(filtered(s), ['3', '1']);
  assert.deepEqual(filtered(s, { blue: 'yes', q: '@user1' }), ['1']);
  assert.deepEqual(filtered(s, { sort: 'oldest' }), ['1', '3']);
  assert.equal(R.actionFor(s, 'lost', '1'), null);
  assert.deepEqual(filtered(R.afterAction(s, '3', 'unfollow', 4)), ['1']);
  assert.deepEqual(filtered(s, { kind: '' }), ['3', '2', '1']);
});

test('仅蓝 V、仅非蓝 V、都不勾', () => {
  const list = [{ handle: 'a', name: 'A', blue: true }, { handle: 'b', name: 'B', blue: false }];
  assert.deepEqual(R.filterUsers(list, { blue: 'yes' }).map((u) => u.handle), ['a']);
  assert.deepEqual(R.filterUsers(list, { blue: 'no' }).map((u) => u.handle), ['b']);
  assert.equal(R.filterUsers(list).length, 2);
});

test('冷却时间：0 是不冷却，乱填回到默认；倒计时格式', () => {
  assert.deepEqual(['0', '45', '9999', '', 'abc', '-3'].map((v) => R.cleanCool(v)), [0, 45, R.COOL_MAX, R.COOL_DEFAULT, R.COOL_DEFAULT, R.COOL_DEFAULT]);
  assert.deepEqual([0, 500, 61e3, 3661e3].map(R.clock), ['00:00', '00:01', '01:01', '1:01:01']);
});

test('关注时间：有记录给日期，没记录给第一次扫到的时间', () => {
  const u = (id, o = {}) => ({ id, handle: id, name: id, followsMe: false, iFollow: true, ...o });
  let s = R.applyFollowing(R.emptyState(), [u('a')], { complete: true, now: 100 });
  assert.deepEqual(R.since(s, 'a', true), { at: 100, exact: false });
  s = R.applyFollowing(s, [u('b'), u('a')], { complete: true, now: 200 });
  assert.deepEqual(R.since(s, 'b', true), { at: 200, exact: true });
  s = R.afterAction(s, 'a', 'unfollow', 300);
  s = R.afterAction(s, 'a', 'follow', 400);
  assert.deepEqual(R.since(s, 'a', true), { at: 400, exact: true });
  assert.deepEqual(s.followingIds, ['a', 'b'], '刚关注的排最前');
  assert.equal(R.since(s, 'nobody', true), null);
  // 没扫全过「正在关注」，但上次看到时还没关注他：也算新关注，不能说成更早
  let t = R.applyFollowers(R.emptyState(), [u('c', { followsMe: true, iFollow: false })], { complete: true, now: 100 });
  t = R.applyFollowing(t, [u('c', { followsMe: true })], { complete: false, now: 200 });
  assert.deepEqual(R.since(t, 'c', true), { at: 200, exact: true });
  assert.deepEqual(R.since(t, 'c', false), { at: 100, exact: false });
});

test('排序：最近的在后就是倒过来', () => {
  const list = ['a', 'b', 'c'].map((h) => ({ handle: h, name: h }));
  assert.deepEqual(R.filterUsers(list, { sort: 'oldest' }).map((u) => u.handle), ['c', 'b', 'a']);
  assert.equal(list[0].handle, 'a');
});

test('英文：界面里每一句中文都有英文，占位符对得上', async () => {
  const { EN, t, setLang, pickLang } = await import('../src/lib/i18n.js');
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
  const han = /[\u4e00-\u9fff]/;
  const used = new Set();
  for (const f of ['panel.js', 'page.js', 'lib/diagnostic-panel.js', 'lib/idle-panel.js', 'lib/x-port.js', 'lib/print.js', 'lib/reports.js']) {
    const code = read(f).replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/ .*$/gm, '');
    for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) if (han.test(m[1])) used.add(m[1]);
    assert.doesNotMatch(code.replace(/'(?:[^'\\\n]|\\.)*'/g, ''), han, f + ' 有没走词典的中文');
  }
  const html = read('panel.html');
  for (const m of html.matchAll(/>([^<>]+)</g)) if (han.test(m[1])) used.add(m[1].trim());
  for (const m of html.matchAll(/="([^"]+)"/g)) if (han.test(m[1])) used.add(m[1]);
  used.delete(' 万'); // 英文数字用 K、M
  assert.deepEqual([...used].filter((k) => !Object.hasOwn(EN, k)), []);
  assert.deepEqual(Object.keys(EN).filter((k) => han.test(k) && !used.has(k)), [], '词典里有没人用的');
  setLang('en');
  for (const k of Object.keys(EN)) {
    const p = Object.fromEntries([...k.matchAll(/\{(\w+)\}/g)].map((m) => [m[1], '2']));
    assert.doesNotMatch(t(k, { ...p, action: 'follow' }), /\{|undefined/, k);
  }
  assert.equal(t('隔了 {n} 天又回来', { n: 1 }), 'Back after 1 day');
  setLang('zh');
  assert.equal(t('隔了 {n} 天又回来', { n: 1 }), '隔了 1 天又回来');
  assert.deepEqual([['auto', 'zh-CN'], ['auto', 'zh-TW'], [undefined, 'en-GB'], ['auto', 'ja'], ['zh', 'en'], ['en', 'zh-CN']].map((a) => pickLang(...a)), ['zh', 'zh', 'en', 'en', 'zh', 'en']);
});

test('快速扫描：只翻前几页不动老名单；总数核对得出没认出来的人', () => {
  const us = [1, 2, 3, 4].map((i) => U(i, { followsMe: true }));
  let s = R.applyFollowers(R.emptyState(), us, full(1));
  assert.equal(R.canQuick(s), false, '没对过总数不能快速扫描');
  s = R.reconcile({ ...s, counts: { followers: 5 } }, 5, true); // X 多显示 1 个，是常态
  assert.deepEqual([s.gap, s.unseen, R.canQuick(s)], [1, 0, true]);
  const quick = (n, list) => R.reconcile(R.applyFollowers(s, list, { complete: false, now: 2 }), n, false);
  const a = quick(6, [U(9, { followsMe: true }), us[0]]);
  assert.deepEqual([a.unseen, types(a), a.followersDone, a.followerIds[0], R.lists(a).fan.length], [0, ['in9'], true, '9', 5]);
  assert.equal(quick(4, [U(9, { followsMe: true }), us[0]]).unseen, -2, '来 1 个，走 2 个没认出来');
  assert.equal(quick(7, [us[0]]).unseen, 2);
  assert.equal(quick(null, [us[0]]).unseen, 0);
  const cut = R.applyFollowers(s, [us[0]], { complete: false, now: 2 });
  assert.deepEqual([R.canQuick(cut), cut.followersDone, cut.followerIds.length], [true, true, 4], '扫全过一次，之后哪次没扫全也还能快速扫描');
  assert.equal(R.canQuick({ ...s, followersDone: false }), true, '旧版本因为没扫全丢掉的快速扫描要能回来');
  const old = { ...s, gap: null, counts: { followers: 5 } };
  assert.equal(R.withGap(old).gap, 1, '老版本的数据补上差额');
});

test('回关期限：从关注那天算，重新关注重新算，已回关的不算', () => {
  const day = 864e5, now = 100 * day;
  let s = R.applyFollowing(R.emptyState(), [U(1, { iFollow: true }), U(2, { iFollow: true, followsMe: true })], full(now - 10 * day));
  s = R.applyFollowing(s, [U(3, { iFollow: true }), U(1, { iFollow: true }), U(2, { iFollow: true, followsMe: true })], full(now - 3 * day));
  assert.deepEqual([ids(S.overdue(s, 7, now)), ids(S.overdue(s, 3, now))], [['1'], ['3', '1']]);
  s = R.afterAction(R.afterAction(s, '1', 'unfollow', now - day), '1', 'follow', now - day);
  assert.deepEqual(ids(S.overdue(s, 7, now)), []);
});

test('走了又回来、满 100 天和周年、最近 7 天', () => {
  const now = new Date(2026, 11, 5, 12).getTime();
  const at = (y, m, d) => new Date(y, m - 1, d, 20).getTime();
  const e = (id, type, t) => ({ id: String(id), type, at: t });
  const s = { ...R.emptyState(), users: Object.fromEntries([1, 2, 3, 4].map((i) => [i, U(i, { iFollow: true })])), followingIds: ['1', '2', '3'], known: { 1: true, 2: true, 3: true, 4: true } };
  s.events = [e(1, 'in', at(2024, 12, 4)), e(2, 'in', at(2025, 1, 1)), e(3, 'in', at(2025, 12, 5)), e(4, 'in', at(2025, 12, 5)), e(2, 'out', at(2026, 8, 1)), e(2, 'in', at(2026, 8, 27)), e(3, 'out', at(2026, 11, 28)), e(3, 'in', at(2026, 11, 29))];
  assert.deepEqual(S.bouncers(s).map((b) => [b.id, b.outs, b.backs]), [['3', 1, 1], ['2', 1, 1]]);
  assert.deepEqual(S.milestones(s, now).map((m) => [m.u.id, m.days || m.years + '年']), [['1', '2年'], ['2', 100]], '走过的重新算，没互关的不提醒');
  const w = S.week(s, [{ uid: '1', at: now }, { uid: '1', at: now }, { uid: '2', at: now }, { uid: '2', at: at(2026, 11, 20) }, { uid: '77', at: now }], now);
  assert.deepEqual([R.dayOf(w.from), w.in, w.out, w.top.u.id, w.top.n], ['2026-11-29', 1, 0, '1', 2]);
});

test('互关纪念日：扫描先后两种顺序，提醒和卡片从较晚的关注日期算', () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  const at = (ago) => new Date(2026, 11, 21 - ago, 19).getTime();
  for (const [theirs, mine, days, years] of [
    [100, 1], [1, 100], [150, 100, 100], [100, 150, 100], [100, 100, 100],
    [150, 102, 100], [150, 103], [365, 1], [400, 365, 0, 1], [365, 400, 0, 1],
  ]) {
    let s = R.emptyState();
    for (const ago of new Set([500, Math.max(theirs, mine), Math.min(theirs, mine)])) {
      const u = U(1, { followsMe: ago <= theirs, iFollow: ago <= mine });
      s = R.applyFollowing(s, u.iFollow ? [u] : [], full(at(ago)));
      s = R.applyFollowers(s, u.followsMe ? [u] : [], full(at(ago)));
    }
    const age = Math.min(theirs, mine);
    const card = S.cardInfo(s, '1', 0, now);
    assert.deepEqual([card.startAt, card.days], [at(age), age], `对方 ${theirs} 天，我 ${mine} 天`);
    assert.deepEqual(card.milestone, days || years ? { days, years: years || 0 } : null);
    assert.deepEqual(S.milestones(s, now).map((m) => m.days || m.years), days || years ? [days || years] : []);
  }
});

test('互关纪念日：双方重新关注都重算，首次扫描或记录中断不虚报日期', () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  const at = (ago) => new Date(2026, 11, 21 - ago, 10).getTime();
  const u = U(1, { iFollow: true, followsMe: true });
  const base = R.applyFollowing(R.emptyState(), [u], full(at(100)));
  assert.deepEqual(S.milestones(base, now), []);
  assert.equal(S.cardInfo(base, '1', 0, now).exact, false);
  for (const [off, on] of [['out', 'in'], ['unfollow', 'follow']]) {
    const e = (type, ago) => ({ id: '1', type, at: at(ago) });
    const s = { ...base, events: [e('in', 100), e('follow', 100), e(off, 5)] };
    assert.deepEqual(S.milestones(s, now), []);
    assert.equal(S.cardInfo(s, '1', 0, now).exact, false);
    s.events.push(e(on, 1));
    assert.equal(S.cardInfo(s, '1', 0, now).days, 1);
    assert.deepEqual(S.milestones(s, now), []);
  }
  const recent = R.afterAction(base, '1', 'unfollow', at(2));
  assert.equal(S.cardInfo(recent, '1', 0, now), null);
  const back = R.afterAction(recent, '1', 'follow', at(0));
  assert.equal(S.cardInfo(back, '1', 0, now).days, 0);
});

test('互关纪念日：一方早于首次扫描，另一方在跨年时回关，元旦能补看周年', () => {
  const first = new Date(2024, 9, 1).getTime();
  const start = new Date(2024, 11, 31, 22).getTime();
  const now = new Date(2026, 0, 2, 8).getTime();
  const fan = R.applyFollowers(R.emptyState(), [U(1, { followsMe: true })], full(first));
  const s = R.afterAction(fan, '1', 'follow', start);
  assert.deepEqual(types(s), ['follow1']);
  assert.equal(S.cardInfo(s, '1', 0, now).startAt, start);
  assert.deepEqual(S.milestones(s, now).map(m => m.years), [1]);
  assert.deepEqual(S.milestones(s, new Date(2026, 0, 3).getTime()), []);
});

test('粉丝总数一天留一条；刻度是整数且盖住数据', () => {
  const t = new Date(2026, 11, 5, 9).getTime();
  let h = S.noteTotal([], t, 10);
  h = S.noteTotal(h, t + 36e5, 12);
  h = S.noteTotal(h, t + 864e5, 11);
  assert.deepEqual([h.map((x) => x.n), S.noteTotal(h, t, null)], [[12, 11], h]);
  for (const [a, b] of [[0, 0], [5, 5], [1840, 1843], [100, 99999], [7, 23], [1200, 1300]]) {
    const k = S.ticks(a, b);
    assert.ok(k[0] <= a && k.at(-1) >= b && k.length >= 2 && k.length <= 7 && k.every(Number.isInteger) && k[0] >= 0, `${a}-${b}: ${k}`);
  }
});

test('每日数据：按 UTC 分天，最近两天用更新快的那份，蓝 V 曝光保留', () => {
  const D = 864e5, t0 = Date.parse('2026-12-01');
  const e = (d, type, count, v) => ({ timestamp: t0 + d * D, engagement_type: type, count, ...(v != null && { is_engaging_user_verified: String(v) }) });
  const json = { data: { viewer_v2: { user_results: { result: {
    current_time_series: [e(0, 'Displayed', 30, true), e(0, 'Displayed', 70, false), e(0, 'TweetCreate', 3, true), e(0, 'QuoteCreate', 2, true), e(0, 'ReplyCreate', 9, true), e(1, 'Displayed', 50, true), e(1, 'Follow', 8, true), e(9, 'Displayed', 999, true)],
    hourly_backfill: [e(1, 'Displayed', 120), e(1, 'ReplyCreate', 4), e(2, 'Displayed', 40), e(2, 'Displayed', 5)],
    legacy_current_metrics: [{ timestamp: { iso8601_time: '2026-12-02T00:00:00Z' }, metric_values: [{ metric_type: 'Follows', metric_value: 6 }, { metric_type: 'Unfollows' }] }],
  } } } } };
  const vars = { current_from: t0, current_to: t0 + 4 * D };
  assert.deepEqual(parseOverview(json, vars), {
    '2026-12-01': { posts: 5, replies: 9, views: 100, blue: 30, in: 0, out: 0 },
    '2026-12-02': { posts: 0, replies: 4, views: 120, blue: 50, in: 6, out: 0 },
    '2026-12-03': { posts: 0, replies: 0, views: 45, blue: null, in: 0, out: 0 },
    '2026-12-04': { posts: 0, replies: 0, views: 0, blue: null, in: 0, out: 0 },
  });
  assert.equal(parseOverview({ errors: [{}] }, vars), null);
  assert.equal(parseOverview(json, {}), null);
  for (const [a, b] of [['6.1K', 6100], ['612', 612], ['1,234', 1234], ['6,1 K', 6100], ['1,234K', 1234000], ['12.5 万', 125000], ['1.2M', 1200000], ['6-5', null], ['90 天', null], ['', null]]) assert.equal(parseCount(a), b, a);
  assert.deepEqual(['过去 90 天内，累积至少 50 万次已验证首页时间线曝光6.1K', 'At least 500K Verified Home Timeline impressions6.1K', '至少有 500 名已验证粉丝120'].map(isEarned), [true, true, false]);
});

test('转化率：两次记录之间的有效曝光 ÷ 同期曝光，缺一天就不算', () => {
  const at = (s) => Date.parse(s + 'Z');
  const day = (views, blue = null) => ({ posts: 1, replies: 2, views, blue, in: 3, out: 1 });
  let marks = S.noteMark([], at('2026-12-01T10:00'), 6000, 400);
  assert.equal(S.noteMark(marks, at('2026-12-01T11:00'), null, 9), marks, '没读到就不记');
  marks = S.noteMark(marks, at('2026-12-01T20:00'), 6100, 800); // 同一天只留最后一次
  assert.equal(marks.length, 1);
  const daily = { '2026-12-01': day(1000, 250), '2026-12-02': day(2000), '2026-12-03': day(700) };
  const s = { daily, marks: S.noteMark(marks, at('2026-12-03T12:00'), 6353, 500) };
  assert.deepEqual(S.gained(s, '2026-12-03'), { n: 253, since: at('2026-12-01T20:00'), rate: 253 / 2700 }); // 200 + 2000 + 500
  assert.equal(S.gained(s, '2026-12-01'), null, '第一次记录没得比');
  assert.equal(S.gained(s, '2026-12-02'), null, '这天没记');
  assert.equal(S.gained({ ...s, daily: { '2026-12-01': day(1000) } }, '2026-12-03').rate, null, '中间缺一天');
  assert.equal(S.gained({ ...s, marks: [marks[0], { at: at('2026-12-03T12:00'), n: 5000, views: 1 }] }, '2026-12-03'), null, '累计变少');
  assert.deepEqual(S.dailyRows(s, 3).map((r) => [r.day, r.blueRate]), [['2026-12-03', null], ['2026-12-02', null], ['2026-12-01', 0.25]]);
  assert.equal(S.mergeDaily(daily, { '2026-12-01': day(1100) })['2026-12-01'].blue, 250, '没给蓝 V 的不冲掉已有的');
});

test('备份：能原样恢复，带不走限速和同意，坏文件不收', () => {
  let s = R.applyFollowers(R.emptyState(), [U(1, { followsMe: true, blue: true })], full(1));
  s = { ...s, notes: { 1: '备注' }, counts: { followers: 1, following: 2 }, history: [{ at: 1, n: 1 }], gap: 0, daily: { '2026-12-01': { posts: 1, replies: 2, views: 3, blue: null, in: 4, out: 5 } }, dailyAt: 7, marks: [{ at: 1, n: 2, views: 3 }], lost: { 5: { at: 3, confirmed: false } } };
  const saved = { state_9: s, caps: { follow: 999, unfollow: 5 }, cool: 10, scanCool: 9999, scan_9: { at: 1, quick: true }, lang: 'en', blue: 'yes', consent: 1, capture: true, cool_9: 5, actions_9: [1], hotListId: '123456', replyCtx: true };
  const p = { id: '7', uid: '1', handle: 'user1', name: 'x', text: '帖', postedAt: 1, seenAt: 2, views: 3, replyToPost: '6', snaps: [{ t: 2, v: 3 }, { t: 'x' }] };
  const file = B.make(saved, [p], [{ id: '8', me: '9', uid: '1', at: 4 }], 100);
  assert.doesNotMatch(JSON.stringify(file), /consent|capture|actions_|cool_|scan_/);
  const d = B.read(JSON.stringify(file));
  assert.deepEqual(d.accounts['9'], JSON.parse(JSON.stringify(s)));
  assert.deepEqual(d.settings, { caps: { follow: R.CAP_MAX, unfollow: 5 }, cool: 10, scanCool: R.COOL_MAX, lang: 'en', replyCtx: true, hotListId: '123456' });
  assert.deepEqual([d.posts[0].snaps, d.posts[0].replyToPost, d.replies.length], [[{ t: 2, v: 3 }], '6', 1]);
  for (const bad of ['', '[]', 'null', '{"app":"别的"}', '{"app":"wanglaibu","version":1,"accounts":{"x":{}}}']) assert.equal(B.read(bad), null);
  const evil = B.read('{"app":"wanglaibu","version":1,"accounts":{"9":{"users":{"__proto__":{"handle":"a"},"1":{"handle":"../x"},"2":{"handle":"ok","avatar":"https://evil.com/a.png","followers":"9"}},"events":[{"id":"1","at":"x","type":"in"},null],"known":"abc","followingIds":[{}]}}}').accounts['9'];
  assert.deepEqual([Object.keys(evil.users), evil.users['2'].avatar, evil.users['2'].followers, evil.events, evil.known, evil.followingIds], [['2'], '', null, [], {}, []]);
});

test('分析页汉化：整句才换，带数字的照样换，别的不动', async () => {
  await import('../src/lib/analytics-zh.js');
  const tr = globalThis.wlbAnalyticsZh;
  for (const [a, b] of [['Impressions', '曝光'], [' Posts ', ' 帖子 '], ['7D', '7 天'], ['12 views', '12 次观看'], ['1.2万 views', '1.2万 次观看'], ['Watch Time (hours)', '观看时长（小时）'], ['(Likes)', '（喜欢）'], ['Active window: Last 24 hours', '活跃时段：最近 24 小时'], ['United States', '美国'], ['Japan: 9.3%', '日本：9.3%'], ['Other: 19.6%', '其他：19.6%'], ['Turkey', '土耳其'], ['Hong Kong SAR China: 10.8%', '香港：10.8%'], ['Macedonia', '北马其顿'], ['Swaziland', '斯威士兰'], ['Palestinian Territories', '巴勒斯坦领土'], ['Falkland Islands', '福克兰群岛'], ['CN', '中国'], ['(4.5% of total)', '（占总数 4.5%）'], ['3 of 10', '第 3 个，共 10 个']]) assert.equal(tr(a), b);
  for (const s of ['', '1,846', '曝光', 'I got many Impressions today', '(hello)', 'constructor', 'x.com/a: 5%', 'iOS', 'US']) assert.equal(tr(s), null, s);
});

test('战报：7 天合计只算连着的 7 天；不是当天的粉丝总数和进度不用', () => {
  const day = (posts, blue = null) => ({ posts, replies: 10, views: 100, blue, in: 3, out: 1 });
  const s = { ...R.emptyState(), daily: { '2026-11-01': day(99), '2026-12-03': day(1, 40), '2026-12-04': day(2, 20), '2026-12-05': day(4) }, marks: [{ at: Date.parse('2026-12-05T10:00Z'), n: 6400, views: 100 }], history: [{ at: Date.parse('2026-12-05T09:00Z'), n: 1847 }] };
  const r = S.report(s);
  assert.deepEqual([r.day, r.days.map((d) => d.posts), r.net, r.earned, r.fans], ['2026-12-05', [1, 2, 4], 2, 6400, 1847]);
  assert.deepEqual(r.week, { posts: 7, replies: 30, views: 300, net: 6, blueRate: 0.3 });
  const old = S.report({ ...s, marks: [{ ...s.marks[0], at: Date.parse('2026-12-04T10:00Z') }], history: [{ at: Date.parse('2026-12-04T09:00Z'), n: 1 }] });
  assert.deepEqual([old.earned, old.fans], [null, null]);
  assert.equal(S.report(R.emptyState()), null);
});

test('扫描冷却：扫完两种都要等；快速扫描后人数对不上，能马上完整扫描；填 0 不等', () => {
  const min = 6e4;
  assert.equal(R.scanWait({ at: 0, quick: true, waitUntil: 20 * min }, 0, false, 5 * min, -1), 15 * min, '取消断点、关闭冷却也不能提前重试');
  const mutual = { at: 0, quick: true, followingOnly: true };
  assert.equal(R.scanWait(mutual, 15, false, 5 * min), 0);
  assert.equal(R.scanWait(mutual, 15, true, 5 * min), 10 * min);
  assert.equal(R.scanWait({ ...mutual, waitUntil: 20 * min }, 15, false, 5 * min), 15 * min);
  assert.equal(R.scanWait(null, 15, true, 0), 0);
  assert.deepEqual([true, false].map((q) => R.scanWait({ at: 0, quick: false }, 15, q, 5 * min)), [10 * min, 10 * min]);
  assert.deepEqual([true, false].map((q) => R.scanWait({ at: 0, quick: true }, 15, q, 5 * min)), [10 * min, 10 * min]);
  assert.deepEqual([true, false].map((q) => R.scanWait({ at: 0, quick: true }, 15, q, 5 * min, -1)), [10 * min, 0]);
  assert.equal(R.scanWait({ at: 0, quick: false }, 15, false, 5 * min, -1), 10 * min);
  assert.deepEqual([[15, 15 * min], [0, 1]].map(([m, now]) => R.scanWait({ at: 0, quick: false }, m, true, now)), [0, 0]);
  assert.equal(R.cleanCool('', R.SCAN_COOL_DEFAULT), 15);
});

test('回复上下文：按编号取帖，删了的给 null；接口编号和开关名；去掉开头的 @', () => {
  const a = user(4, { handle: 'alice' });
  const reply = post(11, a, { text: '@me_test @bob 好呀', legacy: { in_reply_to_status_id_str: '10', in_reply_to_user_id_str: '999' } });
  const got = parseByIds({ data: { tweetResult: [{ result: reply }, {}, { result: { __typename: 'TweetTombstone' } }, { result: { __typename: 'TweetWithVisibilityResults', tweet: post(12, a) } }] } });
  assert.deepEqual(got.map((p) => p?.id ?? null), ['11', null, null, '12']);
  assert.equal(got[0].replyToPost, '10');
  assert.equal(got[0].handle, 'alice');
  assert.deepEqual(parseByIds(null), []);
  const js = 'e.exports={queryId:"QB",operationName:"TweetResultsByRestIds",operationType:"query",metadata:{featureSwitches:["a_b","c"],fieldToggles:["x"]}}';
  assert.deepEqual(findQuery(js, 'TweetResultsByRestIds'), { id: 'QB', features: ['a_b', 'c'] });
  assert.deepEqual(findQuery('queryId:"QF",operationName:"Following"', 'Following'), { id: 'QF', features: [] });
  assert.equal(findQuery(js, 'Followers'), null);
  assert.equal(stripMentions('@me_test @bob 好呀 @carol'), '好呀 @carol');
});

test('睡眠挂机：一轮共用名额，先回关蓝 V，剩下的取关最早关注的；跳过取关过的、受限的、失败过的', () => {
  const day = 864e5;
  const now = 100 * day;
  // 我关注 1、2、3（3 回关了我），名单最近的在前；粉丝 4、5、6、7、8 我没关注
  let s = R.applyFollowing(R.emptyState(), [U(1, { iFollow: true }), U(2, { iFollow: true }), U(3, { iFollow: true, followsMe: true })], full(now - 10 * day));
  s = R.applyFollowers(s, [3, 4, 5, 6, 7, 8].map((i) => U(i, { followsMe: true, blue: i !== 6 })), full(now - 10 * day));
  s.users['7'].notice = 'fake_account';
  s = R.afterAction(R.afterAction(s, '5', 'follow', now - 9 * day), '5', 'unfollow', now - 8 * day);
  // 蓝 V 4、8 能回关（按粉丝名单的顺序）；剩下的名额取关，最早关注的先取关
  assert.deepEqual(S.idlePlan(s, { now }), { follow: ['4', '8'], unfollow: ['2', '1'], blueLeft: 2, outLeft: 2 });
  assert.deepEqual(S.idlePlan(s, { now, cap: 3 }), { follow: ['4', '8'], unfollow: ['2'], blueLeft: 2, outLeft: 2 });
  // 蓝 V 这一轮回关不完，不取关
  assert.deepEqual(S.idlePlan(s, { now, cap: 1 }), { follow: ['4'], unfollow: [], blueLeft: 2, outLeft: 2 });
  assert.deepEqual(S.idlePlan(s, { now, cap: 0 }), { follow: [], unfollow: [], blueLeft: 2, outLeft: 2 });
  // 回关失败过的这次挂机不再试
  const skip = new Set(['4', '8']);
  assert.deepEqual(S.idlePlan(s, { now, skip, cap: 1 }), { follow: [], unfollow: ['2'], blueLeft: 0, outLeft: 2 });
  s.keep['2'] = true;
  assert.deepEqual(S.idlePlan(s, { now, skip }).unfollow, ['1']);
  // 门槛：1 是 2 天前才关注的，满 3 天的没有
  s = R.afterAction(R.afterAction(s, '1', 'unfollow', now - 2 * day), '1', 'follow', now - 2 * day);
  assert.deepEqual(S.idlePlan(s, { now, days: 3, skip }).unfollow, []);
  assert.deepEqual(S.idlePlan(s, { now, days: 0, skip }).unfollow, ['1']);
  // 「正在关注」没扫全，不取关
  assert.deepEqual(S.idlePlan({ ...s, followingDone: false }, { now, skip }).unfollow, []);
});

test('时间线关注按钮：从任意返回里读出作者和双方关系；在 X 上点的关注收进名册', () => {
  const { parseUsers } = globalThis.__wanglaibuParse;
  const json = feed([post(1, user(5, { followsMe: true })), post(2, user(6, { iFollow: true, followsMe: true })), post(3, user(5, { followsMe: true }))]);
  assert.deepEqual(parseUsers(json).map((u) => [u.id, u.followsMe, u.iFollow]), [['5', true, false], ['6', true, true]]);
  assert.deepEqual(parseUsers(null), []);
  // 名册里没有的人补上资料；有的只记一次关注
  let s = R.applyFollowers(R.emptyState(), [U(5, { followsMe: true })], full(1));
  const fresh = { ...U(7, { followsMe: false }), at: 99 };
  s = R.absorb(s, [{ id: '5', action: 'follow', at: 10, user: U(5, { followsMe: true }) }, { id: '7', action: 'follow', at: 11, user: fresh }, { id: 'x', action: 'follow' }, { id: '8', action: 'delete' }], 20);
  assert.deepEqual(s.followingIds, ['7', '5']);
  assert.deepEqual([s.users['5'].iFollow, s.users['7'].iFollow, 'at' in s.users['7'], s.met['7']], [true, true, false, 11]);
  assert.deepEqual(ids(R.lists(s).mutual), ['5']);
  assert.deepEqual(ids(R.lists(s).noback), ['7']);
  assert.deepEqual(types(s).filter((t) => t.startsWith('follow')), ['follow5', 'follow7']);
});

test('改名追踪：记录昵称和用户名变化、最近改名列表与备份原样恢复', () => {
  const day = 864e5;
  const t1 = 100 * day, t2 = 102 * day;
  let s = R.applyFollowing(R.emptyState(), [U(1, { iFollow: true, name: '旧名', handle: 'old1' }), U(2, { iFollow: true, name: '不变', handle: 'same2' })], full(t1));
  assert.deepEqual(s.renames, {});
  s = R.applyFollowing(s, [U(1, { iFollow: true, name: '新名', handle: 'new1' }), U(2, { iFollow: true, name: '不变', handle: 'SAME2' })], full(t2));
  assert.equal(s.renames['1'].length, 1);
  assert.deepEqual(s.renames['1'][0], { at: t2, fromHandle: 'old1', toHandle: 'new1', fromName: '旧名', toName: '新名' });
  assert.equal(s.renames['2'], undefined, '仅大小写变化且昵称不变不算改名');
  assert.deepEqual(R.recentRenames(s, 7, t2 + day).map((r) => [r.u.id, r.fromHandle, r.toHandle]), [['1', 'old1', 'new1']]);
  assert.deepEqual(R.recentRenames(s, 7, t2 + 10 * day), []);
  // 备份与恢复保留 renames 和 posts
  const s2 = R.applyFollowing(s, [U(3, { iFollow: true, posts: 0 })], full(t2));
  const raw = B.make({ state_9: s2 }, [], [], t2);
  const back = B.read(JSON.stringify(raw)).accounts['9'];
  assert.deepEqual(back.renames, s2.renames);
  assert.equal(back.users['3'].posts, 0);
});

test('僵尸号与常来往筛选：识别 0 帖、受限与高关注低粉；睡眠挂机避开常来往账号', () => {
  const day = 864e5, now = 100 * day;
  const zero = U(1, { iFollow: true, posts: 0 });
  const ratio = U(2, { iFollow: true, followers: 100, following: 3000, posts: 50 });
  const rest = U(3, { iFollow: true, notice: 'fake_account', posts: 20 });
  const ok = U(4, { iFollow: true, followers: 500, following: 200, posts: 80 });
  assert.deepEqual([zero, ratio, rest, ok].map(R.ghostKind), ['zero', 'ratio', 'restricted', null]);
  const active = new Set(['4']);
  assert.deepEqual(ids(R.filterUsers([zero, ratio, rest, ok], { kind: 'ghost', activeIds: active })), ['1', '2', '3']);
  assert.deepEqual(ids(R.filterUsers([zero, ratio, rest, ok], { kind: 'active', activeIds: active })), ['4']);
  // 睡眠挂机传入 activeIds 时自动避开常来往账号
  const s = R.applyFollowing(R.emptyState(), [ok, zero], full(now - 10 * day));
  assert.deepEqual(S.idlePlan(s, { now, activeIds: active }).unfollow, ['1']);
  assert.deepEqual(S.idlePlan(s, { now }).unfollow, ['1', '4']);
});

test('50 万有效曝光达标倒计时：按近 14 天增速估算天数，达标和负增长正确处理', () => {
  const day = 864e5;
  const t0 = Date.parse('2026-12-01T00:00Z');
  assert.equal(S.earnEta({ marks: [] }), null);
  assert.equal(S.earnEta({ marks: [{ at: t0, n: 100000, views: 100 }] }), null);
  const eta = S.earnEta({ marks: [{ at: t0, n: 100000, views: 100 }, { at: t0 + 5 * day, n: 200000, views: 100 }] });
  assert.equal(eta.done, false);
  assert.equal(eta.pace, 20000);
  assert.equal(eta.days, 15);
  assert.equal(eta.etaAt, t0 + 20 * day);
  assert.deepEqual(S.earnEta({ marks: [{ at: t0, n: 500000, views: 100 }] }), { done: true, pace: null, days: 0, etaAt: null });
  assert.equal(S.earnEta({ marks: [{ at: t0, n: 200000, views: 100 }, { at: t0 + 2 * day, n: 180000, views: 100 }] }), null);
});

test('往来热力图：按 16 周对齐周一生成 112 格，涨跌净增和色阶准确', () => {
  const now = new Date(2026, 11, 9, 12).getTime(); // 2026-12-09 周三
  const at = (d) => new Date(2026, 11, d, 10).getTime();
  const events = [
    ...Array(6).fill(0).map((_, i) => ({ id: String(i + 1), type: 'in', at: at(9) })),
    ...Array(3).fill(0).map((_, i) => ({ id: String(i + 20), type: 'out', at: at(8) })),
    { id: '99', type: 'in', at: at(7) },
  ];
  const cells = S.heatmap({ events }, now, 16);
  assert.equal(cells.length, 112);
  assert.equal(new Date(cells[0].at).getDay(), 1, '第一格对齐周一');
  const byDay = Object.fromEntries(cells.map((c) => [c.day, c]));
  assert.deepEqual([byDay['2026-12-09'].net, byDay['2026-12-09'].level], [6, 3]);
  assert.deepEqual([byDay['2026-12-08'].net, byDay['2026-12-08'].level], [-3, -2]);
  assert.deepEqual([byDay['2026-12-07'].net, byDay['2026-12-07'].level], [1, 1]);
  assert.equal(byDay['2026-12-10'].future, true);
});

test('本月往来账与互关纪念卡：月度汇总、Top 3、回头客、脱敏打码与纪念天数', () => {
  const now = new Date(2026, 11, 9, 12).getTime();
  const at = (y, m, d) => new Date(y, m - 1, d, 10).getTime();
  const s = {
    ...R.emptyState(),
    users: { 1: U(1, { handle: 'alice99', name: '爱丽丝', iFollow: true, followsMe: true }), 2: U(2, { handle: 'bob_dev', name: '鲍勃' }) },
    followingIds: ['1'],
    known: { 1: true },
    counts: { followers: 520, following: 100 },
    events: [
      { id: '1', type: 'in', at: at(2026, 8, 31) }, // 100 天纪念
      { id: '2', type: 'out', at: at(2026, 11, 20) },
      { id: '2', type: 'in', at: at(2026, 12, 3) }, // 本月回头客
      { id: '2', type: 'out', at: at(2026, 12, 5) },
    ],
  };
  const m = S.monthReport(s, [{ uid: '1', at: at(2026, 12, 2) }, { uid: '1', at: at(2026, 12, 4) }, { uid: '2', at: at(2026, 12, 6) }], now);
  assert.deepEqual([m.month, m.in, m.out, m.net, m.bounced, m.bouncerTop.id, m.fans], [12, 1, 1, 0, 1, '2', 520]);
  assert.deepEqual(m.tops.map((x) => [x.u.id, x.n]), [['1', 2], ['2', 1]]);
  assert.deepEqual([S.maskHandle('alice99'), S.maskHandle('ab')], ['a***9', 'a*']);
  const card = S.cardInfo(s, '1', 5, now);
  assert.equal(card.u.id, '1');
  assert.equal(card.replies, 5);
  assert.equal(card.exact, true);
  assert.equal(card.milestone.days, 100);
});

test('拼张分享图：按可用数据筛选板块并响应用户勾选', () => {
  assert.deepEqual(S.shareAvailable(R.emptyState()), { daily: false, heat: false, week: false, month: false });
  assert.deepEqual(S.shareSections(R.emptyState(), { daily: true, heat: true, week: true, month: true }), []);
  const s = { ...R.emptyState(), based: true, daily: { '2026-12-09': { posts: 1, replies: 2, views: 100, blue: null, in: 1, out: 0 } }, events: [{ id: '1', type: 'in', at: 1000 }] };
  assert.deepEqual(S.shareSections(s), ['daily', 'heat', 'week', 'month']);
  assert.deepEqual(S.shareSections(s, { daily: true, heat: false, week: true, month: false }), ['daily', 'week']);
  assert.deepEqual(S.shareSections(s, { daily: false, heat: false, week: false, month: false }), []);
});

test('帖子媒体保存：解析原图、最高码率视频、GIF、外链视频识别、yt-dlp 安全转义与文件名', () => {
  const { parseMedia, ytdlpCmd, mediaFilename } = globalThis.__wanglaibuParse;
  const p1 = post(701, user(1, { handle: 'alice' }), {
    legacy: {
      extended_entities: {
        media: [
          { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/Abc123.jpg' },
          { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/Def456?format=png&name=small' },
          { type: 'photo', media_url_https: 'https://evil.example/a.jpg' },
        ],
      },
    },
  });
  const p2 = post(702, user(2, { handle: 'bob' }), {
    legacy: {
      extended_entities: {
        media: [{
          type: 'video',
          video_info: {
            variants: [
              { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/ext_tw_video/1/pl/a.m3u8' },
              { content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/ext_tw_video/1/vid/low.mp4' },
              { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/ext_tw_video/1/vid/hd.mp4' },
            ],
          },
        }],
      },
    },
  });
  const gifUrl = 'https://video.twimg.com/tweet_video/loop.mp4';
  const gifPost = post(705, user(5), { legacy: { extended_entities: { media: [
    { type: 'animated_gif', video_info: { variants: [{ content_type: 'video/mp4', url: gifUrl }] } },
  ] } } });
  assert.deepEqual(parseMedia(feed([gifPost]))[0].items, [{ kind: 'gif', url: gifUrl, ext: 'gif' }]);
  assert.equal(mediaFilename('alice', '705', 0, 1, 'gif'), 'alice_705.gif');
  const p3 = post(703, user(3, { handle: 'carol' }), {
    legacy: {
      entities: {
        urls: [
          { expanded_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
          { expanded_url: 'https://www.bilibili.com/video/BV1xx411c7mD' },
          { expanded_url: 'https://example.com/article/123' },
        ],
      },
    },
  });
  const ad = post(704, user(4), { legacy: { extended_entities: { media: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/Ad1.jpg' }] } } });
  const got = parseMedia(feed([p1, p2, p3], [ad]));
  assert.deepEqual(got.map((x) => x.id), ['701', '702', '703'], '广告跳过');
  assert.deepEqual(got[0].items, [
    { kind: 'photo', url: 'https://pbs.twimg.com/media/Abc123?format=jpg&name=orig', ext: 'jpg' },
    { kind: 'photo', url: 'https://pbs.twimg.com/media/Def456?format=png&name=orig', ext: 'png' },
  ]);
  assert.deepEqual(got[1].items, [{ kind: 'video', url: 'https://video.twimg.com/ext_tw_video/1/vid/hd.mp4', ext: 'mp4' }]);
  assert.deepEqual(got[2].links, [
    { site: 'YouTube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    { site: 'Bilibili', url: 'https://www.bilibili.com/video/BV1xx411c7mD' },
  ]);
  assert.equal(ytdlpCmd("https://youtu.be/abc'def"), "yt-dlp 'https://youtu.be/abc'\\''def'");
  assert.equal(ytdlpCmd('javascript:alert(1)'), '');
  assert.equal(mediaFilename('../evil', '701', 0, 1, 'jpg'), 'evil_701.jpg');
  assert.equal(mediaFilename('alice', '701', 1, 3, 'png'), 'alice_701_2.png');
  const b = B.read(JSON.stringify(B.make({ state_9: R.emptyState(), mediaSaveAs: true }, [], [], 1)));
  assert.deepEqual(b.settings, { mediaSaveAs: true });
});

test('零依赖 ZIP 打包器：生成的 ZIP 经系统 unzip 完整校验，内容与文件名零损还原', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { buildZip } = await import('../src/lib/zip.js');

  const entries = Array.from({ length: 20 }, (_, i) => ({
    name: `yuan_2131376512419196943_${i + 1}.jpg`,
    data: new Uint8Array(Array.from({ length: 128 + i * 37 }, (_, j) => (i * 17 + j * 31) & 0xff)),
  }));
  const zipBytes = buildZip(entries, new Date(2026, 11, 11, 23, 55, 0));
  const dir = mkdtempSync(join(tmpdir(), 'wlb-zip-'));
  try {
    const zf = join(dir, 'yuan_2131376512419196943.zip');
    writeFileSync(zf, zipBytes);
    execFileSync('unzip', ['-tq', zf]);
    const outDir = join(dir, 'out');
    execFileSync('unzip', ['-qq', zf, '-d', outDir]);
    for (const e of entries) {
      assert.deepEqual(new Uint8Array(readFileSync(join(outDir, e.name))), e.data, `${e.name} 内容一致`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('后台批量下载：超过 10 张图支持 ZIP 打包成单个文件，下载完成后自动释放离屏 Blob；散下容错与询问取消正常', async () => {
  let listener;
  let onDlChanged;
  const store = { consent: true, mediaBtn: true, mediaSaveAs: false };
  const downloaded = [];
  const offscreenMsgs = [];
  let offscreenOpen = false;
  let failOn = null;
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    alarms: { onAlarm: { addListener() {} } },
    tabs: { onRemoved: { addListener() {} } },
    sidePanel: { setPanelBehavior: async () => {} },
    runtime: {
      id: 'ext-test',
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: (fn) => { listener = fn; } },
      getContexts: async () => (offscreenOpen ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []),
      sendMessage: async (msg) => {
        offscreenMsgs.push(msg);
        if (msg.type === 'gif-create') {
          if (msg.files[0].base === 'broken.gif') return { ok: false, error: 'decode' };
          return { ok: true, blobUrl: 'blob:chrome-extension://ext-test/gif-1', count: 1, total: 1, failed: 0 };
        }
        if (msg.type === 'zip-create') {
          return { ok: true, blobUrl: 'blob:chrome-extension://ext-test/zip-1', count: msg.files.length, total: msg.files.length, failed: 0 };
        }
        if (msg.type === 'zip-revoke') return { ok: true, active: 0 };
      },
    },
    offscreen: {
      createDocument: async () => { offscreenOpen = true; },
      closeDocument: async () => { offscreenOpen = false; },
    },
    storage: { onChanged: { addListener() {} }, local: { onChanged: { addListener() {} }, get: async (keys) => Object.fromEntries(keys.map((k) => [k, store[k]])) } },
    permissions: { contains: async () => true },
    downloads: {
      onChanged: { addListener: (fn) => { onDlChanged = fn; } },
      download: async (opts) => {
        if (failOn && failOn(opts)) throw new Error('boom');
        downloaded.push(opts);
        return downloaded.length;
      },
    },
  };
  try {
    await import('../src/sw.js');
    const send = (files, zipName) => new Promise((resolve) => listener({ type: 'download', files, ...(zipName ? { zipName } : {}) }, { id: 'ext-test' }, resolve));
    const mk = (n) => Array.from({ length: n }, (_, i) => ({
      url: `https://pbs.twimg.com/media/Img${i + 1}?format=jpg&name=orig`,
      filename: `yuan_2131376512419196943_${i + 1}.jpg`,
    }));

    // 20 张图传 zipName：走 offscreen 打包成一个 ZIP，只触发 1 次下载；下载完成后自动 revoke 并关闭 offscreen
    const rZip = await send(mk(20), 'yuan_2131376512419196943.zip');
    assert.deepEqual(rZip, { ok: true, zip: true, count: 20, total: 20, failed: 0 });
    assert.equal(downloaded.length, 1);
    assert.deepEqual(downloaded[0], { url: 'blob:chrome-extension://ext-test/zip-1', filename: 'yuan_2131376512419196943.zip', saveAs: false });
    assert.equal(offscreenOpen, true);
    onDlChanged({ id: 1, state: { current: 'complete' } });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(offscreenMsgs.some((m) => m.type === 'zip-revoke' && m.blobUrl === 'blob:chrome-extension://ext-test/zip-1'));
    assert.equal(offscreenOpen, false, '下载完成后关闭离屏文档');

    // 询问模式下用户取消 ZIP 保存，立即释放 Blob 不泄漏
    downloaded.length = 0;
    offscreenMsgs.length = 0;
    store.mediaSaveAs = true;
    failOn = () => true;
    const rZipCancel = await send(mk(20), 'yuan_2131376512419196943.zip');
    assert.equal(rZipCancel.ok, false);
    assert.ok(offscreenMsgs.some((m) => m.type === 'zip-revoke'));
    assert.equal(offscreenOpen, false);

    // 每次询问模式下，GIF 必须经转码，普通视频仍直接下载。转码失败禁止回退到 MP4。
    failOn = null;
    const source = 'https://video.twimg.com/tweet_video/demo.mp4';
    assert.equal((await send([{ url: source, filename: 'broken.gif' }])).ok, false);
    assert.equal(downloaded.length, 0);
    assert.equal(offscreenOpen, false);
    assert.equal((await send([{ url: source, filename: 'loop.gif' }])).ok, true);
    assert.deepEqual(downloaded[0], { url: 'blob:chrome-extension://ext-test/gif-1', filename: 'loop.gif', saveAs: true });
    onDlChanged({ id: 1, state: { current: 'complete' } });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(offscreenOpen, false);
    assert.equal((await send([{ url: source, filename: 'video.mp4' }])).ok, true);
    assert.deepEqual(downloaded[1], { url: source, filename: 'video.mp4', saveAs: true });

    // 不传 zipName 时：20 张图全部触发下载，不再停在 10 张
    downloaded.length = 0;
    store.mediaSaveAs = false;
    failOn = null;
    const r20 = await send(mk(20));
    assert.deepEqual(r20, { ok: true, count: 20, total: 20, failed: 0 });
    assert.equal(downloaded.length, 20);
    assert.equal(downloaded[19].filename, 'yuan_2131376512419196943_20.jpg');

    // 默认模式下第 12 张失败，其余 19 张仍正常完成
    downloaded.length = 0;
    failOn = (opts) => opts.filename.endsWith('_12.jpg');
    const rPart = await send(mk(20));
    assert.deepEqual(rPart, { ok: true, count: 19, total: 20, failed: 1 });
    assert.equal(downloaded.length, 19);

    // 每次询问模式下第 3 张用户取消，停止继续弹剩余 17 个保存框
    downloaded.length = 0;
    store.mediaSaveAs = true;
    failOn = (opts) => opts.filename.endsWith('_3.jpg');
    const rCancel = await send(mk(20));
    assert.deepEqual(rCancel, { ok: true, count: 2, total: 20, failed: 18 });
    assert.equal(downloaded.length, 2);

    // 超过 200 上限时安全截断到 200，非白名单链接被过滤
    downloaded.length = 0;
    store.mediaSaveAs = false;
    failOn = null;
    const rCap = await send([
      { url: 'https://evil.example/a.jpg', filename: 'evil_1.jpg' },
      ...mk(205),
    ]);
    assert.equal(rCap.ok, true);
    assert.equal(rCap.count, 199);
    assert.equal(downloaded.length, 199);
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('特别关注按设置时间提醒，待确认、过期和自己取消的互关均不提醒', () => {
  const now = new Date(2026, 11, 12, 12).getTime();
  const day = 864e5;
  const s = R.emptyState();
  for (const id of ['1', '2', '3', '4', '5']) {
    s.users[id] = U(id, { iFollow: id !== '3' });
    s.starred[id] = now - 9 * day;
    s.lost[id] = { at: now - day, confirmed: id !== '2' };
  }
  s.lost['4'].at = now - 8 * day;
  s.starred['5'] = now;
  s.renames['3'] = [{ at: now - 1 }];
  assert.deepEqual(R.watchChanges(s, now).map((e) => [e.u.id, e.type]), [['3', 'rename'], ['1', 'lost']]);
  assert.equal(R.accountBirthday(new Date(2024, 11, 12, 22).getTime(), now), 2);
  assert.equal(R.accountBirthday(now, now), 0);
  assert.equal(R.accountBirthday(null, now), 0);
});

test('分组、足迹、双向回复和注册日期在备份中按账号还原，足迹需重新开启', () => {
  const now = Date.now();
  const state = { ...R.emptyState(), joined: now, tags: { 8: [' 同行 ', '同行', 'Friends', 123] }, starred: { 8: now } };
  const item = { id: '12', handle: 'friend', text: 'hello', seenAt: now, saved: true };
  const saved = { state_9: state, 'wlbTrail:9': { enabled: true, items: [item] }, 'wlbTrail:10': { items: [item] } };
  const post = { id: '14', uid: '9', handle: 'me', viewerId: '9', postedAt: now, seenAt: now, replyTo: '8' };
  const sent = { id: '14', uid: '8', me: '9', at: now, direction: 'out' };
  const restored = B.read(JSON.stringify(B.make(saved, [post], [], now, [sent])));
  assert.equal(restored.accounts['9'].joined, now);
  assert.deepEqual(restored.accounts['9'].tags['8'], ['同行', 'Friends']);
  assert.equal(restored.accounts['9'].starred['8'], now);
  assert.equal(restored.trails['9'].enabled, false);
  assert.equal(restored.trails['10'].items[0].saved, true);
  assert.deepEqual(restored.sent, [sent]);
  assert.equal(restored.posts[0].replyTo, '8');
  assert.equal(restored.posts[0].viewerId, '9');
  assert.deepEqual(B.read('{"app":"wanglaibu","version":1,"accounts":{"9":{}}}').trails, {});
});

test('扫描确认要求明确到底、有效总数和足够覆盖，小账号不向下舍入', () => {
  assert.equal(R.isComplete(true, 0, 1), false);
  assert.equal(R.isComplete(true, 9, 10), false);
  assert.equal(R.isComplete(true, 0, 0), true);
  assert.equal(R.isComplete(false, 100, 100), false);
  assert.equal(R.isComplete(true, 97, 100), false);
  assert.equal(R.isComplete(true, 2854, 2911), false);
  assert.equal(R.isComplete(true, 101, 100), false);
  assert.equal(R.isComplete(true, 100, null), false);
});

test('值得读保留正文截断、引用、媒体与链接证据，旧备份缺字段也可读', () => {
  const [row] = parsePosts(feed([post(123, user(8), { text: '复盘'.repeat(350), legacy: {
    is_quote_status: true, entities: { media: [{}], urls: [{ expanded_url: 'https://example.org/x' }, { expanded_url: 'file:///secret' }] },
  } })]));
  assert.deepEqual([row.text.length, row.truncated, row.hasMedia, row.quoted, row.links], [600, true, true, true, ['https://example.org/x']]);
  const postData = { ...row, viewerId: '999', seenAt: Date.now(), sources: ['home', 'list', 'list', 'invalid'] };
  const original = B.make({ state_999: R.emptyState() }, [postData], [], 1234);
  const restored = B.read(JSON.stringify(original)).posts[0];
  assert.deepEqual(restored.sources, ['home', 'list']);
  assert.equal(restored.truncated && restored.hasMedia && restored.quoted, true);
  delete original.posts[0].sources;
  delete original.readings;
  assert.deepEqual(B.read(JSON.stringify(original)).posts[0].sources, []);
  assert.deepEqual(B.read(JSON.stringify(original)).readings, {});
});

test('阅读偏好与灵感夹备份需勾选，按账号恢复，丢弃不安全链接和无关字段', () => {
  const saved = { state_9: R.emptyState(), reading_9: {
    topic: '摄影', hours: 72, lists: [{ id: '12345', topic: '摄影' }], feedback: { 1: 'useful', 2: 'wrong' },
    ideas: [{ id: '77', at: 88, title: '测试选题', note: '私密笔记', link: 'javascript:alert(1)', body: '其他内容不能进入备份' }],
  }, reading_10: { ideas: [{ id: '33', at: 55, title: '另一个账号', written: true, link: 'https://x.com/user/status/33' }] } };
  assert.doesNotMatch(JSON.stringify(B.make(saved, [], [], 10)), /私密笔记|另一个账号|摄影/);
  const data = B.make(saved, [], [], 10, [], true);
  assert.doesNotMatch(JSON.stringify(data), /javascript:|其他内容不能进入备份/);
  data.readings['11'] = saved.reading_9;
  const restored = B.read(JSON.stringify(data)).readings;
  assert.deepEqual(Object.keys(restored), ['9', '10']);
  assert.deepEqual(restored['9'].feedback, { 1: 'useful' });
  assert.equal(restored['9'].ideas[0].note, '私密笔记');
  assert.equal(restored['10'].ideas[0].link, 'https://x.com/i/status/33');
  assert.equal(restored['10'].ideas[0].written, true);
});

test('分组目录兼容旧名册，移出最后一个成员后保留空组，备份恢复不受个人 12 组限制', () => {
  const legacy = { tags: { 8: ['同行'], 9: ['同行', '朋友'] } };
  assert.deepEqual(R.groupNames(legacy), ['同行', '朋友']);
  const groups = R.groupNames(legacy).map(name => ({ name, original: name }));
  const patch = R.groupChanges(legacy, '9', groups, new Set());
  assert.deepEqual(patch.tags, { 8: ['同行'] });
  assert.deepEqual(patch.tagNames, ['同行', '朋友']);
  const extra = Array.from({ length: 12 }, (_, i) => '空组' + i);
  const state = { ...R.emptyState(), ...patch, tagNames: [...patch.tagNames, ...extra] };
  const restored = B.read(JSON.stringify(B.make({ state_7: state }, [], [], Date.now())));
  assert.deepEqual(R.groupNames(restored.accounts['7']), state.tagNames);
  assert.equal(R.cleanTags(state.tagNames).length, 12);
});

test('分组改名和删除后复用旧名不串组，特别关注、保护和关注关系不受影响', () => {
  const s = { ...R.emptyState(), tags: { 1: ['甲'], 2: ['甲', '乙'], 3: ['乙'] }, starred: { 2: 42 }, keep: { 3: true }, followingIds: ['2'] };
  const original = structuredClone(s);
  const groups = [{ original: '甲', name: '乙' }, { name: '甲' }];
  const next = { ...s, ...R.groupChanges(s, '1', groups, new Set(['甲'])) };
  assert.deepEqual(next.tags, { 1: ['甲'], 2: ['乙'] });
  assert.deepEqual(next.tagNames, ['乙', '甲']);
  assert.deepEqual(s, original);
  for (const key of ['starred', 'keep', 'followingIds']) assert.deepEqual(next[key], s[key]);
});

test('备份与恢复包含页面显示开关与按账号的清爽时间线配置，不带需额外权限的开关', () => {
  const saved = {
    state_9: R.emptyState(),
    showDays: true, showReplies: true, showLastChat: true, showTags: false, profileBond: true,
    postcardBtn: true, mediaBtn: true, consent: 1, capture: true,
    'wlbClean:9': 'fold',
    'wlbCleanAllow:9': ['Alice', 'alice', 'bad handle!', 'bob_2'],
    'wlbClean:10': 'invalid',
    'wlbCleanAllow:10': ['carol'],
  };
  const raw = B.make(saved, [], [], 123);
  assert.doesNotMatch(JSON.stringify(raw), /postcardBtn|mediaBtn|consent|capture/);
  const back = B.read(JSON.stringify(raw));
  assert.deepEqual(back.settings, { showDays: true, showReplies: true, showLastChat: true, showTags: false, profileBond: true });
  assert.deepEqual(back.cleans, {
    9: { mode: 'fold', allow: ['alice', 'bob_2'] },
    10: { mode: 'off', allow: ['carol'] },
  });
});

test('清爽时间线备份按账号清洗增删的规则，关闭时保留修改，空规则沿用旧格式', () => {
  const rules = { added: ['来组个队'], removed: ['互关'] };
  const raw = B.make({
    state_9: R.emptyState(), state_10: R.emptyState(),
    'wlbCleanRules:9': { added: [null, '来组个队', '来组个队', { text: '多余字段' }], removed: ['互关', '不存在的规则'], extra: '多余字段' },
    'wlbCleanAllow:9': ['Bob'], 'wlbClean:9': 'fold',
    'wlbClean:10': 'off', 'wlbCleanRules:10': { added: [], removed: ['互赞'] },
    'wlbClean:11': 'mark', 'wlbCleanRules:11': { added: [], removed: [] },
    'wlbCleanRules:bad': rules, ['wlbCleanRules:' + '1'.repeat(26)]: rules,
  }, [], [], 123);
  assert.equal(Object.hasOwn(raw, 'cleanRules'), false);
  assert.deepEqual(raw.cleans, {
    9: { mode: 'fold', allow: ['bob'], rules },
    10: { mode: 'off', allow: [], rules: { added: [], removed: ['互赞'] } },
    11: { mode: 'mark', allow: [] },
  });
  assert.doesNotMatch(JSON.stringify(raw), /多余字段|不存在的规则/);
  const tampered = structuredClone(raw);
  tampered.cleans[9].rules.added.push(42, '来组个队');
  tampered.cleans[11].rules = { added: '字符串', removed: [null, {}] };
  tampered.cleans[12] = { rules };
  tampered.cleanRules = { 9: { mode: 'mark', rules }, 13: { mode: 'mark' }, bad: { rules } };
  assert.deepEqual(B.read(JSON.stringify(tampered)).cleans, raw.cleans);
});

test('仅有清爽时间线规则的备份可单独恢复，不生成会覆盖名册的空账号', () => {
  const rules = { added: ['来组个队'], removed: [] };
  const raw = B.make({
    'wlbCleanRules:9': rules,
    'wlbClean:10': 'fold', 'wlbCleanAllow:10': ['ALICE'], 'wlbCleanRules:10': rules,
  }, [], [], 123);
  assert.deepEqual(raw.accounts, {});
  assert.deepEqual(raw.cleanRules, {
    9: { mode: 'off', allow: [], rules },
    10: { mode: 'fold', allow: ['alice'], rules },
  });
  const restored = B.read(JSON.stringify(raw));
  assert.deepEqual(restored.accounts, {});
  assert.deepEqual(restored.cleans, raw.cleanRules);
  assert.equal(B.read(JSON.stringify({ ...raw, cleanRules: { 9: { mode: 'fold', rules: null } } })), null);
});
