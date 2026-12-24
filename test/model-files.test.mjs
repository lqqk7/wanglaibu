import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODELS, download, installed, readFiles, remove } from '../src/lib/model-files.js';

test('BGE 下载和旧版 E5 清理只识别指定版本，文件与 SHA-256 一致', async () => {
  const pins = JSON.parse(readFileSync(new URL('../tools/model-eval/models.json', import.meta.url)));
  assert.deepEqual(Object.keys(MODELS), ['bge', 'e5']);
  for (const [name, { bytes, ...info }] of Object.entries(MODELS)) {
    assert.deepEqual(info, pins[name]);
    assert.equal(bytes, name === 'bge' ? 24342886 : 135137766);
    assert.deepEqual(Object.keys(info.files).sort(), ['onnx/model_int8.onnx', 'tokenizer.json', 'tokenizer_config.json']);
  }
  for (const fn of [installed, readFiles, remove, download]) {
    await assert.rejects(fn('constructor'), { code: 'missing' });
  }
});

test('退役的 E5 不再读取权重或发起下载', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('不应访问网络'));
  for (const fn of [download, readFiles]) await assert.rejects(fn('e5'), { code: 'missing' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('下载不携带凭据、不缓存，错误页或同名损坏文件均不能写入', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('invalid'));
  const progress = [];
  await assert.rejects(download('bge', { onProgress: (size) => progress.push(size) }), { code: 'integrity' });
  assert.deepEqual(progress, [7]);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://huggingface.co/' + MODELS.bge.repo + '/resolve/' + MODELS.bge.revision + '/onnx/model_int8.onnx');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.cache, 'no-store');
  fetch.mock.mockImplementation(async () => new Response(null, { status: 403 }));
  await assert.rejects(download('bge'), { code: 'network' });
  fetch.mock.mockImplementation(async () => { throw new TypeError('offline'); });
  await assert.rejects(download('bge'), { code: 'network' });
});

test('取消下载立即结束，不再拉取后续模型文件', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('part'));
  const stop = new AbortController();
  await assert.rejects(download('bge', { signal: stop.signal, onProgress: () => stop.abort() }), { name: 'AbortError' });
  assert.equal(fetch.mock.calls[0].arguments[1].signal, stop.signal);
  await assert.rejects(download('bge', { signal: stop.signal }), { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 1);
});
