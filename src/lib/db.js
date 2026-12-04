// 刷到的帖子和别人给我的回复，存在扩展自己的 IndexedDB。
import { addSnap } from './heat.js';
const KEEP = 30 * 864e5;
const STORES = ['posts', 'replies'];
let opening;
const open = () =>
  (opening ||= new Promise((ok, fail) => {
    const r = indexedDB.open('wanglaibu', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('posts', { keyPath: 'id' }).createIndex('postedAt', 'postedAt');
      r.result.createObjectStore('replies', { keyPath: 'id' }).createIndex('who', ['me', 'uid']);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { opening = null; fail(r.error); };
  }));
const finished = (tx) => new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error); });
const result = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });

export async function savePosts(posts, now = Date.now()) {
  const tx = (await open()).transaction(STORES, 'readwrite');
  const store = tx.objectStore('posts');
  for (const { toMe, ...p } of posts) {
    if (toMe && p.uid !== toMe) tx.objectStore('replies').put({ id: p.id, me: toMe, uid: p.uid, at: p.postedAt });
    if (now - p.postedAt > KEEP) continue;
    const old = store.get(p.id);
    old.onsuccess = () => store.put({ ...p, seenAt: now, snaps: addSnap(old.result?.snaps, now, p.views) });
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
export const allPosts = () => all('posts');
export const repliesFrom = async (me, uid) => result((await open()).transaction('replies').objectStore('replies').index('who').getAll([me, uid]));
export const allReplies = () => all('replies');
export const repliesSince = async (me, at) => (await result((await open()).transaction('replies').objectStore('replies').index('who').getAll(IDBKeyRange.bound([me], [me, []])))).filter((r) => r.at >= at);
// 从备份恢复：并进来，本机更新的帖子不覆盖
export async function restore(posts, replies, now = Date.now()) {
  const tx = (await open()).transaction(STORES, 'readwrite');
  const store = tx.objectStore('posts');
  for (const r of replies) tx.objectStore('replies').put(r);
  for (const p of posts) {
    if (now - p.postedAt > KEEP) continue;
    const old = store.get(p.id);
    old.onsuccess = () => { if (!(old.result?.seenAt > p.seenAt)) store.put(p); };
  }
  await finished(tx);
}
export async function clear() {
  const tx = (await open()).transaction(STORES, 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  await finished(tx);
}
