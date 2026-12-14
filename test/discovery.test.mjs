import test from 'node:test';
import assert from 'node:assert/strict';
import { discover, ideas } from '../src/lib/discovery.js';
import { hotPosts } from '../src/lib/heat.js';

const now = Date.UTC(2026, 11, 12);
const post = (id, text, extra = {}) => ({ viewerId: 'self', uid: 'u' + id, id: String(id), text, postedAt: now - 1000, ...extra });
const read = (posts, opts) => discover(posts, { me: 'self', now, ...opts });
const ids = (rows) => rows.map((r) => r.post.id);
const review = '互关 30 天后，我统计了最早认识的 100 个账号。到今天还互相回复的只有 7 个。';

test('值得读：不丢低曝光实测，交换请求收起，空洞高曝光帖不补位', () => {
  const rows = [
    post(1, '互 ＦＯ 互 fo！今天再认识 50 个新朋友，秒回关。', { views: 100000 }),
    post(2, '中文區的推友集合！互關互讚，有關必回，評論區留下你的帳號。', { views: 80000 }),
    post(3, '在线的朋友扣个 1，认识一下！', { views: 60000 }),
    post(4, review, { views: 20, bookmarks: null }),
    post(5, '10 个绝世技巧！https://example.org', { views: 50000, bookmarks: 10000 }),
    post(6, '拍黑猫时先让它转向窗户，再调整曝光。', { views: 5 }),
    post(7, '做了 6 次用户访谈，发现原来的问题根本问错了。关注我，继续分享。'),
  ];
  assert.deepEqual(hotPosts(rows, { now }).slice(0, 3).map((p) => p.id), ['1', '2', '3']);
  const result = read(rows);
  assert.equal(result.total, 7);
  assert.deepEqual(ids(result.hidden).sort(), ['1', '2', '3']);
  assert.deepEqual(ids(result.items).sort(), ['4', '6', '7']);
});

test('值得读：上下文缺失、反讽、带实质内容的互关讨论不直接判为社交邀请', () => {
  const rows = ['truncated', 'quoted', 'hasMedia', 'replyToPost'].map((key, i) => post(i, '互关互赞', { [key]: true }));
  rows.push(post(4, '“互关互赞，有关必回”，真是好一个交友平台。'), post(5, '别再互关互赞了。'),
    post(6, '互关后怎么判断一个人是不是真的在和你交流？'), post(7, '互關滿 30 天後，我統計了取關率和留存率。'));
  const r = read(rows);
  assert.deepEqual(r.hidden, []);
  assert.ok(ids(r.items).includes('6'));
  assert.ok(ids(r.items).includes('7'));
});

test('值得读：时间、账号与来源边界，按 ID 去重，不把先前登录账号的问题带到当前账号', () => {
  const main = post(1, review);
  const old = post(2, '互关后怎么判断是否还有互动？', { postedAt: now - 25 * 3600e3 });
  const rows = [main, main, old, ...['', undefined, 'other'].map((viewerId, i) => post(i + 3, old.text, { viewerId, replyToPost: '1' })),
    post(6, review, { uid: 'self' }), post(7, review, { postedAt: now + 1 })];
  const r = read(rows);
  assert.equal(r.total, 1);
  assert.equal(r.items[0].post, main);
  assert.equal(r.items[0].question, null);
  assert.equal(r.items[0].related, null);
  assert.equal(read(rows, { hours: 72 }).total, 2);
});

test('值得读：先筛主题再排，不受原曝光榜前 100 条限制，支持简繁、大小写和自定义词', () => {
  const rows = Array.from({ length: 120 }, (_, i) => post(i, '在线扣 1，互关互赞！', { views: 1e5 }));
  rows.push(post(200, '我實測了三個開源模型，發現 Qwen 在同一批輸入上快了 15%。'));
  for (const topic of ['AI 工具', '开源项目', 'qWeN', '开源 模型']) assert.deepEqual(ids(read(rows, { topic }).items), ['200']);
  assert.deepEqual(read(rows, { topic: '摄影与设计' }).items, []);
});

test('值得读：限制同一作者、近重复与总数，不吞掉共享来源的不同实测', () => {
  const links = ['https://example.org/review?utm_source=abc'];
  const rows = [post(1, review, { links }), post(2, '转发：' + review, { links: ['https://example.org/review#title'] }),
    post(3, '我也实测了一个月，结果完全相反。互关的 50 人中有 40 人还在交流。', { links }),
    post(4, '先关掉闪光灯，再把黑猫抱到窗边。', { uid: 'u1' })];
  const r = read(rows, { feedback: { 1: 'useful' } });
  assert.deepEqual(ids(r.items), ['1']);
  assert.equal(r.duplicates, 1);
  assert.equal(r.items[0].related, rows[2]);
  const many = Array.from({ length: 25 }, (_, i) => post(100 + i, '我做了 ' + i + ' 轮测试，结果比上次慢了 ' + i + ' 秒。'));
  assert.equal(read(many).items.length, 10);
  assert.equal(read(many, { limit: 3 }).items.length, 3);
  assert.equal(read(many, { limit: 0 }).items.length, 0);
});

test('值得读：有原文才匹配，直接回复优先，泛泛疑问不冒充同题', () => {
  const p = post(1, '我给插件删掉了注册页，发现新用户都卡在第一次导入。');
  const ask = post(2, '插件第一次导入需要先注册吗？');
  const direct = post(3, '有试过跳过登录步骤吗？', { replyToPost: '1' });
  const noise = post(4, '我给插件换了配色，你们觉得怎么样？');
  assert.equal(read([p, ask]).items.find((x) => x.post === p).question, ask);
  assert.equal(read([p, ask, direct]).items.find((x) => x.post === p).question, direct);
  assert.equal(read([p, noise]).items.find((x) => x.post === p).question, null);
  assert.equal(read([p, ask], { feedback: { 2: 'less' } }).items[0].question, null);
  assert.equal(read([p, { ...direct, text: '' }]).items[0].question, null);
});

test('值得读：用户反馈可恢复，可修改排序，不修改输入或跨作者连坐', () => {
  const rows = Object.freeze([Object.freeze(post(1, review)), Object.freeze(post(2, '互关互赞，有关必回！'))]);
  const r = read(rows, { feedback: { 1: 'less', 2: 'restore' } });
  assert.deepEqual(ids(r.items), ['2']);
  assert.deepEqual(ids(r.hidden), ['1']);
  assert.deepEqual(ids(read(rows).hidden), ['2']);
  assert.equal(read(rows, { feedback: { 1: 'useful' } }).items[0].reason, '你标记为有用');
});

test('灵感：三个双语角度，保留真实问题线索，缺正文时不编造内容', () => {
  const p = post(1, review), q = post(2, '@example 怎么看七天留存？ https://t.co/a');
  for (const lang of ['zh', 'en']) {
    const list = ideas(p, q, lang);
    assert.equal(new Set(list.map((i) => i.title)).size, 3);
    assert.ok(list.every((i) => i.title && i.action));
    assert.match(list[0].title, /七天留存/);
    assert.doesNotMatch(JSON.stringify(list), /@example|https:/);
    assert.match(list[0].action, lang === 'en' ? /[a-z]+/ : /[一-龥]/);
    assert.doesNotMatch(JSON.stringify(ideas(post(3, ''), null, lang)), /undefined|null|七天留存/);
  }
});

test('值得读：真实步骤可无教程标题，讨论和引流不混排，未知帖子不凭关键词判定', () => {
  const rows = [
    post(1, '把录音转成文字，再按食材合并数量，最后人工核对单位。'),
    post(2, '我按近一周使用频率分组，关掉了最少用的三个功能。'),
    post(3, 'I switched to a smaller model and measured the peak memory again.'),
    post(4, '实测十款 AI 工具，关注后私信领取！'),
    post(5, '你们试过哪些插件？'),
    post(6, '互关的人里，七天后只剩 8 个还在认真回复。'),
    post(7, '摄影教程 https://example.org'),
  ];
  const r = read(rows);
  assert.deepEqual(ids(r.items).sort(), ['1', '2', '3', '5', '6']);
  assert.deepEqual(ids(r.hidden), ['4']);
});

test('值得读：少看此类降低同主题权重，清空反馈后恢复，仍允许同一作者其他主题', () => {
  const first = post(1, '我实测了三个 AI 模型的加载速度。');
  const other = post(2, '我统计了七天内的新增粉丝和取关比例。', { uid: 'u3' });
  const past = post(3, '这是我昨天收藏的 AI 工具。');
  const rows = [first, other, past];
  assert.equal(read(rows).items[0].post, first);
  const r = read(rows, { feedback: { 3: 'less' } });
  assert.equal(r.items[0].post, other);
  assert.deepEqual(ids(r.hidden), ['3']);
  assert.equal(read(rows).items[0].post, first);
});

test('值得读：已写略降，同质量时给新题目机会', () => {
  const a = post(1, '实测两台电脑的编译耗时，差距一倍。');
  const b = post(2, '我对比了自然光和闪光灯下的明暗变化。');
  assert.equal(read([a, b]).items[0].post, a);
  assert.equal(read([a, b], { written: new Set(['1']) }).items[0].post, b);
});

test('值得读：可信名单可为新作者留两席，没有合格新作者时不占位', () => {
  const known = Array.from({ length: 30 }, (_, i) => post(100 + i, '我做了 ' + i + ' 轮测试，结果比上次慢了 ' + i + ' 秒。'));
  const following = new Set(known.map((p) => p.uid));
  const outside = [post(1, '拍黑猫时先让它转向窗户，再调整曝光。'), post(2, '我妈说家里最需要的是一张买菜清单。')];
  const rows = [...known, ...outside];
  assert.equal(read(rows).items.filter((r) => !following.has(r.post.uid)).length, 0);
  const picks = read(rows, { following }).items;
  assert.equal(picks.length, 10);
  assert.deepEqual(ids(picks).slice(-2), ['1', '2']);
  assert.equal(read([...known, post(3, '在线互关')], { following }).items.length, 10);
});

test('灵感标题：互关复盘用具体问题，通用模板优先使用完整分句', () => {
  const prompts = ideas(post(1, review));
  assert.match(prompts[0].title, /多少人/);
  assert.match(prompts[1].title, /第一句/);
  assert.match(prompts[2].title, /不熟/);
  assert.ok(prompts.every((x) => !x.title.includes('…') && x.title.length <= 24));
  const article = post(2, '我换掉了注册页，统计完连续三周的导入率后才知道问题的根源。');
  const titles = ideas(article).map((x) => x.title);
  assert.ok(titles.every((s) => s.includes('我换掉了注册页') && !s.includes('…')));
  assert.ok(ideas(post(3, review), null, 'en').every((x) => /^[A-Z]/.test(x.title)));
});
