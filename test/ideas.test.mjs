import assert from 'node:assert/strict';
import test from 'node:test';
import { make, read } from '../src/lib/backup.js';
import { ideas } from '../src/lib/discovery.js';
import { filterIdeas, ideaLibrary, ideaMatches, linkAndNotes } from '../src/lib/ideas.js';
import { normalizeReading } from '../src/lib/reading.js';
import { cleanTrail } from '../src/lib/trail.js';

const now = 1_800_000_000_000, day = 864e5;
const idea = (id, title, extra) => ({ id, title, at: now, ...extra });
const trail = (id, text, extra) => ({ id, text, handle: 'author' + id, seenAt: now - day, ...extra });
const ids = rows => rows.map(r => r.id);

test('专题沿用阅读备份开关，旧选题进入未分类，不写入足迹正文、作者和查询', () => {
  const saved = { reading_1: { ideas: [
    idea('1', '第一条', { folder: '  独立\n  开发 ', note: '自己的笔记', text: '原文摘录', handle: 'alice', query: '检索词' }),
    idea('2', '旧选题'), idea('3', '第三条', { folder: '超'.repeat(100) }), idea('4', '第四条', { folder: {} }),
  ] } };
  const noNotes = make(saved, [], [], now);
  assert.doesNotMatch(JSON.stringify(noNotes), /独立|自己的笔记/);
  const backup = make(saved, [], [], now, [], true);
  assert.doesNotMatch(JSON.stringify(backup), /原文摘录|alice|检索词/);
  const rows = read(JSON.stringify(backup)).readings['1'].ideas;
  assert.deepEqual(rows.map(i => i.folder), ['独立 开发', '', '超'.repeat(60), '']);
  assert.equal(rows[0].note, '自己的笔记');
});

test('只合并已收藏或有关联灵感的帖子，按原帖去重，排除其他账号、过期和无归属的在火数据', () => {
  const { ideas: notes } = normalizeReading({ ideas: [
    idea('1', '按月付费', { folder: '定价', note: '我喜欢买断' }), idea('2', '旧选题', { written: true }),
  ] });
  const items = cleanTrail({ items: [
    trail('1', '月付', { saved: true }), trail('2', '过期', { seenAt: now - 31 * day }),
    trail('3', '已收藏', { saved: true, seenAt: now - 31 * day }), trail('4', '普通足迹'), trail('5', '晚些回', { later: true }),
  ] }, true, now).items;
  const hot = (id, viewerId, text, postedAt = now) => ({ id, viewerId, text, postedAt, handle: 'author' + id });
  const rows = ideaLibrary(notes, items, [hot('1', '7', '月付还是买断'), hot('2', '8', '其他账号'),
    hot('2', '', '无归属'), hot('2', '7', '过期', now - 30 * day), hot('2', '7', '未来', now + 1)], '7', now);
  assert.deepEqual(ids(rows), ['1', '2', '3']);
  assert.equal(rows[0].post.text, '月付还是买断');
  assert.ok(!rows[1].post);
  assert.deepEqual(ids(filterIdeas(rows, '买断 @AUTHOR1', '', null)), ['1']);
  assert.deepEqual(ids(filterIdeas(rows, '', 'open', '定价')), ['1']);
  assert.deepEqual(ids(filterIdeas(rows, '', 'done', '')), ['2']);
  assert.deepEqual(ids(filterIdeas(rows, '', 'saved', null)), ['1', '3']);
  assert.deepEqual(ids(filterIdeas(rows, '', '', '')), ['2', '3']);
  assert.equal(linkAndNotes(rows.slice(0, 2)), 'https://x.com/i/status/1\n我喜欢买断\n\nhttps://x.com/i/status/2');
});

test('找相似支持跨专题，忽略当前帖、无效语义结果和未收藏的数据，保留同专题线索', () => {
  const rows = ideaLibrary([
    idea('1', '产品定价', { folder: '独立开发' }), idea('2', '商店定价', { folder: '增长' }),
    idea('3', '评论区答疑', { folder: '独立开发' }), idea('4', '收费策略'),
  ], [trail('5', '定价', { saved: true }), trail('6', '产品定价')], [], '7', now);
  const plan = ideaMatches(rows[0], rows);
  assert.deepEqual(ids(plan.posts), ['2', '3', '4', '5']);
  assert.deepEqual(plan.rank().map(m => m.row.id).sort(), ['2', '3', '5']);
  const ranked = plan.rank([{ id: '6', score: .99 }, { id: '1', score: .9 }, { id: '4', score: .8 }, { id: '3', score: .2 }]);
  assert.deepEqual(ranked.map(m => m.row.id).sort(), ['2', '3', '4', '5']);
  assert.equal(ranked.find(m => m.row.id === '4').reason, 'similar');
  assert.equal(ranked.find(m => m.row.id === '3').reason, 'folder');
});

test('共用写作角度不会让早餐、猫碗等无关收藏误命中产品定价', () => {
  const inputs = ['插件定价可以先试买断，统计付费用户留存。', '独立开发的定价，买断或订阅？',
    '猫咪更喜欢浅碗还是深碗？', '早餐做馄饨真方便！', '婴儿床应挑选硬床垫。', '为什么蓝鲸这么大？', '日式拉面汤底怎么熬？'];
  for (const language of ['zh', 'en']) {
    for (const index of [0, 1, 2]) {
      const rows = inputs.map((text, i) => {
        const { title, action } = ideas({ text }, null, language)[index];
        return { id: String(i), idea: { title, note: action }, post: { text } };
      });
      assert.deepEqual(ideaMatches(rows[0], rows).rank().map(m => m.row.id), ['1'], language + ' ' + index);
    }
  }
});

test('整帖自动提取线索时不按孤立的数字、代词和英文虚词匹配', () => {
  for (const texts of [
    ['我把插件定价页改成 3 档，推荐给用户的版本只有一个。', '独立产品定价实测，小团队建议买断。',
      '跑步 3 年只买过两双鞋。', '我把猫粮换回原来的品牌，主子终于肯吃了。', '推荐一家广州夜宵店。'],
    ['What is the best pricing model for a desktop app?', 'Pricing an indie desktop app, monthly or yearly?',
      'A tortoise is a slow animal.', 'Read this to learn cooking tricks.'],
  ]) {
    const rows = texts.map((text, i) => ({ id: String(i), post: { text } }));
    assert.deepEqual(ideaMatches(rows[0], rows).rank().map(m => m.row.id), ['1']);
  }
});
