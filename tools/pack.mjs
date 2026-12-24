// 打包上传商店用的 zip，只含扩展运行需要的文件。
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installRuntime } from './model-eval/runtime.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(root + 'manifest.json', 'utf8'));
const out = `dist/wanglaibu-${version}.zip`;
const models = ['worker.js', 'encoder.js', 'NOTICE.txt', 'onnxruntime-ThirdPartyNotices.txt', ...installRuntime()];
mkdirSync(root + 'dist', { recursive: true });
rmSync(root + out, { force: true });
// 模型目录单独按白名单加入，避免夹带本机权重、评测代码或过期运行时。
execFileSync('zip', ['-rqX', out, 'manifest.json', '_locales', 'src', 'icons', '-x', '*.DS_Store', '*.orig', '*.rej', 'src/models/*', '*.onnx', '*.onnx_data'], { cwd: root });
execFileSync('zip', ['-qXMM', out, ...models.map((file) => 'src/models/' + file)], { cwd: root });
console.log(out);
