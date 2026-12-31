import { initDiagnostics } from './lib/diagnostic-panel.js';
import { recordDiagnostic, recordConnection } from './lib/diagnostics.js';
import { bindHelp, closeHelp } from './lib/setting-help.js';
import { renderIdle, resetIdle, elapsed, summaryEvents, unfinishedScan } from './lib/idle-panel.js';
import { call, ask } from './lib/x-port.js';
import * as R from './lib/relations.js';
import { hotPosts } from './lib/heat.js';
import * as S from './lib/stats.js';
import * as Reports from './lib/reports.js';
import * as B from './lib/backup.js';
import { renderSocial, renderBond } from './lib/social.js';
import { renderTrail, resetTrail } from './lib/trail.js';
import { relationshipAlertRows } from './lib/relationship-alerts.js';
import { initInbox } from './lib/inbox.js';
import { notificationModes, setNotification } from './lib/reply-reminders.js';
import { renderCleanSettings } from './lib/clean-settings.js';
import { initModels } from './lib/model-panel.js';
import { initReading } from './lib/reading.js';
import * as db from './lib/db.js';
import { loadCheckpoint, clearCheckpoint } from './lib/scan-checkpoint.js';
import { t as T, setLang, pickLang, locale } from './lib/i18n.js';

const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const diagnostics = initDiagnostics();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (n) => (n == null ? '—' : n < 1e4 ? n.toLocaleString(locale()) : locale() === 'en-US' ? n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }) : +(n / 1e4).toFixed(1) + ' 万');
const when = (ms) => new Date(ms).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const date = (ms) => new Date(ms).toLocaleDateString(locale(), { month: locale() === 'en-US' ? 'short' : 'long', day: 'numeric', ...(new Date(ms).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const ago = (ms) => (ms < 36e5 ? T('{n} 分钟', { n: Math.max(1, Math.floor(ms / 6e4)) }) : ms < 1728e5 ? T('{n} 小时', { n: Math.floor(ms / 36e5) }) : T('{n} 天', { n: Math.floor(ms / 864e5) }));
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null && k !== ''));
  return n;
};

const fansOf = (n) => el('span', { className: 'fans', textContent: T('{n} 粉丝', { n: fmt(n) }) });
// 蓝 V 用 X 的认证图标，非蓝 V 不标
const BADGE = 'M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z';
function blueTag() {
  const make = (tag, attrs) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
  const svg = make('svg', { viewBox: '0 0 24 24', class: 'v', role: 'img', 'aria-label': T('蓝 V') });
  svg.append(make('path', { d: BADGE }));
  return svg;
}

// 名字超长省略，蓝 V 图标排在省略号后面
const nameOf = (u) => el('strong', {}, el('span', { className: 'name', title: u.name, textContent: u.name }), u.blue ? blueTag() : '');

const GROUPS = { lost: '取关了我', noback: '没回关我', fan: '我没回关', mutual: '互相关注' };
const VERB = { follow: '回关', unfollow: '取关' };
const reason = (e) => (Array.isArray(e) ? T(...e) : T(String(e))); // 页面脚本传来的错误
let agreed = false; // 同意过数据说明，才去连 X
let me = null; // { viewerId, handle }
let state = R.emptyState();
let caps = { follow: R.CAP_DEFAULT, unfollow: R.CAP_DEFAULT };
let cool = R.COOL_DEFAULT; // 每批之间隔几分钟
let coolUntil = 0; // 当前账号冷却到什么时候
let scanCool = R.SCAN_COOL_DEFAULT; // 两次扫描之间隔几分钟
let checkpoint = null;
let lastScan = null; // 当前账号上次扫描 { at, quick }
let view = 'today';
let from = 'today'; // 个人页返回哪
let fromY = 0; // 返回时滚到原来的位置
let person = null;
let group = 'noback';
let shown = 100;
let shownDays = 14;
let busy = false;
let stopWork = null;
const picked = new Set();
let activeIds = new Set(); // 近 30 天回复过我的账号，常来往保护用
let recentExchanges = [], exchangeSeq = 0;
function clearExchanges() {
  ++exchangeSeq;
  activeIds = new Set();
  recentExchanges = [];
}
let heatPicked = null;
let cardTarget = null;
const stateKey = () => 'state_' + me.viewerId;
const coolKey = () => 'cool_' + me.viewerId;
const scanKey = () => 'scan_' + me.viewerId;
const save = () => store.set({ [stateKey()]: state });
async function refreshActive() {
  if (!me || !agreed) return clearExchanges();
  const viewer = me.viewerId, seq = ++exchangeSeq, cutoff = Date.now() - 30 * 864e5;
  const [received, sent] = await Promise.all([
    db.repliesSince(viewer, cutoff).catch(() => []), db.sentReplies(viewer).catch(() => []),
  ]);
  if (!agreed || me?.viewerId !== viewer || seq !== exchangeSeq) return;
  activeIds = new Set(received.map(r => r.uid));
  recentExchanges = [...received, ...sent.filter(r => r.at >= cutoff)];
}

function say(text, bad = false) {
  $('message').textContent = text;
  $('message').classList.toggle('bad', bad);
  $('diagMessage').hidden = !bad || !agreed || !text;
  if (bad && agreed && text) recordDiagnostic('PANEL_ERROR');
}

// ---------- 连接 X 标签页 ----------
const missingHandle = '未识别到当前账号的用户名。请在 X 打开自己的个人主页，等资料加载后重试。仍未识别时，请导出诊断日志。';
async function findTab() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.url?.startsWith('https://x.com/')) return active;
  const tabs = await chrome.tabs.query({ url: 'https://x.com/*' });
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}

let connectSeq = 0, jobRevision = 0;
async function connect() {
  if ((busy && !tracking) || !agreed) return;
  const seq = ++connectSeq;
  const t = await findTab();
  const hi = t && (await ask(t.id, { type: 'hello' }));
  if ((busy && !tracking) || !agreed || seq !== connectSeq) return;
  // 临时工作页也会触发标签事件，同一账号的进度由 storage 推送，避免反复加载整份名册。
  if (tracking && hi?.ok && hi.viewerId === me?.viewerId && !$('scan').dataset.go) return;
  // 页面还在打开，或者只是暂时连不上：留在原来的页面，等它加载完再连。只有真的退出登录才清空
  if (me && !hi?.ok && t && (await chrome.tabs.get(t.id).catch(() => null))?.status === 'loading') return;
  $('scan').disabled = false;
  if (!hi?.ok || !hi.viewerId || !hi.handle || hi.viewerId !== me?.viewerId || !me?.handle) recordConnection(hi, !!t);
  if (!hi?.ok || !hi.viewerId) {
    if (hi?.ok) {
      if (me) diagnostics.reset();
      if ($('confirm').open) $('confirm').close();
      if ($('idleSum').open) $('idleSum').close();
      checkpoint = null; resetReading(); clearExchanges(); me = null; coolUntil = 0; lastScan = null;
      state = R.emptyState(); picked.clear(); syncJob(null, null); say('');
      await store.remove('wlbViewerId');
    } else if (!me) {
      // 用户关掉所有 X 标签后仍可查看、停止已确认的任务。启动写操作仍需重新连接账号。
      const { wlbViewerId: id } = await store.get('wlbViewerId');
      if (id) {
        const saved = await store.get(['scanJob_' + id, 'taskJob_' + id]);
        if (!agreed || seq !== connectSeq) return;
        const scan = saved['scanJob_' + id], job = saved['taskJob_' + id];
        if (scanActive(scan) || taskActive(job) || (job?.kind === 'idle' && job.sum)) {
          me = { viewerId: id, handle: (job || scan).handle };
          syncJob(scan, job);
        }
      }
    }
    if (!agreed || seq !== connectSeq) return;
    $('account').textContent = T(!t ? '还没打开 X' : hi?.ok ? 'X 还没登录' : 'X 页面需要刷新一次');
    $('scan').textContent = T(!t ? '打开 X' : hi?.ok ? '去登录' : '刷新 X 页面');
    $('scan').dataset.go = !t ? 'open' : hi?.ok ? 'login' : 'reload';
    if (!me && view === 'person') return go('today');
    return render();
  }
  delete $('scan').dataset.go;
  const switched = me?.viewerId !== hi.viewerId;
  if (switched) {
    diagnostics.reset();
    resetReading(); picked.clear(); chosen = null; heatPicked = null; clearExchanges();
    say('');
    if ($('confirm').open) $('confirm').close();
    if ($('idleSum').open) $('idleSum').close();
  }
  const revision = jobRevision;
  const accountKey = 'state_' + hi.viewerId;
  const [data, pending] = await Promise.all([store.get([accountKey, 'wlbViewerId', 'scanJob_' + hi.viewerId, 'taskJob_' + hi.viewerId, 'cool_' + hi.viewerId, 'scan_' + hi.viewerId]), loadCheckpoint(hi.viewerId).catch(() => null)]);
  if ((busy && !tracking) || !agreed || seq !== connectSeq) return;
  if (!switched && revision !== jobRevision) return connect();
  me = hi;
  if (me.handle && $('message').textContent === T(missingHandle)) say('');
  checkpoint = pending;
  const savedJob = data[jobKey()];
  const expired = !pending && savedJob?.phase === 'paused' && savedJob.savedAt && Date.now() >= savedJob.savedAt + 86400e3;
  state = R.withGap({ ...R.emptyState(), ...data[accountKey] });
  coolUntil = data[coolKey()] || 0;
  lastScan = data[scanKey()] || null;
  syncJob(expired ? { ...savedJob, phase: 'expired' } : savedJob, data[taskKey()] || null);
  if (data.wlbViewerId !== hi.viewerId) await store.set({ wlbViewerId: hi.viewerId });
  if (!agreed || seq !== connectSeq || me?.viewerId !== hi.viewerId) return;
  if (!busy && !state.joined && hi.createdAt) {
    state.joined = hi.createdAt;
    await save();
  }
  if (!busy) {
    await absorb();
    // 旧版挂机总结没有账号 ID，仅在原账号下展示一次。
    const legacy = (await store.get('idleSum')).idleSum;
    if (legacy?.handle && legacy.handle === me?.handle && !task && !busy && agreed && seq === connectSeq) {
      showSummary(legacy, T('上次挂机在侧边栏关掉或浏览器退出时停了，下面算到最后一轮做完。'));
      await store.remove('idleSum');
    }
  }
  await refreshActive();
  if (!agreed || me?.viewerId !== hi.viewerId || seq !== connectSeq) return;
  if (switched && view === 'person') return go('today');
  render();
}

// 时间线上点的关注和快捷改备注：脚本记在 outside_ / note_edit_ 里，这里收进名册
const outsideKey = () => 'outside_' + me.viewerId;
const noteEditKey = () => 'note_edit_' + me.viewerId;
async function absorb() {
  if (!me || tracking) return;
  const viewer = me.viewerId;
  const ok = outsideKey();
  const nk = noteEditKey();
  const got = await store.get([ok, nk]);
  if (tracking || me?.viewerId !== viewer) return;
  let changed = false;
  if (got[ok]?.length) {
    await store.remove(ok);
    if (me?.viewerId !== viewer) return;
    state = R.absorb(state, got[ok], Date.now());
    changed = true;
  }
  if (got[nk]?.length) {
    await store.remove(nk);
    if (me?.viewerId !== viewer) return;
    const next = structuredClone(state);
    for (const item of got[nk]) {
      if (!/^\d+$/.test(item?.id)) continue;
      if (item.user?.id === item.id && !next.users[item.id]) {
        const { at, ...u } = item.user;
        next.users[item.id] = u;
        next.met[item.id] ??= item.at || Date.now();
      }
      const txt = String(item.note || '').trim().slice(0, 500);
      if (txt) next.notes[item.id] = txt;
      else delete next.notes[item.id];
    }
    state = next;
    changed = true;
  }
  if (changed) await save();
}

// ---------- 扫描 ----------
function setBusy(on) {
  busy = on;
  $('progress').hidden = !on;
  if (!on) {
    $('pauseScan').hidden = true;
    $('pauseScan').onclick = null;
    $('hold').textContent = T('翻列表时请保持 X 页面和侧栏打开，切走会暂停。');
    stopWork = null; $('hold').hidden = true; $('progressText').className = '';
  }
  render();
}
function showProgress(label, got, total, extra = '') {
  if (total) { $('bar').max = total; $('bar').value = Math.min(got, total); } else $('bar').removeAttribute('value');
  $('progressText').textContent = `${T(label)} ${got}${total ? ` / ${total}` : ''}${extra}`;
}
const waitText = (ms) => (ms > 9e4 ? T('{n} 分钟', { n: Math.ceil(ms / 6e4) }) : T('{n} 秒', { n: Math.max(1, Math.ceil(ms / 1e3)) }));
const progressOf = (label) => (m) => {
  $('progressText').classList.toggle('bad', !!(m.hidden || m.manual));
  let extra = '';
  if (m.hidden) extra = T('，已暂停，切回 X 页面就继续');
  else if (m.manual) extra = T('，请在 {t}内点 X 的「重试」继续，不要刷新', { t: waitText(m.manualUntil - Date.now()) });
  else if (m.waitUntil > Date.now()) {
    const t = waitText(m.waitUntil - Date.now());
    extra = T(m.temporary ? '，加载失败，约 {t}后重试' : '，X 限流，约 {t}后继续', { t });
  }
  showProgress(label, m.got, m.total, extra);
};

async function openPage(tabId, path) {
  await chrome.tabs.update(tabId, { url: `https://x.com/${path}`, active: true });
  return waitForPage(tabId);
}
async function waitForPage(tabId) {
  await sleep(800);
  for (let i = 0; i < 20; i++) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return false;
    if (t.status === 'complete' && (await ask(tabId, { type: 'hello' }, 1500)).viewerId === me.viewerId) return true;
    await sleep(700);
  }
  return false;
}

const jobKey = () => 'scanJob_' + me.viewerId;
const filtersURL = 'https://x.com/settings/notifications/filters';
let background = null;
let tracking = false; // 当前的忙碌状态由后台任务持有
let task = null;
const taskKey = () => 'taskJob_' + me.viewerId;
const scanActive = job => ['checking', 'running', 'waiting'].includes(job?.phase);
const taskActive = job => ['running', 'waiting', 'scanning', 'paused'].includes(job?.phase);
const quickQuality = job => !job?.quick ? '' : job.quality === 'filter'
  ? T('质量过滤已开启。快速扫描只核对互关，完整扫描前请关闭过滤。')
  : job.quality === 'unknown' ? T('无法确认质量过滤。快速扫描只核对互关，不读取粉丝名单。') : '';
const fullCommand = (action, extra = {}) => chrome.runtime.sendMessage({
  type: 'fullScan', viewerId: me.viewerId, handle: me.handle, action, ...extra,
});
const jobText = {
  filter: 'X 已开启质量过滤，可能隐藏粉丝。请先关闭，扫完可再开启。',
  unknown: '无法确认质量过滤是否关闭。请检查 X 设置后重试，名册未更新。',
  foreground: 'X 在后台停止加载。可在后台重试，或切到前台并保持扫描页可见。',
  incomplete: '粉丝人数与 X 总数不符，未更新名册。请重新核对。',
  expired: '扫描进度已过期，请重新扫描。',
  stale: '新旧名单无法衔接，名册未更新。请从头核对。',
  account: 'X 登录账号变了，请重新扫描',
  page: 'X 页面加载失败，请重试。名册未更新。',
  save: '断点保存失败，本次未更新名册。',
  paused: '扫描已暂停，尚未保存进度。请重新扫描。',
  complete: '完整扫描已完成，打开名册查看结果。',
};
function syncJob(job, nextTask = task) {
  const wasTracking = tracking;
  const previous = task;
  background = job || null;
  task = nextTask || null;
  tracking = taskActive(task) || scanActive(job);
  if (previous?.kind === 'idle' && previous.taskId !== task?.taskId) {
    resetIdle();
    if ($('idleSum').open) $('idleSum').close();
    if (view === 'idle') go('settings');
  }
  if (tracking && !wasTracking) {
    say('');
    setBusy(true);
  }
  if (taskActive(task)) {
    // 只在启动、重新打开侧栏或本人确认继续时进入。收起后不随进度更新抢回页面。
    if (task.kind === 'idle' && view !== 'idle' && (task.taskId !== previous?.taskId ||
        (previous?.phase === 'paused' && task.phase !== 'paused'))) return go('idle', true);
    renderTask();
    return;
  }
  if (scanActive(job)) {
    $('idle').hidden = true;
    $('progress').hidden = false;
    stopWork = () => fullCommand('cancelled');
    $('pauseScan').onclick = () => fullCommand('paused');
    $('pauseScan').hidden = !job.got && job.op !== 'Followers';
    $('hold').hidden = false;
    const waiting = job.phase === 'waiting';
    const left = (job.verifyAt || job.waitUntil) - Date.now();
    if (job.verifying && (!waiting || job.verifyAt)) {
      showProgress('扫描粉丝', job.got, job.total, T('，待复核'));
      $('hold').textContent = waiting && left > 0
        ? T('X 设置暂时无法读取。名单已保存，约 {t} 后自动复核，名册尚未更新。', { t: waitText(left) })
        : T('正在复核账号、质量过滤和粉丝人数，核对通过后更新名册。');
      return;
    }
    $('hold').textContent = waiting
      ? (left > 0 ? T('约 {t} 后自动重试，可关闭侧栏。', { t: waitText(left) }) : T('等待 X 恢复额度，稍后自动重试。'))
      : T(job.recovering ? '正在核对账号和已保存的进度。' : job.focus ? '请让扫描页保持可见，切走后暂停。' : '可关闭侧栏。退出 Chrome 会中断扫描，重开后会自动尝试续扫。');
    if (job.phase === 'checking' || (job.recovering && !waiting)) {
      $('bar').removeAttribute('value');
      $('progressText').textContent = T(job.recovering ? '正在恢复上次的扫描…' : '正在检测 X 质量过滤…');
    } else {
      showProgress(job.op === 'Following' ? '扫描正在关注' : '扫描粉丝', job.got, job.total, waiting ? T('，X 限流') : '');
    }
    if (!waiting && quickQuality(job)) $('hold').textContent += ' ' + quickQuality(job);
  } else if (wasTracking) {
    setBusy(false);
    if (!job && !task) say(T('已停止。'));
  }
  if (!tracking && task && (!job || job.taskId || task.scanFailure?.runId === job.runId || task.startedAt >= job.startedAt)
      && (previous?.taskId !== task.taskId || previous?.phase !== task.phase)) {
    finishTask(task);
  }
}
async function scan(quick = false, resume = false, retry = false) {
  if (busy || !me) return;
  if (resume) quick = !!checkpoint?.quick;
  recordDiagnostic(resume ? 'SCAN_RESUME' : 'SCAN_START', { mode: quick ? 'quick' : 'full' });
  const focus = !retry && background?.phase === 'foreground' && !!background.quick === quick;
  const id = me.viewerId;
  if (!me.handle) await connect();
  if (me?.viewerId !== id) return;
  if (!me.handle) return say(T(missingHandle), true);
  const runId = resume ? checkpoint?.runId : null;
  const restart = resume && !!checkpoint && ['incomplete','stale'].includes(background?.phase);
  if (restart && !await confirmBox(T('无法接上原来的位置'), T('名单已变化或翻页位置已失效。要清掉这份进度，从头重新扫描一整轮吗？取消会保留断点。'), T('重新核对'))) return;
  if (!agreed || busy || me?.viewerId !== id || (resume && (!runId || runId !== checkpoint?.runId))) return;
  if (restart) recordDiagnostic('SCAN_RESTART');
  const ok = await fullCommand('start', { resume: runId, focus, restart, quick }).catch(() => false);
  if (!ok) recordDiagnostic('SCAN_REJECTED');
  if (!ok) { say(T('扫描未能启动，请检查冷却时间和断点。'), true); await connect(); }
}

// ---------- 翻列表 ----------
const listId = (v) => String(v || '').match(/(?:^|lists\/)(\d{4,25})(?:\D|$)/)?.[1] || null;
async function refreshList(requestedId) {
  if (busy) return;
  if (!me || $('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const id = listId(requestedId || $('hListUrl').value.trim());
  if (!id) return say(T('贴一个 X 列表的链接，像 x.com/i/lists/123456'), true);
  if (!requestedId) await store.set({ hotListId: id });
  if (!(await store.get('capture')).capture) return say(T('先勾选上面的记录开关，再翻列表'), true);
  const t = await findTab();
  if (!t) return connect();
  let stopped = false;
  let c = null;
  setBusy(true);
  $('hold').hidden = false;
  say('');
  stopWork = () => { stopped = true; c?.stop(); };
  try {
    showProgress('正在翻列表', 0);
    if (!(await openPage(t.id, `i/lists/${id}`)) || stopped) return say(stopped ? T('已停止。') : T('打不开这个列表'), !stopped);
    c = call(t.id, { type: 'feed', screens: 15, hours: 168 }, { onProgress: progressOf('正在翻列表') });
    if (stopped) c.stop();
    const r = await c.done;
    if (!r.ok) return say(T('翻列表失败：{e}', { e: reason(r.error) }), true);
    say(stopped ? T('已停止。') : T('列表翻完了，读到 {n} 条帖子', { n: r.n }));
  } finally {
    if (t.url?.startsWith('https://x.com/')) await chrome.tabs.update(t.id, { url: t.url }).catch(() => {});
    setBusy(false);
  }
}

// ---------- 每日数据 ----------
async function updateDaily() {
  if (busy) return;
  if (!me || $('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const t = await findTab();
  if (!t) return connect();
  let stopped = false;
  const ids = me.viewerId;
  setBusy(true);
  say('');
  stopWork = () => (stopped = true);
  const load = async (label, path, type) => {
    $('bar').removeAttribute('value');
    $('progressText').textContent = T(label);
    return (await openPage(t.id, path)) && !stopped ? ask(t.id, { type }, 20000) : {};
  };
  try {
    const a = await load('正在读 X 分析页', 'i/account_analytics', 'overview');
    if (stopped) return say(T('已停止。'));
    if (!a.days) return say(T('没读到 X 分析页的数据。分析页要开通 X Premium 才有；已经开通的话，等一会儿再试'), true);
    state.daily = S.mergeDaily(state.daily, a.days);
    const b = await load('正在读创作者页', 'i/jf/creators/original_content_rewards', 'earned');
    const now = Date.now();
    if (me?.viewerId === ids) state.marks = S.noteMark(state.marks, now, b.n, a.days[S.utcDay(now)]?.views ?? 0);
    state.dailyAt = now;
    await save();
    say(stopped ? T('已停止。') : b.n == null ? T('已更新。没读到有效曝光，这次算不了转化率') : state.marks.length < 2 ? T('已更新。有效曝光从今天开始记，明天再更新就有转化率') : T('已更新'));
  } finally {
    if (t.url?.startsWith('https://x.com/')) await chrome.tabs.update(t.id, { url: t.url }).catch(() => {});
    setBusy(false);
  }
}
const pct = (v) => (v == null ? '—' : (v * 100).toLocaleString(locale(), { maximumFractionDigits: 1 }) + '%');
const dayName = (day, long) => new Date(day + 'T00:00:00Z').toLocaleDateString(locale(), { timeZone: 'UTC', month: long ? (locale() === 'en-US' ? 'short' : 'long') : 'numeric', day: 'numeric' });
const plus = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
function etaLine(eta, short = false) {
  if (!eta) return '';
  if (eta.done) return T('已达 50 万有效曝光门槛');
  if (short) return T('预计还需 {d} 天（{day}）', { d: eta.days, day: date(eta.etaAt) });
  return T('按近 {s} 天日均 {p}，预计还需 {d} 天（{day}）满 50 万', { s: eta.spanDays, p: fmt(Math.round(eta.pace)), d: eta.days, day: date(eta.etaAt) });
}
function renderDaily() {
  const rows = S.dailyRows(state);
  $('dailyGet').disabled = busy;
  $('dailyBox').hidden = !rows.length;
  drawDaily();
  if (!rows.length) return $('daily').replaceChildren(el('p', { className: 'empty', textContent: T('今天发了多少、回了多少、转化率多少，更新一次就知道。') }));
  const d = rows[0];
  const eta = S.earnEta(state);
  const item = (name, value, key) => el('div', { className: key ? 'key' : '' }, el('dt', { textContent: T(name) }), el('dd', { textContent: value }));
  const about = (v) => (v === '—' ? v : T('约 {n}', { n: v }));
  const line = (tag, cells) => el('tr', {}, ...cells.map((c) => el(tag, { textContent: c })));
  $('daily').replaceChildren(
    el('p', { className: 'read' }, el('strong', { textContent: dayName(d.day, true) }), ' ', el('span', { className: 'dim', textContent: T('{t} 更新', { t: when(state.dailyAt) }) }), d.gain && el('span', { className: 'dim since', textContent: T('有效曝光从 {t} 算起', { t: when(d.gain.since) }) })),
    el('dl', { className: 'six' }, item('发帖', fmt(d.posts)), item('回复', fmt(d.replies)), item('涨粉', plus(d.in - d.out)), item('曝光', fmt(d.views)), item('有效曝光', d.gain ? about(fmt(d.gain.n)) : '—', true), item('转化率', about(pct(d.gain?.rate)), true)),
    eta && el('p', { id: 'dailyEta', textContent: etaLine(eta) }),
    el('table', {}, el('thead', {}, line('th', ['日期', '发帖/回复', '曝光', '蓝 V 占比', '涨粉', '转化率'].map((x) => T(x)))),
      el('tbody', {}, ...rows.map((r) => line('td', [dayName(r.day), `${fmt(r.posts)}/${fmt(r.replies)}`, fmt(r.views), pct(r.blueRate), plus(r.in - r.out), pct(r.gain?.rate)])))));
}
function dailyText() {
  const d = S.report(state);
  const n = (v) => v.toLocaleString(locale());
  return [
    T('{d} X 战报', { d: dayName(d.day, true) }),
    '',
    T('发帖 {a}，回复 {b}', { a: n(d.posts), b: n(d.replies) }),
    T('曝光 {n}', { n: n(d.views) }),
    d.gain && T('有效曝光约 {n}', { n: n(d.gain.n) }) + (d.gain.rate == null ? '' : T('，转化率约 {n}', { n: pct(d.gain.rate) })),
    T('涨粉 {n}（新关注 {a}，取关 {b}）', { n: plus(d.net), a: n(d.in), b: n(d.out) }) + (d.fans == null ? '' : T('，现在 {n} 粉丝', { n: n(d.fans) })),
    ...(d.days.length < 2 ? [] : ['', T('近 {d} 天：发帖 {a}，回复 {b}，曝光 {c}，涨粉 {e}', { d: d.days.length, a: n(d.week.posts), b: n(d.week.replies), c: n(d.week.views), e: plus(d.week.net) }) + (d.week.blueRate == null ? '' : T('，蓝 V 占比 {n}', { n: pct(d.week.blueRate) }))]),
    d.earned != null && T('90 天有效曝光 {n}，50 万完成 {p}', { n: n(d.earned), p: pct(Math.min(1, d.earned / S.EARN_GOAL)) }) + (d.eta ? T('，') + etaLine(d.eta, true) : ''),
  ].filter((x) => x != null && x !== false).join('\n');
}

// ---------- 图片 ----------
const blobOf = (id) => new Promise((r) => $(id).toBlob(r, 'image/png'));
async function copyImage(id) {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobOf(id) })]); say(T('图片已复制，去 X 发帖框里粘贴')); } catch { say(T('复制失败，用「下载图片」吧'), true); }
}

const printFooter = (handle, fans) => [
  handle && '@' + handle, fans != null && T('现在 {n} 粉丝', { n: fans.toLocaleString(locale()) }),
].filter(Boolean).join('   ·   ');

function dailySection(d) {
  const metrics = [
    ['发帖', d.posts.toLocaleString(locale())], ['回复', d.replies.toLocaleString(locale())], ['涨粉', plus(d.net)],
    d.gain && ['有效曝光', T('约 {n}', { n: fmt(d.gain.n) })],
    d.gain?.rate != null && ['转化率', T('约 {n}', { n: pct(d.gain.rate) })],
  ].filter(Boolean);
  let progress;
  if (d.earned != null) {
    const done = Math.min(1, d.earned / S.EARN_GOAL);
    const tail = d.eta ? T('，') + etaLine(d.eta, true) : '';
    progress = { done, label: T('90 天有效曝光 {n}，50 万完成 {p}', { n: d.earned.toLocaleString(locale()), p: pct(done) }) + tail };
  }
  return { title: T('每日战报'), side: d.day + '  UTC', draw: (page) => Reports.daily(page, d, { metrics, progress, fmt, dayName }) };
}
function drawDaily() {
  const d = S.report(state);
  if (!d) return;
  Reports.printReport($('dailyImg'), [dailySection(d)], printFooter(me?.handle, d.fans));
  $('dailyImg').ariaLabel = dailyText();
}

// ---------- 关注 / 取关 ----------
// 单个手动操作保留在侧栏，复用后台的账号锁与操作限额。
async function act(id, action) {
  if (!me || busy) return;
  if ($('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const { viewerId } = me;
  const verb = VERB[action];
  let stopped = false;
  setBusy(true);
  say('');
  stopWork = () => (stopped = true);
  try {
    await navigator.locks.request('scan_' + viewerId, { ifAvailable: true }, async lock => {
      if (!lock) return say(T('请先结束当前任务。'), true);
      const t = await findTab();
      if (!t) return say(T('先打开 X'), true);
      while (agreed && me?.viewerId === viewerId && !stopped) {
        const data = await store.get([taskKey(), jobKey(), 'wlbViewerId', 'consent']);
        if (stopped || !agreed || me?.viewerId !== viewerId || !data.consent || data.wlbViewerId !== viewerId) break;
        if (taskActive(data[taskKey()]) || scanActive(data[jobKey()])) return say(T('请先结束当前任务。'), true);
        const q = await chrome.runtime.sendMessage({ type: 'reserveAction', viewerId }).catch(() => null);
        if (!q?.ok && !q?.resetAt) return say(T('遇到错误，已停下。'), true);
        if (q.resetAt) {
          showProgress(verb, 0, 1, T('，15 分钟内满 {n} 次了，约 {t}后继续', { n: R.WINDOW_LIMIT, t: waitText(q.resetAt - Date.now()) }));
          await sleep(1000);
          continue;
        }
        showProgress(verb, 0, 1);
        if (stopped || !agreed || me?.viewerId !== viewerId) break;
        const r = await ask(t.id, { type: 'relation', action, id, viewerId }, 20000);
        if (!agreed || me?.viewerId !== viewerId) return;
        picked.delete(id);
        if (!r.ok) return say(T('{who}：{e}', { who: '@' + (state.users[id]?.handle || id), e: reason(r.error) }), true);
        state = R.afterAction(state, id, action, Date.now());
        await save();
        return say(T('{verb}成功 {n} 个', { verb: T(verb), action, n: 1 }));
      }
      say(T('已停止。'));
    });
  } finally {
    setBusy(false);
  }
}

function confirmBox(title, text, yes) {
  const d = $('confirm');
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYes').textContent = yes;
  d.returnValue = '';
  d.showModal();
  return new Promise((r) => d.addEventListener('close', () => r(d.returnValue === 'yes'), { once: true }));
}

// ---------- 后台批量操作与睡眠挂机 ----------
let idleDays = 7;
const taskReason = {
  account: 'X 登录账号已变化，操作已停止。请切回原账号后重试。',
  scan: '名单核对未完成，任务已停止。',
  busy: '请先结束当前任务。',
  cooldown: '正在冷却，请稍后重试。',
  uncertain: '上次操作结果不确定，继续前会先完整核对名单。',
  restart: '后台任务已暂停，请确认后继续。',
  cancelled: '已停止。',
  limit: '选中人数超过单次上限，请重新选择。',
  failed: '遇到错误，已停下。',
  invalid: '名单或设置已变化，请重新选择。',
  empty: '这个名单里没有能操作的账号',
};
const taskHint = '可关闭侧栏。请保持 Chrome 运行，重启后需再次确认才能继续。';
const batchWarning = 'X 不允许批量操作，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。';
const idleWarning = 'X 不允许自动关注、取关，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。';
const idleHint = '挂机时可关闭侧栏。请保持电脑唤醒、Chrome 运行和当前 X 账号登录。重启后需再次确认才能继续。';
const pendingHint = '请先到「今日」继续扫描或放弃已保存的进度。';

async function taskCommand(action, payload = {}) {
  if (!me || !agreed) return;
  const { viewerId, handle } = me;
  if (!handle && (action === 'start' || action === 'resume')) return say(T(missingHandle), true);
  const result = await chrome.runtime.sendMessage({ type: 'backgroundTask', viewerId, handle, action, ...payload }).catch(() => null);
  if (me?.viewerId !== viewerId || !agreed) return;
  if (!result?.ok && action !== 'dismiss') {
    recordDiagnostic('TASK_REJECTED', { mode: payload.kind, reason: result?.reason });
    say(T(taskReason[result?.reason] || '后台任务未能启动，请检查账号和扫描进度。'), true);
    await connect();
  }
}
async function askAct(ids, action, batch = false) {
  if (!me || busy || !ids.length) return;
  if (batch && checkpoint) return say(T(pendingHint), true);
  if ($('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const viewerId = me.viewerId, selectedGroup = group;
  const activePicked = ids.filter(id => activeIds.has(id));
  const key = 'actions_' + viewerId;
  const { left } = R.quota((await store.get(key))[key] || [], Date.now());
  if (busy || me?.viewerId !== viewerId) return;
  const names = ids.slice(0, 3).map((id) => '@' + (state.users[id]?.handle || id)).join(T('、')) + (ids.length > 3 ? T(' 等') : '');
  const more = batch ? '\n' + T('大约要 {n} 分钟。', { n: R.estimate(ids.length, left) }) + T(taskHint)
    + (cool ? T('做完冷却 {n} 分钟。', { n: cool }) : '') + '\n' + T(batchWarning) : '';
  if (!batch && action === 'unfollow') {
    const u = state.users[ids[0]];
    if (!await confirmBox(T('确定取消关注吗？'), [u?.name, names].filter(Boolean).join('\n'), T('确认取关'))) return;
  } else if (!await confirmBox(T('{verb} {n} 个账号？', { verb: T(VERB[action]), n: ids.length }), names + more, T(VERB[action]))) return;
  if (busy || !agreed || me?.viewerId !== viewerId) return;
  if (!batch) return act(ids[0], action);
  if (checkpoint) return say(T(pendingHint), true);
  await taskCommand('start', { kind: 'batch', operation: action, group: selectedGroup, ids, activePicked });
}

const idlePlanText = days => [
  T('首轮完整扫描，每轮结束后随机等待 30 到 45 分钟。下一轮核对关注和最新粉丝，约每 3 小时完整扫描一次。'),
  T('先回关蓝 V，再取关没回关你的人（{d}），每轮最多 {n} 个。', {
    d: days ? T('关注满 {n} 天的', { n: days }) : T('不限关注时长'), n: R.WINDOW_LIMIT,
  }),
  T('操作前逐人核验。人数不符时保留原名册，关注名单未核准时只回关。'),
].join('\n');
let idleChecking = false, idleIssue = '';
const qualityOK = '质量过滤已关闭，挂机期间请保持关闭。';
async function checkIdle(job) {
  if (idleChecking) return false;
  const { viewerId, handle } = me;
  idleChecking = true;
  idleIssue = '';
  renderTask();
  const result = await fullCommand('check').catch(() => 'unknown');
  idleChecking = false;
  renderTask();
  if (!agreed || me?.viewerId !== viewerId || me.handle !== handle || $('scan').dataset.go) return false;
  if (job ? task?.taskId !== job.taskId || task.phase !== 'paused' : busy || checkpoint || view !== 'settings') return false;
  if (result === 'off') return true;
  const reason = result === 'filter'
    ? '质量过滤已开启，可能隐藏粉丝。请关闭后重新检测。'
    : '无法确认质量过滤状态。请检查 X 登录和过滤设置后重试。';
  if (job) {
    if (await confirmBox(T('挂机仍在暂停'), T(reason), T('打开 X 过滤设置'))) $('openFilters').click();
  } else {
    idleIssue = reason;
    renderTask();
  }
  return false;
}
async function startIdle() {
  if (busy) return;
  if (checkpoint) return say(T(pendingHint), true);
  if (!me || $('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const viewerId = me.viewerId, days = idleDays;
  if (!await checkIdle() || days !== idleDays) return;
  const text = ['@' + me.handle, T(qualityOK), idlePlanText(days), T(idleHint), T(idleWarning)].join('\n\n');
  if (!await confirmBox(T('开始睡眠挂机？'), text, T('开始挂机'))) return;
  if (agreed && !busy && !checkpoint && me?.viewerId === viewerId && days === idleDays) await taskCommand('start', { kind: 'idle', days });
}
async function resumeTask() {
  const job = task;
  if (job?.phase !== 'paused' || job.viewerId !== me?.viewerId || $('scan').dataset.go) return;
  const idle = job.kind === 'idle';
  if (idle && !await checkIdle(job)) return;
  const scope = idle ? idlePlanText(job.days) : T('剩余 {n} 个账号待{verb}。', { n: job.remaining.length, verb: T(VERB[job.action]) });
  const text = ['@' + job.handle, scope, T(idle ? qualityOK : '继续前会完整扫描，重新核对名单。请先关闭 X 质量过滤。'), T(idle ? idleWarning : batchWarning)].join('\n\n');
  if (!await confirmBox(T('继续后台任务？'), text, T('确认继续'))) return;
  if (task?.taskId === job.taskId && task.phase === 'paused' && me?.viewerId === job.viewerId) await taskCommand('resume', { taskId: job.taskId });
}

function finishTask(job) {
  const bad = job.phase === 'error';
  const failure = job.scanFailure;
  const reason = failure?.phase === 'foreground' ? 'X 后台翻页中断，本轮未执行回关或取关。'
    : jobText[failure?.phase] || taskReason[job.reason] || (bad ? '遇到错误，已停下。' : '');
  let why = reason ? T(reason) : '';
  if (failure?.op) why += '\n' + T(failure.op === 'Followers' ? '粉丝' : '正在关注') + ' ' + failure.got + ' / ' + (failure.total ?? '—');
  if (failure?.saved) why += '\n' + T('进度已保留，可在「今日」继续扫描。');
  if (job.kind === 'idle' && job.sum) {
    if (job.reason === 'cancelled') why = T('挂机已停止。');
    showSummary(job.sum, why || T('挂机已停止。'), bad, job);
    $('idleSum').onclose = () => {
      if (agreed && me?.viewerId === job.viewerId && task?.taskId === job.taskId) {
        taskCommand('dismiss', { taskId: job.taskId });
        $('options-idle').open = true;
        go('settings', true);
      }
    };
    return;
  }
  const result = T('{verb}成功 {n} 个', { verb: T(VERB[job.action]), action: job.action, n: job.ok });
  const failed = job.failed?.length ? T('，失败 {n} 个（{list}）', { n: job.failed.length, list: job.failed.slice(0, 3).map(id => '@' + (state.users[id]?.handle || id)).join(T('、')) }) : '';
  const skipped = job.skipped?.length ? T('，跳过 {n} 个', { n: job.skipped.length }) : '';
  say(why + result + failed + skipped, bad || !!failed);
  const dismiss = el('button', { type: 'button', textContent: T('知道了'), onclick: () => {
    if (me?.viewerId === job.viewerId && task?.taskId === job.taskId) taskCommand('dismiss', { taskId: job.taskId });
    say('');
  } });
  $('message').append(' ', dismiss);
}

const span = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? T('{n} 分钟', { n: m }) : T('{h} 小时 {m} 分钟', { h: Math.floor(m / 60), m: m % 60 }); };
function showSummary(sum, why, bad = false, job) {
  const d = $('idleSum');
  d.onclose = null;
  summaryEvents(job?.events);
  d.querySelector('form button').textContent = T(job ? '返回设置' : '知道了');
  const duration = job ? elapsed(job, Date.now()) : span((sum.end || Date.now()) - sum.at);
  const progress = job?.reason === 'cancelled' && unfinishedScan(job.audit);
  $('idleSumWhy').textContent = why;
  $('idleSumWhy').classList.toggle('bad', bad);
  $('diagIdle').hidden = !bad;
  const diff = sum.fans0 != null && sum.fans1 != null ? sum.fans1 - sum.fans0 : null;
  const line = (ico, text) => el('li', {}, el('span', { className: 'ico', ariaHidden: 'true', textContent: ico }), el('span', { textContent: text }));
  $('idleSumList').replaceChildren(
    line('⏱️', T('挂了 {t}，跑了 {n} 轮', { t: duration, n: sum.rounds })),
    ...(progress ? [line('⏸️', progress)] : []),
    line('🔍', T(sum.limited == null ? '已完成扫描 {n} 次：快速 {q} 次，完整 {f} 次' : '扫描 {n} 次，完整 {f} 次，增量 {q} 次', { n: sum.quick + sum.full, q: sum.quick, f: sum.full })),
    ...(sum.limited ? [line('🔎', T('其中 {n} 轮人数不符，仅处理核验通过的账号', { n: sum.limited }))] : []),
    ...(sum.missed ? [line('⏭️', T('人数不符，跳过 {n} 轮', { n: sum.missed }))] : []),
    ...(sum.rateCount ? [line('⏳', T('X 限流 {n} 次', { n: sum.rateCount }))] : []),
    line('✅', T('回关 {n} 个', { n: sum.follow.length })),
    line('➖', T('取关 {n} 个', { n: sum.unfollow.length })),
    ...(sum.skipped ? [line('⏭️', T('跳过 {n} 个', { n: sum.skipped }))] : []),
    ...(sum.failed ? [line('❌', T('失败 {n} 个', { n: sum.failed }))] : []),
    ...(diff != null ? [line('👥', T('粉丝 {a} → {b}（{d}）', { a: fmt(sum.fans0), b: fmt(sum.fans1), d: (diff > 0 ? '+' : '') + diff }))] : []),
  );
  const who = (label, list) => (list.length ? el('details', {}, el('summary', { textContent: T(label, { n: list.length }) }), el('p', { textContent: list.join(T('、')) })) : null);
  $('idleSumWho').replaceChildren(...[who('回关的 {n} 个人', sum.follow), who('取关的 {n} 个人', sum.unfollow)].filter(Boolean));
  if (!d.open) d.showModal();
}

function renderTask() {
  const active = taskActive(task);
  if (active) idleIssue = '';
  $('idleCheck').hidden = active || (!idleChecking && !idleIssue);
  $('idleCheck').className = idleIssue ? 'warn' : 'tip';
  $('idleCheck').textContent = idleIssue ? T('挂机未启动') + ' · ' + T(idleIssue) : idleChecking ? T('正在检测 X 质量过滤…') : '';
  $('idleFilters').hidden = !idleIssue;
  $('diagIdleCheck').hidden = !idleIssue;
  $('idleGo').textContent = T(idleIssue ? '重新检测' : '开始挂机');
  $('idleGo').disabled = busy || idleChecking;
  $('idleGo').title = checkpoint ? T(pendingHint) : '';
  $('idleDays').disabled = active || idleChecking;
  const paused = task?.phase === 'paused';
  const idle = task?.kind === 'idle';
  $('idle').hidden = !active || (!idle && !paused) || view === 'idle';
  $('idleOpen').hidden = !idle;
  const processing = idle && task.round && task.total > 0 &&
    (task.phase === 'running' && !task.verify || task.phase === 'waiting' && ['quota', 'rate'].includes(task.reason));
  $('idleBar').hidden = !processing;
  if (!active) return;
  const taskId = task.taskId;
  const cancel = () => taskCommand('cancel', { taskId });
  $('progress').hidden = idle || paused;
  $('pauseScan').hidden = true;
  $('idleStop').textContent = T(idle ? '停止挂机' : '停止');
  $('idleStop').onclick = stopWork = cancel;
  $('taskResume').hidden = !paused;
  $('taskResume').textContent = T(idleChecking ? '正在检测 X 质量过滤…' : '确认继续');
  $('taskResume').disabled = idleChecking || !!$('scan').dataset.go;
  if (idle) {
    $('nightResume').hidden = !paused;
    $('nightHint').hidden = paused;
    $('nightResume').disabled = $('taskResume').disabled;
    $('nightResume').textContent = $('taskResume').textContent;
    $('nightStop').onclick = cancel;
    if (view === 'idle') renderIdle(task, background, state, T(taskReason[task.reason] || taskReason.restart));
    else $('idleClock').textContent = T('用时 {t}', { t: elapsed(task, Date.now()) });
  }
  const label = idle ? T('睡眠挂机') : T(VERB[task.action]) + ' ' + task.got + ' / ' + task.total;
  if (paused) {
    $('idleText').textContent = '@' + task.handle + ' · ' + label + '\n' + T(taskReason[task.reason] || taskReason.restart);
    return;
  }
  const left = Math.max(0, (task.waitUntil || 0) - Date.now());
  const checking = task.phase === 'scanning' && background?.taskId === task.taskId && scanActive(background);
  let extra = '';
  if (checking) {
    const { op, got, total, incremental, rechecking, fallback } = background;
    const list = T(op === 'Followers' ? '粉丝' : '正在关注') + ' ' + got + (total != null ? ' / ' + total : '');
    if (!idle) extra = T('，正在完整核对名单') + ' · ' + list;
    else if (background.phase === 'checking') extra = T('正在检测 X 质量过滤…');
    else if (rechecking) extra = T('正在补扫最新粉丝，核对人数');
    else if (background.verifying) extra = T('正在复核质量过滤和人数');
    else if (incremental && op === 'Followers') extra = got ? T('增量扫描 · 已读取最近 {n} 位粉丝', { n: got }) : T('增量扫描 · 正在读取最新粉丝');
    else extra = T(fallback ? '名单未衔接，已转完整扫描' : incremental ? '快速扫描' : '完整扫描') + ' · ' + list;
    if (background.phase === 'waiting') {
      const { retryAt, verifyAt, waitUntil } = background;
      const reason = T(retryAt ? '，后台加载中断' : verifyAt ? '，待复核' : '，X 限流');
      extra += idle ? '\n' + reason.slice(1).trim() : reason;
      extra += T('，约 {t} 后继续', { t: waitText((retryAt || verifyAt || waitUntil) - Date.now()) });
    }
    if (idle) {
      const text = T('睡眠挂机中') + '\n' + extra;
      if ($('idleText').textContent !== text) $('idleText').textContent = text;
      return;
    }
  } else if (task.phase === 'waiting' && task.reason === 'rate') {
    extra = T('，X 限流，{t} 后重新核验', { t: R.clock(left) });
  } else if (task.phase === 'waiting' && task.reason === 'quota') {
    extra = T('，15 分钟内满 {n} 次了，约 {t}后继续', { n: R.WINDOW_LIMIT, t: waitText(left) });
  } else if (task.phase === 'waiting' && task.reason === 'cooldown') {
    extra = T('，冷却 {t} 后继续', { t: R.clock(left) });
  }
  if (!idle) {
    showProgress(VERB[task.action], task.got, task.total, extra);
    $('hold').hidden = false;
    $('hold').textContent = T(taskHint);
    return;
  }
  if (processing) {
    const { got, total, round, pending, remaining, skipped } = task;
    $('idleBar').max = total;
    $('idleBar').value = got;
    const uid = pending || remaining[0];
    const lines = [T('睡眠挂机中') + ' · ' + got + ' / ' + total];
    if (task.followingOK === false) lines.push(T('关注名单未核准，只回关'));
    else if (task.mismatch) lines.push(T('人数不符，仅处理核验通过的账号'));
    if (extra) lines.push(extra.slice(1).trim());
    else if (uid) {
      // 间隔内 action 仍是上一位的动作，按本轮名单判断下一位。
      const verb = T(task.followIds.includes(uid) ? '回关' : '取关');
      const handle = task.checkingHandle || task.candidates?.[uid]?.handle || state.users[uid]?.handle;
      const title = task.checkingId ? T('正在核验关系') : T(pending ? '正在{verb}' : '下一位 · {verb}', { verb });
      lines.push(title + (handle ? ' @' + handle : ''));
    }
    let counts = T('已回关 {a} · 已取关 {b}', { a: round.follow, b: round.unfollow });
    if (skipped.length) counts += T('，跳过 {n} 个', { n: skipped.length });
    const failed = got - round.follow - round.unfollow - skipped.length;
    if (failed > 0) counts += T('，失败 {n} 个', { n: failed });
    lines.push(counts);
    const text = lines.join('\n');
    if ($('idleText').textContent !== text) $('idleText').textContent = text;
    return;
  }
  const waiting = task.phase === 'waiting' && task.reason === 'idle';
  const last = task.last;
  if (waiting && last?.mismatch) {
    const list = T(last.op === 'Following' ? '正在关注' : '粉丝');
    const skip = T('人数不符，已跳过本轮');
    const repeat = last.mismatch > 1 ? ' · ' + T('连续跳过 {n} 轮', { n: last.mismatch }) : '';
    $('idleText').textContent = T('睡眠挂机中') + ' · ' + T('{t} 后自动重扫', { t: R.clock(left) }) +
      '\n' + list + ' ' + last.got + ' / ' + last.total + '\n' + skip + repeat;
    return;
  }
  let summary = '';
  if (waiting && last) {
    // 增量或人数有差异时，候选人数不能代表整份名册的剩余数。
    summary = '\n' + T(last.partial ? '上一轮回关 {a} 个、取关 {b} 个' : '上一轮回关 {a} 个、取关 {b} 个；没回关的蓝 V 还剩 {c} 个，待取关还剩 {d} 个',
      { a: last.follow, b: last.unfollow, c: last.blueLeft, d: last.outLeft });
    if (last.limited) {
      summary += '\n' + T(last.followingOK === false ? '关注名单未核准，只回关' : '人数不符，仅处理核验通过的账号');
      summary += '\n' + T('完整名册待核准后更新');
    }
  }
  $('idleText').textContent = T('睡眠挂机中') + T('，') + (waiting ? T('{t} 后开始下一轮', { t: R.clock(left) }) : T('这一轮正在进行') + extra) + summary;
}

// ---------- 页面切换 ----------
const parentView = { social: 'stats', trail: 'read', hot: 'read', ideas: 'read' };
const VIEWS = ['social', 'trail', 'read', 'ideas', 'consent', 'today', 'roster', 'person', 'stats', 'hot', 'settings', 'idle'];
function go(to, focus = false) {
  closeHelp();
  if (!agreed) to = 'consent';
  $('nav').hidden = !agreed || to === 'idle';
  if (tagDraft) closeTags();
  if (view === 'trail' && to !== 'trail') resetTrail(true);
  if (view === 'ideas' && to !== 'ideas') reading.leaveIdeas();
  view = to;
  for (const v of VIEWS) $('view-' + v).hidden = v !== to;
  const at = to === 'person' ? from : to;
  const base = parentView[at] || at;
  $('subviews').hidden = to === 'person' || !['stats', 'read'].includes(base);
  for (const b of $('subviews').children) {
    const target = b.dataset.target;
    b.hidden = (parentView[target] || target) !== base;
    b.ariaPressed = String(target === to);
  }
  for (const b of document.querySelectorAll('nav button')) b.dataset.go === base ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  render();
  scrollTo(0, 0);
  if (focus) $('view-' + to).querySelector('h1')?.focus();
}
function openPerson(id) {
  if (view !== 'person') { from = view; fromY = scrollY; }
  $('back').textContent = T({ social: '← 返回推友', roster: '← 返回名册', stats: '← 返回统计', settings: '← 返回设置' }[from] || '← 返回今日');
  person = id;
  $('pLog').replaceChildren();
  $('pStar').checked = !!state.starred[id];
  $('pNote').value = state.notes[id] || '';
  go('person', true);
}
function openGroup(g, age = 0) {
  group = g;
  $('tagFilter').value = $('q').value = $('blue').value = $('kind').value = '';
  $('age').value = age || '';
  shown = 100;
  picked.clear();
  go('roster', true);
}

// ---------- 今日 ----------
function cell(e) {
  const u = state.users[e.id];
  if (!u) return null;
  const l = state.lost[e.id];
  const back = e.type === 'in' && R.awayDays(state, e);
  const why = e.type === 'in' ? (back ? T('隔了 {n} 天又回来', { n: back }) : T(u.iFollow ? '你也关注了 TA' : '你没关注 TA'))
    : T(l?.at === e.at && !l.confirmed ? '待下次扫描确认' : R.isRestricted(u) ? '账号被 X 限制了' : u.iFollow ? '你还关注着 TA' : '你没关注 TA');
  return el('button', { type: 'button', onclick: () => openPerson(e.id) }, nameOf(u), el('small', { textContent: why }));
}
function renderScan() {
  const on = me && !$('scan').dataset.go;
  $('scan').title = on ? T('只核对你关注的人是否回关，不读取粉丝名单。') : '';
  const wait = (quick) => R.scanWait(lastScan, scanCool, quick, Date.now(), state.unseen);
  if (on) {
    $('scan').textContent = wait(true) ? T('冷却 {t}', { t: R.clock(wait(true)) }) : T('快速扫描');
    $('scan').disabled = wait(true) > 0;
  }
  const phase = background?.taskId || (checkpoint && background?.runId && background.runId !== checkpoint.runId) ? null : background?.phase;
  const filter = phase === 'filter' || phase === 'unknown';
  const restart = phase === 'stale' || phase === 'incomplete';
  const note = on && !busy && !(phase === 'paused' && (checkpoint || background.got || background.op === 'Followers'))
    && (phase === 'complete' && background.quick ? '快速扫描完成。只核对了你关注的人，查看全部粉丝变化请用完整扫描。'
      : phase === 'incomplete' && background.op === 'Following' ? '关注人数与 X 总数不符，未更新名册。请重新核对。' : jobText[phase]);
  $('scanNotice').hidden = !note;
  $('diagScan').hidden = !note || (phase === 'complete' && !quickQuality(background));
  if (note) {
    $('scanNoticeText').textContent = T(note) + (phase === 'incomplete' ? ' ' + background.got + ' / ' + (background.total ?? '—') : '');
    const warning = phase === 'complete' && quickQuality(background);
    if (warning) $('scanNoticeText').textContent += ' ' + warning;
    $('openFilters').hidden = !filter && !warning;
    $('retryBackground').hidden = phase !== 'foreground';
    $('dismissScan').hidden = !!checkpoint;
  }
  const paused = !!(on && !busy && checkpoint);
  $('scanCheckpoint').hidden = !paused;
  $('diagCheckpoint').hidden = !paused || !!note;
  if (paused) {
    const cp = checkpoint;
    $('checkpointTitle').textContent = T(note ? '上次保存的进度' : '扫描已暂停');
    const left = Math.max(cp.waitUntil || 0, lastScan?.waitUntil || 0, background?.waitUntil || 0) - Date.now();
    const what = T(cp.quick ? '快速扫描' : '完整扫描') + ' · ' + T(cp.op === 'Following' ? '正在关注' : '粉丝');
    $('checkpointText').textContent = what + ' ' + cp.got + (cp.total ? ' / ' + cp.total : '');
    $('checkpointBar').hidden = !cp.total;
    $('checkpointBar').max = cp.total || 1;
    $('checkpointBar').value = cp.got;
    const hint = restart ? '重新扫描会替换这份进度。'
      : note ? '继续时会重新核对账号和名单。' : '进度已保存在本机。重开 Chrome 后仍会暂停，请在 24 小时内点「继续扫描」。';
    $('checkpointNote').textContent = left > 0 ? T('X 限流，{t} 后可手动继续。', { t: R.clock(left) }) + ' ' + T(hint) : T(hint);
    $('resumeScan').disabled = left > 0;
    $('resumeScan').textContent = T(phase === 'foreground' ? '前台继续' : restart ? '重新核对' : filter ? '重新检测并继续' : '继续扫描');
  }
  if (!paused && !wait(true) && phase === 'foreground' && background.quick) $('scan').textContent = T('前台快速扫描');
  $('scan').hidden = (busy && !(task?.phase === 'paused' && $('scan').dataset.go)) || paused;
  $('scanFull').textContent = T(filter ? '重新检测' : phase === 'expired' ? '从头扫描' : phase === 'foreground' && !background.quick ? '前台扫描' : '完整扫描');
  $('scanFull').hidden = busy || paused || !on || wait(false) > 0;
  $('scanHint').hidden = !on || busy || paused || phase === 'foreground';
}
function renderToday() {
  inbox.render(me?.viewerId, locale() === 'en-US', recentExchanges);
  if (me && !$('scan').dataset.go) {
    $('account').replaceChildren(el('span', { className: 'handle', textContent: me.handle ? '@' + me.handle : T('未识别用户名') }));
    if (state.counts?.followers != null) $('account').append(fansOf(state.counts.followers));
  }
  const recentQuick = lastScan?.followingOnly && state.followingAt > state.followersAt;
  const at = recentQuick ? state.followingAt : state.followersAt;
  $('lastScan').textContent = me && !$('scan').dataset.go && at ? T(recentQuick ? '{t} 核对互关' : '{t} 扫过', { t: when(at) }) : '';
  renderScan();
  const box = $('days');
  const list = R.days(state);
  const today = R.dayOf(Date.now());
  const out = [];
  const fresh = [...new Set(state.events.filter((e) => e.type === 'in' && Date.now() - e.at < 7 * 864e5).map((e) => e.id))];
  const fans = new Set(R.lists(state).fan.map((u) => u.id));
  const n = fresh.filter((id) => fans.has(id)).length;
  const todo = (text, go, onclick, disabled = false) => out.push(el('button', { type: 'button', className: 'todo', onclick, disabled }, el('span', { textContent: text }), el('span', { textContent: T(go) })));
  if (state.unseen) todo(T(state.unseen < 0 ? '有 {n} 人走了，快速扫描认不出是谁' : '粉丝总数多了 {n} 人，快速扫描没找到', { n: Math.abs(state.unseen) }), '完整扫描', () => scan(), busy || !!checkpoint || !!$('scan').dataset.go || R.scanWait(lastScan, scanCool, false, Date.now(), state.unseen) > 0);
  if (n) todo(T('近 7 天有 {n} 位粉丝你还没回关', { n }), '去看看', () => openGroup('fan'));
  const late = S.overdue(state, 7, Date.now()).length;
  if (late) todo(T('{n} 个人关注满 7 天还没回关', { n: late }), '去看看', () => openGroup('noback', 7));
  const clipName = (s) => ([...s].length > 12 ? [...s].slice(0, 12).join('') + '…' : s);
  const years = R.accountBirthday(state.joined, Date.now());
  if (years) out.unshift(el('p', { className: 'birthday', textContent: T('今天是你加入 X 的第 {n} 周年！', { n: years }) }));
  const alerts = R.watchChanges(state, Date.now());
  for (const { u, type } of alerts) {
    todo(T(type === 'lost' ? '★ @{h} 已取消互关' : '★ @{h} 更改了名字或用户名', { h: u.handle }), '去看看', () => openPerson(u.id));
  }
  out.push(...relationshipAlertRows({ state, viewerId: me?.viewerId, replies: recentExchanges,
    en: locale() === 'en-US', openPerson, watched: alerts }));
  const notified = new Set(alerts.filter((a) => a.type === 'rename').map((a) => a.u.id));
  for (const r of R.recentRenames(state, 7, Date.now()).filter((r) => !notified.has(r.u.id)).slice(0, 3)) {
    const old = r.fromHandle.toLowerCase() !== r.toHandle.toLowerCase() ? '@' + r.fromHandle : clipName(r.fromName);
    todo(T('{old} 改名为 {name}', { old, name: clipName(r.u.name) }), '去看看', () => openPerson(r.u.id));
  }
  for (const m of S.milestones(state, Date.now()).slice(0, 3)) {
    const name = clipName(m.u.name);
    const label = m.days ? T('和 {name} 互关满 {n} 天', { name, n: m.days }) : T('和 {name} 互关满 {n} 年', { name, n: m.years });
    out.push(el('div', { className: 'todo-row' },
      el('button', { type: 'button', className: 'todo', onclick: () => openPerson(m.u.id) }, el('span', { textContent: label }), el('span', { textContent: T('去看看') })),
      el('button', { type: 'button', className: 'mini', textContent: T('纪念卡'), onclick: () => openCard(m.u.id) })));
  }
  if (out.length) {
    const updates = el('div', { className: 'updates' }, ...out);
    out.length = 0;
    out.push(el('h2', { textContent: T('近期动态') }), updates);
  }
  if (!list.length) out.push(el('p', { className: 'empty', textContent: T(!me ? '连上 X 后开始扫描。' : !state.based ? '快速扫描只查互关。首次完整扫描会记录粉丝名单，之后可查看粉丝变化。' : '扫过了，还没有人来，也没有人走。') }));
  for (const d of list.slice(0, shownDays)) out.push(el('h2', { className: 'band', textContent: d.day === today ? T('{d}，今天', { d: date(d.day + 'T00:00') }) : date(d.day + 'T00:00') }), ledger(d));
  box.replaceChildren(...out);
  $('moreDays').hidden = list.length <= shownDays;
}
// 一天的来和走，左右两栏补齐
function ledger(d, max = Infinity) {
  const col = (type, cls, label) => {
    const all = d[type].map(cell).filter(Boolean);
    const cells = all.slice(0, max);
    return [cells, el('div', { className: cls }, el('div', { className: 'sum' }, T(label), el('b', { textContent: all.length })), ...cells)];
  };
  const [a, left] = col('in', 'came', '来了');
  const [b, right] = col('out', 'left', '走了');
  for (let i = Math.min(a.length, b.length); i < Math.max(a.length, b.length); i++) (a.length < b.length ? left : right).append(el('div', { className: 'blank' }));
  return el('div', { className: 'ledger' }, left, right);
}

// ---------- 名册 ----------
function tagOptions(select) {
  const value = select.value;
  const names = R.groupNames(state).sort((a, b) => a.localeCompare(b, locale()));
  const options = [new Option(T('全部分组'), '')];
  if (Object.keys(state.starred).length) options.push(new Option(T('特别关注'), '*'));
  for (const name of names) options.push(new Option(name, '#' + name));
  select.replaceChildren(...options);
  select.hidden = options.length === 1;
  if (options.some((o) => o.value === value)) select.value = value;
}
function tagged(id, filter) {
  if (!filter) return true;
  return filter === '*' ? !!state.starred[id] : state.tags[id]?.includes(filter.slice(1));
}
const filterTag = (users) => users.filter((u) => tagged(u.id, $('tagFilter').value));
const inGroup = () => (group === 'noback' && $('age').value ? S.overdue(state, +$('age').value, Date.now()) : R.lists(state)[group]);
function rosterFilters(key) {
  const kind = $('kind').value;
  return { blue: $('blue').value, kind: kind === 'following' && key !== 'lost' ? '' : kind, activeIds, followingIds: state.followingIds };
}
const current = () => R.filterUsers(filterTag(inGroup()), { ...rosterFilters(group), q: $('q').value, sort: $('sort').value });
const batchAction = () => (group === 'fan' ? 'follow' : 'unfollow');

const GHOST_TEXT = { restricted: '账号被 X 限制了', zero: '0 帖空号', ratio: '高关注低粉' };
function prevNameOf(id) {
  const list = state.renames?.[id];
  if (!list?.length) return '';
  const last = list.at(-1);
  return last.fromHandle.toLowerCase() !== last.toHandle.toLowerCase() ? '@' + last.fromHandle : last.fromName;
}
function fact(u, mine) {
  const l = group === 'lost' && state.lost[u.id];
  const bits = [];
  if (l) bits.push(T('{d}走的', { d: date(l.at) }), T(l.confirmed ? (R.isRestricted(u) ? '账号被 X 限制了' : mine ? '你还关注着 TA' : '你没关注 TA') : '待确认'));
  else bits.push('@' + u.handle);
  if (state.starred[u.id]) bits.push('★');
  if (state.tags[u.id]) bits.push(...state.tags[u.id]);
  const old = prevNameOf(u.id);
  if (old) bits.push(T('曾用名 {old}', { old }));
  if (activeIds.has(u.id)) bits.push(T('常来往'));
  const g = R.ghostKind(u);
  if (g && !(l && g === 'restricted')) bits.push(T(GHOST_TEXT[g]));
  if (state.keep[u.id]) bits.push(T('批量跳过'));
  return bits.join(T('，'));
}
function sinceText(u) {
  if (group === 'lost') return ''; // 这一组写的是走的日期
  const t = R.since(state, u.id, group !== 'fan');
  return t ? T(group === 'fan' ? (t.exact ? '{d}关注你' : '{d}前关注你') : t.exact ? '{d}关注' : '{d}前关注', { d: date(t.at) }) : '';
}
function personRow(u) {
  const can = R.actionFor(state, group, u.id);
  const mine = state.followingIds.includes(u.id);
  const kept = !!state.keep[u.id];
  const profile = el('a', { className: 'profile-link', href: `https://x.com/${encodeURIComponent(u.handle)}`, target: '_blank', rel: 'noopener', title: T('打开 @{h} 的 X 主页', { h: u.handle }) }, nameOf(u));
  const acts = [];
  if (mine) {
    acts.push(el('button', { type: 'button', className: 'act keep', ariaPressed: String(kept), textContent: T(kept ? '已保护' : '保护'), title: T(kept ? '点击取消保护' : '保护：批量取关和睡眠挂机时跳过'), disabled: busy, onclick: () => toggleKeep(u.id) }));
  } else if (!u.requested) {
    acts.push(el('button', { type: 'button', className: 'act solid', textContent: T(state.known[u.id] ? '回关' : '关注'), disabled: busy, onclick: () => act(u.id, 'follow') }));
  }
  acts.push(el('button', { type: 'button', className: 'act detail', textContent: T('详情'), onclick: () => openPerson(u.id) }));
  if (mine) acts.push(el('button', { type: 'button', className: 'act danger', textContent: T('取关'), disabled: busy, onclick: () => askAct([u.id], 'unfollow') }));
  return el('li', { className: 'row roster-row' },
    el('input', { type: 'checkbox', checked: picked.has(u.id), disabled: busy || !can, ariaLabel: T('选中 {name}', { name: u.name }), onchange: (e) => {
      if (e.target.checked && picked.size >= caps[batchAction()]) { e.target.checked = false; return say(T('单次上限是 {n} 个，要多选先在底部改大', { n: caps[batchAction()] }), true); }
      e.target.checked ? picked.add(u.id) : picked.delete(u.id);
      renderBatch();
    } }),
    el('div', { className: 'row-main' },
      el('div', { className: 'who' },
        el('span', {}, profile, el('small', { textContent: fact(u, mine) })),
        el('span', {}, fansOf(u.followers), el('small', { textContent: sinceText(u) }))),
      el('div', { className: 'row-acts' }, ...acts)));
}
function renderBatch() {
  const a = batchAction();
  if (document.activeElement !== $('cap')) $('cap').value = caps[a];
  $('cap').disabled = $('pick').disabled = busy;
  $('pick').textContent = T('选前 {n} 个', { n: caps[a] });
  const left = busy ? 0 : coolUntil - Date.now();
  $('bulk').textContent = left > 0 ? T('冷却中 {t}', { t: R.clock(left) }) : T(picked.size ? '{verb}选中 {n} 个' : '{verb}选中', { verb: T(VERB[a]), n: picked.size });
  $('bulk').disabled = busy || left > 0 || !picked.size;
}
function renderRoster() {
  $('stillFollowing').hidden = group !== 'lost';
  if (group !== 'lost' && $('kind').value === 'following') $('kind').value = '';
  tagOptions($('tagFilter'));
  $('tagOps').hidden = !$('tagFilter').value;
  $('protectTag').disabled = busy;
  const all = R.lists(state);
  if (!$('groups').children.length) $('groups').append(...Object.entries(GROUPS).map(([k, label]) => el('button', { type: 'button', onclick: () => { group = k; shown = 100; picked.clear(); say(''); render(); } }, el('b'), T(label))));
  Object.keys(GROUPS).forEach((k, i) => {
    const b = $('groups').children[i];
    b.ariaPressed = String(k === group);
    b.disabled = busy;
    b.firstChild.textContent = R.filterUsers(filterTag(all[k]), rosterFilters(k)).length;
  });
  const list = current();
  $('age').hidden = group !== 'noback';
  $('note').textContent = T(!state.followingAt ? '' : group === 'fan' && !state.followersDone ? '粉丝列表没扫全，这里可能少人。' : group !== 'fan' && !state.followingDone ? '「正在关注」没扫全，这里可能少人。' : '');
  $('people').replaceChildren(...list.slice(0, shown).map(personRow));
  if (!list.length) $('people').append(el('li', { className: 'empty', textContent: T(!me || !state.followingAt ? '先回「今日」扫描一次。' : all[group].length ? '没有符合筛选的账号。' : '没有人。') }));
  $('morePeople').hidden = list.length <= shown;
  $('csv').disabled = !list.length;
  $('batch').hidden = !list.length;
  renderBatch();
}

// ---------- 个人页 ----------
let personSeq = 0;
async function renderPerson() {
  if (tagDraft && (busy || tagDraft.viewer !== me?.viewerId || tagDraft.id !== person)) closeTags();
  tagSummary();
  $('pNote').disabled = $('pStar').disabled = $('pTags').disabled = busy;
  const u = state.users[person];
  if (!u) return go('today');
  const seq = ++personSeq;
  const id = u.id;
  const l = state.lost[id];
  const mine = state.followingIds.includes(id);
  const bond = el('div');
  $('bond').replaceChildren(bond);
  renderBond(bond, { me, state, id, en: locale() === 'en-US' });
  $('pName').replaceChildren(u.name, ...(u.blue ? [blueTag()] : []));
  $('pMeta').replaceChildren(el('a', { href: `https://x.com/${encodeURIComponent(u.handle)}`, target: '_blank', rel: 'noopener', textContent: '@' + u.handle }), ' ', fansOf(u.followers));
  const now = l ? T('{d}发现 TA 走了', { d: date(l.at) }) + (l.confirmed ? '' : T('，待下次扫描确认')) + T(mine ? '，你还关注着 TA。' : '。')
    : T(state.known[id] ? (mine ? '你们互相关注。' : u.requested ? 'TA 关注了你，你的关注申请等对方通过。' : 'TA 关注了你，你没关注 TA。') : mine ? '你关注了 TA，TA 没关注你。' : '你们没有互相关注。');
  const item = (t, text, cls = '') => el('li', {}, el('span', { className: 'dim', textContent: date(t) }), el('span', { className: cls, textContent: text }));
  const NAME = { in: ['TA 关注了你', 'in'], out: [l && !l.confirmed ? 'TA 从粉丝列表里不见了' : 'TA 取关了你', 'out'], follow: ['你关注了 TA', 'in'], unfollow: ['你取关了 TA', 'out'] };
  // 切换推友时，同一帧内换掉关系和操作，避免新名字旁短暂保留上一位的回关或取关按钮。
  $('pSay').textContent = now;
  const acts = [];
  if (mine) {
    acts.push(el('button', { type: 'button', textContent: T(state.keep[id] ? '批量取关不再跳过' : '批量取关时跳过'), disabled: busy, onclick: () => toggleKeep(id) }));
    if (state.known[id]) acts.push(el('button', { type: 'button', className: 'solid', textContent: T('纪念卡'), onclick: () => openCard(id) }));
    acts.push(el('button', { type: 'button', className: 'danger', textContent: T('取关'), disabled: busy, onclick: () => askAct([id], 'unfollow') }));
  } else if (!u.requested) acts.push(el('button', { type: 'button', className: 'solid', textContent: T(state.known[id] ? '回关' : '关注'), disabled: busy, onclick: () => act(id, 'follow') }));
  $('pActs').replaceChildren(...acts);
  const viewer = me?.viewerId;
  const replies = await db.repliesFrom(viewer || '', id).catch(() => []);
  if (seq !== personSeq || view !== 'person' || viewer !== me?.viewerId || person !== id) return;
  const rens = state.renames?.[id] || [];
  const prevNames = [...new Set(rens.map((r) => (r.fromHandle.toLowerCase() !== r.toHandle.toLowerCase() ? '@' + r.fromHandle : r.fromName)))];
  const ghost = R.ghostKind(u);
  const extra = [
    replies.length ? T('你刷到过 TA 回复你 {n} 次。', { n: replies.length }) : '',
    prevNames.length ? T('曾用名：{list}', { list: prevNames.join(T('、')) }) : '',
    ghost ? T('状态标记：{tag}', { tag: T(GHOST_TEXT[ghost]) }) : '',
  ].filter(Boolean);
  $('pSay').textContent = [now, ...extra].join('\n');
  const rows = [
    ...state.events.filter((e) => e.id === id).map((e) => [e.at, T(NAME[e.type][0]), NAME[e.type][1]]),
    ...rens.map((r) => [r.at, T('改名为 {name}（@{h}）', { name: r.toName, h: r.toHandle }), '']),
    ...replies.map((r) => [r.at, T('TA 回复了你'), '']),
  ].sort((a, b) => b[0] - a[0]);
  $('pLog').replaceChildren(...rows.slice(0, 100).map((r) => item(...r)), ...(state.met[id] ? [item(state.met[id], T('往来簿第一次扫到 TA'))] : []));
}
async function toggleKeep(id) {
  if (state.keep[id]) delete state.keep[id];
  else { state.keep[id] = true; picked.delete(id); }
  await save();
  render();
}

// ---------- 在火 ----------
const TREND = { up: '还在涨', top: '快到头了', off: '已经过了', unknown: '再刷到一次才能判断' };
let hotSeq = 0;
async function renderHot() {
  const seq = ++hotSeq;
  const { capture, hotListId } = await store.get(['capture', 'hotListId']);
  const posts = me ? await db.allPosts(me.viewerId) : [];
  if (seq !== hotSeq) return;
  const now = Date.now();
  const hours = +$('hHours').value;
  const sort = $('hSort').value;
  const mine = state.counts?.followers;
  const max = $('hSize').value === 'like' ? Math.max(5000, (mine || 0) * 3) : 0;
  tagOptions($('hTag'));
  const list = hotPosts(posts, { hours, sort, maxFollowers: max, now, me: me?.viewerId || '', unreplied: $('hReply').value === 'no' }).filter((p) => tagged(p.uid, $('hTag').value));
  $('capture').checked = !!capture;
  $('hListGo').disabled = busy;
  if (hotListId && !$('hListUrl').value) $('hListUrl').value = 'https://x.com/i/lists/' + hotListId;
  $('hotNote').textContent = T('来自你刷到的 {n} 条帖子，不是全站', { n: posts.length }) + (max ? T('。只看 {n} 粉以下', { n: fmt(max) }) : '') + (sort === 'breakout' ? T('。只排刷到过 3 条以上的作者') : '');
  $('hotList').replaceChildren(...list.slice(0, 100).map((p) => {
    const stale = now - p.seenAt > 2 * 36e5 && p.trend !== 'unknown' && p.trend !== 'off';
    return el('li', { className: 'hot' },
      el('div', { className: 'line' }, el('span', {}, el('strong', { textContent: p.name }), ' ', fansOf(p.followers)), el('b', { className: p.trend, textContent: stale ? T('{t}前{trend}', { t: ago(now - p.seenAt), trend: T(TREND[p.trend]) }) : T(TREND[p.trend]) })),
      el('p', { className: 'text', textContent: p.text }),
      el('div', { className: 'line' }, el('small', { textContent: T('发了 {t}，{views} 曝光，{saves} 收藏', { t: ago(now - p.postedAt), views: fmt(p.views), saves: fmt(p.bookmarks) }) + (p.times != null && sort === 'breakout' ? T('，是平时的 {n} 倍', { n: +p.times.toFixed(1) }) : '') + (p.replied ? T('，你回复过') : '') }),
        el('a', { href: `https://x.com/${encodeURIComponent(p.handle)}/status/${p.id}`, target: '_blank', rel: 'noopener', textContent: T('看原帖') })));
  }));
  if (!list.length) $('hotList').append(el('li', { className: 'empty', textContent: T(!capture ? '先勾选上面的记录开关，再去刷 X。' : sort === 'breakout' && posts.length ? '同一个作者刷到 3 条以上才能比，再多刷一会儿。' : '去 X 上刷一会儿再回来看。') }));
}

// ---------- 统计 ----------
let chosen = null; // 曲线上选中的那天；null 就是最近一次
let statSeq = 0;
const svg = (tag, attrs, ...kids) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
function renderStats() {
  renderDaily();
  renderCurve();
  renderHeatmap();
  renderWeek();
  renderMonth();
  renderShare();
  const list = S.bouncers(state);
  $('bounce').replaceChildren(...list.slice(0, 50).map((b) => {
    const u = state.users[b.id];
    return el('li', { className: 'row' }, el('button', { type: 'button', className: 'who', onclick: () => openPerson(u.id) },
      el('span', {}, nameOf(u), el('small', { textContent: T('走了 {n} 次，回来 {m} 次', { n: b.outs, m: b.backs }) })),
      el('span', {}, fansOf(u.followers), el('small', { textContent: T(state.known[u.id] ? '现在关注着你' : '现在没关注你') }))));
  }));
  if (!list.length) $('bounce').append(el('li', { className: 'empty', textContent: T('还没有走了又回来的人。') }));
}

function renderHeatmap() {
  const box = $('heat');
  $('heatDay').replaceChildren();
  const hasAny = state.events.some((e) => e.type === 'in' || e.type === 'out');
  if (!hasAny) {
    box.replaceChildren(el('p', { className: 'empty', textContent: T('第二次扫描出现来往记录后，这里会亮起每天的涨跌格子。') }));
    return;
  }
  const cells = S.heatmap(state, Date.now(), 16);
  const allDays = new Map(R.days(state).map((d) => [d.day, d]));
  const active = cells.filter((c) => !c.future);
  const fallback = [...active].reverse().find((c) => c.in || c.out) || active.at(-1);
  if (!heatPicked || !cells.some((c) => c.day === heatPicked && !c.future)) heatPicked = fallback.day;
  const read = el('p', { className: 'read' });
  const grid = el('div', { className: 'heat-grid', role: 'group', ariaLabel: T('近 16 周往来热力图') });
  const lvlClass = (c) => (c.future ? 'future' : c.level > 0 ? 'p' + c.level : c.level < 0 ? 'n' + -c.level : '');
  const labelOf = (c) => T('{d}：来了 {a}，走了 {b}（净 {n}）', { d: date(c.at), a: c.in, b: c.out, n: plus(c.net) });
  const btns = new Map();
  const select = (c) => {
    heatPicked = c.day;
    for (const [k, b] of btns) b.setAttribute('aria-pressed', String(k === c.day));
    read.replaceChildren(el('strong', { textContent: date(c.at) }), ' ', el('span', { className: 'dim', textContent: T('来了 {a}，走了 {b}（净 {n}）', { a: c.in, b: c.out, n: plus(c.net) }) }));
    const d = allDays.get(c.day);
    const more = d && Math.max(d.in.length, d.out.length) > 5 && el('button', { type: 'button', className: 'wide', textContent: T('展开这天全部'), onclick: () => $('heatDay').replaceChildren(ledger(d)) });
    $('heatDay').replaceChildren(...(d ? [ledger(d, 5), more || ''] : [el('p', { className: 'empty', textContent: T('这天没有记到谁来谁走。') })]));
  };
  for (const c of cells) {
    const b = el('button', {
      type: 'button',
      className: 'heat-cell ' + lvlClass(c),
      disabled: c.future,
      title: c.future ? '' : labelOf(c),
      ariaLabel: c.future ? date(c.at) : labelOf(c),
      onclick: () => select(c),
    });
    if (!c.future) btns.set(c.day, b);
    grid.append(b);
  }
  const legend = el('div', { className: 'heat-bar' },
    el('span', { textContent: T('点格子看当天来往') }),
    el('span', { className: 'heat-legend' },
      el('span', { className: 'heat-swatch n2', ariaHidden: 'true' }), T('掉粉'), ' ',
      el('span', { className: 'heat-swatch z0', ariaHidden: 'true' }), T('无变化'), ' ',
      el('span', { className: 'heat-swatch p2', ariaHidden: 'true' }), T('涨粉')));
  const acts = el('div', { className: 'btns' },
    el('button', { type: 'button', id: 'heatCopy', textContent: T('复制图片'), onclick: async () => { drawHeatmap(cells); await copyImage('heatImg'); } }),
    el('button', { type: 'button', id: 'heatSave', textContent: T('下载图片'), onclick: async () => { drawHeatmap(cells); download(await blobOf('heatImg'), `${T('往来簿')}-${T('热力图')}-${R.dayOf(Date.now())}.png`); } }));
  box.replaceChildren(read, el('div', { className: 'heat-wrap' }, grid, legend, acts));
  select(cells.find((c) => c.day === heatPicked) || fallback);
}

const periodOf = (from, to) => date(from) + ' – ' + date(to);
function heatSection(cells) {
  const side = periodOf(cells[0].at, cells.findLast((cell) => !cell.future).at);
  return { title: T('往来热力图'), side, draw: (page) => Reports.heat(page, cells) };
}
function drawHeatmap(cells) {
  Reports.printReport($('heatImg'), [heatSection(cells)], printFooter(me?.handle, state.counts?.followers));
}
function renderCurve() {
  const pts = state.history;
  const box = $('curve');
  $('curveDay').replaceChildren();
  if (pts.length < 2) {
    box.replaceChildren(el('p', { className: 'empty', textContent: T(pts.length ? '已经记下第一天：{n} 粉丝。换一天再扫一次，就能画出曲线。' : '扫描后开始记粉丝总数，一天记一次。', { n: fmt(pts[0]?.n) }) }));
    return;
  }
  const W = Math.max(240, box.clientWidth), H = 180, top = 12, bottom = 26;
  const marks = S.ticks(Math.min(...pts.map((p) => p.n)), Math.max(...pts.map((p) => p.n)));
  const label = (n) => n.toLocaleString(locale());
  const left = 20 + Math.max(...marks.map((m) => label(m).length)) * 7 + 8, right = 20;
  const [lo, hi] = [marks[0], marks.at(-1)];
  const [t0, t1] = [pts[0].at, pts.at(-1).at];
  const x = (t) => left + ((t - t0) / (t1 - t0)) * (W - left - right);
  const y = (n) => top + (1 - (n - lo) / (hi - lo)) * (H - top - bottom);
  const found = pts.findIndex((p) => p.at === chosen);
  const at = found < 0 ? pts.length - 1 : found;
  const line = svg('line', { class: 'cross', y1: top, y2: H - bottom });
  const dot = svg('circle', { class: 'dot', r: 5 });
  const chart = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, tabindex: 0, role: 'slider', 'aria-label': T('粉丝总数，左右方向键选日子'), 'aria-valuemin': 1, 'aria-valuemax': pts.length },
    ...marks.map((m) => svg('g', {}, svg('line', { class: 'grid', x1: left, x2: W - right, y1: y(m), y2: y(m) }), svg('text', { x: left - 8, y: y(m) + 4, 'text-anchor': 'end' }, label(m)))),
    svg('text', { x: left, y: H - 6 }, date(t0)), svg('text', { x: W - right, y: H - 6, 'text-anchor': 'end' }, date(t1)),
    line, svg('path', { class: 'trend', d: 'M' + pts.map((p) => `${x(p.at).toFixed(1)} ${y(p.n).toFixed(1)}`).join('L') }), dot);
  const read = el('p', { className: 'read' });
  const show = (i) => {
    const p = pts[i];
    const diff = i ? p.n - pts[i - 1].n : 0;
    line.setAttribute('x1', x(p.at)); line.setAttribute('x2', x(p.at));
    dot.setAttribute('cx', x(p.at)); dot.setAttribute('cy', y(p.n));
    const change = !i ? T('第一次记录') : T(diff > 0 ? '比 {d}多 {n}' : diff < 0 ? '比 {d}少 {n}' : '和 {d}一样', { d: date(pts[i - 1].at), n: label(Math.abs(diff)) });
    read.replaceChildren(el('b', { textContent: label(p.n) }), ' ', el('span', { className: 'dim', textContent: `${date(p.at)}${T('，')}${change}` }));
    chart.setAttribute('aria-valuenow', i + 1);
    chart.setAttribute('aria-valuetext', read.textContent);
  };
  const pick = (i) => {
    chosen = i === pts.length - 1 ? null : pts[i].at;
    sel = i;
    show(i);
    const d = R.days(state).find((v) => v.day === R.dayOf(pts[i].at));
    const more = d && Math.max(d.in.length, d.out.length) > 5 && el('button', { type: 'button', className: 'wide', textContent: T('展开这天全部'), onclick: () => $('curveDay').replaceChildren(ledger(d)) });
    $('curveDay').replaceChildren(...(d ? [ledger(d, 5), more || ''] : [el('p', { className: 'empty', textContent: T('这天没有记到谁来谁走。') })]));
  };
  let sel = at;
  const near = (e) => { const px = e.clientX - chart.getBoundingClientRect().left; return pts.reduce((b, p, i) => (Math.abs(x(p.at) - px) < Math.abs(x(pts[b].at) - px) ? i : b), 0); };
  chart.onpointermove = (e) => show(near(e));
  chart.onpointerleave = () => show(sel);
  chart.onclick = (e) => pick(near(e));
  chart.onkeydown = (e) => {
    const to = { ArrowLeft: sel - 1, ArrowDown: sel - 1, ArrowRight: sel + 1, ArrowUp: sel + 1, Home: 0, End: pts.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    pick(Math.min(pts.length - 1, Math.max(0, to)));
  };
  box.replaceChildren(read, chart);
  pick(at);
}

const printWho = (mask) => (u) => '@' + (mask ? S.maskHandle(u.handle) : u.handle);
function weekSection(w, now, mask) {
  const days = S.heatmap(state, now, 2).filter((d) => !d.future).slice(-7);
  const top = w.top && T('回我最多：{who}，{n} 次', { who: printWho(mask)(w.top.u), n: w.top.n });
  return { title: T('这一周，谁来谁走'), side: periodOf(w.from, now), draw: (page) => Reports.week(page, w, days, top) };
}
async function renderWeek() {
  const seq = ++statSeq;
  $('weekBox').hidden = !state.based;
  $('weekNone').hidden = state.based;
  if (!state.based) return;
  const now = Date.now();
  const replies = await db.repliesSince(me?.viewerId || '', S.weekStart(now)).catch(() => []);
  if (seq !== statSeq || view !== 'stats') return;
  const w = S.week(state, replies, now);
  Reports.printReport($('week'), [weekSection(w, now, false)], printFooter(null, state.counts?.followers));
  $('week').ariaLabel = T('最近 7 天：来了 {a} 人，走了 {b} 人', { a: w.in, b: w.out });
}

function monthSection(m, now, mask, includeName) {
  return { title: T('{m} 月往来账', { m: m.month }), side: periodOf(m.from, now),
    draw: (page) => Reports.month(page, m, printWho(mask), includeName) };
}
let monthSeq = 0;
async function renderMonth() {
  const seq = ++monthSeq;
  $('monthBox').hidden = !state.based;
  $('monthNone').hidden = state.based;
  if (!state.based) return;
  const now = Date.now();
  const replies = await db.repliesSince(me?.viewerId || '', S.monthStart(now)).catch(() => []);
  if (seq !== monthSeq || view !== 'stats') return;
  const m = S.monthReport(state, replies, now);
  const mask = $('monthMask').checked;
  const handle = me?.handle && (mask ? S.maskHandle(me.handle) : me.handle);
  Reports.printReport($('month'), [monthSection(m, now, mask, true)], printFooter(handle, m.fans));
  $('month').ariaLabel = T('{m} 月往来账：来了 {a} 人，走了 {b} 人，净增 {n}', { m: m.month, a: m.in, b: m.out, n: plus(m.net) });
}

// 整合分享图：按勾选模块与隐私打码项拼成一张自适应高度的 1200px 长图
let shareSeq = 0;
function sharePicks() {
  return { daily: $('shDaily').checked, heat: $('shHeat').checked, week: $('shWeek').checked, month: $('shMonth').checked };
}
async function renderShare() {
  const seq = ++shareSeq;
  const avail = S.shareAvailable(state);
  const any = Object.values(avail).some(Boolean);
  $('shareBox').hidden = !any;
  $('shareNone').hidden = any;
  if (!any) return;
  const map = { daily: 'shDaily', heat: 'shHeat', week: 'shWeek', month: 'shMonth' };
  for (const [k, id] of Object.entries(map)) $(id).disabled = !avail[k];
  const sections = S.shareSections(state, sharePicks());
  const empty = !sections.length;
  $('shareEmpty').hidden = !empty;
  $('shareImg').hidden = empty;
  $('shareCopy').disabled = $('shareSave').disabled = empty;
  if (empty) return;
  const now = Date.now();
  const needReplies = sections.includes('week') || sections.includes('month');
  const since = Math.min(S.weekStart(now), S.monthStart(now));
  const replies = needReplies ? await db.repliesSince(me?.viewerId || '', since).catch(() => []) : [];
  if (seq !== shareSeq || view !== 'stats') return;
  drawShare(sections, replies, now);
}

function drawShare(sections, replies, now) {
  const maskMe = $('shMaskMe').checked;
  const maskOther = $('shMaskOther').checked;
  const maskFans = $('shMaskFans').checked;
  const blocks = {
    daily: () => dailySection(S.report(state)),
    heat: () => heatSection(S.heatmap(state, now, 16)),
    week: () => weekSection(S.week(state, replies, now), now, maskOther),
    month: () => monthSection(S.monthReport(state, replies, now), now, maskOther, false),
  };
  const cv = $('shareImg');
  const footer = printFooter(!maskMe && me?.handle, maskFans ? null : state.counts?.followers);
  Reports.printReport(cv, sections.map((k) => blocks[k]()), footer, { title: T('我的 X 往来'), side: R.dayOf(now) });
  cv.ariaLabel = T('往来簿分享图，包含 {n} 项内容', { n: sections.length });
}

// 互关纪念卡
async function openCard(id) {
  const replies = await db.repliesFrom(me?.viewerId || '', id).catch(() => []);
  const info = S.cardInfo(state, id, replies.length, Date.now());
  if (!info) return;
  cardTarget = info.u.handle;
  const head = info.milestone?.years ? T('互关满 {n} 年', { n: info.milestone.years }) : info.milestone?.days ? T('互关满 {n} 天', { n: info.milestone.days }) : T('互关纪念卡');
  const pair = `${me?.handle ? '@' + me.handle : T('我')}  ×  @${info.u.handle}`;
  const big = info.milestone?.years ? T('{n} 年', { n: info.milestone.years })
    : !info.exact ? T('互相关注') : info.days === 0 ? T('互关首日') : T('{n} 天', { n: info.milestone?.days || info.days });
  const sub = info.exact ? T('自 {d} 起互关', { d: date(info.startAt) }) : T('未记录互关日期');
  const note = info.replies ? T('记到 TA 回复过你 {n} 次', { n: info.replies }) : T('山高水长，常来常往');
  Reports.anniversary($('cardImg'), { head, pair, big, sub, note, name: info.u.name, date: date(Date.now()) });
  $('cardImg').ariaLabel = `${head}${T('，')}${pair}${T('，')}${big}`;
  const d = $('cardDlg');
  if (!d.open) d.showModal();
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- 设置 ----------
function renderSettings() {
  $('joined').max = R.dayOf(Date.now());
  $('joined').disabled = !me || busy;
  $('joined').value = state.joined ? R.dayOf(state.joined) : '';
  const kept = Object.keys(state.keep).map((id) => state.users[id]).filter(Boolean);
  $('kept').replaceChildren(...kept.map((u) => el('li', { className: 'row' }, el('button', { type: 'button', className: 'who', onclick: () => openPerson(u.id) }, el('span', {}, nameOf(u), el('small', { textContent: '@' + u.handle }))), el('button', { type: 'button', textContent: T('移出'), ariaLabel: T('移出 {name}', { name: u.name }), disabled: busy, onclick: () => toggleKeep(u.id) }))));
  if (!kept.length) $('kept').append(el('li', { className: 'empty', textContent: T('暂无保护账号') }));
  if (document.activeElement !== $('cool')) $('cool').value = cool;
  if (document.activeElement !== $('scanCool')) $('scanCool').value = scanCool;
  $('backupReading').disabled = $('cool').disabled = $('scanCool').disabled = $('wipe').disabled = $('backup').disabled = $('restore').disabled = busy;
  renderMediaDir();
  renderChatCount();
}

function renderExtra() {
  const context = { me, state, en: locale() === 'en-US' };
  if (view === 'trail') return renderTrail({ ...context, searchTools, openIdea: (post, viewer) => reading.openIdea(post, viewer) });
  renderSocial({ ...context, openPerson, copyImage, download, blobOf });
}
const searchTools = initModels({ $, el, locale, allowed: () => agreed, confirmBox });
const inbox = initInbox({ box: $('replyInbox'), el, go, getPosts: db.getInboxPosts,
  currentViewer: () => agreed && view === 'today' ? me?.viewerId : null });
const reading = initReading({
  $, el, T, locale, go, say, viewer: () => agreed ? me : null,
  searchTools, getIdeaPosts: db.getIdeaPosts,
  following: () => state.followingDone && Date.now() - state.followingAt < 24 * 36e5 ? new Set(state.followingIds) : null,
  getPosts: (viewerId) => db.allPosts(viewerId, { includeLegacy: false }),
  getCapture: async () => !!(await store.get('capture')).capture,
  enableCapture: () => store.set({ capture: true }),
  openList: refreshList,
});
const RENDER = { idle() {}, read: () => reading.render('read'), ideas: () => reading.render('ideas'), trail: renderExtra, social: renderExtra, consent() {}, today: renderToday, roster: renderRoster, person: renderPerson, stats: renderStats, hot: renderHot, settings: renderSettings };
function resetReading() {
  inbox.reset();
  resetTrail();
  searchTools.release();
  reading.reset();
}
let cleanContext;
function render() {
  const viewer = agreed ? me?.viewerId : null;
  const en = locale() === 'en-US';
  const key = viewer + ':' + en;
  if (cleanContext !== key) {
    cleanContext = key;
    for (const box of [$('readClean'), $('pageClean')]) renderCleanSettings({ box, viewer, en });
  }
  RENDER[view]();
  renderTask();
}

// ---------- 语言 ----------
// 页面里写死的中文先记下来，切换时整批换
for (const tip of document.querySelectorAll('.setting-row .setting-tip')) bindHelp(tip);
for (const section of document.querySelectorAll('.settingGroup')) section.addEventListener('toggle', () => {
  if (!section.open && section.querySelector(':popover-open')) closeHelp();
});
const fixed = [];
for (const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); w.nextNode();) {
  const nodes = w.currentNode.nodeType === Node.TEXT_NODE ? [w.currentNode] : [...w.currentNode.attributes];
  for (const n of nodes) if (/[\u4e00-\u9fff]/.test(n.nodeValue)) fixed.push([n, n.nodeValue, n.nodeValue.trim()]);
}
function useLang(setting) {
  diagnostics.reset();
  closeHelp();
  setLang(pickLang(setting, chrome.i18n.getUILanguage()));
  searchTools.render();
  document.documentElement.lang = locale();
  for (const [n, all, zh] of fixed) n.nodeValue = all.replace(zh, () => T(zh));
  $('groups').replaceChildren();
  $('lang').value = setting || 'auto';
}

// ---------- 事件 ----------
for (const b of $('subviews').children) b.onclick = () => go(b.dataset.target, true);
for (const b of document.querySelectorAll('nav button')) b.onclick = () => {
  if (!busy) say('');
  // 每次从别的页进名册，筛选都从「全部」开始
  if (b.dataset.go === 'roster' && !busy && view !== 'roster' && !(view === 'person' && from === 'roster') && ($('blue').value || $('age').value || $('kind').value || $('tagFilter').value)) { $('tagFilter').value = $('blue').value = $('age').value = $('kind').value = ''; picked.clear(); }
  go(b.dataset.go, true);
};
$('agree').onclick = async () => {
  // 清空本机数据后 Chrome 可能仍保留通知权限，重新同意时仍应分别选择提醒类型。
  await store.set({ consent: Date.now(), wlbTaskNotifications: false, wlbReplyNotifications: false });
  say('');
};

// 赞赏码：放了 src/reward.png 才显示这一块
const showReward = () => { $('reward').hidden = !$('rewardImg').naturalWidth; };
$('rewardImg').onload = $('rewardImg').onerror = showReward;
showReward();
$('todayRead').onclick = () => go('read', true);
$('back').onclick = () => { go(from, true); scrollTo(0, fromY); };
$('moreDays').onclick = () => { shownDays += 14; render(); };
$('scan').onclick = async () => {
  const to = $('scan').dataset.go;
  if (!to) return scan(true);
  const t = await findTab();
  if (to === 'open' || !t) await chrome.tabs.create({ url: 'https://x.com/home' });
  else if (to === 'login') await chrome.tabs.update(t.id, { url: 'https://x.com/login', active: true });
  else await chrome.tabs.reload(t.id);
};
$('idleFilters').onclick = $('openFilters').onclick = () => chrome.tabs.create({ url: filtersURL });
$('dismissScan').onclick = async () => {
  if (!me || busy) return;
  await store.remove(jobKey());
};
async function refreshScanNotify() {
  $('scanNotify').checked = (await notificationModes()).scan;
}
$('scanNotify').onchange = async () => {
  $('scanNotify').disabled = true;
  try { await setNotification('scan', $('scanNotify').checked); }
  finally { $('scanNotify').disabled = false; await refreshScanNotify(); }
};
refreshScanNotify();
$('scanFull').onclick = () => scan();
$('retryBackground').onclick = () => scan(!!background?.quick, !!checkpoint, true);
$('resumeScan').onclick = () => scan(false, true);
$('discardScan').onclick = async () => {
  const id = me?.viewerId, cp = checkpoint;
  if (busy || !id || !cp || !await confirmBox(T('放弃本次扫描进度？'), T('已保存的断点会删除，现有名册不受影响。'), T('放弃进度'))) return;
  await navigator.locks.request('scan_' + id, { ifAvailable: true }, async (lock) => {
    if (!lock || busy || me?.viewerId !== id || !await clearCheckpoint(id, cp.runId)) return;
    await store.remove('scanJob_' + id);
    checkpoint = await loadCheckpoint(id);
    say('');
    render();
  });
};
$('stop').onclick = () => { $('progressText').textContent = T('正在停止…'); stopWork?.(); };
const refilter = () => { shown = 100; if (!busy) picked.clear(); render(); };
for (const id of ['q', 'blue', 'kind', 'sort', 'age', 'tagFilter']) $(id).oninput = refilter;
$('morePeople').onclick = () => { shown += 100; render(); };

$('cap').onchange = async () => {
  const a = batchAction();
  const n = R.cleanCap($('cap').value);
  if (String(n) !== $('cap').value.trim()) say(T('单次上限填 1 到 {max} 的整数，已改成 {n}', { max: R.CAP_MAX, n }), true);
  else say('');
  caps[a] = n;
  $('cap').value = n;
  for (const id of [...picked].slice(n)) picked.delete(id);
  await store.set({ caps });
  render();
};
$('lang').onchange = () => store.set({ lang: $('lang').value });
const readCool = (id, fallback) => {
  const n = R.cleanCool($(id).value, fallback);
  say(String(n) === $(id).value.trim() ? '' : T('冷却时间填 0 到 {max} 的整数，已改成 {n}', { max: R.COOL_MAX, n }), true);
  return ($(id).value = n);
};
$('cool').onchange = () => store.set({ cool: (cool = readCool('cool', R.COOL_DEFAULT)) });
$('scanCool').onchange = () => store.set({ scanCool: (scanCool = readCool('scanCool', R.SCAN_COOL_DEFAULT)) });
$('pick').onclick = () => {
  picked.clear();
  const isUnfollow = batchAction() === 'unfollow';
  const eligible = current().filter((x) => R.actionFor(state, group, x.id));
  const safe = isUnfollow ? eligible.filter((x) => !activeIds.has(x.id)) : eligible;
  const skipped = eligible.length - safe.length;
  for (const u of safe.slice(0, caps[batchAction()])) picked.add(u.id);
  say(!picked.size ? T('这个名单里没有能操作的账号') : skipped ? T('已避开 {n} 个近期常来往的账号', { n: skipped }) : '');
  shown = Math.max(shown, caps[batchAction()]);
  render();
};
$('bulk').onclick = () => askAct([...picked], batchAction(), true);
$('csv').onclick = () => {
  const rows = current().map((u) => [u.handle, u.name, T(u.blue ? '是' : '否'), u.followers, u.following, u.bio, state.notes[u.id], `https://x.com/${u.handle}`]);
  download(new Blob([R.toCsv([['用户名', '昵称', '蓝V', '粉丝', '正在关注', '简介', '备注', '主页'].map((x) => T(x)), ...rows])], { type: 'text/csv' }), `${T('往来簿')}-${T(GROUPS[group])}-${R.dayOf(Date.now())}.csv`);
};
// 个人页分组。勾选只改变当前成员，改名和删除对整个分组生效。
let tagDraft = null;
function tagSummary() {
  const names = tagDraft ? [...tagDraft.selected] : state.tags[person] || [];
  $('tagSummary').textContent = names.join(T('、')) || T('选择分组');
  $('tagSummary').classList.toggle('dim', !names.length);
}
function closeTags() {
  tagDraft = null;
  tagSummary();
  $('pTags').setAttribute('aria-expanded', 'false');
  $('tagMenu').hidden = true;
  $('tagList').replaceChildren();
  $('tagName').value = '';
  $('tagError').textContent = '';
}
function editTag(group) {
  tagDraft.editing = group;
  const editing = group !== undefined;
  $('tagError').textContent = '';
  $('tagList').inert = editing;
  $('tagForm').hidden = !editing;
  $('tagNew').hidden = $('tagFooter').hidden = editing;
  if (!editing) return;
  $('tagFormLabel').textContent = group ? T('改名将同步到所有组员') : T('新建分组');
  $('tagName').value = group?.name || '';
  $('tagName').focus();
  $('tagName').select();
}
function countTags() {
  tagSummary();
  $('tagCount').textContent = T('已选 {n}/12 组', { n: tagDraft.selected.size });
}
function drawTags() {
  const draft = tagDraft;
  const { groups, selected } = draft;
  editTag();
  countTags();
  $('tagList').replaceChildren(...groups.map(g => {
    const box = el('input', { type: 'checkbox', checked: selected.has(g.name) });
    box.onchange = () => {
      if (box.checked && selected.size >= 12) {
        box.checked = false;
        $('tagError').textContent = T('每人最多加入 12 个分组。');
        return;
      }
      $('tagError').textContent = '';
      if (box.checked) selected.add(g.name);
      else selected.delete(g.name);
      countTags();
    };
    const rename = el('button', { type: 'button', className: 'tag-rename', textContent: T('改名'),
      ariaLabel: T('分组「{name}」改名', { name: g.name }), onclick: () => editTag(g) });
    const remove = el('button', { type: 'button', className: 'tag-delete', textContent: T('删除'),
      ariaLabel: T('删除分组「{name}」', { name: g.name }), onclick: async () => {
        const n = Object.values(draft.tags).filter(names => names.includes(g.original)).length;
        // 对话框关闭事件异步触发。等上一次确认处理完，避免连续点击误删另一组。
        if (draft.confirming) return;
        draft.confirming = true;
        remove.disabled = true;
        const yes = await confirmBox(T('删除分组「{name}」？', { name: g.name }),
          T('点「完成」后，{n} 位成员将移出该组。不会取关或删除账号。', { n }), T('删除'));
        draft.confirming = false;
        remove.disabled = false;
        if (!yes || draft !== tagDraft || !groups.includes(g)) return;
        groups.splice(groups.indexOf(g), 1);
        selected.delete(g.name);
        drawTags();
        $('tagNew').focus();
      } });
    return el('div', { className: 'tag-row' }, el('label', { className: 'check' }, box, el('span', { textContent: g.name })), rename, remove);
  }));
}
$('pTags').onclick = () => {
  if (tagDraft) return closeTags();
  if (busy || !me || !person) return;
  const groups = R.groupNames(state).sort((a, b) => a.localeCompare(b, locale())).map(name => ({ name, original: name }));
  tagDraft = { groups, selected: new Set(state.tags[person]), tags: state.tags, names: state.tagNames, viewer: me.viewerId, id: person };
  drawTags();
  $('pTags').setAttribute('aria-expanded', 'true');
  $('tagMenu').hidden = false;
  $('tagMenu').scrollIntoView({ block: 'nearest' });
};
$('tagNew').onclick = () => editTag(null);
$('tagDismiss').onclick = () => { editTag(); $('tagNew').focus(); };
$('tagForm').onsubmit = e => {
  e.preventDefault();
  if (!tagDraft || tagDraft.editing === undefined) return;
  const { groups, selected, editing } = tagDraft;
  const name = $('tagName').value.trim();
  const error = text => { $('tagError').textContent = text; $('tagName').focus(); };
  if (!name || name.length > 24) return error(T('请输入 1–24 个字的分组名称。'));
  if (groups.some(g => g !== editing && g.name === name)) return error(T('已存在同名分组。'));
  if (editing) {
    if (selected.delete(editing.name)) selected.add(name);
    editing.name = name;
  } else {
    if (selected.size >= 12) return error(T('每人最多加入 12 个分组。'));
    groups.push({ name });
    selected.add(name);
  }
  drawTags();
  $('tagList').children[editing ? groups.indexOf(editing) : groups.length - 1].querySelector('input').focus();
};
$('tagCancel').onclick = () => { closeTags(); $('pTags').focus(); };
$('tagMenu').onkeydown = e => {
  if (e.key !== 'Escape' || e.isComposing) return;
  e.preventDefault();
  if ($('tagForm').hidden) $('tagCancel').click();
  else $('tagDismiss').click();
};
$('tagDone').onclick = async () => {
  const draft = tagDraft;
  if (!draft || busy || draft.confirming || draft.editing !== undefined) return;
  const { viewer, id, groups, selected } = draft;
  const valid = () => tagDraft === draft && !busy && agreed && me?.viewerId === viewer && person === id;
  $('tagMenu').inert = true;
  try {
    await navigator.locks.request('scan_' + viewer, { ifAvailable: true }, async lock => {
      if (!valid()) return;
      if (!lock) return say(T('请先结束当前任务。'), true);
      const key = stateKey();
      const data = await store.get([key, 'consent', 'wlbViewerId']);
      if (!valid() || !data.consent || data.wlbViewerId !== viewer) return;
      const latest = data[key] || state;
      if (JSON.stringify(latest.tags || {}) !== JSON.stringify(draft.tags) ||
          JSON.stringify(latest.tagNames || []) !== JSON.stringify(draft.names || [])) {
        closeTags();
        await connect();
        return say(T('分组已在其他窗口修改，请重新选择。'), true);
      }
      const patch = R.groupChanges(latest, id, groups, selected);
      await store.set({ [key]: { ...latest, ...patch } });
      if (me?.viewerId !== viewer) return;
      Object.assign(state, patch);
      for (const filter of [$('tagFilter'), $('hTag')]) {
        const old = filter.value;
        if (!old.startsWith('#')) continue;
        const match = groups.find(g => g.original === old.slice(1));
        tagOptions(filter);
        filter.value = match ? '#' + match.name : '';
      }
      picked.clear();
      if (tagDraft === draft) { closeTags(); $('pTags').focus(); }
    });
  } catch {
    if (valid()) $('tagError').textContent = T('分组保存失败，请重试。');
  } finally { $('tagMenu').inert = false; }
};
$('pStar').onchange = () => {
  if ($('pStar').checked) state.starred[person] = Date.now();
  else delete state.starred[person];
  if (me) save();
};
$('protectTag').onclick = async () => {
  const filter = $('tagFilter').value;
  if (!me || busy || !filter) return;
  const ids = Object.keys(state.users).filter((id) => tagged(id, filter));
  for (const id of ids) state.keep[id] = true;
  picked.clear();
  await save();
  say(T('已保护组内 {n} 人', { n: ids.length }));
  render();
};
$('readTag').onclick = () => {
  tagOptions($('hTag'));
  $('hTag').value = $('tagFilter').value;
  $('hSize').value = '0';
  $('hReply').value = '';
  $('hHours').value = '168';
  $('hSort').value = 'recent';
  go('hot', true);
};
$('pNote').oninput = () => {
  const v = $('pNote').value;
  if (v.trim()) state.notes[person] = v;
  else delete state.notes[person];
  if (me) save();
};
for (const id of ['hTag', 'hSize', 'hHours', 'hSort', 'hReply']) $(id).oninput = renderHot;
$('hListGo').onclick = () => refreshList();
$('analyticsZh').onchange = (e) => store.set({ analyticsZh: e.target.checked });
$('replyCtx').onchange = (e) => store.set({ replyCtx: e.target.checked });
$('followBtn').onchange = (e) => store.set({ followBtn: e.target.checked });
$('chatRecordingGo').onclick = () => {
  go('hot');
  $('capture').focus();
};
let chatCountSeq = 0;
async function renderChatCount() {
  const elCount = $('chatCount');
  const seq = ++chatCountSeq;
  if (!$('showLastChat').checked || !me?.viewerId) {
    elCount.hidden = true;
    elCount.textContent = '';
    return;
  }
  const since = Date.now() - 30 * 864e5;
  const [rec, sent] = await Promise.all([
    db.repliesSince(me.viewerId, since).catch(() => []),
    db.sentReplies(me.viewerId).catch(() => []),
  ]);
  if (seq !== chatCountSeq || !$('showLastChat').checked || !me?.viewerId) return;
  const people = new Set();
  for (const r of rec) if (r.uid && r.uid !== me.viewerId) people.add(r.uid);
  for (const r of sent) if (r.uid && r.uid !== me.viewerId && r.at >= since) people.add(r.uid);
  elCount.textContent = people.size ? T('本机已收录 {n} 位推友的近期往来', { n: people.size }) : T('本机暂无近期往来记录');
  elCount.hidden = false;
}
function chatRecording(capture) {
  $('chatRecording').hidden = !$('showLastChat').checked || !!capture;
  renderChatCount();
}
const extraOptions = ['showDays', 'showReplies', 'showLastChat', 'showTags', 'profileBond', 'postcardBtn'];
for (const key of extraOptions) $(key).onchange = async () => {
  const input = $(key);
  if (key === 'postcardBtn' && input.checked) {
    const granted = await chrome.permissions.request({ origins: ['https://pbs.twimg.com/*'] }).catch(() => false);
    if (!granted) {
      input.checked = false;
      return say(T('需要允许访问 X 图片服务器才能制作截图和复制原图'), true);
    }
  }
  await store.set({ [key]: input.checked });
};
$('joined').onchange = () => {
  if (!me || !$('joined').validity.valid) return renderSettings();
  state.joined = $('joined').value ? Date.parse($('joined').value + 'T12:00') : null;
  save();
};
async function renderMediaDir() {
  const askEach = $('mediaSaveAs').value === '1';
  $('mediaDirRow').hidden = askEach;
  if (askEach) return;
  const dir = await db.getKV('mediaDirHandle').catch(() => null);
  if (!dir) {
    $('mediaDirText').textContent = T('当前：浏览器默认下载目录');
    $('mediaDirPick').textContent = T('选择文件夹');
    $('mediaDirAuth').hidden = true;
    $('mediaDirReset').hidden = true;
    return;
  }
  const perm = await dir.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt');
  const ok = perm === 'granted';
  $('mediaDirText').textContent = ok ? T('当前路径：{name}', { name: dir.name }) : T('当前路径：{name}（需重新授权）', { name: dir.name });
  $('mediaDirPick').textContent = T('更改文件夹');
  $('mediaDirAuth').hidden = ok;
  $('mediaDirReset').hidden = false;
}
$('mediaBtn').onchange = async (e) => {
  if (!e.target.checked) { await store.set({ mediaBtn: false }); return; }
  if (chrome.permissions?.contains && chrome.permissions?.request) {
    const has = await chrome.permissions.contains({ permissions: ['downloads'] }).catch(() => false);
    if (!has) {
      const ok = await chrome.permissions.request({ permissions: ['downloads'] }).catch(() => false);
      if (!ok) { e.target.checked = false; return say(T('需要允许「下载」权限才能保存图片和视频'), true); }
    }
  }
  say('');
  await store.set({ mediaBtn: true });
};
$('mediaSaveAs').onchange = async (e) => {
  await store.set({ mediaSaveAs: e.target.value === '1' });
  renderMediaDir();
};
$('mediaDirPick').onclick = async () => {
  if (typeof window.showDirectoryPicker !== 'function') return say(T('当前浏览器不支持选择本地文件夹'), true);
  try {
    const dir = await window.showDirectoryPicker({ id: 'wanglaibu-media', mode: 'readwrite', startIn: 'pictures' });
    await db.setKV('mediaDirHandle', dir);
    say(T('已设置默认保存路径：{name}', { name: dir.name }));
    renderMediaDir();
  } catch (err) {
    if (err?.name !== 'AbortError') say(T('没能打开文件夹选择器'), true);
  }
};
$('mediaDirAuth').onclick = async () => {
  const dir = await db.getKV('mediaDirHandle').catch(() => null);
  if (!dir?.requestPermission) return renderMediaDir();
  const perm = await dir.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
  say(perm === 'granted' ? T('已重新授权文件夹：{name}', { name: dir.name }) : T('没有拿到文件夹写入权限'), perm !== 'granted');
  renderMediaDir();
};
$('mediaDirReset').onclick = async () => {
  await db.setKV('mediaDirHandle', null);
  say(T('已恢复为浏览器默认下载目录'));
  renderMediaDir();
};
$('idleDays').onchange = (e) => store.set({ idleDays: (idleDays = +e.target.value) });
$('idleGo').onclick = startIdle;
$('idleOpen').onclick = () => go('idle', true);
$('nightMinimize').onclick = () => go('settings', true);
$('nightResume').onclick = resumeTask;
$('taskResume').onclick = resumeTask;
$('capture').onchange = (e) => store.set({ capture: e.target.checked }).then(renderHot);
$('dailyGet').onclick = updateDaily;
$('dailyCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(dailyText()); say(T('战报已复制，去 X 发帖框里粘贴')); } catch { say(T('复制失败，再点一次试试'), true); }
};
$('dailyImgCopy').onclick = () => copyImage('dailyImg');
$('dailyImgSave').onclick = async () => download(await blobOf('dailyImg'), `${T('往来簿')}-${T('战报')}-${S.report(state).day}.png`);
$('weekCopy').onclick = () => copyImage('week');
$('weekSave').onclick = async () => download(await blobOf('week'), `${T('往来簿')}-${R.dayOf(Date.now())}.png`);
$('monthMask').onchange = () => renderMonth();
$('monthCopy').onclick = () => copyImage('month');
$('monthSave').onclick = async () => download(await blobOf('month'), `${T('往来簿')}-${T('月账')}-${R.dayOf(Date.now()).slice(0, 7)}.png`);
for (const id of ['shDaily', 'shHeat', 'shWeek', 'shMonth', 'shMaskMe', 'shMaskOther', 'shMaskFans']) $(id).onchange = () => renderShare();
$('shareCopy').onclick = () => copyImage('shareImg');
$('shareSave').onclick = async () => download(await blobOf('shareImg'), `${T('往来簿')}-${T('分享图')}-${R.dayOf(Date.now())}.png`);
$('cardCopy').onclick = () => copyImage('cardImg');
$('cardSave').onclick = async () => download(await blobOf('cardImg'), `${T('往来簿')}-${T('纪念卡')}-${cardTarget || R.dayOf(Date.now())}.png`);
let wide = innerWidth;
addEventListener('resize', () => { if (view === 'stats' && innerWidth !== wide) renderCurve(); wide = innerWidth; });
async function hasPendingWork(keys) {
  if (!keys) keys = (await store.getKeys?.() ?? Object.keys(await store.get())).filter(k => /^(?:scan|task)Job_\d+$/.test(k));
  return Object.entries(await store.get(keys)).some(([key, job]) => key.startsWith('taskJob_') ? taskActive(job) : scanActive(job));
}
$('backup').onclick = async () => {
  if (busy || await hasPendingWork()) return say(T('请先结束当前任务。'), true);
  const data = B.make(await store.get(), await db.allPosts(), await db.allReplies(), Date.now(), await db.allSent(), $('backupReading').checked);
  if (!B.accountIds(data).length) return say(T('还没有数据可以备份，先扫描一次'), true);
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${T('往来簿')}-${T('备份')}-${R.dayOf(Date.now())}.json`);
  say(T('备份已下载'));
};
$('restore').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (!f || busy) return;
  say('');
  const d = B.read(await f.text());
  if (!d) return say(T('这不是往来簿的备份文件，或者文件坏了'), true);
  const who = B.accountIds(d).length;
  if (!(await confirmBox(T('从备份恢复？'), T('备份时间 {t}，有 {n} 个账号的记录。备份中包含的名单、来往记录、备注、足迹、阅读设置、灵感夹和清爽时间线设置会替换本机对应数据，刷到的帖子会合并。', { t: when(d.at), n: who }), T('恢复'))) || busy) return;
  const jobs = Object.keys(d.accounts).flatMap(id => ['scanJob_' + id, 'taskJob_' + id]);
  if (await hasPendingWork(jobs)) return say(T('请先结束当前任务。'), true);
  const readings = Object.fromEntries(Object.entries(d.readings).map(([id, data]) => ['reading_' + id, data]));
  resetReading();
  const trails = Object.fromEntries(Object.entries(d.trails).map(([id, data]) => ['wlbTrail:' + id, data]));
  const cleans = {};
  for (const [id, c] of Object.entries(d.cleans)) {
    cleans['wlbClean:' + id] = c.mode;
    cleans['wlbCleanAllow:' + id] = c.allow;
    if (c.rules) cleans['wlbCleanRules:' + id] = c.rules;
  }
  await store.set({ ...readings, ...trails, ...cleans, ...d.settings, ...Object.fromEntries(Object.entries(d.accounts).map(([id, s]) => ['state_' + id, s])) });
  await db.restore(d.posts, d.replies, d.sent);
  for (const id of Object.keys(d.accounts)) await clearCheckpoint(id);
  await store.remove(jobs);
  if (d.settings.caps) caps = d.settings.caps;
  chosen = null;
  picked.clear();
  await connect();
  if (me) state = R.withGap({ ...R.emptyState(), ...(await store.get(stateKey()))[stateKey()] });
  render();
  say(T('恢复好了'));
};
$('wipe').onclick = async () => {
  if (busy || !(await confirmBox(T('清空本机数据？'), T('名单、来往记录、备注、设置、刷到的帖子、灵感夹和模型文件都会删除，不能恢复。'), T('清空')))) return;
  if (busy || await hasPendingWork()) return say(T('请先结束当前任务。'), true);
  await store.clear();
  await db.clear();
  try { await searchTools.clear(); }
  catch { say(T('模型文件未能清除，请重试。'), true); return; }
  picked.clear();
  caps = { follow: R.CAP_DEFAULT, unfollow: R.CAP_DEFAULT };
  cool = R.COOL_DEFAULT;
  coolUntil = 0;
  scanCool = R.SCAN_COOL_DEFAULT;
  checkpoint = null;
  lastScan = null;
  chosen = null;
  $('blue').value = $('kind').value = '';
  heatPicked = null;
  clearExchanges();
  me = null;
  state = R.emptyState();
  say(T('已清空'));
};

// 冷却倒计时；别的窗口做了一批，这里也跟着冷却
setInterval(() => { if (view === 'roster' && coolUntil) { if (coolUntil <= Date.now()) coolUntil = 0; renderBatch(); } }, 1000);
let waiting = false;
setInterval(() => {
  if (taskActive(task)) renderTask();
  else if (tracking && background?.phase === 'waiting') syncJob(background);
  if (view !== 'today' || busy || !me) return;
  const was = waiting;
  waiting = R.scanWait(lastScan, scanCool, true, Date.now()) > 0;
  if (waiting || checkpoint) renderScan(); else if (was) render(); // 到点了，提醒里的按钮也要恢复
}, 1000);
store.onChanged.addListener((c) => {
  if (c.wlbTaskNotifications || c.wlbReplyNotifications) refreshScanNotify();
  if (me && !c.consent && (c[jobKey()] || c[taskKey()] || (tracking && c[stateKey()]))) {
    ++jobRevision; // 在途的连接快照可能早于这条任务通知
    const next = c[jobKey()] ? c[jobKey()].newValue : background;
    const currentTask = c[taskKey()] ? c[taskKey()].newValue : task;
    if (c[stateKey()]?.newValue) state = R.withGap({ ...R.emptyState(), ...c[stateKey()].newValue });
    if (currentTask?.kind === 'batch' && currentTask.taskId !== task?.taskId) picked.clear();
    if (c[jobKey()] && (next?.phase === 'complete' || !next)) checkpoint = null;
    syncJob(next, currentTask || null);
    if (tracking && c[stateKey()]) render();
    if (!tracking && agreed) connect();
  }
  if (c.lang) { useLang(c.lang.newValue); say(''); if (tracking) syncJob(background); connect(); render(); }
  if (c.consent) { // 点了同意，或者清空了数据；别的窗口也跟着变
    agreed = !!c.consent.newValue;
    if (!agreed) { diagnostics.reset(); clearExchanges(); $('diagMessage').hidden = true; }
    if (agreed) searchTools.start();
    else { searchTools.stop(); syncJob(null, null); checkpoint = null; stopWork?.(); resetReading(); $('backupReading').checked = false; me = null; state = R.emptyState(); }
    go('today', true);
    connect();
  }
  if (c.analyticsZh) $('analyticsZh').checked = !!c.analyticsZh.newValue;
  if (c.replyCtx) $('replyCtx').checked = !!c.replyCtx.newValue;
  if (c.followBtn) $('followBtn').checked = !!c.followBtn.newValue;
  for (const key of extraOptions) if (c[key]) $(key).checked = !!c[key].newValue;
  if (c.capture) $('capture').checked = !!c.capture.newValue;
  if (c.capture || c.showLastChat) chatRecording($('capture').checked);
  if (c.mediaBtn) $('mediaBtn').checked = !!c.mediaBtn.newValue;
  if (c.mediaSaveAs) { $('mediaSaveAs').value = c.mediaSaveAs.newValue ? '1' : '0'; renderMediaDir(); }
  if (c.idleDays) $('idleDays').value = idleDays = c.idleDays.newValue ?? 7;
  if (c.cool) cool = c.cool.newValue ?? R.COOL_DEFAULT;
  if (c.scanCool) scanCool = c.scanCool.newValue ?? R.SCAN_COOL_DEFAULT;
  if (me && c[scanKey()]) lastScan = c[scanKey()].newValue || null;
  if (view === 'today' && (c.scanCool || (me && c[scanKey()]))) render();
  if (!tracking && me && (c[outsideKey()]?.newValue?.length || c[noteEditKey()]?.newValue?.length)) absorb().then(render);
  if (me && c[coolKey()]) { coolUntil = c[coolKey()].newValue || 0; if (view === 'roster') renderBatch(); }
});

// 一页可能重复包含同一条回复。合并后台的更新信号，回查当前账号的索引。
let replyTimer;
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'replyActivity' && sender.id === chrome.runtime.id && !sender.tab &&
      agreed && me?.viewerId === msg.viewer) {
    clearTimeout(replyTimer);
    replyTimer = setTimeout(async () => {
      if (!agreed || me?.viewerId !== msg.viewer) return;
      await refreshActive();
      if (view === 'today' && agreed && me?.viewerId === msg.viewer) renderToday();
    }, 250);
    return;
  }
  // X 站内切换个人主页时不会重新加载标签页。
  // 资料晚于页面加载完成时主动重连，仍从当前 X 页面重新核验，不信任通知中的身份信息。
  if (msg?.type === 'identityReady' && sender.origin === 'https://x.com' && agreed && !busy && !me?.handle) {
    connect();
    return;
  }
  if (busy || sender.origin !== 'https://x.com' || msg?.type !== 'registration' || !agreed || !me || me.viewerId !== msg.id || state.joined) return;
  if (!Number.isSafeInteger(msg.createdAt) || msg.createdAt < Date.UTC(2006, 0) || msg.createdAt > Date.now()) return;
  state.joined = msg.createdAt;
  save();
  if (view === 'today' || view === 'settings') render();
});

chrome.tabs.onActivated.addListener(connect);
chrome.tabs.onUpdated.addListener((_, c, t) => c.status === 'complete' && t.url?.startsWith('https://x.com/') && connect());
chrome.tabs.onRemoved.addListener(connect);
db.prune().catch(console.error);
const saved = await store.get([...extraOptions, 'capture', 'caps', 'cool', 'scanCool', 'consent', 'lang', 'analyticsZh', 'replyCtx', 'idleDays', 'followBtn', 'mediaBtn', 'mediaSaveAs']);
for (const key of extraOptions) $(key).checked = !!saved[key];
$('capture').checked = !!saved.capture;
chatRecording(saved.capture);
agreed = !!saved.consent;
searchTools.start();
useLang(saved.lang);
document.body.hidden = false;
caps = { ...caps, ...saved.caps };
cool = saved.cool ?? R.COOL_DEFAULT;
scanCool = saved.scanCool ?? R.SCAN_COOL_DEFAULT;
store.remove('blue'); // 旧版会记住蓝 V 筛选
$('analyticsZh').checked = !!saved.analyticsZh;
$('replyCtx').checked = !!saved.replyCtx;
$('followBtn').checked = !!saved.followBtn;
$('mediaBtn').checked = !!saved.mediaBtn;
$('mediaSaveAs').value = saved.mediaSaveAs ? '1' : '0';
renderMediaDir();
$('idleDays').value = idleDays = saved.idleDays ?? 7;
go('today');
connect();
