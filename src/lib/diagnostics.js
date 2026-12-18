// 只接收固定事件、枚举和有界数值。绝不保存原始消息、异常、账号标识或请求内容。
import { locale } from './i18n.js';

const KEY = 'wlbDiagnostics';
const TTL = 48 * 3600_000;
const LIMIT = 2000;
const labels = {
  X_NOT_OPEN: ['没有打开 X 页面', 'No X page open'],
  X_UNREACHABLE: ['X 页面未响应', 'X page unreachable'],
  AUTH_SIGNED_OUT: ['未识别到登录账号', 'No signed-in account detected'],
  AUTH_HANDLE_MISSING: ['未识别到用户名', 'Username not detected'],
  AUTH_READY: ['已识别登录账号和用户名', 'Account and username detected'],
  SCAN_START: ['请求扫描', 'Scan requested'],
  SCAN_RESUME: ['从断点继续', 'Resuming checkpoint'],
  SCAN_RESTART: ['从头核对', 'Rechecking from the start'],
  SCAN_REJECTED: ['扫描未能启动', 'Scan not started'],
  SCAN_CHECK: ['检查扫描条件', 'Checking scan requirements'],
  SCAN_PROGRESS: ['读取名单', 'Reading list'],
  SCAN_VERIFY: ['重新核对名单', 'Rechecking list'],
  SCAN_FALLBACK: ['增量转完整扫描', 'Switched to full scan'],
  SCAN_COMPLETE: ['扫描结束', 'Scan finished'],
  SCAN_PAUSED: ['已暂停', 'Paused'],
  SCAN_STOPPED: ['已停止扫描', 'Scan stopped'],
  SCAN_RETRY: ['等待自动重试', 'Waiting to retry'],
  SCAN_FOREGROUND: ['需要前台继续', 'Foreground required'],
  SCAN_STALE: ['名单或游标已失效', 'List or cursor expired'],
  SCAN_INCOMPLETE: ['未能完整核对名单', 'List verification incomplete'],
  COUNT_MISMATCH: ['人数核对不符', 'Count mismatch'],
  SCAN_EXPIRED: ['断点已过期', 'Checkpoint expired'],
  SCAN_PAGE_ERROR: ['名单页加载失败', 'List page failed'],
  SCAN_SAVE_ERROR: ['断点保存失败', 'Could not save checkpoint'],
  AUTH_CHANGED: ['登录账号发生变化', 'Account changed'],
  FILTER_ON: ['质量过滤已开启', 'Quality filter on'],
  FILTER_OFF: ['质量过滤已关闭', 'Quality filter off'],
  FILTER_UNKNOWN: ['无法确认质量过滤', 'Quality filter unknown'],
  RATE_LIMIT: ['遇到 X 限流', 'X rate limit'],
  API_ERROR: ['X 请求异常', 'X request failed'],
  TASK_REJECTED: ['任务未能启动', 'Task not started'],
  TASK_SCAN: ['任务开始核对名单', 'Checking list for task'],
  TASK_PROGRESS: ['执行任务', 'Processing task'],
  TASK_WAIT: ['等待下轮或冷却结束', 'Waiting for next round or cooldown'],
  TASK_PAUSED: ['任务暂停', 'Task paused'],
  TASK_ERROR: ['任务异常', 'Task failed'],
  TASK_COMPLETE: ['任务结束', 'Task finished'],
  PANEL_ERROR: ['侧栏显示错误提示', 'Side panel reported an error'],
};
const profileStates = ['unseen', 'httpError', 'rate', 'unreadable', 'noUser', 'invalidId', 'mismatch', 'other', 'invalidName', 'noName', 'noQuery', 'found'];
const enums = {
  scope: ['panel', 'filters', 'followers', 'verify', 'actions'],
  source: ['none', 'nav', 'initial', 'byName', 'byId', 'viewer', 'task'],
  initState: ['absent', 'unreadable', 'unsafeId', 'mismatch', 'noUser', 'invalidName', 'noName', 'found'],
  byName: profileStates, byId: profileStates, viewer: profileStates,
  mode: ['quick', 'full', 'incremental', 'idle', 'batch'],
  op: ['Following', 'Followers', 'follow', 'unfollow', 'checkRelation'],
  reason: ['account', 'scan', 'busy', 'cooldown', 'uncertain', 'restart', 'cancelled', 'limit', 'failed',
    'invalid', 'empty', 'idle', 'quota', 'rate', 'retry', 'verify', 'partial', 'temporary', 'network'],
  quality: ['filter', 'off', 'unknown'],
  layout: ['narrow', 'wide'],
  check: ['match', 'mismatch', 'partial'],
};
const flags = ['login', 'nav', 'initial', 'profile', 'conflict', 'loaded'];
const bounds = { attempt: [1, 24], progress: [0, 100], delta: [-999999, 999999], wait: [0, 604800], status: [100, 599], round: [1, 9999] };

function clean(code, data, at) {
  if (typeof code !== 'string' || !Object.hasOwn(labels, code)) return null;
  const event = { at, code };
  for (const [key, values] of Object.entries(enums)) if (values.includes(data[key])) event[key] = data[key];
  for (const key of flags) if (typeof data[key] === 'boolean') event[key] = data[key];
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const n = data[key];
    if (Number.isSafeInteger(n) && n >= min && n <= max) event[key] = n;
  }
  return event;
}

// 侧栏与后台共用一把锁，避免并发写入覆盖、清空后旧记录回流。按最早记录安排清理。
async function access(action, entries = []) {
  return navigator.locks.request(KEY, async () => {
    const store = chrome.storage.local;
    const saved = await store.get(['consent', KEY]);
    const raw = Array.isArray(saved[KEY]) ? saved[KEY] : [];
    if (action === 'clear' || !saved.consent) {
      if (saved[KEY] !== undefined) await store.remove(KEY);
      if (saved[KEY] !== undefined || action === 'clear') await chrome.alarms.clear(KEY);
      return [];
    }
    const now = Date.now();
    const rows = [];
    for (const item of raw.slice(-LIMIT)) {
      if (!Number.isSafeInteger(item?.at) || item.at <= now - TTL || item.at > now) continue;
      const safe = clean(item.code, item, item.at);
      if (safe) rows.push(safe);
    }
    for (const entry of entries) rows.push({ ...entry, at: now });
    if (rows.length > LIMIT) rows.splice(0, rows.length - LIMIT);
    if (entries.length || JSON.stringify(rows) !== JSON.stringify(raw)) {
      if (rows.length) await store.set({ [KEY]: rows });
      else await store.remove(KEY);
    }
    if (rows.length && (action !== 'append' || rows[0].at !== raw[0]?.at)) {
      await chrome.alarms.create(KEY, { when: rows[0].at + TTL });
    }
    return rows;
  });
}

export function recordDiagnostic(code, fields = {}) {
  const safe = clean(code, fields, 0);
  // 诊断失败不能打断 X 操作，也不把错误原文写入其他日志。
  if (safe) return access('append', [safe]).catch(() => {});
}
export function clearDiagnostics() {
  return access('clear');
}

export function recordConnection(hi, open = true, scope = 'panel', attempt) {
  const code = !open ? 'X_NOT_OPEN' : !hi?.ok ? 'X_UNREACHABLE' : !hi.viewerId ? 'AUTH_SIGNED_OUT'
    : !hi.handle ? 'AUTH_HANDLE_MISSING' : 'AUTH_READY';
  const d = hi?.diagnostic;
  return recordDiagnostic(code, { login: !!hi?.viewerId, nav: d?.nav, initial: d?.initial,
    profile: d?.profile, conflict: d?.conflict, layout: d?.layout, loaded: d?.loaded, scope, attempt,
    source: d?.source, initState: d?.initState, byName: d?.byName, byId: d?.byId, viewer: d?.viewer });
}

const scanCodes = {
  checking: 'SCAN_CHECK', running: 'SCAN_PROGRESS', complete: 'SCAN_COMPLETE', paused: 'SCAN_PAUSED',
  filter: 'FILTER_ON', unknown: 'FILTER_UNKNOWN', foreground: 'SCAN_FOREGROUND', stale: 'SCAN_STALE',
  incomplete: 'SCAN_INCOMPLETE', expired: 'SCAN_EXPIRED', account: 'AUTH_CHANGED', page: 'SCAN_PAGE_ERROR',
  save: 'SCAN_SAVE_ERROR', cancelled: 'SCAN_STOPPED',
};
const taskCodes = { scanning: 'TASK_SCAN', running: 'TASK_PROGRESS', waiting: 'TASK_WAIT',
  paused: 'TASK_PAUSED', error: 'TASK_ERROR', complete: 'TASK_COMPLETE' };
const progress = j => Number.isSafeInteger(j.got) && Number.isSafeInteger(j.total) && j.total > 0
  ? Math.min(100, Math.floor(j.got * 10 / j.total) * 10) : undefined;

// 只观察状态变化，侧栏关闭时也能记录。进度按一成分档，不保留名单总人数。
export function diagnosticTransition(scan, before, job, now = Date.now()) {
  if (!job) return scan && ['running', 'checking', 'waiting', 'paused'].includes(before?.phase)
    ? clean('SCAN_STOPPED', {}, now) : null;
  const codes = scan ? scanCodes : taskCodes;
  const phase = job.phase;
  if (typeof phase !== 'string') return null;
  if (!Object.hasOwn(codes, phase) && !(scan && phase === 'waiting')) return null;
  let code = codes[phase];
  const data = { mode: scan ? job.quick ? 'quick' : job.incremental ? 'incremental' : 'full' : job.kind,
    op: scan ? job.op : job.action, quality: job.audit?.quality || job.quality, round: job.roundNo,
    progress: progress(job), reason: job.reason };
  if (phase === 'waiting') {
    const until = job.retryAt || job.verifyAt || job.waitUntil;
    data.wait = Math.ceil((until - now) / 1000);
    if (job.retryAt || job.verifyAt) {
      code = 'SCAN_RETRY';
      data.reason = job.retryAt ? 'retry' : 'verify';
    } else if (scan || job.reason === 'rate') code = 'RATE_LIMIT';
  }
  if (scan) {
    if (phase === 'checking' && (job.recovering || job.savedAt)) code = 'SCAN_RESUME';
    if (phase === 'running' && (job.rechecking || job.verifying)) code = 'SCAN_VERIFY';
    if (job.fallback && !before?.fallback && phase === 'running') code = 'SCAN_FALLBACK';
    if (phase === 'complete' || phase === 'incomplete') {
      const audit = job.audit;
      if (audit?.followingOK === false) {
        data.op = 'Following';
        data.check = 'mismatch';
        data.delta = audit.following - audit.followingTotal;
      } else if (job.mismatch || phase === 'incomplete') {
        if (Number.isSafeInteger(job.total) && Number.isSafeInteger(job.got) && job.total !== job.got && !job.incremental) {
          data.check = 'mismatch';
          data.delta = job.got - job.total;
        } else data.check = 'partial';
      } else if (job.partial) data.check = 'partial';
      else if (!job.quick) data.check = 'match';
    }
  }
  if (before && before.phase === phase && before.op === job.op && before.action === job.action &&
      before.rechecking === job.rechecking && before.verifying === job.verifying && before.fallback === job.fallback &&
      before.reason === job.reason && before.quality === job.quality && before.waitUntil === job.waitUntil &&
      before.verifyAt === job.verifyAt && before.retryAt === job.retryAt && progress(before) === data.progress) return null;
  return clean(code, data, now);
}

export function installDiagnostics() {
  const prune = () => access('prune').catch(() => {});
  chrome.runtime.onStartup.addListener(prune);
  chrome.runtime.onInstalled.addListener(prune);
  chrome.alarms.onAlarm.addListener(({ name }) => { if (name === KEY) prune(); });
  chrome.storage.local.onChanged.addListener(changes => {
    if (changes.consent && !changes.consent.newValue) { clearDiagnostics().catch(() => {}); return; }
    const entries = [];
    for (const [k, change] of Object.entries(changes)) {
      if (!/^(scanJob|taskJob)_\d+$/.test(k)) continue;
      const event = diagnosticTransition(k.startsWith('scanJob_'), change.oldValue, change.newValue);
      if (event) entries.push(event);
    }
    if (entries.length) access('append', entries).catch(() => {});
  });
}

const zhFields = {
  scope: '识别位置', attempt: '尝试次数', loaded: '页面加载完成', source: '识别来源', initState: '初始资料解析',
  byName: '按用户名查询', byId: '按 ID 查询', viewer: '登录用户查询',
  login: '登录 ID 可读', nav: '个人资料入口', initial: '初始资料', profile: '本人资料响应', conflict: '资料冲突',
  mode: '模式', op: '操作', layout: 'X 布局', reason: '原因', check: '人数核对', quality: '质量过滤',
  progress: '进度', delta: '人数差额', wait: '等待秒数', status: 'HTTP', round: '轮次',
};
const zhValues = {
  panel: '侧栏', filters: '质量过滤页', followers: '名单页', actions: '操作页',
  none: '无', nav: '个人资料入口', initial: '初始资料', byName: '按用户名查询', byId: '按 ID 查询',
  viewer: '登录用户查询', task: '同账号任务已核验的用户名', absent: '无初始数据', unseen: '尚未收到',
  unsafeId: '数字 ID 精度不足', httpError: '请求失败', unreadable: '解析失败', noUser: '缺少用户资料', invalidId: '缺少或无效 ID',
  other: '非本人', noQuery: '找不到查询接口', invalidName: '用户名格式异常', noName: '缺少用户名', found: '已匹配',
  quick: '快速', full: '完整', incremental: '增量', idle: '挂机', batch: '批量',
  Following: '正在关注', Followers: '粉丝', follow: '关注', unfollow: '取关', checkRelation: '关系核验',
  narrow: '窄屏', wide: '宽屏', match: '一致', mismatch: '不符', partial: '部分核对',
  filter: '开启', off: '关闭', unknown: '未知', rate: '限流', retry: '重试', verify: '复核',
  failed: '失败', cancelled: '已取消', cooldown: '冷却', quota: '额度', restart: '重启',
  temporary: '暂时异常', network: '网络', account: '账号变化', uncertain: '结果待确认', scan: '扫描',
  limit: '超过上限', busy: '忙碌', invalid: '状态变化', empty: '无待处理账号',
};
function line({ at, code, ...fields }, en) {
  const details = Object.entries(fields).map(([k, v]) => {
    const value = typeof v === 'boolean' ? (en ? (v ? 'yes' : 'no') : (v ? '是' : '否'))
      : en ? v : zhValues[v] ?? v;
    return (en ? k : zhFields[k]) + '=' + value + (k === 'progress' ? '%' : '');
  });
  return [new Date(at).toISOString().slice(0, 19).replace('T', ' '), code, labels[code][en ? 1 : 0], ...details].join(' · ');
}

export async function diagnosticReport() {
  const rows = await access('read');
  const en = locale() === 'en-US';
  const version = chrome.runtime.getManifest().version;
  const ua = navigator.userAgent;
  const browser = ua.match(/(?:Edg|Chrome)\/\d{1,3}\b/g)?.at(-1) || 'Chromium';
  const os = /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  return [
    en ? 'Wanglaibu · Redacted diagnostics' : '往来簿 · 已脱敏诊断报告',
    [version, browser, os, locale(), 'UTC'].join(' · '),
    en ? 'Last 48 hours · up to 2,000 entries · local only' : '最近 48 小时 · 最多 2,000 条 · 仅保存在本机',
    '', ...(rows.length ? rows.map(row => line(row, en)) : [en ? 'No events recorded.' : '暂无诊断记录。']),
  ].join('\n');
}
