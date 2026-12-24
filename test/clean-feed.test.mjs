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
