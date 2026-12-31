// 商店包与离线评测共用同一组已锁定的本地运行时。扩展只在构建阶段复制这些文件。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evalTools } from './paths.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const files = {
  '@huggingface/tokenizers/dist/tokenizers.min.mjs': '258e46332101335ce8d95aed7745b19ac3b46d37f3e159a89cf894c2ea9b1d3a',
  '@huggingface/tokenizers/LICENSE': 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
  'onnxruntime-web/dist/ort.wasm.min.mjs': 'c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs': '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm': '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
};

export function installRuntime(dir = resolve(here, '../../src/models')) {
  const vendor = join(dir, 'vendor');
  mkdirSync(vendor, { recursive: true });
  const names = [];
  for (const [file, hash] of Object.entries(files)) {
    const name = file.endsWith('/LICENSE') ? 'tokenizers-LICENSE.txt' : basename(file);
    const dest = join(vendor, name);
    // 清理开发依赖后仍可复用已校验的运行时。两种来源都须逐文件匹配锁定摘要。
    const installed = join(evalTools, 'node_modules', file);
    const src = existsSync(installed) ? installed : dest;
    if (!existsSync(src)) throw Error('请先在 ' + evalTools + ' 执行 npm ci --ignore-scripts');
    const bytes = readFileSync(src);
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('运行时校验失败 ' + file);
    if (src !== dest) writeFileSync(dest, bytes);
    names.push('vendor/' + name);
  }
  return names;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) installRuntime();
