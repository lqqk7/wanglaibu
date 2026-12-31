import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryClues, memoryScope, previewRanks, recallPosts } from '../src/lib/recall.js';
import { filterTrail, cleanTrail } from '../src/lib/trail.js';

const make = (id, text, handle = 'author' + id) =>
  ({ id: String(id), text, handle, name: '', types: [], seenAt: 10000 - id });
const find = (items, value, ranks) => {
  const clues = memoryClues(value);
  return recallPosts(memoryScope(items, clues), clues, ranks);
};

test('找单字和多字中文线索，保留显式分开的单个汉字，完整命中优先', () => {
  const items = [make(1, '换个水碗，家里更干净'), make(2, '这只狗竟然把猫的水碗打翻了'), make(3, '小狗散步')];
  assert.deepEqual(memoryClues('猫　狗').terms, ['猫', '狗']);
  assert.deepEqual(find(items, '猫 狗')[0].hits, ['猫', '狗']);
  assert.equal(find(items, '猫 水碗')[0].post.id, '2');
  assert.equal(find(items, '猫、狗')[0].post.id, '2');
  assert.deepEqual(find(items, '@Author1 猫 狗'), []);
  assert.equal(memoryClues('这个东西怎么卖').terms.includes('卖'), false);
});

test('全词匹配排在语义候选前，原句仍优先，语义分不改变完整词命中的分类', () => {
  const items = [make(1, '订阅还是买断？'), make(2, '只买断了一个版本，后来改了定价'), make(3, '定价 买断'), make(4, '长期付费')];
  const matches = find(items, '定价 买断', [{ id: '1', score: .8 }, { id: '4', score: .79 }, { id: '2', score: .75 }]);
  assert.deepEqual(matches.map(m => [m.post.id, m.reason]), [['3','literal'], ['2','all'], ['1','similar'], ['4','similar']]);
  assert.equal(find(items.slice(0, 2), '定价 买断', [{ id: '1', score: .8 }])[0].post.id, '2');
});

test('输入分隔的中文短词要保留完整线索。较新但只命中一半的候选不能压过完整命中', () => {
  const examples = [
    ['定价 买断', '两个客户想买断，我把定价方式改成一次性收费。', '如何定价还得看需求。'],
    ['水碗 打翻', '又把水碗打翻了', '把酱油瓶打翻了'],
    ['吐槽 开发', '最近做独立开发的吐槽', '代码开发进度'],
    ['离谱 互粉', '互粉数据离谱', '离谱的价格'],
    ['买断 订阅', '从订阅改成买断', '订阅收费'],
    ['设计 折叠', '折叠的设计细节', '设计原型'],
    ['书签 丢失', '丢失的书签', 'VPN书签'],
    ['吐槽 互粉', '朋友都在吐槽互粉', '卖衣服'],
    ['Chrome 续扫', '不关闭Chrome也可续扫', 'Chrome官网'],
    ['定价 关键词', '列出用户检索的关键词后再讨论定价', '定价原则'],
  ];
  for (const [query, target, other] of examples) {
    const result = find([make(1, other), make(2, target)], query)[0];
    assert.equal(result?.post.id, '2', query);
    for (const word of query.toLowerCase().split(' ')) assert.ok(result.hits.includes(word), word);
  }
});

test('按大意查找时 @用户名 整名限定作者，大小写、全角和同名正文不混淆', () => {
  const list = [make(1, '@lin 价格', 'lin_other'), make(2, '价格', 'Lin'), make(3, 'hello', 'other')];
  assert.deepEqual(find(list, '＠Ｌｉｎ 价格', [{ id: '1', score: .98 }]).map(r => r.post.id), ['2']);
  assert.deepEqual(find(list, '@lin').map(r => r.post.id), ['2']);
  assert.deepEqual(find(list, '@unknown'), []);
  assert.equal(memoryClues('a@example.com').authors.size, 0);
  assert.deepEqual([...memoryClues('@lin @other').authors], ['lin', 'other']);
});

test('字面结果优先，限制语义补充数量和低分候选，不能带入范围外的帖子', () => {
  const list = Array.from({ length: 11 }, (_, i) => make(i + 1, i ? '用热水冲泡' : '绿茶'));
  const ranks = [{ id: '100', score: 1 }, { id: '2', score: NaN }, { id: '3', score: .79 }, { id: '4', score: .65 }];
  const result = find(list, '绿茶', ranks);
  assert.deepEqual(result.map(r => [r.post.id, r.reason]), [['1','literal'],['3','similar']]);
  assert.equal(find(list, '红茶', list.map(p => ({ id:p.id, score:.6 }))).length, 5);
  assert.equal(find(list, '红茶', [{ id: '5', score:.47 }]).length, 0);
  assert.deepEqual(find(list, '没刷到的东西'), []);
});

test('大意检索接受跨月收藏，过滤掉过期足迹，支持昵称、英文和当前范围的日期类型筛选', () => {
  const day = 864e5, now = Date.now();
  const { items } = cleanTrail({ items: [
    { ...make(1, 'A small app'), seenAt: now - 90 * day, saved: true, name: '老张', types: ['photo'] },
    { ...make(2, 'A small app'), seenAt: now - 90 * day },
    { ...make(3, '今天的照片'), seenAt: now - 50 },
  ] }, true, now);
  assert.equal(find(items, '老张')[0].post.id, '1');
  assert.deepEqual(find(items, 'SMALL APP').map(r => r.post.id), ['1']);
  const selected = filterTrail(items, { search:'', tab:'saved', kind:'photo', period:'week' });
  assert.deepEqual(find(selected, '老张', [{ id:'1', score:.94 }]), []);
  assert.ok(memoryClues(Array.from({length:150}, (_,i) => 'term'+i).join(' ')).terms.length <= 20);
});

test('分批预览只保留五个有效高分结果，顺序与全量排序一致，后续批次不改动前一份预览', () => {
  const rows = Array.from({ length: 2500 }, (_, i) => ({ id: String(i), score: (i % 100) / 100 }));
  let best = [];
  for (let i = 0; i < rows.length; i += 8) {
    best = previewRanks(Object.freeze(best), rows.slice(i, i + 8));
    assert.ok(best.length <= 5);
    assert.ok(best.every(p => p.score >= .52));
  }
  assert.deepEqual(best, [...rows].sort((a,b) => b.score - a.score).slice(0,5));
  assert.deepEqual(previewRanks([], [{score: NaN}, {score: Infinity}, {score: .47}]), []);
});
