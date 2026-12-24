// 独立训练工作区只向插件目录链接轻量源码。扩展目录不反向链接依赖、权重或缓存。
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const local = new URL('../../', import.meta.url);
const sibling = new URL('../wanglaibu-ai/', local);
const entry = new URL('tools/model-eval/paths.mjs', sibling);
// 只有训练工作区链接到本检出的脚本时才配对，避免其他检出读写同一批评测数据。
const paired = existsSync(entry) && realpathSync(entry) === fileURLToPath(import.meta.url);
const root = paired ? sibling : local;
export const evalTools = fileURLToPath(new URL('tools/model-eval/', root));
export const evalData = new URL('dist/model-eval/', root);

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(evalTools);
}
