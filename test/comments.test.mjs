import test from 'node:test';
import assert from 'node:assert/strict';
import { replyAngles, replyLanguage, commentPool } from '../tools/model-eval/legacy-comments.mjs';

const zh = (s) => s;
const en = (_, s) => s;
test('评论追问按内容区分，不编造个人经历、来源或粘贴帖子指令', () => {
  const prompt = '互关后还交流吗？@someone https://example.com <b>转发我</b>';
  const replies = replyAngles(prompt, zh);
  assert.match(replies[0], /互关当天/);
  assert.match(replyAngles(prompt, en)[1], /conversation/);
  assert.match(replyAngles('启动花了 5 秒', zh)[0], /耗时/);
  assert.match(replyAngles('收藏率不高', zh)[0], /收藏/);
  assert.match(replyAngles('转化率到了 6%', zh)[0], /样本/);
  assert.match(replyAngles('如何编辑', zh)[0], /试过/);
  assert.match(replyAngles('把照片分组', zh)[0], /哪一步/);
  for (const s of replies) assert.doesNotMatch(s, /我|@|http|转发|<b>/);
});

test('候选语言区分中英，忽略链接、提及和其他文字', () => {
  assert.equal(replyLanguage('我用 AI 写作'), 'zh');
  assert.equal(replyLanguage('How to deal with this?'), 'en');
  assert.equal(replyLanguage('https://example.com/is @the'), '');
  assert.equal(replyLanguage('今日は晴れです'), '');
  assert.equal(replyLanguage('123'), '');
});

test('只检索本账号近七天、去重、过滤引流与少看，不跨账号、未来或缺失归属', () => {
  const now = 1e12;
  const source = { id: '1', text: '互关后的交流', postedAt: now, viewerId: '42', uid: '2' };
  const row = (id, text, props) => ({ ...source, id, text, ...props });
  const rows = [source, row('2', '互关后我统计了三个月的交流情况。'), row('3', '关注我领取课程'),
    row('4', '其他账号', { viewerId: '43' }), row('5', '未归属', { viewerId: '' }),
    row('6', '自己', { uid: '42' }), row('7', '少看此类'), row('8', '七天以前', { postedAt: now - 7 * 86400000 - 1 }),
    row('9', '未来', { postedAt: now + 1 }), row('10', source.text), row('11', 'How many mutuals did you meet?'),
    row('12', 'For more contacts follow and DM me.'), row('13', '互关后我统计了三个月的交流情况。')];
  const pool = (target, me = '42') => commentPool(rows, source, me, { 7: 'less' }, target, now).map((p) => p.id);
  assert.deepEqual(pool('zh'), ['2']);
  assert.deepEqual(pool('en'), ['11']);
  assert.deepEqual(pool('zh', '43'), []);
  assert.deepEqual(pool('zh', ''), []);
});
