import * as R from './lib/relations.js';
import { hotPosts } from './lib/heat.js';
import * as S from './lib/stats.js';
import * as B from './lib/backup.js';
import * as db from './lib/db.js';
import { t as T, setLang, pickLang, locale } from './lib/i18n.js';

const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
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
const stateKey = () => 'state_' + me.viewerId;
const coolKey = () => 'cool_' + me.viewerId;
const scanKey = () => 'scan_' + me.viewerId;
const save = () => store.set({ [stateKey()]: state });

function say(text, bad = false) {
  $('message').textContent = text;
  $('message').classList.toggle('bad', bad);
}

// ---------- 连接 X 标签页 ----------
async function findTab() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.url?.startsWith('https://x.com/')) return active;
  const tabs = await chrome.tabs.query({ url: 'https://x.com/*' });
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}

function call(tabId, msg, { onProgress, timeout } = {}) {
  let port;
  const done = new Promise((resolve) => {
    const end = (r) => { clearTimeout(timer); resolve(r); port.disconnect(); };
    const timer = timeout && setTimeout(() => end({ ok: false, lost: true, error: 'X 页面没有响应' }), timeout);
    port = chrome.tabs.connect(tabId, { name: 'panel', frameId: 0 });
    port.onMessage.addListener((m) => (m.type === 'done' ? end(m.result) : m.type === 'progress' && onProgress?.(m)));
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      clearTimeout(timer);
      resolve({ ok: false, lost: true, error: 'X 页面刷新或关闭了' });
    });
    port.postMessage(msg);
  });
  return { done, stop: () => { try { port.postMessage({ type: 'stop' }); } catch { /* 已断开 */ } } };
}
const ask = (tabId, msg, timeout = 3000) => call(tabId, msg, { timeout }).done;

let connectSeq = 0;
async function connect() {
  if (busy || !agreed) return;
  const seq = ++connectSeq;
  const t = await findTab();
  const hi = t && (await ask(t.id, { type: 'hello' }));
  if (busy || !agreed || seq !== connectSeq) return;
  // 页面还在打开，或者只是暂时连不上：留在原来的页面，等它加载完再连。只有真的退出登录才清空
  if (me && !hi?.ok && t && (await chrome.tabs.get(t.id).catch(() => null))?.status === 'loading') return;
  $('scan').disabled = false;
  if (!hi?.ok || !hi.viewerId) {
    if (hi?.ok) { me = null; coolUntil = 0; lastScan = null; state = R.emptyState(); picked.clear(); }
    $('account').textContent = T(!t ? '还没打开 X' : hi?.ok ? 'X 还没登录' : 'X 页面需要刷新一次');
    $('scan').textContent = T(!t ? '打开 X' : hi?.ok ? '去登录' : '刷新 X 页面');
    $('scan').dataset.go = !t ? 'open' : hi?.ok ? 'login' : 'reload';
    if (!me && view === 'person') return go('today');
    return render();
  }
  delete $('scan').dataset.go;
  const switched = me?.viewerId !== hi.viewerId;
  if (switched) { picked.clear(); chosen = null; }
  me = hi;
  state = R.withGap({ ...R.emptyState(), ...(await store.get(stateKey()))[stateKey()] });
  coolUntil = (await store.get(coolKey()))[coolKey()] || 0;
  lastScan = (await store.get(scanKey()))[scanKey()] || null;
  await absorb();
  if (switched && view === 'person') return go('today');
  render();
}

// 时间线上点的关注：按钮脚本记在 outside_ 里，这里收进名册
const outsideKey = () => 'outside_' + me.viewerId;
async function absorb() {
  if (!me) return;
  const key = outsideKey();
  const list = (await store.get(key))[key];
  if (!list?.length) return;
  await store.remove(key);
  state = R.absorb(state, list, Date.now());
  await save();
}

// ---------- 扫描 ----------
function setBusy(on) {
  busy = on;
  $('progress').hidden = !on;
  if (!on) { stopWork = null; $('hold').hidden = true; $('progressText').className = ''; }
  render();
}
function showProgress(label, got, total, extra = '') {
  if (total) { $('bar').max = total; $('bar').value = Math.min(got, total); } else $('bar').removeAttribute('value');
  $('progressText').textContent = `${T(label)} ${got}${total ? ` / ${total}` : ''}${extra}`;
}
const waitText = (ms) => (ms > 9e4 ? T('{n} 分钟', { n: Math.ceil(ms / 6e4) }) : T('{n} 秒', { n: Math.max(1, Math.ceil(ms / 1e3)) }));
const progressOf = (label) => (m) => {
  $('progressText').classList.toggle('bad', !!m.hidden);
  showProgress(label, m.got, m.total, m.waitUntil > Date.now() ? T('，X 限流，约 {t}后继续', { t: waitText(m.waitUntil - Date.now()) }) : m.hidden ? T('，已暂停，切回 X 页面就继续') : '');
};

const openList = (tabId, path) => openPage(tabId, `${me.handle}/${path}`);
async function openPage(tabId, path) {
  await chrome.tabs.update(tabId, { url: `https://x.com/${path}`, active: true });
  await sleep(800);
  for (let i = 0; i < 20; i++) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return false;
    if (t.status === 'complete' && (await ask(tabId, { type: 'hello' }, 1500)).viewerId === me.viewerId) return true;
    await sleep(700);
  }
  return false;
}

// quick：粉丝只翻到碰见老粉丝为止。返回 'ok' 扫完、'stopped' 中途停了、'fail' 没扫成
async function scan(quick = false) {
  if (busy || !me) return 'fail';
  if (!me.handle) {
    await connect(); // 连接时 X 可能还没画出导航栏
    if (busy || !me) return 'fail';
    if (!me.handle) { say(T('没读到你的用户名，等 X 页面加载完再试'), true); return 'fail'; }
  }
  let stopped = false;
  const first = !state.based;
  quick &&= R.canQuick(state);
  lastScan = (await store.get(scanKey()))[scanKey()] || null; // 别的窗口可能刚扫过
  if (busy || !me) return 'fail';
  const wait = R.scanWait(lastScan, scanCool, quick, Date.now(), state.unseen);
  if (wait) { render(); say(T('还在冷却，{t} 后才能扫描', { t: R.clock(wait) }), true); return 'fail'; }
  // 开始读粉丝就算一次，中途停止或关掉侧边栏也算；读失败不算
  const noteScan = (on) => { lastScan = on ? { at: Date.now(), quick } : null; return on ? store.set({ [scanKey()]: lastScan }) : store.remove(scanKey()); };
  if (!state.history.length && state.counts) state.history = S.noteTotal([], state.followersAt, state.counts.followers);
  setBusy(true);
  $('hold').hidden = false;
  say('');
  const t = await findTab();
  if (!t) { setBusy(false); await connect(); return 'fail'; }
  let result = 'fail';
  const run = async (msg, label) => {
    const c = call(t.id, msg, { onProgress: progressOf(label) });
    stopWork = () => { stopped = true; c.stop(); };
    if (stopped) c.stop();
    return c.done;
  };
  stopWork = () => (stopped = true);
  const notes = [];
  try {
    showProgress('扫描正在关注', 0);
    let r = await run({ type: 'following' }, '扫描正在关注');
    if (!r.ok && !stopped && (await openList(t.id, 'following'))) r = await run({ type: 'scroll', op: 'Following' }, '扫描正在关注');
    if (!r.ok) throw new Error(T('读取「正在关注」失败：{e}', { e: reason(r.error) }));
    const fullFollowing = !!r.end;
    state = R.applyFollowing(state, r.users, { complete: fullFollowing, now: Date.now() });
    await save();
    render();
    if (!fullFollowing) notes.push(T('「正在关注」没扫全'));

    let counts = r.counts;
    if (!stopped) {
      showProgress(quick ? '扫描新粉丝' : '扫描粉丝', 0);
      if (!(await openList(t.id, 'followers'))) throw new Error(T('打不开粉丝页，「正在关注」的结果已保存'));
      const known = quick ? Object.keys(state.known) : undefined;
      await noteScan(true);
      r = await run({ type: 'scroll', op: 'Followers', known }, quick ? '扫描新粉丝' : '扫描粉丝');
      await noteScan(r.ok);
      if (!r.ok) throw new Error(T('读取粉丝失败：{e}', { e: reason(r.error) }));
      counts = r.counts || counts;
      const full = R.isComplete(r.end, r.users.length, counts?.followers);
      const fast = quick && !full;
      state = R.applyFollowers(state, r.users, { complete: full, now: Date.now() });
      state = R.reconcile(state, counts?.followers, full);
      if (fast && !r.caught && !stopped) notes.push(T('粉丝列表没翻够，新粉丝可能漏了'));
      if (!full && !fast) notes.push(counts?.followers == null && r.end ? T('没读到粉丝总数，没法核对扫没扫全，这次只更新能确定的') : T('粉丝没扫全（{n}），这次只更新能确定的', { n: r.users.length + (counts?.followers ? ' / ' + counts.followers : '') }));
    }
    if (counts) { state.counts = counts; state.history = S.noteTotal(state.history, Date.now(), counts.followers); }
    await save();
    say(T(stopped ? '已停止。' : quick ? '快速扫描完成。' : '扫描完成。') + (first && state.based ? T('现状已记下，下次扫描起能看到谁来了、谁走了。') : '') + notes.join(T('；')));
    result = stopped ? 'stopped' : 'ok';
  } catch (e) {
    say(e.message, true);
    if (stopped) result = 'stopped';
  } finally {
    setBusy(false);
  }
  return result;
}

// ---------- 翻列表 ----------
const listId = (v) => String(v || '').match(/(?:^|lists\/)(\d{4,25})(?:\D|$)/)?.[1] || null;
async function refreshList() {
  if (busy) return;
  if (!me || $('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const id = listId($('hListUrl').value.trim());
  if (!id) return say(T('贴一个 X 列表的链接，像 x.com/i/lists/123456'), true);
  await store.set({ hotListId: id });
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
function renderDaily() {
  const rows = S.dailyRows(state);
  $('dailyGet').disabled = busy;
  $('dailyBox').hidden = !rows.length;
  drawDaily();
  if (!rows.length) return $('daily').replaceChildren(el('p', { className: 'empty', textContent: T('今天发了多少、回了多少、转化率多少，更新一次就知道。') }));
  const d = rows[0];
  const item = (name, value, key) => el('div', { className: key ? 'key' : '' }, el('dt', { textContent: T(name) }), el('dd', { textContent: value }));
  const about = (v) => (v === '—' ? v : T('约 {n}', { n: v }));
  const line = (tag, cells) => el('tr', {}, ...cells.map((c) => el(tag, { textContent: c })));
  $('daily').replaceChildren(
    el('p', { className: 'read' }, el('strong', { textContent: dayName(d.day, true) }), ' ', el('span', { className: 'dim', textContent: T('{t} 更新', { t: when(state.dailyAt) }) }), d.gain && el('span', { className: 'dim since', textContent: T('有效曝光从 {t} 算起', { t: when(d.gain.since) }) })),
    el('dl', { className: 'six' }, item('发帖', fmt(d.posts)), item('回复', fmt(d.replies)), item('涨粉', plus(d.in - d.out)), item('曝光', fmt(d.views)), item('有效曝光', d.gain ? about(fmt(d.gain.n)) : '—', true), item('转化率', about(pct(d.gain?.rate)), true)),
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
    d.earned != null && T('90 天有效曝光 {n}，50 万完成 {p}', { n: n(d.earned), p: pct(Math.min(1, d.earned / S.EARN_GOAL)) }),
  ].filter((x) => x != null && x !== false).join('\n');
}

// ---------- 图片 ----------
// 战报和周小结共用：固定白底 1200×675，直接能发
const [INK, DIM, BLUE, RED, RULE] = ['#15171A', '#646A73', '#1B55C4', '#C0281B', '#E2E4E8'];
const icon = new Image();
icon.src = '../icons/128.png';
const iconReady = icon.decode().catch(() => {});
function paper(id, title, side) {
  const c = $(id).getContext('2d');
  const box = (color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  const text = (s, x, y, size, color, { bold = false, align = 'left', max = 520 } = {}) => {
    c.font = `${bold ? 700 : 400} ${size}px "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(s, x, y, max);
  };
  box('#FFFFFF', 0, 0, 1200, 675);
  box(INK, 0, 0, 1200, 120);
  text(title, 60, 78, 48, '#FFFFFF', { bold: true, max: 640 });
  text(side, 1140, 76, 32, '#C9CDD3', { align: 'right', max: 420 });
  text(T('往来簿 for X'), 1140, 626, 30, DIM, { align: 'right', max: 320 });
  if (icon.naturalWidth) c.drawImage(icon, 1084, 530, 56, 56);
  return { box, text };
}
const blobOf = (id) => new Promise((r) => $(id).toBlob(r, 'image/png'));
async function copyImage(id) {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobOf(id) })]); say(T('图片已复制，去 X 发帖框里粘贴')); } catch { say(T('复制失败，用「下载图片」吧'), true); }
}

async function drawDaily() {
  await iconReady;
  const d = S.report(state);
  if (!d) return;
  const { box, text } = paper('dailyImg', T('{d} X 战报', { d: dayName(d.day, true) }), me?.handle ? '@' + me.handle : '');
  const n = (v) => v.toLocaleString(locale());
  // 左边当天曝光，右边 7 天走势
  box(RED, 594, 120, 4, 280); box(RED, 602, 120, 4, 280);
  text(T('曝光'), 60, 190, 36, INK, { bold: true });
  text(n(d.views), 56, 318, 120, BLUE, { bold: true, max: 500 });
  if (d.days.length > 1) {
    text(T('近 {d} 天共 {n}', { d: d.days.length, n: n(d.week.views) }), 60, 372, 28, DIM, { max: 500 });
    const top = Math.max(1, ...d.days.map((r) => r.views));
    const step = 500 / d.days.length;
    d.days.forEach((r, i) => {
      const [x, h, last] = [640 + step * (i + 0.5), Math.max(2, (r.views / top) * 160), r.day === d.day];
      box(last ? BLUE : '#C9CDD3', x - 22, 350 - h, 44, h);
      text(fmt(r.views), x, 338 - h, 22, last ? BLUE : DIM, { bold: last, align: 'center', max: step - 6 });
      text(dayName(r.day), x, 382, 22, last ? INK : DIM, { bold: last, align: 'center', max: step - 6 });
    });
  }
  box(RULE, 0, 400, 1200, 2);
  const cells = [['发帖', n(d.posts)], ['回复', n(d.replies)], ['涨粉', plus(d.net)], d.gain && ['有效曝光', T('约 {n}', { n: fmt(d.gain.n) })], d.gain?.rate != null && ['转化率', T('约 {n}', { n: pct(d.gain.rate) })]].filter(Boolean);
  const wide = 1080 / cells.length;
  cells.forEach(([name, value], i) => {
    text(T(name), 60 + wide * i, 444, 26, DIM, { max: wide - 20 });
    text(value, 60 + wide * i, 492, 42, INK, { bold: true, max: wide - 20 });
  });
  box(RULE, 0, 516, 1200, 2);
  if (d.earned != null) {
    const done = Math.min(1, d.earned / S.EARN_GOAL);
    text(T('90 天有效曝光 {n}，50 万完成 {p}', { n: n(d.earned), p: pct(done) }), 60, 570, 30, INK, { max: 900 });
    box(RULE, 60, 590, 700, 8); box(BLUE, 60, 590, Math.max(4, 700 * done), 8);
  }
  if (d.fans != null) text(T('现在 {n} 粉丝', { n: n(d.fans) }), 60, d.earned == null ? 590 : 640, 28, DIM, { max: 700 });
  $('dailyImg').ariaLabel = dailyText();
}

// ---------- 关注 / 取关 ----------
// 返回 { ok 成功几个, failed 失败的编号, halted 遇到错误停下或没能开始, stopped 手动停了 }
// cap：这次最多几个；chained：挂机同一轮里接着上一批做，不查冷却；onDone：每成功一个回调一次
async function act(ids, action, batch, { cap = caps[action], chained = false, onDone } = {}) {
  const out = { ok: 0, failed: [], halted: true, stopped: false };
  if (!me || busy) return out;
  if ($('scan').dataset.go) { say(T('连不上 X 页面，先打开或刷新一下 X'), true); return out; }
  const verb = VERB[action];
  const viewerId = me.viewerId;
  const logKey = 'actions_' + viewerId;
  ids = ids.slice(0, cap);
  let stopped = false;
  let ok = 0;
  const failed = [];
  let end = '';
  let sent = false;
  // 每发一次就把冷却往后推，中途关掉侧边栏也算数
  const startCool = async () => { if (batch && cool) await store.set({ [coolKey()]: (coolUntil = Date.now() + cool * 6e4) }); };
  setBusy(true);
  say('');
  stopWork = () => (stopped = true);
  try {
    if (batch && !chained) {
      coolUntil = (await store.get(coolKey()))[coolKey()] || 0; // 别的窗口可能刚做过一批
      if (coolUntil > Date.now()) { say(T('还在冷却，{t} 后才能批量操作', { t: R.clock(coolUntil - Date.now()) }), true); return out; }
    }
    const t = await findTab();
    if (!t) { say(T('先打开 X'), true); return out; }
    out.halted = false;
    for (const [i, id] of ids.entries()) {
      let q;
      while (!stopped && !(q = R.quota((await store.get(logKey))[logKey] || [], Date.now())).left) {
        showProgress(verb, i, ids.length, T('，15 分钟内满 {n} 次了，约 {t}后继续', { n: R.WINDOW_LIMIT, t: waitText(q.resetAt - Date.now()) }));
        await sleep(1000);
      }
      if (stopped) { end = T('已停止。'); out.stopped = true; break; }
      showProgress(verb, i, ids.length);
      await store.set({ [logKey]: [...q.recent, Date.now()] }); // 先记账再动手，失败也算一次
      sent = true;
      await startCool();
      const r = await ask(t.id, { type: 'relation', action, id, viewerId }, 20000);
      picked.delete(id);
      if (r.ok) {
        ok++;
        onDone?.(id);
        state = R.afterAction(state, id, action, Date.now());
        await save();
        render();
      } else {
        failed.push(T('{who}：{e}', { who: '@' + (state.users[id]?.handle || id), e: reason(r.error) }));
        out.failed.push(id);
        if (r.halt || r.lost) { end = T('遇到错误，已停下。'); out.halted = true; break; }
      }
      if (i < ids.length - 1) for (let left = 5000 + Math.random() * 3000; left > 0 && !stopped; left -= 200) await sleep(200);
    }
    say(end + T('{verb}成功 {n} 个', { verb: T(verb), action, n: ok }) + (failed.length ? T('，失败 {n} 个（{list}）', { n: failed.length, list: failed.join(T('；')) }) : ''), !!failed.length);
  } finally {
    if (sent) await startCool();
    setBusy(false);
  }
  out.ok = ok;
  out.stopped ||= stopped;
  return out;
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

async function askAct(ids, action, batch = false) {
  const key = 'actions_' + me.viewerId;
  const { left } = R.quota((await store.get(key))[key] || [], Date.now());
  const names = ids.slice(0, 3).map((id) => '@' + state.users[id].handle).join(T('、')) + (ids.length > 3 ? T(' 等') : '');
  const more = batch ? `\n${T('大约要 {n} 分钟，期间别关侧边栏和 X 页面，中途可以停。', { n: R.estimate(ids.length, left) })}${cool ? T('做完冷却 {n} 分钟。', { n: cool }) : ''}\n${T('X 不允许批量操作，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。')}` : '';
  if (await confirmBox(T('{verb} {n} 个账号？', { verb: T(VERB[action]), n: ids.length }), names + more, T(VERB[action]))) await act(ids, action, batch);
}

// ---------- 睡眠挂机 ----------
// 每轮随机隔 30 到 60 分钟：先扫描，再回关蓝 V，回关完了取关没回关的。侧边栏开着才跑
const IDLE_FULL = 4 * 36e5; // 距上次完整扫描超过这么久，这一轮做完整扫描
let idle = null; // { next, running, fails, skip, last, sum }
let idleDays = 7; // 取关门槛：关注满几天还没回关；0 是不限
const fullKey = () => 'full_' + me.viewerId;

async function startIdle() {
  if (idle || busy) return;
  if (!me || $('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const text = [
    T('开始后每隔 30 到 60 分钟自动扫描一次，先回关没回关的蓝 V，回关完再取关没回关你的人（{d}），每轮最多 {n} 个。', { d: idleDays ? T('关注满 {n} 天的', { n: idleDays }) : T('不限关注时长'), n: R.WINDOW_LIMIT }),
    T('挂机期间：电脑保持唤醒，别合盖、别休眠；浏览器别关；X 页面别动，别切标签页、别最小化窗口，侧边栏也别关。'),
    T('X 不允许自动关注、取关，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。'),
  ].join('\n\n');
  if (!(await confirmBox(T('开始睡眠挂机？'), text, T('开始挂机')))) return;
  // sum：这次挂机的账，每轮存一份；侧边栏关掉时来不及弹总结，下次打开再弹
  const sum = { handle: me.handle, at: Date.now(), rounds: 0, quick: 0, full: 0, follow: [], unfollow: [], failed: 0, fans0: state.counts?.followers ?? null, fans1: null };
  idle = { next: Date.now(), running: false, fails: 0, skip: new Set(), last: '', sum };
  await store.set({ idleSum: { ...sum, end: sum.at } });
  chrome.power?.requestKeepAwake('display');
  say(T('睡眠挂机已开始。'));
  renderIdle();
}
async function stopIdle(text, bad = false) {
  if (!idle) return;
  const { sum } = idle;
  idle = null;
  chrome.power?.releaseKeepAwake();
  if (text) say(text, bad);
  renderIdle();
  for (let i = 0; busy && i < 125; i++) await sleep(200); // 手上那一个做完再结账
  sum.end = Date.now();
  sum.fans1 = me?.handle === sum.handle ? state.counts?.followers ?? null : null;
  await store.remove('idleSum');
  showSummary(sum, text || T('挂机已停止。'), bad);
}

const handleOf = (id) => '@' + (state.users[id]?.handle || id);
const span = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? T('{n} 分钟', { n: m }) : T('{h} 小时 {m} 分钟', { h: Math.floor(m / 60), m: m % 60 }); };
function showSummary(sum, why, bad = false) {
  const d = $('idleSum');
  $('idleSumWhy').textContent = why;
  $('idleSumWhy').classList.toggle('bad', bad);
  const diff = sum.fans0 != null && sum.fans1 != null ? sum.fans1 - sum.fans0 : null;
  const line = (ico, text) => el('li', {}, el('span', { className: 'ico', ariaHidden: 'true', textContent: ico }), el('span', { textContent: text }));
  $('idleSumList').replaceChildren(
    line('⏱️', T('挂了 {t}，跑了 {n} 轮', { t: span((sum.end || Date.now()) - sum.at), n: sum.rounds })),
    line('🔍', T('扫描 {n} 次：快速 {q} 次，完整 {f} 次', { n: sum.quick + sum.full, q: sum.quick, f: sum.full })),
    line('✅', T('回关 {n} 个', { n: sum.follow.length })),
    line('➖', T('取关 {n} 个', { n: sum.unfollow.length })),
    ...(sum.failed ? [line('❌', T('失败 {n} 个', { n: sum.failed }))] : []),
    ...(diff != null ? [line('👥', T('粉丝 {a} → {b}（{d}）', { a: fmt(sum.fans0), b: fmt(sum.fans1), d: (diff > 0 ? '+' : '') + diff }))] : []),
  );
  const who = (label, list) => (list.length ? el('details', {}, el('summary', { textContent: T(label, { n: list.length }) }), el('p', { textContent: list.join(T('、')) })) : null);
  $('idleSumWho').replaceChildren(...[who('回关的 {n} 个人', sum.follow), who('取关的 {n} 个人', sum.unfollow)].filter(Boolean));
  if (!d.open) d.showModal();
}

async function idleRound() {
  const my = idle;
  my.running = true;
  my.sum.rounds++;
  renderIdle();
  const viewer = me?.viewerId;
  const live = () => idle === my && me?.viewerId === viewer;
  try {
    if (!viewer || $('scan').dataset.go) { if (++my.fails >= 2) stopIdle(T('连续两轮连不上 X 页面，挂机已停止。'), true); return; }
    let full = !R.canQuick(state) || Date.now() - ((await store.get(fullKey()))[fullKey()] || 0) > IDLE_FULL;
    let r = await scan(!full);
    if (r === 'ok') my.sum[full ? 'full' : 'quick']++;
    if (r === 'ok' && !full && state.unseen && live()) { full = true; r = await scan(false); if (r === 'ok') my.sum.full++; } // 人数对不上，补一次完整扫描
    if (!live()) return stopIdle(T('X 账号换了，挂机已停止。'), true);
    if (r === 'stopped') return stopIdle(T('已停止，挂机也停了。'));
    if (r !== 'ok') { if (++my.fails >= 2) stopIdle(T('连续两轮扫描失败，挂机已停止。'), true); return; }
    my.fails = 0;
    if (full) await store.set({ [fullKey()]: Date.now() });
    coolUntil = (await store.get(coolKey()))[coolKey()] || 0;
    const plan = (cap) => S.idlePlan(state, { days: idleDays, cap, now: Date.now(), skip: my.skip });
    const first = plan(R.WINDOW_LIMIT);
    if (!first.follow.length && !first.unfollow.length) { my.last = T('这一轮没有要回关或取关的人'); return; }
    if (coolUntil > Date.now()) { my.last = T('批量冷却还没结束，下一轮再做'); return; }
    // 一轮共 15 个名额，不受名册里的单次上限影响：先回关蓝 V，剩下的名额接着取关
    let used = 0;
    const done = { follow: 0, unfollow: 0 };
    for (const action of ['follow', 'unfollow']) {
      const ids = plan(R.WINDOW_LIMIT - used)[action];
      if (!ids.length) continue;
      if (used) for (let w = 5000 + Math.random() * 3000; w > 0 && live(); w -= 200) await sleep(200);
      if (!live()) return;
      const a = await act(ids, action, true, { cap: ids.length, chained: used > 0, onDone: (id) => my.sum[action].push(handleOf(id)) });
      my.sum.failed += a.failed.length;
      if (!live()) return;
      for (const id of a.failed) my.skip.add(id);
      used += a.ok + a.failed.length;
      done[action] = a.ok;
      if (a.stopped) return stopIdle(T('已停止，挂机也停了。'));
      if (a.halted) return stopIdle(T('X 报错，挂机已停止：') + $('message').textContent, true);
    }
    const left = plan(0);
    my.last = T('上一轮回关 {a} 个、取关 {b} 个；没回关的蓝 V 还剩 {c} 个，待取关还剩 {d} 个', { a: done.follow, b: done.unfollow, c: left.blueLeft, d: left.outLeft });
  } catch (e) {
    console.error(e);
    if (idle === my && ++my.fails >= 2) stopIdle(T('连续两轮出错，挂机已停止。'), true);
  } finally {
    if (idle === my) {
      my.sum.fans1 = state.counts?.followers ?? my.sum.fans1;
      store.set({ idleSum: { ...my.sum, end: Date.now() } });
      const now = Date.now();
      const gap = (30 + Math.random() * 30) * 6e4;
      my.next = now + Math.max(gap, coolUntil - now, R.scanWait(lastScan, scanCool, true, now));
      my.running = false;
      renderIdle();
    }
  }
}

function renderIdle() {
  $('idle').hidden = !idle;
  $('idleGo').disabled = !!idle || busy;
  $('idleDays').disabled = !!idle;
  if (!idle) return;
  const left = idle.next - Date.now();
  $('idleText').textContent = T('睡眠挂机中') + T('，') + (idle.running ? T('这一轮正在进行') : T('{t} 后开始下一轮', { t: R.clock(left) })) + (idle.last ? '\n' + idle.last : '');
}
setInterval(() => {
  if (!idle) return;
  if (!idle.running && !busy && Date.now() >= idle.next) idleRound();
  else renderIdle();
}, 1000);

// ---------- 页面切换 ----------
const VIEWS = ['consent', 'today', 'roster', 'person', 'stats', 'hot', 'settings'];
function go(to, focus = false) {
  if (!agreed) to = 'consent';
  $('nav').hidden = !agreed;
  view = to;
  for (const v of VIEWS) $('view-' + v).hidden = v !== to;
  const at = to === 'person' ? from : to;
  for (const b of document.querySelectorAll('nav button')) b.dataset.go === at ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  render();
  scrollTo(0, 0);
  if (focus) $('view-' + to).querySelector('h1').focus();
}
function openPerson(id) {
  if (view !== 'person') { from = view; fromY = scrollY; }
  $('back').textContent = T({ roster: '← 返回名册', stats: '← 返回统计', settings: '← 返回设置' }[from] || '← 返回今日');
  person = id;
  $('pNote').value = state.notes[id] || '';
  go('person', true);
}
function openGroup(g, age = 0) {
  group = g;
  $('q').value = $('blue').value = '';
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
  const can = R.canQuick(state);
  const wait = (quick) => R.scanWait(lastScan, scanCool, quick, Date.now(), state.unseen);
  if (on) {
    $('scan').textContent = wait(can) ? T('冷却 {t}', { t: R.clock(wait(can)) }) : T(can ? '快速扫描' : state.followingAt ? '再扫一次' : '开始扫描');
    $('scan').disabled = wait(can) > 0;
  }
  $('scan').hidden = busy;
  $('scanFull').hidden = busy || !on || !can || wait(false) > 0;
}
function renderToday() {
  if (me && !$('scan').dataset.go) {
    $('account').replaceChildren(el('span', { className: 'handle', textContent: '@' + (me.handle || me.viewerId) }), ...(state.counts ? [' ', fansOf(state.counts.followers)] : []), state.followersAt ? '\n' + T('{t} 扫过', { t: when(state.followersAt) }) : '');
  }
  renderScan();
  const box = $('days');
  const list = R.days(state);
  const today = R.dayOf(Date.now());
  const out = [];
  const fresh = [...new Set(state.events.filter((e) => e.type === 'in' && Date.now() - e.at < 7 * 864e5).map((e) => e.id))];
  const fans = new Set(R.lists(state).fan.map((u) => u.id));
  const n = fresh.filter((id) => fans.has(id)).length;
  const todo = (text, go, onclick, disabled = false) => out.push(el('button', { type: 'button', className: 'todo', onclick, disabled }, el('span', { textContent: text }), el('span', { textContent: T(go) })));
  if (state.unseen) todo(T(state.unseen < 0 ? '有 {n} 人走了，快速扫描认不出是谁' : '粉丝总数多了 {n} 人，快速扫描没找到', { n: Math.abs(state.unseen) }), '完整扫描', () => scan(), busy || !!$('scan').dataset.go || R.scanWait(lastScan, scanCool, false, Date.now(), state.unseen) > 0);
  if (n) todo(T('这 7 天有 {n} 个新粉丝你没关注', { n }), '去看看', () => openGroup('fan'));
  const late = S.overdue(state, 7, Date.now()).length;
  if (late) todo(T('{n} 个人关注满 7 天还没回关', { n: late }), '去看看', () => openGroup('noback', 7));
  for (const m of S.milestones(state, Date.now()).slice(0, 3)) {
    const name = [...m.u.name].length > 12 ? [...m.u.name].slice(0, 12).join('') + '…' : m.u.name;
    todo(m.days ? T('{name} 关注你满 {n} 天', { name, n: m.days }) : T('{name} 关注你满 {n} 年', { name, n: m.years }), '去看看', () => openPerson(m.u.id));
  }
  if (!list.length) out.push(el('p', { className: 'empty', textContent: T(!me ? '连上 X 后开始扫描。' : !state.based ? '第一次扫描先记下现状。下次扫描起，这里会写谁来了、谁走了。' : '扫过了，还没有人来，也没有人走。') }));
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
const inGroup = () => (group === 'noback' && $('age').value ? S.overdue(state, +$('age').value, Date.now()) : R.lists(state)[group]);
const current = () => R.filterUsers(inGroup(), { q: $('q').value, blue: $('blue').value, sort: $('sort').value });
const batchAction = () => (group === 'fan' ? 'follow' : 'unfollow');

function fact(u) {
  const l = group === 'lost' && state.lost[u.id];
  const bits = [];
  if (l) bits.push(T('{d}走的', { d: date(l.at) }), T(l.confirmed ? (R.isRestricted(u) ? '账号被 X 限制了' : u.iFollow ? '你还关注着 TA' : '你没关注 TA') : '待确认'));
  else bits.push('@' + u.handle);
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
  return el('li', { className: 'row' },
    el('input', { type: 'checkbox', checked: picked.has(u.id), disabled: busy || !can, ariaLabel: T('选中 {name}', { name: u.name }), onchange: (e) => {
      if (e.target.checked && picked.size >= caps[batchAction()]) { e.target.checked = false; return say(T('单次上限是 {n} 个，要多选先在底部改大', { n: caps[batchAction()] }), true); }
      e.target.checked ? picked.add(u.id) : picked.delete(u.id);
      renderBatch();
    } }),
    el('button', { type: 'button', className: 'who', onclick: () => openPerson(u.id) },
      el('span', {}, nameOf(u), el('small', { textContent: fact(u) })),
      el('span', {}, fansOf(u.followers), el('small', { textContent: sinceText(u) }))));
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
  const all = R.lists(state);
  if (!$('groups').children.length) $('groups').append(...Object.entries(GROUPS).map(([k, label]) => el('button', { type: 'button', onclick: () => { group = k; shown = 100; picked.clear(); say(''); render(); } }, el('b'), T(label))));
  Object.keys(GROUPS).forEach((k, i) => {
    const b = $('groups').children[i];
    b.ariaPressed = String(k === group);
    b.disabled = busy;
    b.firstChild.textContent = R.filterUsers(all[k], { blue: $('blue').value }).length;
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
  const u = state.users[person];
  if (!u) return go('today');
  const seq = ++personSeq;
  const id = u.id;
  const l = state.lost[id];
  const mine = state.followingIds.includes(id);
  $('pName').replaceChildren(u.name, ...(u.blue ? [blueTag()] : []));
  $('pMeta').replaceChildren(el('a', { href: `https://x.com/${encodeURIComponent(u.handle)}`, target: '_blank', rel: 'noopener', textContent: '@' + u.handle }), ' ', fansOf(u.followers));
  const now = l ? T('{d}发现 TA 走了', { d: date(l.at) }) + (l.confirmed ? '' : T('，待下次扫描确认')) + T(mine ? '，你还关注着 TA。' : '。')
    : T(state.known[id] ? (mine ? '你们互相关注。' : u.requested ? 'TA 关注了你，你的关注申请等对方通过。' : 'TA 关注了你，你没关注 TA。') : mine ? '你关注了 TA，TA 没关注你。' : '你们没有互相关注。');
  const item = (t, text, cls = '') => el('li', {}, el('span', { className: 'dim', textContent: date(t) }), el('span', { className: cls, textContent: T(text) }));
  const NAME = { in: ['TA 关注了你', 'in'], out: [l && !l.confirmed ? 'TA 从粉丝列表里不见了' : 'TA 取关了你', 'out'], follow: ['你关注了 TA', 'in'], unfollow: ['你取关了 TA', 'out'] };
  const replies = await db.repliesFrom(me?.viewerId || '', id).catch(() => []);
  if (seq !== personSeq || view !== 'person') return;
  $('pSay').textContent = now + (replies.length ? '\n' + T('你刷到过 TA 回复你 {n} 次。', { n: replies.length }) : '');
  const rows = [...state.events.filter((e) => e.id === id).map((e) => [e.at, ...NAME[e.type]]), ...replies.map((r) => [r.at, 'TA 回复了你'])].sort((a, b) => b[0] - a[0]);
  $('pLog').replaceChildren(...rows.slice(0, 100).map((r) => item(...r)), ...(state.met[id] ? [item(state.met[id], '往来簿第一次扫到 TA')] : []));
  const acts = [];
  if (mine) {
    acts.push(el('button', { type: 'button', textContent: T('取关'), disabled: busy, onclick: () => askAct([id], 'unfollow') }));
    acts.push(el('button', { type: 'button', textContent: T(state.keep[id] ? '批量取关不再跳过' : '批量取关时跳过'), disabled: busy, onclick: () => toggleKeep(id) }));
  } else if (!u.requested) acts.push(el('button', { type: 'button', className: 'solid', textContent: T(state.known[id] ? '回关' : '关注'), disabled: busy, onclick: () => act([id], 'follow') }));
  $('pActs').replaceChildren(...acts);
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
  const posts = await db.allPosts();
  if (seq !== hotSeq) return;
  const now = Date.now();
  const hours = +$('hHours').value;
  const sort = $('hSort').value;
  const mine = state.counts?.followers;
  const max = $('hSize').value === 'like' ? Math.max(5000, (mine || 0) * 3) : 0;
  const list = hotPosts(posts, { hours, sort, maxFollowers: max, now, me: me?.viewerId || '', unreplied: $('hReply').value === 'no' });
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
  renderWeek();
  const list = S.bouncers(state);
  $('bounce').replaceChildren(...list.slice(0, 50).map((b) => {
    const u = state.users[b.id];
    return el('li', { className: 'row' }, el('button', { type: 'button', className: 'who', onclick: () => openPerson(u.id) },
      el('span', {}, nameOf(u), el('small', { textContent: T('走了 {n} 次，回来 {m} 次', { n: b.outs, m: b.backs }) })),
      el('span', {}, fansOf(u.followers), el('small', { textContent: T(state.known[u.id] ? '现在关注着你' : '现在没关注你') }))));
  }));
  if (!list.length) $('bounce').append(el('li', { className: 'empty', textContent: T('还没有走了又回来的人。') }));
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

// 周小结图
async function renderWeek() {
  const seq = ++statSeq;
  $('weekBox').hidden = !state.based;
  $('weekNone').hidden = state.based;
  if (!state.based) return;
  const now = Date.now();
  const replies = await db.repliesSince(me?.viewerId || '', S.weekStart(now)).catch(() => []);
  await iconReady;
  if (seq !== statSeq || view !== 'stats') return;
  const w = S.week(state, replies, now);
  const { box, text } = paper('week', T('这一周，谁来谁走'), `${date(w.from)} – ${date(now)}`);
  box(RED, 594, 120, 4, 380); box(RED, 602, 120, 4, 380);
  text(T('来了'), 60, 200, 44, INK, { bold: true });
  text(w.in.toLocaleString(locale()), 54, 430, 220, BLUE, { bold: true, max: 500 });
  text(T('走了'), 660, 200, 44, INK, { bold: true });
  text(w.out.toLocaleString(locale()), 654, 430, 220, RED, { bold: true, max: 480 });
  box(RULE, 0, 500, 1200, 2);
  if (state.counts) text(T('现在 {n} 粉丝', { n: state.counts.followers.toLocaleString(locale()) }), 60, 570, 36, INK, { bold: true });
  if (w.top) text(T('回我最多：{who}，{n} 次', { who: '@' + w.top.u.handle, n: w.top.n }), 60, 626, 30, DIM, { max: 700 });
  $('week').ariaLabel = T('最近 7 天：来了 {a} 人，走了 {b} 人', { a: w.in, b: w.out });
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- 设置 ----------
function renderSettings() {
  const kept = Object.keys(state.keep).map((id) => state.users[id]).filter(Boolean);
  $('kept').replaceChildren(...kept.map((u) => el('li', { className: 'row' }, el('button', { type: 'button', className: 'who', onclick: () => openPerson(u.id) }, el('span', {}, nameOf(u), el('small', { textContent: '@' + u.handle }))), el('button', { type: 'button', textContent: T('移出'), ariaLabel: T('移出 {name}', { name: u.name }), disabled: busy, onclick: () => toggleKeep(u.id) }))));
  if (!kept.length) $('kept').append(el('li', { className: 'empty', textContent: T('还没有。在个人页点「批量取关时跳过」，就会加到这里。') }));
  if (document.activeElement !== $('cool')) $('cool').value = cool;
  if (document.activeElement !== $('scanCool')) $('scanCool').value = scanCool;
  $('cool').disabled = $('scanCool').disabled = $('wipe').disabled = $('backup').disabled = $('restore').disabled = busy;
}

const RENDER = { consent() {}, today: renderToday, roster: renderRoster, person: renderPerson, stats: renderStats, hot: renderHot, settings: renderSettings };
const render = () => { RENDER[view](); renderIdle(); };

// ---------- 语言 ----------
// 页面里写死的中文先记下来，切换时整批换
const fixed = [];
for (const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); w.nextNode();) {
  const nodes = w.currentNode.nodeType === Node.TEXT_NODE ? [w.currentNode] : [...w.currentNode.attributes];
  for (const n of nodes) if (/[\u4e00-\u9fff]/.test(n.nodeValue)) fixed.push([n, n.nodeValue, n.nodeValue.trim()]);
}
function useLang(setting) {
  setLang(pickLang(setting, chrome.i18n.getUILanguage()));
  document.documentElement.lang = locale();
  for (const [n, all, zh] of fixed) n.nodeValue = all.replace(zh, () => T(zh));
  $('groups').replaceChildren();
  $('lang').value = setting || 'auto';
}

// ---------- 事件 ----------
for (const b of document.querySelectorAll('nav button')) b.onclick = () => {
  if (!busy) say('');
  // 每次从别的页进名册，筛选都从「全部」开始
  if (b.dataset.go === 'roster' && !busy && view !== 'roster' && !(view === 'person' && from === 'roster') && ($('blue').value || $('age').value)) { $('blue').value = $('age').value = ''; picked.clear(); }
  go(b.dataset.go, true);
};
$('agree').onclick = async () => { await store.set({ consent: Date.now() }); say(''); };

// 赞赏码：放了 src/reward.png 才显示这一块
const showReward = () => { $('reward').hidden = !$('rewardImg').naturalWidth; };
$('rewardImg').onload = $('rewardImg').onerror = showReward;
showReward();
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
$('scanFull').onclick = () => scan();
$('stop').onclick = () => { $('progressText').textContent = T('正在停止…'); stopWork?.(); };
const refilter = () => { shown = 100; if (!busy) picked.clear(); render(); };
for (const id of ['q', 'blue', 'sort', 'age']) $(id).oninput = refilter;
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
  for (const u of current().filter((x) => R.actionFor(state, group, x.id)).slice(0, caps[batchAction()])) picked.add(u.id);
  say(picked.size ? '' : T('这个名单里没有能操作的账号'));
  shown = Math.max(shown, caps[batchAction()]);
  render();
};
$('bulk').onclick = () => askAct([...picked], batchAction(), true);
$('csv').onclick = () => {
  const rows = current().map((u) => [u.handle, u.name, T(u.blue ? '是' : '否'), u.followers, u.following, u.bio, state.notes[u.id], `https://x.com/${u.handle}`]);
  download(new Blob([R.toCsv([['用户名', '昵称', '蓝V', '粉丝', '正在关注', '简介', '备注', '主页'].map((x) => T(x)), ...rows])], { type: 'text/csv' }), `${T('往来簿')}-${T(GROUPS[group])}-${R.dayOf(Date.now())}.csv`);
};
$('pNote').oninput = () => {
  const v = $('pNote').value;
  if (v.trim()) state.notes[person] = v;
  else delete state.notes[person];
  if (me) save();
};
for (const id of ['hSize', 'hHours', 'hSort', 'hReply']) $(id).oninput = renderHot;
$('hListGo').onclick = refreshList;
$('analyticsZh').onchange = (e) => store.set({ analyticsZh: e.target.checked });
$('replyCtx').onchange = (e) => store.set({ replyCtx: e.target.checked });
$('followBtn').onchange = (e) => store.set({ followBtn: e.target.checked });
$('idleDays').onchange = (e) => store.set({ idleDays: (idleDays = +e.target.value) });
$('idleGo').onclick = startIdle;
$('idleStop').onclick = () => { stopWork?.(); stopIdle(T('挂机已停止。')); };
$('capture').onchange = (e) => store.set({ capture: e.target.checked }).then(renderHot);
$('dailyGet').onclick = updateDaily;
$('dailyCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(dailyText()); say(T('战报已复制，去 X 发帖框里粘贴')); } catch { say(T('复制失败，再点一次试试'), true); }
};
$('dailyImgCopy').onclick = () => copyImage('dailyImg');
$('dailyImgSave').onclick = async () => download(await blobOf('dailyImg'), `${T('往来簿')}-${T('战报')}-${S.report(state).day}.png`);
$('weekCopy').onclick = () => copyImage('week');
$('weekSave').onclick = async () => download(await blobOf('week'), `${T('往来簿')}-${R.dayOf(Date.now())}.png`);
let wide = innerWidth;
addEventListener('resize', () => { if (view === 'stats' && innerWidth !== wide) renderCurve(); wide = innerWidth; });
$('backup').onclick = async () => {
  const data = B.make(await store.get(), await db.allPosts(), await db.allReplies(), Date.now());
  if (!Object.keys(data.accounts).length) return say(T('还没有数据可以备份，先扫描一次'), true);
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
  const who = Object.keys(d.accounts).length;
  if (!(await confirmBox(T('从备份恢复？'), T('备份时间 {t}，有 {n} 个账号的记录。这些账号现在的名单、来往记录和备注会被备份替换，刷到的帖子会合并。', { t: when(d.at), n: who }), T('恢复'))) || busy) return;
  await store.set({ ...d.settings, ...Object.fromEntries(Object.entries(d.accounts).map(([id, s]) => ['state_' + id, s])) });
  await db.restore(d.posts, d.replies);
  if (d.settings.caps) caps = d.settings.caps;
  chosen = null;
  picked.clear();
  await connect();
  if (me) state = R.withGap({ ...R.emptyState(), ...(await store.get(stateKey()))[stateKey()] });
  render();
  say(T('恢复好了'));
};
$('wipe').onclick = async () => {
  if (busy || idle || !(await confirmBox(T('清空本机数据？'), T('名单、来往记录、备注、设置和刷到的帖子都会删除，不能恢复。'), T('清空')))) return;
  await store.clear();
  await db.clear();
  picked.clear();
  caps = { follow: R.CAP_DEFAULT, unfollow: R.CAP_DEFAULT };
  cool = R.COOL_DEFAULT;
  coolUntil = 0;
  scanCool = R.SCAN_COOL_DEFAULT;
  lastScan = null;
  chosen = null;
  $('blue').value = '';
  me = null;
  state = R.emptyState();
  say(T('已清空'));
};

// 冷却倒计时；别的窗口做了一批，这里也跟着冷却
setInterval(() => { if (view === 'roster' && coolUntil) { if (coolUntil <= Date.now()) coolUntil = 0; renderBatch(); } }, 1000);
let waiting = false;
setInterval(() => {
  if (view !== 'today' || busy || !me) return;
  const was = waiting;
  waiting = R.scanWait(lastScan, scanCool, true, Date.now()) > 0;
  if (waiting) renderScan(); else if (was) render(); // 到点了，提醒里的按钮也要恢复
}, 1000);
store.onChanged.addListener((c) => {
  if (c.lang) { useLang(c.lang.newValue); say(''); connect(); render(); }
  if (c.consent) { // 点了同意，或者清空了数据；别的窗口也跟着变
    agreed = !!c.consent.newValue;
    if (!agreed) { me = null; state = R.emptyState(); }
    go('today', true);
    connect();
  }
  if (c.analyticsZh) $('analyticsZh').checked = !!c.analyticsZh.newValue;
  if (c.replyCtx) $('replyCtx').checked = !!c.replyCtx.newValue;
  if (c.followBtn) $('followBtn').checked = !!c.followBtn.newValue;
  if (c.idleDays) $('idleDays').value = idleDays = c.idleDays.newValue ?? 7;
  if (c.cool) cool = c.cool.newValue ?? R.COOL_DEFAULT;
  if (c.scanCool) scanCool = c.scanCool.newValue ?? R.SCAN_COOL_DEFAULT;
  if (me && c[scanKey()]) lastScan = c[scanKey()].newValue || null;
  if (view === 'today' && (c.scanCool || (me && c[scanKey()]))) render();
  if (me && c[outsideKey()]?.newValue?.length) absorb().then(render);
  if (me && c[coolKey()]) { coolUntil = c[coolKey()].newValue || 0; if (view === 'roster') renderBatch(); }
});

chrome.tabs.onActivated.addListener(connect);
chrome.tabs.onUpdated.addListener((_, c, t) => c.status === 'complete' && t.url?.startsWith('https://x.com/') && connect());
chrome.tabs.onRemoved.addListener(connect);
db.prune().catch(console.error);
const saved = await store.get(['caps', 'cool', 'scanCool', 'consent', 'lang', 'analyticsZh', 'replyCtx', 'idleDays', 'followBtn']);
agreed = !!saved.consent;
useLang(saved.lang);
document.body.hidden = false;
caps = { ...caps, ...saved.caps };
cool = saved.cool ?? R.COOL_DEFAULT;
scanCool = saved.scanCool ?? R.SCAN_COOL_DEFAULT;
store.remove('blue'); // 旧版会记住蓝 V 筛选
$('analyticsZh').checked = !!saved.analyticsZh;
$('replyCtx').checked = !!saved.replyCtx;
$('followBtn').checked = !!saved.followBtn;
$('idleDays').value = idleDays = saved.idleDays ?? 7;
go('today');
const left = (await store.get('idleSum')).idleSum; // 上次挂机时侧边栏被关掉了，这里补上总结
if (left) { await store.remove('idleSum'); showSummary(left, T('上次挂机在侧边栏关掉或浏览器退出时停了，下面算到最后一轮做完。')); }
connect();
