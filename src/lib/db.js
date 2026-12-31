// 刷到的帖子、别人给我的回复，以及用户自选的本地保存目录句柄，存在扩展自己的 IndexedDB。
import { addSnap } from './heat.js';
import { chatId, lastChat, latestReply, POST_KEEP as KEEP } from './last-chat.js';
const STORES = ['posts', 'replies', 'sent', 'kv'];
let opening;
const open = () =>
  (opening ||= new Promise((ok, fail) => {
    const r = indexedDB.open('wanglaibu', 4);
    r.onupgradeneeded = ({ oldVersion }) => {
      const d = r.result, tx = r.transaction;
      if (oldVersion < 3) {
        // 旧记录没有浏览账号。升级事务中逐条搬迁，保留原始快照。
        const old = d.objectStoreNames.contains('posts') && tx.objectStore('posts');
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
      }
      // v3 已有分账号的正文和双向日志，只补索引，不能再次搬迁。
      for (const name of ['sent', 'replies']) tx.objectStore(name).createIndex('latest', ['me', 'uid', 'at']);
      tx.objectStore('posts').createIndex('chat', ['viewerId', 'id', 'uid', 'postedAt', 'replyTo', 'replyToPost']);
    };
    // 旧窗口迟迟未释放连接时，不让所有读写一直等待。原请求解锁后仍可恢复。
    let blocked;
    r.onblocked = () => { blocked = setTimeout(() => fail(new Error('Database upgrade blocked')), 5000); };
    r.onsuccess = () => {
      clearTimeout(blocked);
      r.result.onversionchange = () => { r.result.close(); opening = null; };
      opening = Promise.resolve(r.result);
      ok(r.result);
    };
    r.onerror = () => { clearTimeout(blocked); opening = null; fail(r.error); };
  }));
const finished = (tx) => new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error); });
const result = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });

// 通知已打开的时间线重查入口。只发发生变化的账号编号，不传帖子和正文。
async function refreshChats(changes) {
  if (!globalThis.chrome?.tabs || (changes && !changes.size)) return;
  const { consent, showLastChat } = await chrome.storage.local.get(['consent', 'showLastChat']);
  if (!consent || !showLastChat) return;
  for (const { id } of await chrome.tabs.query({ url: 'https://x.com/*' })) {
    chrome.tabs.sendMessage(id, { type: 'wlbChatChange', changes: changes && [...changes] }, { frameId: 0 }).catch(() => {});
  }
}

export async function savePosts(posts, now = Date.now()) {
  const tx = (await open()).transaction(['posts', 'replies', 'sent'], 'readwrite');
  const store = tx.objectStore('posts');
  const changes = new Set();
  for (const { toMe, ...p } of posts) {
    if (toMe && p.uid !== toMe) {
      tx.objectStore('replies').put({ id: p.id, me: toMe, uid: p.uid, at: p.postedAt });
      changes.add(toMe + ':' + p.uid);
    }
    if (p.uid === p.viewerId && p.replyTo && p.replyTo !== p.uid) {
      tx.objectStore('sent').put({ direction: 'out', id: p.id, me: p.uid, uid: p.replyTo, at: p.postedAt });
      changes.add(p.uid + ':' + p.replyTo);
    }
    if (now - p.postedAt > KEEP) continue;
    const old = store.get([p.viewerId, p.id]);
    old.onsuccess = () => {
      const sources = [...new Set([...(old.result?.sources || []), ...(p.sources || [])])];
      store.put({ ...p, sources, seenAt: now, snaps: addSnap(old.result?.snaps, now, p.views) });
    };
  }
  await finished(tx);
  refreshChats(changes).catch(() => {});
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
// 只读取当前账号选中的原帖。灵感夹和待回清单不需要把整份首页记录加载到侧栏。
export async function getIdeaPosts(viewerId, ids, now = Date.now()) {
  const valid = id => typeof id === 'string' && /^\d{1,25}$/.test(id);
  if (!valid(viewerId)) return [];
  const keys = [...new Set(ids)].filter(valid);
  if (!keys.length) return [];
  const store = (await open()).transaction('posts').objectStore('posts');
  const posts = await Promise.all(keys.map(id => result(store.get([viewerId, id]))));
  return posts.filter(p => p && p.viewerId === viewerId && p.postedAt > now - KEEP && p.postedAt <= now);
}
// 近七天以外只取本人直接答过的来帖。已发回复只读索引上的方向、时间和父帖编号。
export async function getInboxPosts(viewerId, exchanges, now = Date.now()) {
  if (!chatId(viewerId)) return [];
  const received = new Map(), sent = new Map(), read = new Set();
  for (const r of exchanges) {
    if (r.me !== viewerId || !chatId(r.id) || !chatId(r.uid) || r.at > now || !(r.at > now - KEEP)) continue;
    if (r.direction === 'out') sent.set(r.id, r);
    else if (r.direction == null || r.direction === 'in') {
      received.set(r.id, r);
      if (r.at > now - 7 * 864e5) read.add(r.id);
    }
  }
  const index = sent.size && (await open()).transaction('posts').objectStore('posts').index('chat');
  const routes = await Promise.all([...sent].map(async ([id, r]) => {
    const c = await result(index.openKeyCursor(IDBKeyRange.bound([viewerId, id], [viewerId, id, []])));
    if (!c) return;
    const [, , uid, postedAt, replyTo, replyToPost] = c.key;
    if (uid !== viewerId || r.at !== postedAt || r.uid !== replyTo) return;
    const parent = received.get(replyToPost);
    if (parent?.uid === replyTo && parent.at <= postedAt) read.add(replyToPost);
    return { viewerId, id, uid, postedAt, replyTo, replyToPost };
  }));
  const incoming = await getIdeaPosts(viewerId, read, now);
  const rows = incoming.filter(p => p.uid === received.get(p.id).uid && p.postedAt === received.get(p.id).at);
  return rows.concat(routes.filter(Boolean));
}
export const sentReplies = async (me) => result((await open()).transaction('sent').objectStore('sent').index('me').getAll(me));
export const allSent = () => all('sent');
export const repliesFrom = async (me, uid) => result((await open()).transaction('replies').objectStore('replies').index('who').getAll([me, uid]));
export const allReplies = () => all('replies');
export const repliesSince = async (me, at) => (await result((await open()).transaction('replies').objectStore('replies').index('who').getAll(IDBKeyRange.bound([me], [me, []])))).filter((r) => r.at >= at);
// 每个作者只取收、发两条最新索引键。列表不取正文，也不返回回复时间或帖子编号。
export async function chatRecords(viewer, ids, detail = false, now = Date.now()) {
  const tx = (await open()).transaction(['posts', 'replies', 'sent']);
  const posts = tx.objectStore('posts');
  const latest = async (uid, mine) => {
    const index = tx.objectStore(mine ? 'sent' : 'replies').index('latest');
    const c = await result(index.openKeyCursor(IDBKeyRange.bound([viewer, uid, 1], [viewer, uid, now]), 'prev'));
    return c && chatId(c.primaryKey) ? { mine, id: c.primaryKey, at: c.key[2] } : null;
  };
  const read = async id => {
    if (detail) return result(posts.get([viewer, id]));
    const c = await result(posts.index('chat').openKeyCursor(IDBKeyRange.bound([viewer, id], [viewer, id, []])));
    if (!c) return;
    const [viewerId, , uid, postedAt, replyTo, replyToPost] = c.key;
    return { viewerId, id, uid, postedAt, replyTo, replyToPost };
  };
  const rows = await Promise.all(ids.map(async uid => {
    const [received, sent] = await Promise.all([latest(uid, false), latest(uid, true)]);
    return lastChat(viewer, uid, latestReply(received, sent), read, detail, now);
  }));
  return detail ? rows[0] : rows.filter(Boolean);
}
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
  refreshChats().catch(() => {});
}
export async function clear() {
  const tx = (await open()).transaction(STORES, 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  await finished(tx);
  refreshChats().catch(() => {});
}
