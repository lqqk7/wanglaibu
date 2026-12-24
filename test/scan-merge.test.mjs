import test from 'node:test';
import assert from 'node:assert/strict';
import { alignHead, finishScan, mergeIdleHead, idlePool } from '../src/lib/scan-merge.js';
import { emptyState, lists } from '../src/lib/relations.js';

const user = (id, extra) => ({ id: String(id), handle: 'u' + id, name: 'User ' + id, followsMe: false, iFollow: false, ...extra });
const range = (start, count) => Array.from({ length: count }, (_, i) => user(start + i));
const ids = users => users.map(u => u.id);
const day = 864e5;

test('挂机补扫只接连续 30 人的重合段，拒绝错位、重复和损坏的名单', () => {
  const saved = range(1, 260);
  const head = [user(400), ...range(171, 30)];
  assert.deepEqual(mergeIdleHead(saved, head, false), head.concat(saved.slice(200)));
  assert.equal(mergeIdleHead(saved, range(172, 30), false), null);
  assert.equal(mergeIdleHead(saved, range(1, 29), false), null);
  assert.equal(mergeIdleHead(saved, [user(203), ...head], false), null);
  assert.equal(mergeIdleHead(saved, [user(1), user(1)], true), null);
  assert.equal(mergeIdleHead(saved, [{ id: 7 }], true), null);
  assert.deepEqual(mergeIdleHead(saved, [user(7)], true), [user(7)]);
  assert.deepEqual(mergeIdleHead([], [], true), []);
});

test('部分名单只交出实际见到的蓝 V 和明确未回关的关注对象，互关及申请中的账号除外', () => {
  const mine = [user(1), user(2, { followsMe: true }), user(3, { followsMe: undefined }), user(4)];
  const fans = [user(4), user(5, { blue: true }), user(6, { blue: true, requested: true }),
    user(7, { blue: true, iFollow: true }), user(8)];
  assert.deepEqual(ids(idlePool(mine, fans, true).fans), ['5']);
  assert.deepEqual(ids(idlePool(mine, fans, true).out), ['1']);
  assert.deepEqual(idlePool(mine, fans, false).out, []);
  assert.equal(idlePool([...mine, user(1)], fans, true), null);
});

test('相同首页采用新资料，短断点完全被新首页按序覆盖时保留新增账号', () => {
  const old = range(1, 5);
  const head = [user(1, { name: '新昵称' }), user(2)];
  assert.deepEqual(alignHead(old, head), head.concat(old.slice(2)));
  assert.equal(old[0].name, 'User 1');
  const extended = [user(9), ...old, user(6)];
  assert.deepEqual(alignHead(old, extended), extended);
  assert.deepEqual(alignHead([], extended), extended);
  assert.equal(alignHead(old, []), null);
  assert.equal(alignHead(old, [user(9), ...old.slice(1), user(1)]), null);
  assert.equal(alignHead(old, [user(9), ...old.slice(1), user(6)]), null);
});

test('旧名单至少 100 人且锚点在下标 90 以内时，连续 30 人匹配才允许拼接变动首页', () => {
  const old = range(1, 100);
  const head = [user(110), ...range(62, 30)];
  assert.deepEqual(alignHead(old, head), head.concat(range(92, 9)));
  assert.equal(alignHead(old.slice(0, 99), head), null);
  assert.equal(alignHead(old, [user(110), ...range(63, 30)]), null);
  assert.equal(alignHead(old, [user(110), ...range(63, 29)]), null);
  assert.equal(alignHead(old, [user(110), ...range(62, 20), ...range(83, 9)]), null);
  assert.equal(alignHead(old, [user(95), ...range(62, 30)]), null, '与尾段重复');
  assert.equal(alignHead(old, [user(10), user(10), ...range(62, 30)]), null);
  assert.equal(alignHead([...old, user(1)], head), null);
  assert.equal(alignHead(old, [{}, ...head]), null);
});

test('总数未知、不严格相等、重复或损坏的名单均不能入库，零粉丝可正常完成', () => {
  const old = emptyState();
  const fans = range(1, 99);
  for (const followers of [100, 98, null, undefined, '99']) {
    assert.equal(finishScan(old, [], fans, { followers }, 1), null);
  }
  assert.equal(finishScan(old, [], [user(1), user(1)], { followers: 2 }, 1), null);
  assert.equal(finishScan(old, [], [user(1), user(1)], { followers: 1 }, 1), null);
  assert.equal(finishScan(old, [], [{ id: '__proto__' }], { followers: 1 }, 1), null);
  assert.equal(finishScan(old, [user(1), user(1)], [], { followers: 0 }, 1), null);
  assert.deepEqual(old, emptyState());
  const state = finishScan(old, [], [], { followers: 0 }, 1);
  assert.equal(state.based, true);
  assert.equal(state.followingDone, true);
  assert.deepEqual(state.history, [{ at: 1, n: 0 }]);
});

test('按名单交叉确认互关，避免同轮虚假取关和回关，保留明确的正向关系', () => {
  const fans = [user(1), user(2)];
  const following = [user(1), user(3)];
  const counts = { followers: 2, following: 2 };
  const initial = finishScan(emptyState(), following, fans, counts, 1);
  const next = finishScan(initial, following, fans, counts, 2);
  assert.deepEqual(next.events, []);
  assert.deepEqual(next.lost, {});
  assert.deepEqual(ids(lists(next).mutual), ['1']);
  assert.deepEqual(ids(lists(next).fan), ['2']);
  assert.deepEqual(ids(lists(next).noback), ['3']);
  assert.equal(next.users['1'].followsMe && next.users['1'].iFollow, true);
  assert.equal(following[0].followsMe || fans[0].iFollow, false);
  assert.deepEqual(next.history, [{ at: 2, n: 2 }]);
  assert.deepEqual(initial.history, [{ at: 1, n: 2 }]);
  assert.equal(next.gap, 0);
  const changed = finishScan(next, [user(1, { followsMe: true }), user(3)], [user(2)], { ...counts, followers: 1 }, 3);
  assert.deepEqual(changed.events, []);
  assert.deepEqual(ids(lists(changed).mutual), ['1']);
});

test('关注数不符保留未确认的旧关注，待完整核对再更新留存', () => {
  const initial = finishScan(emptyState(), [user(1)], [], { followers: 0, following: 1 }, 1);
  const base = finishScan(initial, [user(1)], [user(1)], { followers: 1, following: 1 }, 2);
  assert.deepEqual(base.events, [{ at: 2, type: 'in', id: '1' }]);
  const partial = finishScan(base, [], [user(1)], { followers: 1, following: 1 }, 8 * day);
  assert.equal(partial.followingDone, false);
  assert.equal(partial.followersDone, true);
  assert.deepEqual(partial.followingIds, ['1']);
  assert.equal(partial.users['1'].iFollow, true);
  assert.deepEqual(partial.retention, []);
  const complete = finishScan(partial, [], [user(1, { iFollow: true })], { followers: 1, following: 0 }, 9 * day);
  assert.deepEqual(complete.followingIds, []);
  assert.equal(complete.users['1'].iFollow, false);
  assert.deepEqual(complete.retention, [{ id: '1', at: 2, checkedAt: 9 * day, kept: true, blue: false, followed: false }]);
});

test('核实的取关只记录一次，普通粉丝需连续两次缺席确认', () => {
  const base = finishScan(emptyState(), [user(1)], [user(1), user(2)], { followers: 2 }, 1);
  const once = finishScan(base, [user(1)], [], { followers: 0 }, 2);
  assert.deepEqual(once.lost, { 1: { at: 2, confirmed: true }, 2: { at: 2, confirmed: false } });
  const twice = finishScan(once, [user(1)], [], { followers: 0 }, 3);
  assert.equal(twice.lost['2'].confirmed, true);
  assert.deepEqual(twice.events, ['1', '2'].map(id => ({ id, type: 'out', at: 2 })));
});
