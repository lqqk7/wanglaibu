// 打包上传商店用的 zip，只含扩展运行需要的文件。
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const { version } = JSON.parse(readFileSync(root + 'manifest.json', 'utf8'));
const out = `dist/wanglaibu-${version}.zip`;
mkdirSync(root + 'dist', { recursive: true });
rmSync(root + out, { force: true });
execFileSync('zip', ['-rqX', out, 'manifest.json', '_locales', 'src', 'icons', '-x', '*.DS_Store'], { cwd: root });
console.log(out);
