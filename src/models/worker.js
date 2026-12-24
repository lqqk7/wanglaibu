import { createEncoder, dot } from './encoder.js';
import { createTrailIndex } from '../lib/trail-index.js';

// 只加载一次。侧栏卸载时终止 Worker，连同向量缓存和 WASM 堆一起释放。
let score;
async function handle(data) {
  const { type, name, files, id, viewer, query, posts } = data;
  if (type === 'load' && name === 'bge' && !score) {
    score = createTrailIndex(await createEncoder(name, files), dot);
    postMessage({ type: 'ready' });
    return;
  }
  if (type !== 'search' || !score || !viewer || !id || typeof query !== 'string' || !Array.isArray(posts)) throw Error('Invalid request');
  postMessage({ type: 'result', id, ranks: await score(data) });
}

// 取消后新查询可能在上一批推理结束前到达，不能并发使用同一推理实例。
let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(() => handle(data)).catch(() => {
    postMessage(data?.id == null ? { type: 'error' } : { type: 'error', id: data.id });
  });
};
