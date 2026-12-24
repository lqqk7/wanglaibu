// 仅 BGE 可下载。保留 E5 文件清单，用于识别和删除旧版已保存的文件。
export const MODELS = {
  bge: {
    repo: 'Xenova/bge-small-zh-v1.5',
    revision: '75c43b069aac4d136ba6bc1122f995fedcfd2781',
    bytes: 24342886,
    files: {
      'onnx/model_int8.onnx': 'b9837c19ce154ff0726d398ee77abbc03a7faf0476c6f93016c84e531be7ebb5',
      'tokenizer.json': '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26',
      'tokenizer_config.json': 'e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a',
    },
  },
  e5: {
    repo: 'Xenova/multilingual-e5-small',
    revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78',
    bytes: 135137766,
    files: {
      'onnx/model_int8.onnx': '4d24e2bc01a447951524466ef533e52944bf48509e6552810bcee1a2711cb02c',
      'tokenizer.json': '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
      'tokenizer_config.json': 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
    },
  },
};

const failure = (code) => Object.assign(new Error(code), { code });
const basename = (path) => path.split('/').at(-1);
function model(name) {
  if (!Object.hasOwn(MODELS, name)) throw failure('missing');
  return MODELS[name];
}

// 一个模型一个记录。存 Blob 可在查询状态时只读描述信息，不展开百兆权重。
async function record(mode, action, signal) {
  let db;
  try {
    db = await new Promise((ok, fail) => {
      const req = indexedDB.open('wanglaibu-models', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('models');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
    signal?.throwIfAborted();
    return await new Promise((ok, fail) => {
      const tx = db.transaction('models', mode);
      const req = action(tx.objectStore('models'));
      const cancel = () => { try { tx.abort(); } catch { /* 事务已提交 */ } };
      signal?.addEventListener('abort', cancel, { once: true });
      tx.oncomplete = tx.onabort = (event) => {
        signal?.removeEventListener('abort', cancel);
        if (event.type === 'abort') fail(tx.error);
        else ok(req.result);
      };
    });
  } catch {
    signal?.throwIfAborted();
    throw failure('storage');
  } finally { db?.close(); }
}

async function stored(name) {
  const { revision, files, bytes } = model(name);
  const row = await record('readonly', (store) => store.get(name));
  if (row?.revision !== revision) return null;
  const total = Object.keys(files).reduce((sum, path) => sum + row.files?.[basename(path)]?.size, 0);
  return total === bytes ? row.files : null;
}

export async function installed(name) {
  // 旧版本或不完整的 E5 记录也应允许清理，无需为此读取权重。
  if (name === 'e5') return !!(await record('readonly', store => store.getKey(name)));
  return !!(await stored(name));
}

export async function remove(name) {
  model(name);
  await record('readwrite', (store) => store.delete(name));
}

async function check(buffer, expected) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const hash = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== expected) throw failure('integrity');
}

export async function readFiles(name) {
  if (name !== 'bge') throw failure('missing');
  const blobs = await stored(name);
  if (!blobs) throw failure('missing');
  const files = {};
  for (const [path, sha] of Object.entries(model(name).files)) {
    const key = basename(path);
    const buffer = await blobs[key].arrayBuffer().catch(() => { throw failure('storage'); });
    await check(buffer, sha);
    files[key] = buffer;
  }
  return files;
}

export async function download(name, { signal, onProgress } = {}) {
  if (name !== 'bge') throw failure('missing');
  const { repo, revision, files, bytes } = model(name);
  const blobs = {};
  let received = 0;
  for (const [path, sha] of Object.entries(files)) {
    signal?.throwIfAborted();
    const chunks = [];
    try {
      const res = await fetch('https://huggingface.co/' + repo + '/resolve/' + revision + '/' + path, {
        signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      });
      if (!res.ok || !res.body) throw failure('network');
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > bytes) {
          await reader.cancel();
          throw failure('integrity');
        }
        chunks.push(value);
        onProgress?.(received);
        signal?.throwIfAborted();
      }
    } catch (e) {
      signal?.throwIfAborted();
      throw e?.code === 'integrity' ? e : failure('network');
    }
    const blob = new Blob(chunks);
    chunks.length = 0;
    await check(await blob.arrayBuffer(), sha);
    blobs[basename(path)] = blob;
  }
  if (received !== bytes) throw failure('integrity');
  // 网络和校验均在事务外完成，失败或取消时原记录不变。
  await record('readwrite', (store) => store.put({ revision, files: blobs }, name), signal);
}
