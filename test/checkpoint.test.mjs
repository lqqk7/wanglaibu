import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/lib/scan-checkpoint.js', import.meta.url), 'utf8')
  .replace("import { scanRecord } from './db.js';", '').replaceAll('export async function', 'async function');
const now = 1800000000000;
const hour = 3600e3;
const meta = { runId: 'run', op: 'Following', quick: false, direct: true, tabId: 2, documentId: 'T', got: 0, total: null, waitUntil: 0, cursor: '', at: now, startedAt: now };
const user = (id, name = '用户') => ({ id: String(id), name });

// 模拟 IndexedDB 的原子读改写。加载摘要不应读取分页内容。
function fixture() {
  const rows = new Map();
  let clock = now;
  const scanRecord = async (id, action) => {
    let data = structuredClone(rows.get(id));
    const out = await action(data?.meta, {
      clear() { data = undefined; },
      resetPages() { data.pages = []; },
      stage(following) { data = { pages: [], following }; },
      following: () => data.following,
      put(meta, users) {
        data ||= { pages: [] };
        if (users.length) data.pages.push(users);
        data.meta = meta;
      },
      pages: () => data.pages,
    });
    if (data) rows.set(id, structuredClone(data));
    else rows.delete(id);
    return structuredClone(out);
  };
  const methods = vm.runInNewContext(source + '\n({ saveCheckpoint, loadCheckpoint, clearCheckpoint })', { scanRecord, Date: { now: () => clock } });
  return { ...methods, rows, advance: (elapsed) => { clock += elapsed; } };
}

test('断点只追加本页，限流更新不增加分块，读取按 ID 去重且保留首次出现顺序', async () => {
  const { saveCheckpoint, loadCheckpoint, rows } = fixture();
  assert.ok(await saveCheckpoint('1', { ...meta, got: 2, cursor: 'A' }, [user(2), user(3)]));
  assert.ok(await saveCheckpoint('1', { ...meta, got: 3, cursor: 'B' }, [user(3, '新名称'), user(4)]));
  const paused = { ...meta, got: 3, cursor: 'B', waitUntil: now + hour };
  assert.ok(await saveCheckpoint('1', { ...paused, unrelated: 'ignored' }, []));
  assert.deepEqual(rows.get('1').pages.map((p) => p.length), [2, 2]);
  assert.deepEqual(await loadCheckpoint('1'), paused);
  assert.deepEqual((await loadCheckpoint('1', { withUsers: true })).users, [user(2), user(3, '新名称'), user(4)]);
});

test('断点按账号和扫描阶段隔离，拒绝迟到页、页数跳跃和旧扫描清理', async () => {
  const { saveCheckpoint, loadCheckpoint, clearCheckpoint } = fixture();
  await saveCheckpoint('1', { ...meta, got: 1 }, [user(2)]);
  await saveCheckpoint('2', meta);
  assert.equal(await saveCheckpoint('1', { ...meta, got: 5 }, [user(4)]), false);
  assert.equal(await saveCheckpoint('1', meta), false);
  assert.ok(await saveCheckpoint('1', { ...meta, op: 'Followers', got: 1 }, [user(5)]));
  assert.equal(await saveCheckpoint('1', { ...meta, got: 2 }, [user(8)]), false);
  assert.deepEqual((await loadCheckpoint('1', { withUsers: true })).users, [user(5)]);
  assert.ok(await saveCheckpoint('1', { ...meta, runId: 'new', startedAt: now + 1, at: now + 1 }));
  assert.equal(await saveCheckpoint('1', meta), false);
  assert.equal(await clearCheckpoint('1', 'run'), false);
  assert.deepEqual((await loadCheckpoint('1', { withUsers: true })).users, []);
  assert.ok(await clearCheckpoint('1', 'new'));
  assert.equal(await loadCheckpoint('1'), null);
  assert.deepEqual(await loadCheckpoint('2'), meta);
});

test('断点默认 24 小时失效，长限流至重置后一小时才清理，残缺数据不能续扫', async () => {
  const { saveCheckpoint, loadCheckpoint, rows, advance } = fixture();
  await saveCheckpoint('1', meta);
  await saveCheckpoint('2', { ...meta, waitUntil: now + 28 * hour });
  await saveCheckpoint('3', { ...meta, got: 1 }, [user(5)]);
  rows.get('3').pages = [];
  assert.equal(await loadCheckpoint('3', { withUsers: true }), null);
  advance(24 * hour);
  assert.equal(await loadCheckpoint('1'), null);
  assert.equal(rows.has('1'), false);
  assert.ok(await loadCheckpoint('2'));
  advance(5 * hour);
  assert.equal(await loadCheckpoint('2'), null);
});

test('原标签页反复重连只保留一份整表快照，后续继续增量写入', async () => {
  const { saveCheckpoint, loadCheckpoint, rows } = fixture();
  const data = { ...meta, op: 'Followers', direct: false };
  for (let i = 0; i < 3; i++) {
    await saveCheckpoint('1', { ...data, got: 2 }, [user(2), user(3, String(i))]);
  }
  await saveCheckpoint('1', { ...data, got: 3 }, [user(4)]);
  assert.deepEqual(rows.get('1').pages.map((p) => p.length), [2, 1]);
  assert.deepEqual((await loadCheckpoint('1', { withUsers: true })).users, [user(2), user(3, '2'), user(4)]);
});

test('首页重新对齐时只替换粉丝页，保留同一任务暂存的关注名单', async () => {
  const { saveCheckpoint, loadCheckpoint } = fixture();
  const start = { ...meta, op: 'Followers', direct: false };
  const following = [user(9)];
  assert.ok(await saveCheckpoint('1', start, [], { following }));
  assert.ok(await saveCheckpoint('1', { ...start, got: 3, cursor: 'a' }, [user(1), user(2), user(3)]));
  assert.equal(await saveCheckpoint('1', { ...start, got: 2, cursor: 'a' }, [user(1), user(2)]), false);
  assert.ok(await saveCheckpoint('1', { ...start, got: 2, cursor: 'a' }, [user(2), user(3)], { aligned: true }));
  const current = await loadCheckpoint('1', { withUsers: true });
  assert.deepEqual(current.following, following);
  assert.deepEqual(current.users, [user(2), user(3)]);
  assert.ok(!('following' in await loadCheckpoint('1')));
});
