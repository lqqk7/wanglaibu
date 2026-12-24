import { createEncoder, dot } from './encoder.js';

async function run({ name, sets }) {
  const start = performance.now();
  const files = {};
  for (const file of ['tokenizer.json', 'tokenizer_config.json', 'model_int8.onnx']) {
    files[file] = await (await fetch(file)).arrayBuffer();
  }
  const { encode, release } = await createEncoder(name, files);
  const loadMs = performance.now() - start;
  await encode('如何找到真实的用户反馈？', true);
  const firstMs = performance.now() - start;
  const results = {};
  let examples;
  for (const [key, { posts, queries }] of Object.entries(sets)) {
    const vectors = [], postMs = [], queryMs = [], ranks = [];
    for (const { text } of posts) {
      const at = performance.now();
      vectors.push(await encode(text));
      postMs.push(performance.now() - at);
    }
    for (const { text } of queries) {
      const at = performance.now();
      const vec = await encode(text, true);
      ranks.push(posts.map(({ id }, i) => ({ id, score: dot(vec, vectors[i]) })).sort((a, b) => b.score - a.score));
      queryMs.push(performance.now() - at);
    }
    results[key] = { postMs, queryMs, ranks };
    if (key === 'legacy') examples = vectors;
    if (key !== 'legacy') {
      results[key].similarity = vectors.map((v) => examples.map((example) => dot(v, example)));
    }
  }
  const longMs = [];
  for (let i = 0; i < 5; i++) {
    const at = performance.now();
    await encode('我想把这份用户访谈整理成一篇复盘，比较两组数据。'.repeat(28));
    longMs.push(performance.now() - at);
  }
  await release();
  return { loadMs, firstMs, results, longMs };
}

onmessage = ({ data }) => run(data).then((report) => postMessage({ report })).catch((e) => postMessage({ error: String(e.stack || e) }));
