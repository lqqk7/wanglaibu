// 文件属于浏览器资料，推理实例只属于当前侧栏。页面关闭后不自动重载。
import { MODELS, installed, download, remove, readFiles } from './model-files.js';

const names = Object.keys(MODELS);
const failure = (code) => Object.assign(new Error(code), { code });
const abort = () => new DOMException('Stopped', 'AbortError');
const lock = (name, action, signal) => navigator.locks.request('wlb-model-' + name, { signal }, action);

export function createModels(allowed, progress) {
  const rows = Object.fromEntries(names.map((name) => [name, { name, saved: false, status: 'checking', error: '' }]));
  const listeners = new Set();
  const channel = new BroadcastChannel('wlb-model-files');
  let resident, serial = 0;
  function notify() {
    for (const listener of listeners) listener();
  }
  function update(row, changes) {
    Object.assign(row, changes);
    notify();
  }
  function subscribe(listener) {
    listeners.add(listener);
    listener();
    return () => listeners.delete(listener);
  }
  function unload(name, error = '') {
    if (!resident || resident.name !== name) return;
    const current = resident;
    resident = null;
    current.worker?.terminate();
    current.pending?.reject(error ? failure(error) : abort());
    update(rows[name], { status: 'saved', error });
  }
  async function refresh(name) {
    const row = rows[name];
    const version = row.check = (row.check || 0) + 1;
    try {
      const saved = await installed(name);
      if (version !== row.check || row.job || !allowed()) return;
      if (!saved) unload(name);
      update(row, { saved, status: resident?.name === name ? row.status : saved ? 'saved' : 'empty', error: '' });
    } catch {
      if (version === row.check && !row.job) {
        unload(name);
        update(row, { status: 'unknown', error: 'storage' });
      }
    }
  }
  channel.onmessage = ({ data }) => {
    if (names.includes(data) && allowed()) refresh(data);
  };
  async function start() {
    if (allowed()) await Promise.all(names.map(refresh));
  }
  async function changeFiles(name, deleting = false) {
    const row = rows[name];
    if (!names.includes(name) || row.job || !allowed() || (!deleting && name !== 'bge')) return;
    const job = new AbortController();
    unload(name);
    update(row, { job, status: deleting ? 'deleting' : 'downloading', received: 0, error: '' });
    let error = '';
    try {
      await lock(name, async () => {
        if (!allowed() || job.signal.aborted) throw abort();
        if (deleting) await remove(name);
        else if (!await installed(name)) {
          await download(name, { signal: job.signal, onProgress(received) {
            if (job !== row.job) return;
            const now = performance.now();
            if (received < MODELS[name].bytes && now - (row.lastPaint || 0) < 100) return;
            row.lastPaint = now;
            row.received = received;
            progress(row);
          } });
        }
        channel.postMessage(name);
      }, job.signal);
    } catch (e) {
      if (e.name !== 'AbortError') error = e.code || (deleting ? 'storage' : 'network');
    } finally {
      if (row.job === job) {
        row.job = null;
        await refresh(name);
        if (error && !row.job && allowed()) update(row, { error });
      }
    }
  }

  // 每一批独立计时。首次检索可能耗时数分钟，不能用整次搜索的耗时判断卡死。
  function request(current, message, transfer = []) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => unload(current.name, 'timeout'), 60000);
      current.pending = {
        resolve(value) { clearTimeout(timer); current.pending = null; resolve(value); },
        reject(error) { clearTimeout(timer); current.pending = null; reject(error); },
      };
      try { current.worker.postMessage(message, transfer); }
      catch (e) { current.pending.reject(e); }
    });
  }
  async function load(name) {
    const row = rows[name];
    if (!allowed() || name !== 'bge' || row.status !== 'saved') return false;
    if (resident) unload(resident.name);
    const current = resident = { name };
    update(row, { status: 'loading', error: '' });
    try {
      const files = await readFiles(name);
      if (current !== resident || !allowed()) return false;
      const worker = current.worker = new Worker(new URL('../models/worker.js', import.meta.url), { type: 'module' });
      worker.onerror = worker.onmessageerror = () => {
        if (resident === current) unload(name, 'runtime');
      };
      worker.onmessage = ({ data }) => {
        if (current !== resident || !current.pending) return;
        // 取消只中止后续批次。上一批的迟到消息不能结束新查询。
        if (data.id != null && data.id !== current.id) return;
        if (data.type === 'ready' && row.status === 'loading') current.pending.resolve();
        else if (data.type === 'result' && data.id === current.id && Array.isArray(data.ranks)) current.pending.resolve(data.ranks);
        else current.pending.reject(failure('runtime'));
      };
      await request(current, { type: 'load', name, files }, Object.values(files));
      if (resident !== current) return false;
      update(row, { status: 'ready' });
      return true;
    } catch (e) {
      if (resident === current) {
        unload(name, e.code || 'runtime');
        if (e.code === 'missing') await refresh(name);
      }
      return false;
    }
  }
  async function searchHistory({ viewer, query, posts, signal, onProgress }) {
    if (!allowed() || !viewer || signal?.aborted) throw abort();
    const row = rows.bge;
    const candidates = posts.filter(p => p?.id && typeof p.text === 'string' && p.text.trim())
      .map(({ id, text }) => ({ id, text }));
    if (!query.trim() || !candidates.length) return [];
    if (!row.saved) throw failure(row.error || 'missing');
    if (row.status === 'saved') {
      // 只读本机文件。下载由用户在模型管理中单独触发。
      const loading = load('bge');
      const instance = resident;
      const cancel = () => { if (resident === instance) unload('bge'); };
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        if (!await loading) {
          if (signal?.aborted || !allowed()) throw abort();
          if (row.error || !row.saved) throw failure(row.error || 'missing');
          throw abort();
        }
      } finally { signal?.removeEventListener('abort', cancel); }
    }
    if (!allowed() || signal?.aborted || !resident || row.status !== 'ready') throw abort();
    const current = resident;
    const id = current.id = ++serial;
    const live = () => current === resident && current.id === id && !signal?.aborted && allowed();
    const cancel = () => {
      if (current !== resident || current.id !== id) return;
      current.pending?.reject(abort());
      update(row, { status: 'ready' });
    };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      update(row, { status: 'searching' });
      const ranks = [], total = candidates.length;
      onProgress?.({ done: 0, total });
      while (ranks.length < total) {
        if (!live()) throw abort();
        const batch = candidates.slice(ranks.length, ranks.length + 8);
        const scores = await request(current, { type: 'search', id, viewer, query, posts: batch });
        if (!live()) throw abort();
        if (scores.length !== batch.length || scores.some((r, i) => r.id !== batch[i].id || !Number.isFinite(r.score))) {
          throw failure('runtime');
        }
        ranks.push(...scores);
        onProgress?.({ done: ranks.length, total, scores });
      }
      if (!live()) throw abort();
      update(row, { status: 'ready' });
      return ranks.sort((a, b) => b.score - a.score);
    } catch (e) {
      if (current === resident && current.id === id && !signal?.aborted) unload('bge', e.name === 'AbortError' ? '' : 'runtime');
      throw e;
    } finally { signal?.removeEventListener('abort', cancel); }
  }
  function stop() {
    if (resident) unload(resident.name);
    for (const row of Object.values(rows)) row.job?.abort();
  }
  async function clear() {
    stop();
    await Promise.all(names.map((name) => lock(name, async () => {
      await remove(name);
      channel.postMessage(name);
      update(rows[name], { saved: false, status: 'empty', error: '' });
    })));
  }
  return { rows, subscribe, start, selected: () => 'bge', refresh, load, unload, searchHistory, stop, clear,
    download: (name) => changeFiles(name), remove: (name) => changeFiles(name, true) };
}
