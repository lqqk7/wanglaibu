import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/lib/invites.js';

const reason = globalThis.wlbInviteReason;

test('清爽时间线只匹配完整的短邀约，能区分互关和报到交友', () => {
  for (const text of ['互关互赞，有关必回！', '互关互粉，留言必回。', '互關、互讚❤️', '求互fo！', '欢迎互相关注', '互赞', '互粉\n互访', 'F4F', 'Like for like!', '互关互赞，有关必回 #互关', '#互关 #互粉 有关必回', 'F4F #f4f']) {
    assert.equal(reason(text), 'mutual', text);
  }
  for (const text of ['在线的集合！评论区扣 1，来交个朋友。', '评论区留个１，交个朋友', '在线的朋友来报到', '来交个朋友！', '来交个朋友 #扩列']) {
    assert.equal(reason(text), 'social', text);
  }
});

test('清爽时间线保留讨论、感慨、提问、引用和上下文不明的短句', () => {
  for (const text of [
    '互关一千人，半年后能叫上名字的只有三个。', '别再说「互关没用」了。', '我不想互关', '互关之后，我看到了更多朋友的生活。',
    '互关互赞，有关必回！但今天不聊这个。', '互赞吗', '互关？', '互关❓', '“互关互赞”', '「来交个朋友」', '有人说互关必回',
    '互粉 https://example.test', '互关 @reader', '#互赞', '#互关 #互粉', '互关互赞 #AI', '交个朋友', '回关', '留言必回', '扣1', '报到', '在线的', '1', 'F4F?',
    '互关……', '互赞。。。', '互关'.repeat(25), '', undefined, 1,
  ]) assert.equal(reason(text), '', text);
});

test('早晚问候、互动短语与标签组合须有明确邀约', () => {
  for (const text of [
    '周六早上好！互动开始！\n\n真诚浇友，有关必回。\n\n#蓝V互关 #真诚交友 #浇朋友真诚',
    '周六早上好！互动开始！真诚交友，有关必回。#蓝V互关 #真诚交友 #浇朋友真诚',
    '早安！互关互赞，在线的来报到', '周末快乐，互关互粉，有粉必回！', '晚上好！蓝V互关，关注必回！',
    '互动开始！真诚交友 #蓝V互关', '晚安！互关！', '周日早安！互關互讚！#互關', '周一早上好，互粉，留言必回。',
    '互关互赞 #蓝V互关', '#互关 #互粉 有关必回',
  ]) assert.equal(reason(text), 'mutual', text);
  assert.equal(reason('早上好，来交个朋友。'), 'social');
  assert.equal(reason('大家早上好 互关互赞'), 'mutual');
  assert.equal(reason('週末的闲聊，来交个朋友。'), '');
  assert.equal(reason('晚安！在線的朋友來簽到'), 'social');
  for (const text of [
    '周六早上好！互动开始！', '真诚交友', '早安，今天又有人叫我互关。#蓝V互关', '真诚交友，有关必回？',
    '有人说互关互赞，有关必回。', '我回复有关必回的帖子，结果被拉黑了', '互关互赞 #蓝V互关分析',
    '早上好！我在做一个互关插件', '周六早上好！真诚交友，分享一下作品 #蓝V互关', '今天不互关，周末好。',
    '有关必回这四个字没什么用。', '给大家讲个互关的故事。#真诚交友', '今天的活动，评论区扣1抽奖',
    '互关互赞？#蓝V互关', '互关 #互粉无用', '互动开始！#摄影', '评论区有人刷“有关必回”。',
    '不求互关', '谁还在互粉', '来交个朋友！说说你们的故事。', '#蓝V互关 #真诚交友 #浇朋友真诚',
    '以后再也不互关', '今晚我们讲 #互关 #真诚交友',
  ]) assert.equal(reason(text), '', text);
});

test('自定义短语和标签按整项匹配，删除内置规则同时移除其变体', () => {
  const { compile, groups } = globalThis.wlbInvites;
  const match = compile({ added: ['来组个队', '#TeamUp'], removed: ['互关', '在线的报到', '#蓝V互关'] });
  for (const text of ['来组个队', '早安！来组个队', '#TEAMUP', '晚安！＃ＴｅａｍＵｐ', '来组个队！#TeamUp'])
    assert.equal(match(text), 'custom', text);
  for (const text of ['我今天没空来组个队', '来组个队？', '来组个队，下午三点集合', '“来组个队”', '#TeamUpNow',
    '分享作品 #TeamUp', '求互关', '互關', '蓝V互关', '在线的朋友来报到', '真诚交友 #蓝V互关'])
    assert.equal(match(text), '', text);
  assert.equal(match('互赞'), 'mutual');
  assert.equal(reason('互关'), 'mutual');
  assert.equal(reason('#TeamUp'), '');
  const none = compile({ removed: Object.values(groups).flat() });
  for (const text of ['互关', '互粉互赞', '在线的朋友来报到', '来交个朋友！', '互动开始 #互关', 'F4F']) assert.equal(none(text), '');
});

test('规则去重、校验长度，拒绝任意正则、网址、脚本和非法备份', () => {
  const { clean, limit } = globalThis.wlbInvites;
  assert.deepEqual(clean({ added: ['#Blue', '＃ＢＬＵＥ', '  一起  跑步 ', '一起跑步', '互關', 12, null, false,
    '#', '#A B', '@x', 'x'.repeat(33), '.*', '[a-z]', 'https://example.test', '<script>'], removed: ['互關', '互关', '缺失', '#蓝v互关'] }),
    { added: ['#Blue', '一起 跑步'], removed: ['互关', '#蓝V互关'] });
  assert.equal(clean({ added: Array.from({ length: limit + 5 }, (_, i) => '测试' + i) }).added.length, limit);
  assert.deepEqual(clean(null), { added: [], removed: [] });
});

test('互关的必回后缀和装饰表情不影响匹配，问句、转述及否定仍放行', () => {
  for (const s of ['互关必回！', '互关，必回关。', '求互粉必回', '互关互赞，必回！', '互关互赞🔥',
    '早安！蓝V互关👇', '互关互赞👍🏻', '互關互讚，必回關！', '週末早安，互關互讚💙'])
    assert.equal(reason(s), 'mutual', s);
  for (const s of ['必回', '必回关！', '我不互关必回', '互关必回？', '我说，互关必回', '互关，必回这事不现实',
    '有人说互关必回。', '“互关必回”', '互关必回❓', '互关🚫', '早安🔥', '互关🔥这不可能', '我喜欢互赞👍🏻', '来交个朋友，必回'])
    assert.equal(reason(s), '', s);
  const match = globalThis.wlbInvites.compile({ added: ['来组个队'], removed: ['互关'] });
  assert.equal(match('互关必回！'), '');
  assert.equal(match('早安！来组个队👋🏻'), 'custom');
  assert.equal(match('来组个队🔥'), 'custom');
  assert.equal(match('来组个队🔥下午三点'), '');
});
