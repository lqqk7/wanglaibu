import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createTrailIndex } from '../src/lib/trail-index.js';

// 执行真实侧栏控制器和 Worker 消息流。只替换模型文件、浏览器 API 和向量推理。
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '').replaceAll('import.meta.url', JSON.stringify(import.meta.url));
const controller = source('lib/models.js');
const worker = source('models/worker.js');
const args = { viewer: '10', query: '猫', posts: [{ id: '1', text: '猫' }] };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(saved = ['bge']) {
  const files = new Set(saved), channels = [], workers = [], timers = new Set();
  const queries = [], texts = [], downloads = [], batches = [];
  const f = { files, workers, queries, texts, downloads, batches, timers, allowed: true };
  class BroadcastChannel {
    constructor() { channels.push(this); }
    postMessage(data) {
      for (const channel of channels) if (channel !== this) channel.onmessage({ data });
    }
  }
  class Worker {
    constructor() {
      workers.push(this);
      this.context = vm.createContext({
        createTrailIndex,
        createEncoder(name) {
          assert.equal(name, 'bge');
          return { async encode(text, query) {
            (query ? queries : texts).push(text);
            if (f.fail === text) throw Error('inference');
            return text;
          } };
        },
        dot: (query, text) => query === text ? 1 : 0,
        postMessage: data => {
          const reply = () => this.onmessage({ data: structuredClone(data) });
          if (f.hold) f.hold.push(reply);
          else reply();
        },
      });
      vm.runInContext(worker, this.context);
    }
    postMessage(data) {
      if (data.type === 'search') batches.push(structuredClone(data));
      this.context.onmessage({ data });
    }
    terminate() { this.stopped = true; }
  }
  const context = vm.createContext({
    AbortController, DOMException, URL, BroadcastChannel, Worker,
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    navigator: { locks: { request: (name, options, action) => action() } },
    MODELS: { bge: {}, e5: {} },
    installed: async name => files.has(name),
    readFiles: async () => ({}),
    download: async name => { downloads.push(name); files.add(name); },
    remove: async name => files.delete(name),
  });
  const create = vm.runInContext(controller + '\ncreateModels', context);
  f.panel = () => create(() => f.allowed);
  f.models = f.panel();
  return f;
}

test('凭记忆找帖子：不开启隐式下载，旧 E5 仅供移除，空查询和空正文不加载模型', async () => {
  const { models, downloads, files, workers } = fixture(['e5']);
  await models.start();
  assert.equal(models.selected(), 'bge');
  assert.equal(models.rows.e5.saved, true);
  assert.equal(await models.load('e5'), false);
  await models.download('e5');
  await assert.rejects(models.searchHistory(args), { code: 'missing' });
  assert.deepEqual(downloads, []);
  await models.remove('e5');
  assert.equal(files.size, 0);
  await models.download('e5');
  await models.download('bge');
  assert.deepEqual(downloads, ['bge']);
  assert.equal((await models.searchHistory({ ...args, query: ' ' })).length, 0);
  assert.equal((await models.searchHistory({ ...args, posts: [{ id: '1', text: ' ' }] })).length, 0);
  assert.equal(workers.length, 0);
});

test('凭记忆找帖子：覆盖 2500 条含旧收藏，按全部有效正文计进度和排序，跨批、跨查询复用向量', async () => {
  const { models, texts, queries, batches, timers } = fixture();
  await models.start();
  const posts = Array.from({ length: 2499 }, (_, i) => ({ id: String(i + 1), text: '帖子' + i, name: '作者' }));
  posts.push({ id: '2500', text: '猫', saved: true, seenAt: 1 }, { id: '2501', text: '  ' }, { id: '2502' });
  const progress = [];
  const first = await models.searchHistory({ ...args, posts, onProgress: p => progress.push(p.done) });
  assert.equal(first.length, 2500);
  assert.deepEqual(structuredClone(first[0]), { id: '2500', score: 1 });
  assert.equal(first[1].id, '1');
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 2500);
  assert.equal(progress.length, batches.length + 1);
  assert.ok(batches.every(({ posts }, i) => posts.length <= 8 && progress[i + 1] === progress[i] + posts.length));
  assert.deepEqual(Object.keys(batches[0].posts[0]), ['id', 'text']);
  const next = await models.searchHistory({ ...args, posts, query: '帖子2' });
  assert.equal(next[0].id, '3');
  assert.deepEqual(queries, ['猫', '帖子2']);
  assert.equal(texts.length, 2500);
  assert.equal(timers.size, 0);
  assert.equal(models.rows.bge.status, 'ready');
});

test('凭记忆找帖子：同文不同帖仍逐条返回，正文更改、切号和卸载后重新编码', async () => {
  const { models, texts, workers } = fixture();
  await models.start();
  const posts = [{ id: '1', text: '猫' }, { id: '2', text: '猫' }];
  assert.equal((await models.searchHistory({ ...args, posts })).length, 2);
  assert.deepEqual(texts, ['猫']);
  posts[0].text = '狗';
  assert.equal((await models.searchHistory({ ...args, posts }))[0].id, '2');
  await models.searchHistory({ ...args, viewer: '20' });
  await models.searchHistory(args);
  models.unload('bge');
  assert.equal(workers[0].stopped, true);
  await models.searchHistory(args);
  assert.deepEqual(texts, ['猫', '狗', '猫', '猫', '猫']);
});

test('凭记忆找帖子：取消时停止发出新批次，迟到响应不能覆盖下一次查询', async () => {
  const f = fixture();
  const { models, batches, texts } = f;
  await models.start();
  await models.load('bge');
  const stop = new AbortController();
  f.hold = [];
  const pending = models.searchHistory({ ...args, posts: Array(100).fill(args.posts[0]), signal: stop.signal });
  await tick();
  stop.abort();
  const second = models.searchHistory({ ...args, query: '狗' });
  await assert.rejects(pending, { name: 'AbortError' });
  await tick();
  assert.equal(batches.length, 2);
  assert.equal(f.hold.length, 2);
  f.hold[0]();
  assert.equal(models.rows.bge.status, 'searching');
  f.hold[1]();
  assert.equal((await second)[0].score, 0);
  assert.deepEqual(texts, ['猫']);
  assert.equal(models.rows.bge.status, 'ready');
});

test('凭记忆找帖子：加载中取消、退出及另一窗口删除都释放实例，清空同步旧文件', async () => {
  const f = fixture(['bge', 'e5']);
  const { models, workers } = f, other = f.panel();
  await Promise.all([models.start(), other.start()]);
  const stop = new AbortController();
  f.hold = [];
  const loading = models.searchHistory({ ...args, signal: stop.signal });
  await tick();
  stop.abort();
  await assert.rejects(loading, { name: 'AbortError' });
  assert.equal(workers[0].stopped, true);
  f.hold = null;
  await models.load('bge');
  f.hold = [];
  const pending = models.searchHistory(args);
  await other.remove('bge');
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(models.rows.bge.saved, false);
  assert.equal(workers[1].stopped, true);
  await other.clear();
  assert.equal(models.rows.e5.saved, false);
  f.hold = null;
  await models.download('bge');
  await models.load('bge');
  f.allowed = false;
  models.stop();
  assert.equal(workers[2].stopped, true);
  await assert.rejects(models.searchHistory(args), { name: 'AbortError' });
});

test('凭记忆找帖子：推理失败和单批超时均上报错误、释放资源并允许重新加载', async () => {
  const f = fixture();
  const { models, timers } = f;
  await models.start();
  f.fail = '猫';
  await assert.rejects(models.searchHistory(args), { code: 'runtime' });
  assert.equal(models.rows.bge.error, 'runtime');
  f.fail = null;
  await models.load('bge');
  f.hold = [];
  const pending = models.searchHistory(args);
  assert.equal(timers.size, 1);
  [...timers][0]();
  await assert.rejects(pending, { code: 'timeout' });
  assert.equal(models.rows.bge.error, 'timeout');
  f.hold = null;
  assert.equal((await models.searchHistory(args))[0].score, 1);
  assert.equal(timers.size, 0);
});

test('凭记忆找帖子：缓存有界，满额新增帖子后保留最近用过的向量', async () => {
  const encoded = [];
  const score = createTrailIndex({
    async encode(text, isQuery) {
      if (!isQuery) encoded.push(text);
      return text;
    },
  }, () => 1);
  const batch = (...texts) => score({ viewer: '10', query: '猫', id: 1, posts: texts.map(text => ({ id: text, text })) });
  await batch(...Array.from({ length: 3072 }, (_, i) => '帖子' + i));
  encoded.length = 0;
  await batch('帖子0', '新帖', '帖子0', '帖子1');
  assert.deepEqual(encoded, ['新帖', '帖子1']);
});

test('凭记忆找帖子：进度回调中停止搜索不再编码下一批，重搜沿用已完成部分', async () => {
  const { models, texts } = fixture();
  await models.start();
  const stop = new AbortController();
  const posts = Array.from({ length: 19 }, (_, i) => ({ id: String(i + 1), text: '帖子' + i }));
  await assert.rejects(models.searchHistory({ ...args, posts, signal: stop.signal, onProgress({ done, total }) {
    assert.equal(total, posts.length);
    if (done) stop.abort();
  } }), { name: 'AbortError' });
  assert.equal(texts.length, 8);
  assert.equal((await models.searchHistory({ ...args, posts })).length, posts.length);
  assert.equal(texts.length, posts.length);
});
