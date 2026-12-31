import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/lib/relations.js';
import { finishScan } from '../src/lib/scan-merge.js';
import { relationshipAlertRows, relationshipAlerts } from '../src/lib/relationship-alerts.js';

const now = new Date(2026, 11, 30, 12).getTime(), day = 864e5;
const user = id => ({ id: String(id), name: 'User ' + id, handle: 'user' + id });
const scan = (s, mine, fans, age) => finishScan(s, mine.map(user), fans.map(user),
  { following: mine.length, followers: fans.length }, now - age * day);
const reply = (uid, n, age, out = false) => ({
  id: String(uid * 100 + n), me: '42', uid: String(uid), at: now - age * day, ...(out ? { direction: 'out' } : {}),
});
const active = id => [reply(id, 1, 9), reply(id, 2, 9, true), reply(id, 3, 8)];
const chat = id => [reply(id, 1, 4), reply(id, 2, 3, true), reply(id, 3, 2), reply(id, 4, 1, true)];
const rows = (state, replies = []) => relationshipAlerts({ state, viewerId: '42', replies, now });
const types = alerts => alerts.map(a => [a.u.id, a.type]);

function fixture() {
  const mine = [1, 2, 3, 5];
  let state = scan(R.emptyState(), mine, mine, 35);
  state.starred = { 1: now - 10 * day, 5: now - 10 * day };
  state = scan(state, mine, [], 6);
  state = scan(state, mine, [1, 2, 4], 5);
  return { state, viewerId: '42', now, replies: [...active(3), ...active(5), ...chat(4)] };
}

test('四类动态按记录倒序，特别关注优先，已有取消互关提示不重复', () => {
  const options = fixture();
  const watched = R.watchChanges(options.state, now);
  assert.deepEqual(types(watched), [['5', 'lost']]);
  const alerts = relationshipAlerts({ ...options, watched });
  assert.deepEqual(types(alerts), [['4', 'newContact'], ['1', 'starBack'], ['2', 'back'], ['3', 'activeLost']]);
  assert.deepEqual(types(relationshipAlerts(options)), types(alerts));
  assert.deepEqual([alerts[0].sent, alerts[0].received, alerts[1].leftAt, alerts[3].days], [2, 2, now - 6 * day, 2]);
  options.state.starred['2'] = now - 4 * day;
  assert.equal(relationshipAlerts(options).find(a => a.u.id === '2').type, 'back', '事后加星不提升之前的提醒');
  assert.deepEqual(relationshipAlerts({ ...options, viewerId: null }), []);
  assert.deepEqual(relationshipAlerts({ ...options, now: now + 8 * day }), []);
});

test('待确认的缺席被撤销后不算回归，缺少之前的离开证据时也不把新粉猜成回归', () => {
  let state = scan(R.emptyState(), [], [1], 10);
  state.starred['1'] = now - 8 * day;
  state = scan(state, [], [], 6);
  assert.deepEqual(rows(state, active(1)), []);
  state = scan(state, [], [1, 2], 5);
  assert.equal(state.events.some(e => e.id === '1'), false);
  assert.deepEqual(rows(state), []);
  state = scan(state, [], [], 4);
  state = scan(state, [], [], 3);
  state = scan(state, [], [1, 2], 2);
  assert.deepEqual(types(rows(state)), [['1', 'starBack'], ['2', 'back']]);
  state.events = state.events.filter(e => e.at >= now - 2 * day);
  assert.deepEqual(rows(state), []);
});

test('回归只报最近一次。已再次离开或只有一段临时缺席时不报', () => {
  let state = scan(R.emptyState(), [1], [1], 14);
  for (const age of [6, 4]) {
    state = scan(state, [1], [], age);
    state = scan(state, [1], [1], age - 1);
  }
  assert.equal(rows(state).length, 1);
  assert.equal(rows(state)[0].leftAt, now - 4 * day);
  state = scan(state, [1], [], 1);
  assert.deepEqual(rows(state), []);
});

test('近期互动需要跨日与足够回复，只有自己的单向回复、受限、主动取关或先失去再关注均不报取消互关', () => {
  let state = scan(R.emptyState(), [1], [1], 30);
  state = scan(state, [1], [], 2);
  assert.deepEqual(types(rows(state, active(1))), [['1', 'activeLost']]);
  assert.deepEqual(rows(state, active(1).slice(0, 2)), []);
  assert.deepEqual(rows(state, active(1).map(r => ({ ...r, at: now - day }))), []);
  assert.deepEqual(rows(state, active(1).map(r => ({ ...r, direction: 'out' }))), []);
  assert.deepEqual(rows(state, active(1).map(r => ({ ...r, at: r.at - 31 * day }))), []);
  const restricted = structuredClone(state);
  restricted.users['1'].notice = 'timeout';
  assert.deepEqual(rows(restricted, active(1)), []);
  state = R.afterAction(state, '1', 'unfollow', now - day);
  assert.deepEqual(rows(state, active(1)), []);
  state = R.afterAction(state, '1', 'follow', now);
  assert.deepEqual(rows(state, active(1)), []);
  state.starred['1'] = now - 20 * day;
  assert.deepEqual(R.watchChanges(state, now), []);
});

test('多次双向交流按帖子去重，同账号收发各两条，排除首扫基准、老对话、未来时间与历史缺口', () => {
  const initial = scan(R.emptyState(), [], [1], 6);
  assert.deepEqual(rows(initial, chat(1)), []);
  const state = scan(initial, [], [1, 2], 5);
  const replies = chat(2);
  const three = replies.slice(0, 3);
  assert.deepEqual(types(rows(state, [...replies, ...replies])), [['2', 'newContact']]);
  assert.deepEqual(rows(state, [...three, ...three]), []);
  for (const override of [{ me: '99' }, { uid: '42' }, { at: now + 1000 }, { direction: 'unknown' }, { id: '' }]) {
    assert.deepEqual(rows(state, [...three, { ...replies[3], ...override }]), []);
  }
  assert.deepEqual(rows(state, [...replies, reply(2, 8, 14)]), []);
  state.events.push(...Array.from({ length: 4999 }, () => ({ id: '3', at: now, type: 'in' })));
  assert.deepEqual(rows(state, replies), []);
});

test('今日动态支持中英文与个人详情入口，长列表分批展开', () => {
  const options = fixture();
  const original = globalThis.document;
  const opened = [];
  globalThis.document = {
    createElement: tag => ({ tag, children: [], append(...nodes) { this.children.push(...nodes); },
      before(...nodes) { this.added = nodes; }, remove() { this.removed = true; }, focus() { this.focused = true; } }),
  };
  try {
    for (const en of [false, true]) {
      const items = relationshipAlertRows({ ...options, en, openPerson: id => opened.push(id) });
      assert.equal(items.length, 4);
      assert.match(items[0].children[0].children[0].textContent, en ? /New contact/ : /新往来/);
      assert.match(items[1].children[0].children[0].textContent, /★ @user1/);
      assert.equal(items[1].children[1].textContent, en ? 'View' : '去看看');
      const more = items.at(-1);
      assert.match(more.textContent, en ? /More updates/ : /更多推友动态/);
      more.onclick();
      assert.ok(more.removed && more.added[0].focused);
      items[0].onclick();
      more.added[0].onclick();
    }
    assert.deepEqual(opened, ['4', '3', '4', '3']);
  } finally {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  }
});
