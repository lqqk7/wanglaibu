import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { make } from '../src/lib/backup.js';
import { diagnosticTransition } from '../src/lib/diagnostics.js';

const source = readFileSync(new URL('../src/lib/diagnostics.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
const ttl = 48 * 3600000;
const key = 'wlbDiagnostics';
const secret = 'private@example.org/x?cookie=secret';
const privateData = {
  handle: secret, name: secret, viewerId: '1000000000000000001', state: { notes: { 1: secret } },
  users: [{ id: '1111111', name: secret }], cursor: secret, text: secret, error: secret, token: secret, url: secret,
  events: [{ type: 'action', id: secret }], sum: { follow: [secret] }, authorization: secret,
};
function fixture() {
  const data = { consent: true, state_42: privateData };
  let now = Date.UTC(2026, 11, 17), scheduled, chain = Promise.resolve();
  const event = () => ({ addListener(fn) { this.dispatch = fn; } });
  const local = {
    get: async keys => structuredClone(Object.fromEntries(keys.map(k => [k, data[k]]))),
    async set(patch) { Object.assign(data, structuredClone(patch)); },
    async remove(k) { delete data[k]; },
    onChanged: event(),
  };
  const chrome = {
    runtime: { getManifest: () => ({ version: '0.3.3' }), onInstalled: event(), onStartup: event() },
    storage: { local }, alarms: {
      onAlarm: event(),
      async create(k, { when }) { assert.equal(k, key); scheduled = when; },
      async clear(k) { assert.equal(k, key); scheduled = undefined; },
    },
  };
  const ctx = { chrome, locale: () => 'zh-CN', Date: class extends Date { static now() { return now; } },
    navigator: { userAgent: 'Windows Chrome/140.1 ' + secret, locks: { request(k, cb) {
      assert.equal(k, key);
      const result = chain.then(cb);
      chain = result.catch(() => {});
      return result;
    } } } };
  vm.runInNewContext(source + '\ninstallDiagnostics();', ctx);
  return { data, chrome, ctx, now: () => now, advance: n => { now += n; },
    scheduled: () => scheduled, fire: changes => local.onChanged.dispatch(changes), flush: () => chain };
}

test('未同意不记录；写入和预览均按白名单过滤，拒绝自由文本、非法枚举和伪造字段', async () => {
  const f = fixture();
  const { ctx, data } = f;
  data.consent = false;
  await ctx.recordDiagnostic('PANEL_ERROR');
  assert.equal(data[key], undefined);
  data.consent = true;
  await ctx.recordConnection({ ok: true, viewerId: privateData.viewerId, diagnostic: { ...privateData, nav: false, layout: 'wide' } });
  await ctx.recordDiagnostic('__proto__', privateData);
  await ctx.recordDiagnostic('API_ERROR', { ...privateData, at: 5, status: 503, op: 'Following', reason: secret,
    layout: secret, nav: secret, round: 199999, wait: 999999999, progress: -3, delta: 1.3 });
  assert.deepEqual(data[key], [
    { at: f.now(), code: 'AUTH_HANDLE_MISSING', scope: 'panel', login: true, nav: false, layout: 'wide' },
    { at: f.now(), code: 'API_ERROR', op: 'Following', status: 503 },
  ]);
  Object.assign(data[key][1], privateData, { op: secret });
  data[key].push({ at: f.now(), code: secret });
  const report = await ctx.diagnosticReport();
  assert.match(report, /AUTH_HANDLE_MISSING/);
  assert.match(report, /HTTP=503/);
  assert.doesNotMatch(report + JSON.stringify(data[key]), /private|secret|1000000000000000001|1111111/);
  assert.equal(data[key].length, 2);
  assert.deepEqual(data.state_42, privateData);
});

test('账号识别只保留来源、解析状态和有限的尝试次数，中文与英文报告均不包含原值', async () => {
  const { ctx, data } = fixture();
  const diagnostic = { ...privateData, source: 'none', byName: 'other', byId: 'rate', viewer: 'noName',
    initState: 'unsafeId', loaded: true, nav: false, profile: false, initial: false };
  await ctx.recordConnection({ ok: true, ...privateData, handle: null, diagnostic }, true, 'filters', 24);
  const dirty = Object.fromEntries(['source', 'byName', 'byId', 'viewer', 'initState', 'loaded'].map(k => [k, secret]));
  await ctx.recordConnection({ ok: true, ...privateData, diagnostic: dirty }, true, secret, 25);
  assert.deepEqual(data[key][1], { at: Date.UTC(2026, 11, 17), code: 'AUTH_READY', login: true });
  Object.assign(data[key][1], dirty, { attempt: -1, scope: secret });
  const zh = await ctx.diagnosticReport();
  for (const field of ['识别位置=质量过滤页', '尝试次数=24', '页面加载完成=是', '初始资料解析=数字 ID 精度不足',
    '按用户名查询=非本人', '按 ID 查询=限流', '登录用户查询=缺少用户名']) assert.ok(zh.includes(field), field);
  ctx.locale = () => 'en-US';
  const en = await ctx.diagnosticReport();
  assert.match(en, /scope=filters.*source=none.*byId=rate.*viewer=noName.*attempt=24/);
  assert.doesNotMatch(zh + en + JSON.stringify(data[key]), /private|secret|1000000000000000001|1111111/);
});

test('同一浏览器资料的后台与侧栏串行写入，最多保留 2000 条，按时间清理且撤回同意不留日志', async () => {
  const f = fixture();
  const { data, ctx } = f;
  const start = f.now();
  data[key] = Array.from({ length: 1999 }, (_, i) => ({ at: start - 2000 + i, code: 'SCAN_PROGRESS' }));
  await Promise.all([ctx.recordDiagnostic('SCAN_START'), ctx.recordDiagnostic('SCAN_CHECK'), ctx.recordDiagnostic('SCAN_RESUME')]);
  assert.equal(data[key].length, 2000);
  assert.deepEqual(data[key].slice(-3).map(e => e.code), ['SCAN_START', 'SCAN_CHECK', 'SCAN_RESUME']);
  assert.equal(f.scheduled(), start - 1998 + ttl);
  f.advance(ttl - 1);
  f.chrome.alarms.onAlarm.dispatch({ name: key });
  await f.flush();
  assert.equal(data[key].length, 3);
  assert.equal(f.scheduled(), start + ttl);
  f.advance(1);
  f.chrome.runtime.onStartup.dispatch();
  await f.flush();
  assert.equal(data[key], undefined);
  await Promise.all([ctx.recordDiagnostic('SCAN_CHECK'), ctx.clearDiagnostics()]);
  assert.equal(data[key], undefined);
  assert.equal(f.scheduled(), undefined);
  await ctx.recordDiagnostic('SCAN_COMPLETE');
  data.consent = false;
  f.fire({ consent: { oldValue: true } });
  await f.flush();
  assert.equal(data[key], undefined);
  assert.deepEqual(data.state_42, privateData);
});

test('后台监听记录阶段、进度、限流、复核、人数差额及任务结果，不存名单总数或账号明细', async () => {
  const f = fixture();
  const now = f.now();
  const base = { ...privateData, phase: 'running', op: 'Followers', got: 1004, total: 2010, quality: 'off' };
  f.fire({ scanJob_42: { newValue: base }, taskJob_42: { newValue: { ...privateData, kind: 'idle', phase: 'scanning', roundNo: 2 } } });
  const change = (patch, oldValue = base) => f.fire({ scanJob_42: { oldValue, newValue: { ...base, ...patch } } });
  change({ phase: 'waiting', waitUntil: now + 50000 });
  change({ phase: 'waiting', verifyAt: now + 90000 });
  change({ phase: 'checking', recovering: true });
  change({ phase: 'incomplete', got: 2009 });
  f.fire({ taskJob_42: { newValue: { ...privateData, phase: 'error', reason: 'uncertain', kind: 'batch', action: 'unfollow' } } });
  await f.flush();
  const rows = f.data[key];
  assert.deepEqual(rows.map(e => e.code), ['SCAN_PROGRESS', 'TASK_SCAN', 'RATE_LIMIT', 'SCAN_RETRY', 'SCAN_RESUME', 'SCAN_INCOMPLETE', 'TASK_ERROR']);
  assert.equal(rows[0].progress, 40);
  assert.equal(rows[2].wait, 50);
  assert.equal(rows[3].reason, 'verify');
  assert.equal(rows[5].delta, -1);
  assert.equal(rows[6].op, 'unfollow');
  assert.equal(diagnosticTransition(true, base, { ...base, got: 1003 }), null);
  assert.doesNotMatch(JSON.stringify(rows), /private|1000000000000000001|2010|2009|1004|secret/);
});

test('普通备份不带诊断日志', () => {
  const backup = make({ [key]: [{ at: Date.now(), code: 'AUTH_HANDLE_MISSING' }] }, [], [], Date.now());
  assert.doesNotMatch(JSON.stringify(backup), /AUTH_HANDLE_MISSING|wlbDiagnostics/);
});
