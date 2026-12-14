import test from 'node:test';
import assert from 'node:assert/strict';
import { replyAngles } from '../src/lib/comments.js';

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
