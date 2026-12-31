import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/lib/relations.js';
import { idlePlan, overdue } from '../src/lib/stats.js';
import { finishScan } from '../src/lib/scan-merge.js';
import { cleanState, make, read } from '../src/lib/backup.js';

const day = 864e5, now = 100 * day;
const user = (id, options = {}) => ({ id: String(id), handle: 'u' + id, name: 'User ' + id, blue: false, ...options });
const scan = (s, mine, fans, at) => finishScan(s, mine, fans, { following: mine.length, followers: fans.length }, at);
const plan = s => idlePlan(s, { days: 7, now });
const blue = user(1, { blue: true });
const filler = () => Array.from({ length: 5000 }, (_, n) => ({ type: 'in', id: String(100 + n), at: now - 5000 + n }));

test('完整扫描新增 5,000 条动态后仍保护主动取关和本次关注起点，备份恢复按账号隔离', () => {
  const bob = user(2);
  let s = scan(R.emptyState(), [blue, bob], [blue], now - 30 * day);
  s = R.afterAction(s, '1', 'unfollow', now - 3 * day);
  s = R.afterAction(s, '2', 'unfollow', now - 2 * day);
  s = R.absorb(s, [{ id: '2', action: 'follow', at: now - day }], now);
  const fans = Array.from({ length: 5000 }, (_, n) => user(100 + n));
  s = scan(s, [bob], [...fans, blue], now);
  assert.equal(s.events.length, 5000);
  assert.ok(s.events.every(e => e.type === 'in'));
  const other = scan(R.emptyState(), [], [blue], now);
  const file = make({ state_7: s, state_8: other }, [], [], now);
  const restored = read(JSON.stringify(file)).accounts;
  assert.deepEqual(restored[7].followHistory, s.followHistory);
  assert.deepEqual(plan(restored[8]).follow, ['1']);
  for (const state of [s, restored[7]]) {
    assert.deepEqual(plan(state), { follow: [], unfollow: [], blueLeft: 0, outLeft: 0 });
    assert.deepEqual(R.since(state, '2', true), { at: now - day, exact: true });
    assert.deepEqual(overdue(state, 7, now + 6 * day - 1), []);
    assert.deepEqual(overdue(state, 7, now + 6 * day).map(u => u.id), ['2']);
  }
});

test('资料被清理后仍不回关；锁号申请不会取消保护，重新关注成功才重新计时', () => {
  let s = scan(R.emptyState(), [blue], [], now - 9 * day);
  s = R.absorb(s, [{ id: '1', action: 'unfollow', at: now - day }], now);
  s.events.push(...filler());
  s = R.applyFollowers(s, [], { complete: true, now });
  assert.equal(s.users['1'], undefined);
  assert.equal(s.met['1'], undefined);
  s = scan(s, [], [{ ...blue, locked: true }], now + 1);
  assert.deepEqual(plan(s).follow, []);
  const guard = s.followHistory['1'];
  s = R.afterAction(s, '1', 'follow', now + 2);
  assert.deepEqual(s.followHistory['1'], guard);
  assert.deepEqual(cleanState(s).followHistory['1'], guard);
  s = scan(s, [], [blue], now + 3);
  assert.deepEqual(plan(s).follow, []);
  s = R.afterAction(s, '1', 'follow', now + 4);
  assert.deepEqual(s.followHistory['1'], { at: now + 4, type: 'follow' });
  assert.deepEqual(R.lists(s).mutual.map(u => u.id), ['1']);
  s = R.afterAction(s, '1', 'unfollow', now + 5);
  assert.deepEqual(plan(s).follow, []);
  assert.deepEqual(R.since(s, '1', true), null);
});

test('迟到的时间线关注不覆盖之后的取关；以操作时的锁号状态识别申请与重新关注', () => {
  const base = scan(R.emptyState(), [blue], [blue], now - 30 * day);
  const dropped = R.afterAction(base, '1', 'unfollow', now - day);
  const action = (at, locked) => ({ id: '1', at, action: 'follow', user: { ...blue, locked } });
  const stale = R.absorb(dropped, [action(now - 2 * day, false)], now);
  assert.deepEqual(stale, dropped);
  const pending = R.absorb(stale, [action(now, true)], now);
  assert.deepEqual(pending.followHistory, dropped.followHistory);
  assert.deepEqual(pending.events, dropped.events);
  assert.equal(pending.users['1'].requested, true);
  assert.equal(dropped.users['1'].locked, undefined);
  const followed = R.absorb(pending, [action(now + 1, false)], now + 2);
  assert.equal(followed.users['1'].requested, false);
  assert.deepEqual(R.since(followed, '1', true), { at: now + 1, exact: true });
});

test('旧名册从完整名单或明确关注事件恢复，只有初次见面则等下一次实际确认', () => {
  const old = scan(R.emptyState(), [blue, user(2), user(3)], [], now - 20 * day);
  delete old.followHistory;
  old.followingAt = now - day;
  old.events = [{ id: '2', at: now - 8 * day, type: 'follow' }, { id: '3', at: now - 1, type: 'follow' }];
  assert.deepEqual(plan(old).unfollow, ['2']);
  assert.deepEqual(R.since(old, '1', true), { at: now - day, exact: false });
  assert.deepEqual(R.withGap(old).followHistory['1'], { at: now - day, type: 'seen' });
  assert.equal(old.followHistory, undefined);
  old.followingAt = 0;
  assert.deepEqual(R.since(old, '1', true), null);
  assert.deepEqual(plan(cleanState(old)).unfollow, ['2']);
  const partial = R.applyFollowing(old, [user(2)], { complete: false, now });
  assert.deepEqual(plan(partial).unfollow, []);
  const checked = scan(partial, [blue, user(2), user(3)], [], now);
  assert.deepEqual(R.since(checked, '1', true), { at: now, exact: false });
  assert.deepEqual(plan(checked).unfollow, ['2']);
});

test('旧动态已满时不自动回关历史不明的旧粉，后续新粉仍可回关，旧备份先迁移再裁剪', () => {
  const old = scan(R.emptyState(), [], [blue], now - 30 * day);
  delete old.followHistory;
  old.events = filler();
  assert.deepEqual(plan(old).follow, []);
  const checked = scan(old, [], [blue, user(2, { blue: true })], now);
  assert.deepEqual(plan(checked).follow, ['2']);
  old.events.unshift({ id: '8', type: 'unfollow', at: now - 10 * day });
  const restored = cleanState(old);
  assert.equal(restored.events.length, 5000);
  assert.equal(restored.followHistory['8'].type, 'unfollow');
  const reappeared = scan(restored, [], [user(8, { blue: true })], now);
  assert.deepEqual(plan(reappeared).follow, []);
});

test('从完整关注名单消失后不立即自动回关，再次出现从确认当天算；局部缺席不改变起点', () => {
  const old = scan(R.emptyState(), [blue], [blue], now - 30 * day);
  const partial = R.applyFollowing(old, [], { complete: false, now: now - day });
  assert.deepEqual(R.since(partial, '1', true), { at: now - 30 * day, exact: false });
  const gone = scan(partial, [], [blue], now - day);
  assert.deepEqual(plan(gone).follow, []);
  const back = scan(gone, [blue], [], now);
  assert.deepEqual(R.since(back, '1', true), { at: now, exact: true });
  assert.deepEqual(plan(back).unfollow, []);
});

test('备份保护字段只接收有效编号与动作；损坏、缺失或过旧时不能提前操作', () => {
  const old = scan(R.emptyState(), [user(2)], [blue], now - 30 * day);
  old.followHistory = { x: { at: 1, type: 'follow' }, 1: { at: -1, type: 'follow' }, 2: { at: 1, type: 'bad' } };
  const restored = cleanState(old);
  assert.deepEqual(Object.keys(restored.followHistory), ['1', '2']);
  assert.deepEqual([plan(restored).follow, plan(restored).unfollow], [[], []]);
  old.followHistory = { 2: { at: now - 20 * day, type: 'seen' } };
  old.events = [{ id: '1', at: now - 2 * day, type: 'unfollow' }, { id: '2', at: now - day, type: 'follow' }];
  const fixed = cleanState(old);
  assert.deepEqual([plan(fixed).follow, plan(fixed).unfollow], [[], []]);
});
