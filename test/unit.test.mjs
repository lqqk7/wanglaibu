import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/lib/parse.js';
import * as R from '../src/lib/relations.js';
import { addSnap, hotPosts, trend } from '../src/lib/heat.js';
import { user, userPage, post, feed } from './fixtures.mjs';

const { normUser, parseUserPage, parsePosts } = globalThis.__wanglaibuParse;
const U = (id, o) => normUser(user(id, o));
const full = (now) => ({ complete: true, now });
const types = (s) => s.events.map((e) => e.type + e.id);
const ids = (l) => l.map((u) => u.id);

test('解析名单页：关系、游标、到底标志', () => {
  const p = parseUserPage(userPage([user(1, { followsMe: true, iFollow: true }), user(2)], 'abc|1'));
  assert.deepEqual(p.users.map((u) => [u.id, u.followsMe, u.iFollow]), [['1', true, true], ['2', false, false]]);
  assert.equal(p.end, false);
  assert.equal(parseUserPage(userPage([user(1)], '0|9')).end, true);
  assert.equal(parseUserPage({ errors: [{ message: 'x' }] }).end, false, '报错不能当成到底');
});

test('解析帖子：跳过广告，转帖取原帖，带上回复对象', () => {
  const orig = post(9, user(7), { text: '原帖', views: 8000, legacy: { in_reply_to_user_id_str: '42' } });
  const rt = post(10, user(8), { legacy: { retweeted_status_result: { result: orig } } });
  assert.deepEqual(parsePosts(feed([rt], [post(11, user(6))])).map((p) => [p.id, p.uid, p.views, p.replyTo]), [['9', '7', 8000, '42']]);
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
  assert.deepEqual([R.estimate(1, 15), R.estimate(15, 15), R.estimate(30, 15), R.estimate(5, 0)], [1, 2, 17, 16]);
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

test('仅蓝 V、仅非蓝 V、都不勾', () => {
  const list = [{ handle: 'a', name: 'A', blue: true }, { handle: 'b', name: 'B', blue: false }];
  assert.deepEqual(R.filterUsers(list, { blue: 'yes' }).map((u) => u.handle), ['a']);
  assert.deepEqual(R.filterUsers(list, { blue: 'no' }).map((u) => u.handle), ['b']);
  assert.equal(R.filterUsers(list).length, 2);
});

test('冷却时间：0 是不冷却，乱填回到默认；倒计时格式', () => {
  assert.deepEqual(['0', '45', '9999', '', 'abc', '-3'].map(R.cleanCool), [0, 45, R.COOL_MAX, R.COOL_DEFAULT, R.COOL_DEFAULT, R.COOL_DEFAULT]);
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
  for (const f of ['panel.js', 'page.js']) {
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
