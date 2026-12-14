// 断点与正式名册分开保存。只有扫描完成并校验名单后，才会更新名册。
import { scanRecord } from './db.js';

const hour = 3600e3;
const userId = (id) => typeof id === 'string' && /^\d{1,25}$/.test(id);
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const valid = (m) => m && typeof m.runId === 'string' && m.runId && ['Following', 'Followers'].includes(m.op) &&
  count(m.got) && count(m.at) && count(m.startedAt) && count(m.waitUntil) && typeof m.cursor === 'string';

export async function saveCheckpoint(viewerId, meta, users = [], { following, aligned = false } = {}) {
  const { runId, op, tabId, documentId, got, at, startedAt } = meta;
  const next = {
    runId, op, tabId, documentId, got, at, startedAt,
    quick: !!meta.quick, direct: op === 'Following' && !!meta.direct, total: count(meta.total) ? meta.total : null,
    waitUntil: meta.waitUntil ?? 0, cursor: meta.cursor ?? '',
  };
  if (!userId(viewerId) || !valid(next) || !Array.isArray(users) || !users.every((u) => userId(u?.id))) return false;
  if (meta.terminal && op === 'Followers' && !next.quick && got === next.total) next.terminal = true;
  return scanRecord(viewerId, (old, store) => {
    const same = old?.runId === runId;
    if (old && !same && old.startedAt > startedAt) return false;
    if (same && (old.at > at || (old.op === 'Followers' && op === 'Following'))) return false;
    const append = same && old.op === op;
    const previous = append ? old.got : 0;
    if (aligned && (!append || op !== 'Followers' || got !== users.length || !got)) return false;
    if ((!aligned && got < previous) || got > previous + users.length) return false;
    // 侧栏重连原名单页时会收到当前文档的整份快照，覆盖旧分块以免重复堆积。
    const snapshot = append && !next.direct && got > 0 && got === users.length && new Set(users.map((u) => u.id)).size === got;
    if (aligned && !snapshot) return false;
    if (old && !append) store.clear();
    else if (snapshot) store.resetPages();
    if (following) store.stage(following);
    store.put(next, users);
    return true;
  });
}

export async function loadCheckpoint(viewerId, { withUsers = false } = {}) {
  if (!userId(viewerId)) return null;
  return scanRecord(viewerId, async (meta, store) => {
    if (!meta) return null;
    if (!valid(meta) || Date.now() >= Math.max(meta.at + 24 * hour, meta.waitUntil + hour)) {
      store.clear();
      return null;
    }
    if (!withUsers) return meta;
    const byId = new Map();
    for (const page of await store.pages()) {
      for (const user of page) byId.set(user.id, user);
    }
    if (byId.size !== meta.got) { store.clear(); return null; }
    const following = meta.op === 'Followers' && await store.following();
    return { ...meta, users: [...byId.values()], ...(following && { following }) };
  });
}

export async function clearCheckpoint(viewerId, runId) {
  if (!userId(viewerId)) return false;
  return scanRecord(viewerId, (meta, store) => {
    if (runId != null && meta?.runId !== runId) return false;
    store.clear();
    return true;
  });
}
