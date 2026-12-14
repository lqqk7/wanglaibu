// 刷到的帖子、别人给我的回复，以及用户自选的本地保存目录句柄，存在扩展自己的 IndexedDB。
import { addSnap } from './heat.js';
const KEEP = 30 * 864e5;
const STORES = ['posts', 'replies', 'sent', 'kv'];
let opening;
const open = () =>
  (opening ||= new Promise((ok, fail) => {
    const r = indexedDB.open('wanglaibu', 3);
    r.onupgradeneeded = () => {
      const d = r.result;
      // 旧记录没有浏览账号。升级事务中逐条搬迁，保留原始快照。
      const old = d.objectStoreNames.contains('posts') && r.transaction.objectStore('posts');
      if (old) old.name = 'oldPosts';
      const posts = d.createObjectStore('posts', { keyPath: ['viewerId', 'id'] });
      posts.createIndex('postedAt', 'postedAt');
      if (old) old.openCursor().onsuccess = (event) => {
        const row = event.target.result;
        if (!row) return d.deleteObjectStore('oldPosts');
        posts.put({ ...row.value, viewerId: '' });
        row.continue();
      };
      d.createObjectStore('sent', { keyPath: 'id' }).createIndex('me', 'me');
      if (!d.objectStoreNames.contains('replies')) d.createObjectStore('replies', { keyPath: 'id' }).createIndex('who', ['me', 'uid']);
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); opening = null; };
      ok(r.result);
    };
    r.onerror = () => { opening = null; fail(r.error); };
  }));
const finished = (tx) => new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error); });
const result = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });

export async function savePosts(posts, now = Date.now()) {
  const tx = (await open()).transaction(['posts', 'replies', 'sent'], 'readwrite');
  const store = tx.objectStore('posts');
  for (const { toMe, ...p } of posts) {
    if (toMe && p.uid !== toMe) tx.objectStore('replies').put({ id: p.id, me: toMe, uid: p.uid, at: p.postedAt });
    if (p.uid === p.viewerId && p.replyTo && p.replyTo !== p.uid) {
      tx.objectStore('sent').put({ direction: 'out', id: p.id, me: p.uid, uid: p.replyTo, at: p.postedAt });
    }
    if (now - p.postedAt > KEEP) continue;
    const old = store.get([p.viewerId, p.id]);
    old.onsuccess = () => {
      const sources = [...new Set([...(old.result?.sources || []), ...(p.sources || [])])];
      store.put({ ...p, sources, seenAt: now, snaps: addSnap(old.result?.snaps, now, p.views) });
    };
  }
  await finished(tx);
}
export async function prune(now = Date.now()) {
  const tx = (await open()).transaction('posts', 'readwrite');
  const req = tx.objectStore('posts').index('postedAt').openCursor(IDBKeyRange.upperBound(now - KEEP));
  req.onsuccess = () => { const c = req.result; if (c) { c.delete(); c.continue(); } };
  await finished(tx);
}
const all = async (name) => result((await open()).transaction(name).objectStore(name).getAll());
export async function allPosts(viewerId, { includeLegacy = true } = {}) {
  if (viewerId === undefined) return all('posts');
  const store = (await open()).transaction('posts').objectStore('posts');
  const read = (id) => result(store.getAll(IDBKeyRange.bound([id], [id, []])));
  if (!includeLegacy) return read(viewerId);
  const [rows, legacy] = await Promise.all([read(viewerId), read('')]);
  const selected = new Map(legacy.map((p) => [p.id, p]));
  for (const p of rows) selected.set(p.id, p);
  return [...selected.values()];
}
export const sentReplies = async (me) => result((await open()).transaction('sent').objectStore('sent').index('me').getAll(me));
export const allSent = () => all('sent');
export const repliesFrom = async (me, uid) => result((await open()).transaction('replies').objectStore('replies').index('who').getAll([me, uid]));
export const allReplies = () => all('replies');
export const repliesSince = async (me, at) => (await result((await open()).transaction('replies').objectStore('replies').index('who').getAll(IDBKeyRange.bound([me], [me, []])))).filter((r) => r.at >= at);
export async function getKV(key) {
  return result((await open()).transaction('kv').objectStore('kv').get(key));
}
export async function setKV(key, val) {
  const tx = (await open()).transaction('kv', 'readwrite');
  if (val == null) tx.objectStore('kv').delete(key);
  else tx.objectStore('kv').put(val, key);
  await finished(tx);
}
// 同一账号的断点元数据和分页增量共用事务，避免侧栏关闭时只写入其中一项。
// 数组键按页号排序，与媒体目录等字符串键相互独立。
export async function scanRecord(viewerId, action) {
  const key = ['scan', viewerId];
  const range = IDBKeyRange.bound(key, [...key, []]);
  const tx = (await open()).transaction('kv', 'readwrite');
  const kv = tx.objectStore('kv');
  const done = finished(tx);
  try {
    const old = await result(kv.get(key));
    let page = old?.page || 0;
    const value = await action(old?.meta, {
      clear() { kv.delete(range); page = 0; },
      resetPages() { kv.delete(IDBKeyRange.bound([...key, 1], [...key, []])); page = 0; },
      stage(users) { kv.put(users, [...key, 0]); },
      following: () => result(kv.get([...key, 0])),
      put(meta, users) {
        if (users.length) kv.put(users, [...key, ++page]);
        kv.put({ meta, page }, key);
      },
      pages: () => result(kv.getAll(IDBKeyRange.bound([...key, 1], [...key, []]))),
    });
    await done;
    return value;
  } catch (e) {
    try { tx.abort(); } catch { /* 事务已结束 */ }
    await done.catch(() => {});
    throw e;
  }
}
// 从备份恢复：并进来，本机更新的帖子不覆盖
export async function restore(posts, replies, sent = [], now = Date.now()) {
  const tx = (await open()).transaction(['posts', 'replies', 'sent'], 'readwrite');
  const store = tx.objectStore('posts');
  for (const r of sent) tx.objectStore('sent').put(r);
  for (const r of replies) tx.objectStore('replies').put(r);
  for (const p of posts) {
    if (now - p.postedAt > KEEP) continue;
    const old = store.get([p.viewerId, p.id]);
    old.onsuccess = () => { if (!(old.result?.seenAt > p.seenAt)) store.put(p); };
  }
  await finished(tx);
}
export async function clear() {
  const tx = (await open()).transaction(STORES, 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  await finished(tx);
}
