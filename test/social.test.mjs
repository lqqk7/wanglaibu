import test from 'node:test';
import assert from 'node:assert/strict';
import { orbitLayout } from '../src/lib/orbit.js';
import { emptyState, dayOf } from '../src/lib/relations.js';
import {
  audience, bond, cleanRetention, comebacks, commentReport, conversationLog, conversations,
  retentionReport, sampleRetention, yearReport,
} from '../src/lib/social-data.js';

const DAY = 864e5;
const now = new Date(2026, 11, 12, 12).getTime();
const ago = (days) => now - days * DAY;
const change = (id, type, days) => ({ id, type, at: ago(days) });
const roster = () => ({
  ...emptyState(),
  users: {
    1: { id: '1', handle: 'Ada', blue: true, createdAt: ago(2), posts: 0, followers: 500 },
    2: { id: '2', handle: 'Bo', blue: false, posts: 42, followers: 12000 },
    3: { id: '3', handle: 'Cole', blue: false },
    4: { id: '4', handle: 'Di', blue: true },
  },
  tags: { 2: ['同行'], 4: ['peer'] },
  met: { 1: ago(180), 2: ago(100), 3: ago(90), 4: ago(80) },
  known: { 1: true, 2: true, 3: true },
  followingIds: ['1', '2'],
});

test('亲密度与久未联系按双向回复计分，同一帖子去重，排除其他账号和自己', () => {
  const state = roster();
  const records = [
    { me: '99', uid: '1', id: 'a', at: ago(1) },
    { me: '99', uid: '1', id: 'b', direction: 'out', at: ago(1) },
    { me: '88', uid: '1', id: 'c', at: ago(1) },
    { me: '99', uid: '99', id: 'd', at: ago(1) },
    ...[42, 41, 40].map((n) => ({ me: '99', uid: '2', id: String(n), at: ago(n) })),
  ];
  const posts = [
    { id: 'b', viewerId: '99', uid: '99', replyTo: '1', postedAt: ago(1) },
    { id: 'e', viewerId: '88', uid: '99', replyTo: '2', postedAt: ago(1) },
    { id: 'f', uid: '99', replyToPost: 'g', postedAt: ago(2) },
    { id: 'g', uid: '1', postedAt: ago(3) },
  ];
  const log = conversationLog('99', records, posts, now);
  const { people, quiet, ranking } = conversations(state, log, now);
  assert.equal(log.length, 6);
  assert.equal(people.get('1').received, 1);
  assert.equal(people.get('1').sent, 2);
  assert.equal(people.get('1').days, 2);
  assert.equal(people.get('1').score, 3 + 2 + 2 * 3 + 6);
  assert.equal(ranking[0].id, '1');
  assert.deepEqual(quiet.map((r) => r.id), ['2']);
});

test('缘分测试仅在双方关注记录明确且日期不同时判断顺序', () => {
  const s = roster();
  s.events = [change('1', 'follow', 30), change('1', 'in', 12)];
  const row = conversations(s, [], now).people.get('1');
  assert.equal(row.mutual, 12);
  assert.deepEqual(bond(s, '1', row, now), { days: 180, leader: 'me' });
  assert.equal(bond(s, '2', null, now).leader, '');
  s.events[0].at = ago(12) - 500;
  assert.equal(bond(s, '1', { first: ago(200) }, now).leader, '');
  assert.equal(bond(s, '1', { first: ago(200) }, now).days, 200);
});

test('粉丝画像对缺失的注册时间、粉丝数和帖数使用各自有效样本，标签只算粉丝', () => {
  assert.deepEqual(audience(roster(), now), [
    { count: 1, total: 3 }, { count: 1, total: 2 }, { count: 1, total: 2 },
    { count: 1, total: 1 }, { count: 1, total: 3 },
  ]);
});

test('满七天首次可判定的完整复查固定结果，待确认者排除，复关分段且拒绝损坏备份', () => {
  const s = roster();
  s.events = [
    change('1', 'in', 15), change('2', 'in', 15), change('4', 'in', 15),
    change('2', 'out', 14.5), change('2', 'in', 7), change('3', 'in', 6), change('4', 'out', 1),
  ];
  s.lost['4'] = { at: ago(1), confirmed: false };
  s.retention = sampleRetention(s, now);
  assert.equal(s.retention.length, 3);
  const report = retentionReport(s);
  assert.equal(report.total, 3);
  assert.equal(report.kept, 2);
  assert.equal(report.best.day, dayOf(ago(7)));
  assert.equal(report.early[0].id, '2');
  assert.equal(report.groups[0].kept, 1);
  assert.equal(report.groups[1].total, 2);
  assert.deepEqual(sampleRetention(s, now), s.retention);
  s.lost['4'].confirmed = true;
  s.followingIds = [];
  const next = sampleRetention(s, now + DAY);
  assert.equal(next.length, 5);
  assert.equal(next.find((r) => r.id === '4').kept, false);
  assert.equal(next.find((r) => r.id === '1').followed, true);
  assert.deepEqual(cleanRetention([...next, null, { ...next[0], kept: 'false' }, { ...next[0], checkedAt: next[0].at }]), next);
  assert.deepEqual(cleanRetention(undefined), []);
});

test('反复横跳只计确认的取关，最长连续关注包含本轮，未知起点不反推', () => {
  const s = roster();
  s.events = [
    change('1', 'out', 70), change('1', 'in', 60), change('1', 'out', 42),
    change('1', 'in', 35), change('1', 'out', 2),
  ];
  delete s.known['1'];
  s.lost['1'] = { at: ago(2), confirmed: false };
  const [row] = comebacks(s, now);
  assert.deepEqual([row.backs, row.outs, row.longest], [2, 2, 18]);
  s.lost['1'].confirmed = true;
  assert.equal(comebacks(s, now)[0].longest, 33);
  delete s.lost['1'];
  s.events.pop();
  s.known['1'] = true;
  assert.equal(comebacks(s, now)[0].longest, 35);
});

test('回复曝光按当前账号、月份和对象统计，零曝光有效，过期或无曝光排除', () => {
  const post = { viewerId: '9', uid: '9', postedAt: ago(2), replyTo: '1' };
  const report = commentReport([
    { ...post, views: 40 }, { ...post, views: 0 }, { ...post, views: null },
    { ...post, views: 80, replyTo: '2', postedAt: ago(20) },
    { ...post, views: 500, viewerId: '8' }, { ...post, views: 900, uid: '8' },
    { ...post, views: 200, postedAt: ago(31) }, { ...post, views: 60, replyTo: '' },
  ], '9', now);
  assert.equal(report.commentAverage, 40);
  assert.equal(report.originalAverage, 60);
  assert.equal(report.originalBest, 60);
  assert.deepEqual(report.byPerson[0], { id: '2', count: 1, views: 80, average: 80 });
  assert.equal(report.monthViews, 40);
  assert.equal(report.monthly.length, 2);
  assert.equal(report.comments.length, 3);
});

test('年度报告用实际记录起点，分年统计并剔除待确认取关', () => {
  const s = roster();
  s.events = [change('1', 'in', 400), change('4', 'in', 60), change('4', 'out', 50)];
  s.lost['4'] = { at: ago(50), confirmed: false };
  const log = [{ uid: '2', at: ago(3) }, { uid: '2', at: ago(3), direction: 'out' }, { uid: '3', at: ago(400) }];
  const r = yearReport(s, log, now, 2026);
  assert.equal(r.from, ago(180));
  assert.equal(r.lost, 0);
  assert.equal(r.gained, 1);
  assert.deepEqual(r.contact, ['2', 2]);
  assert.deepEqual(r.peak, [dayOf(ago(60)), 1]);
  assert.equal(yearReport(s, log, now, 2025).replies, 1);
  assert.equal(yearReport(s, log, now, 2024).from, null);
});

test('往来雷达按本地日期重算，排除仅有历史互关和区间外活跃的人', () => {
  const s = roster();
  const start = new Date(2026, 11, 6, 0).getTime();
  const log = [
    { uid: '1', at: start - 1 },
    { uid: '2', at: start },
    { uid: '3', at: now },
    { uid: '3', at: now - 1, direction: 'out' },
    { uid: '4', at: now + 1 },
  ];
  const week = conversations(s, log, now, 7);
  assert.deepEqual(week.ranking.map((r) => [r.id, r.score]), [['3', 7], ['2', 4]]);
  assert.equal(conversations(s, log, now, 1).ranking.length, 1);
  assert.equal(conversations(s, log, now).ranking.length, 3);
  assert.deepEqual(conversations(s, [], now, 365).ranking, []);
  assert.equal(conversations(s, [], now).ranking.length, 2);
});

test('往来雷达按人数扩圈并保持排名顺序，头像不出界、不遮挡彼此或中心', () => {
  for (const n of [...Array.from({ length: 121 }, (_, i) => i + 1), 220, 501]) {
    const rows = Array.from({ length: n }, (_, id) => ({ id }));
    const { points, size, center } = orbitLayout(rows);
    assert.deepEqual(points.map((p) => p.id), rows.map((r) => r.id));
    for (const [i, p] of points.entries()) {
      const radius = Math.hypot(p.x - 50, p.y - 50);
      assert.ok(radius >= (size + center) / 2 && radius + size / 2 <= 50);
      for (const q of points.slice(0, i)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= size);
    }
  }
});

test('往来雷达完整保留上万人的名单，跨圈后仍有最后一人', () => {
  const rows = Array.from({ length: 10001 }, (_, id) => ({ id }));
  const { points, radii, size } = orbitLayout(rows);
  assert.deepEqual(points.map((p) => p.id), rows.map((r) => r.id));
  assert.equal(points.at(-1).level, radii.length - 1);
  assert.ok(radii.at(-1) + size / 2 <= 50);
});
