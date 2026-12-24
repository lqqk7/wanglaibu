import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';

const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function measure(dir, profile, data, { gpu = false, timeoutMs = 120000 } = {}) {
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--user-data-dir=' + profile, '--no-first-run', '--disable-background-networking', ...(gpu ? [] : ['--disable-gpu']),
    '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const pending = new Map();
  let serial = 0, buffer = '', sampler;
  const cdp = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    const id = ++serial;
    pending.set(id, { ok, fail });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk;
    for (let i; (i = buffer.indexOf('\0')) >= 0; buffer = buffer.slice(i + 1)) {
      const { id, result, error } = JSON.parse(buffer.slice(0, i));
      if (!pending.has(id)) continue;
      const { ok, fail } = pending.get(id);
      pending.delete(id);
      if (error) fail(Error(error.message)); else ok(result);
    }
  });
  child.on('exit', () => { for (const { fail } of pending.values()) fail(Error('Chrome exited')); });
  const timeout = setTimeout(() => child.kill(), timeoutMs);
  try {
    const version = (await cdp('Browser.getVersion')).product;
    const { id } = await cdp('Extensions.loadUnpacked', { path: dir });
    const { targetId } = await cdp('Target.createTarget', { url: 'chrome-extension://' + id + '/index.html' });
    const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    const js = async (expression) => {
      const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    while (!await js("typeof window.evaluate === 'function'")) await new Promise((r) => setTimeout(r, 100));
    const processes = (await cdp('SystemInfo.getProcessInfo')).processInfo;
    const ids = processes.filter((p) => p.type === 'renderer' || (gpu && p.type === 'GPU')).map((p) => p.id);
    const rss = () => execFileSync('ps', ['-o', 'rss=', '-p', ids.join(',')], { encoding: 'utf8' }).trim().split(/\s+/).reduce((s, v) => s + Number(v), 0);
    const baseKiB = rss();
    let peakKiB = baseKiB;
    sampler = setInterval(() => { try { peakKiB = Math.max(peakKiB, rss()); } catch { /* 关闭中的进程 */ } }, 100);
    const { report, error } = await js('window.evaluate(' + JSON.stringify(data) + ')');
    if (error || !report) throw Error(error || 'No output');
    return { version, baseKiB, peakKiB, ...report };
  } finally {
    clearTimeout(timeout);
    clearInterval(sampler);
    if (child.exitCode == null && child.signalCode == null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
  }
}
