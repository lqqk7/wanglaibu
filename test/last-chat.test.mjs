import test from 'node:test';
import assert from 'node:assert/strict';
import { lastChat, latestReply, chatId, POST_KEEP } from '../src/lib/last-chat.js';

const now = 1_800_000_000_000, viewer = '1000000000000000001', uid = '1000000000000000002';
const post = (id, mine, replyToPost, extra) => ({
  viewerId: viewer, uid: mine ? viewer : uid, id, postedAt: now - 10 + Number(id),
  text: '原文' + id, replyTo: mine ? uid : viewer, replyToPost, ...extra,
});
const leaf = { id: '4', at: now - 6, mine: true };
function read(rows, { detail = true, last = leaf, calls = [] } = {}) {
  return lastChat(viewer, uid, last, async id => {
    calls.push(id);
    return rows.find(row => row.id === id);
  }, detail, now);
}

test('收发取最新，同秒按精确的大整数编号排序，拒绝非字符串和非法编号', () => {
  const a = { id: viewer, at: 5 }, b = { id: uid, at: 5 };
  assert.equal(latestReply(a, b), b);
  assert.equal(latestReply(b, a), b);
  assert.equal(latestReply(null, a), a);
  assert.equal(latestReply(b, null), b);
  assert.equal(latestReply({ ...b, at: 4 }, a), a);
  for (const id of [null, {}, 42, 1n, ['42'], '-1', '1/2', '1'.repeat(26)]) assert.equal(chatId(id), false);
});

test('最多三句，按直接父链排列，双方身份按 uid 判定，忽略夹在中间的无关帖', async () => {
  const rows = [post('3', false, '2'), post('1', false, ''), post('2', true, '1'),
    post('4', true, '3', { text: 'x'.repeat(800) }), post('5', false, '3')];
  const calls = [];
  const data = await read(rows, { calls });
  assert.equal(data.kind, 'chat');
  assert.deepEqual(calls, ['4', '3', '2']);
  assert.deepEqual(data.lines.map(x => [x.id, x.mine]), [['2', true], ['3', false], ['4', true]]);
  assert.equal(data.lines[2].truncated, true);
  assert.equal(data.lines[2].text.length, 600);
  calls.length = 0;
  assert.deepEqual(await read(rows, { detail: false, calls }), { uid, kind: 'chat' });
  assert.deepEqual(calls, ['4', '3']);
});

test('单向回复可带原帖，缺父帖、第三方、自回、循环、未来上文或跨账号均不会拼接', async () => {
  const top = post('4', true, '3');
  const parent = post('3', false, '', { replyTo: '' });
  const result = await read([top, parent]);
  assert.equal(result.kind, 'reply');
  assert.deepEqual(result.lines.map(x => x.id), ['3', '4']);
  for (const patch of [{ uid: '42' }, { uid: viewer }, { viewerId: '' }, { viewerId: '42' },
    { postedAt: now }, { postedAt: now - POST_KEEP }, { text: '' }, { id: '1' }]) {
    const data = await read([top, { ...parent, ...patch }]);
    assert.equal(data.kind, 'reply');
    assert.deepEqual(data.lines.map(x => x.id), ['4']);
  }
  for (const id of ['', '4', undefined]) {
    const data = await read([{ ...top, replyToPost: id }, parent]);
    assert.deepEqual(data.lines.map(x => x.id), ['4']);
  }
  const cycle = await read([top, post('3', false, '4')]);
  assert.deepEqual(cycle.lines.map(x => x.id), ['3', '4']);
});

test('有日志无正文、正文归属冲突或超过 30 天时只返回该条回复时间和编号', async () => {
  const top = post('4', true, '3');
  for (const patch of [{ postedAt: now - 7 }, { viewerId: '' }, { uid }, { replyTo: '3' }, { text: ' ' }]) {
    const data = await read([{ ...top, ...patch }, post('3', false, '2')]);
    assert.deepEqual(data, { kind: 'reply', lines: [leaf] });
  }
  const calls = [], last = { ...leaf, at: now - POST_KEEP };
  assert.deepEqual(await read([top], { last, calls }), { kind: 'reply', lines: [last] });
  assert.deepEqual(calls, []);
  assert.deepEqual(await read([]), { kind: 'reply', lines: [leaf] });
  assert.equal(await read([], { last: null }), null);
  assert.equal(await read([], { last: { ...leaf, at: now + 1 } }), null);
  assert.equal(await read([], { last: { ...leaf, id: 'bad' } }), null);
});

test('对方最新回复的发送者和被回复者不颠倒，截断标记和原文保留', async () => {
  const last = { id: '3', at: now - 7, mine: false };
  const data = await read([post('3', false, '2', { text: '<img> &\n😀', truncated: true }), post('2', true, '1')], { last });
  assert.deepEqual(data.lines.map(x => x.mine), [true, false]);
  assert.deepEqual(data.lines[1], { ...last, text: '<img> &\n😀', truncated: true });
});
