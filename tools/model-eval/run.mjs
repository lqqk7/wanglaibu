// 独立 MV3 测试扩展。只读固定合成语料，不连接日常浏览器或 X。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evalData } from './paths.mjs';
import { installRuntime } from './runtime.mjs';
import { measure } from './chrome.mjs';
import { evaluate } from './score.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const crosslingual = process.argv.includes('--crosslingual');
const base = fileURLToPath(evalData);
const output = crosslingual ? join(base, 'crosslingual') : base;
const cache = resolve(process.env.MODEL_CACHE || join(base, 'models'));
const read = (file) => JSON.parse(readFileSync(join(root, file)));
const save = (file, value) => writeFileSync(join(output, file), JSON.stringify(value, null, 2) + '\n');
const hash = (data) => createHash('sha256').update(data).digest('hex');
const bilingual = crosslingual && await import('./crosslingual.mjs');
const sets = crosslingual ? bilingual.bilingualSets(read('crosslingual.json')) : { legacy: read('legacy.json'), fresh: read('corpus.json'), holdout: read('holdout.json') };
if (!crosslingual) for (const text of ['如何给老式胶片放大机校准底板？', '贝多芬第七交响曲首演的场地在哪？', '家庭堆肥箱怎么控制碳氮比？', '如何识别宋代瓷器的开片？']) {
  sets.fresh.queries.push({ text, relevant: [] });
}
// Worker 只见输入文本和编号，标注在外部评分。
const inputs = Object.fromEntries(Object.entries(sets).map(([key, { posts, queries }]) => [key, {
  posts: posts.map(({ id, text }) => ({ id, text })), queries: queries.map(({ text }) => ({ text })),
}]));
mkdirSync(output, { recursive: true });
function prepare(dir, name, model) {
  let bytes = 0;
  for (const [file, sha] of Object.entries(model.files)) {
    const path = join(cache, name, file);
    if (!existsSync(path)) {
      if (!process.argv.includes('--download')) throw Error('缺少已校验的本地文件 ' + path);
      mkdirSync(dirname(path), { recursive: true });
      execFileSync('curl', ['--fail', '--location', '--proto', '=https', '--max-time', '180', '--retry', '2',
        'https://huggingface.co/' + model.repo + '/resolve/' + model.revision + '/' + file, '-o', path]);
    }
    if (hash(readFileSync(path)) !== sha) throw Error('SHA-256 不符 ' + file);
    bytes += statSync(path).size;
    copyFileSync(path, join(dir, basename(file)));
  }
  installRuntime(dir);
  copyFileSync(join(root, '../../src/models/encoder.js'), join(dir, 'encoder.js'));
  copyFileSync(join(root, 'worker.js'), join(dir, 'worker.js'));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
    manifest_version: 3, name: 'Wanglaibu local model evaluation', version: '0.3.1',
    content_security_policy: { extension_pages: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'" },
  }));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="UTF-8"><script src="start.js"></script>');
  writeFileSync(join(dir, 'start.js'), `
    window.evaluate = (data) => new Promise(resolve => {
      const w = new Worker('./worker.js', { type: 'module' });
      w.onmessage = e => { resolve(e.data); w.terminate(); };
      w.onerror = e => { resolve({error: e.message || 'Worker load failed'}); w.terminate(); };
      w.postMessage(data);
    });`);
  return bytes;
}

const scores = {};
for (const [name, model] of Object.entries(read('models.json'))) {
  const tmp = mkdtempSync(join(tmpdir(), 'wlb-eval-'));
  try {
    const dir = join(tmp, 'ext');
    mkdirSync(dir);
    const bytes = prepare(dir, name, model);
    const report = await measure(dir, join(tmp, 'profile'), { name, sets: inputs });
    save(name + '.json', { ...report, bytes, model, corpusSha256: hash(JSON.stringify(sets)) });
    console.log(name, bytes, report.version, 'load', report.loadMs, 'first', report.firstMs, 'RSS delta KiB', report.peakKiB - report.baseKiB);
    scores[name] = report;
  } finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 4 }); }
}
const summary = crosslingual ? bilingual.evaluateBilingual(sets, scores) : evaluate(sets, scores);
const quantile = (values, q) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * q) - 1];
summary.timing = Object.fromEntries(Object.entries(scores).map(([name, r]) => {
  const t = crosslingual ? r.results.zhToEn : r.results.fresh;
  return [name, { chrome: r.version, loadMs: r.loadMs, firstMs: r.firstMs, rendererDeltaMiB: (r.peakKiB - r.baseKiB) / 1024,
    postP50: quantile(t.postMs, 0.5), postP95: quantile(t.postMs, 0.95),
    queryP50: quantile(t.queryMs, 0.5), longP50: quantile(r.longMs, 0.5) }];
}));
save('summary.json', summary);
console.log(JSON.stringify(summary));
