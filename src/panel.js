import * as R from './lib/relations.js';
import { hotPosts } from './lib/heat.js';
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

const GROUPS = { lost: '取关了我', noback: '没回关我', fan: '我没回关', mutual: '互相关注' };
const VERB = { follow: '回关', unfollow: '取关' };
const reason = (e) => (Array.isArray(e) ? T(...e) : T(String(e))); // 页面脚本传来的错误
let agreed = false; // 同意过数据说明，才去连 X
let me = null; // { viewerId, handle }
let state = R.emptyState();
let caps = { follow: R.CAP_DEFAULT, unfollow: R.CAP_DEFAULT };
let cool = R.COOL_DEFAULT; // 每批之间隔几分钟
let coolUntil = 0; // 当前账号冷却到什么时候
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
    if (hi?.ok) { me = null; coolUntil = 0; state = R.emptyState(); picked.clear(); }
    $('account').textContent = T(!t ? '还没打开 X' : hi?.ok ? 'X 还没登录' : 'X 页面需要刷新一次');
    $('scan').textContent = T(!t ? '打开 X' : hi?.ok ? '去登录' : '刷新 X 页面');
    $('scan').dataset.go = !t ? 'open' : hi?.ok ? 'login' : 'reload';
    if (!me && view === 'person') return go('today');
    return render();
  }
  delete $('scan').dataset.go;
  const switched = me?.viewerId !== hi.viewerId;
  if (switched) picked.clear();
  me = hi;
  state = { ...R.emptyState(), ...(await store.get(stateKey()))[stateKey()] };
  coolUntil = (await store.get(coolKey()))[coolKey()] || 0;
  if (switched && view === 'person') return go('today');
  render();
}

// ---------- 扫描 ----------
function setBusy(on) {
  busy = on;
  $('progress').hidden = !on;
  if (!on) stopWork = null;
  render();
}
function showProgress(label, got, total, extra = '') {
  if (total) { $('bar').max = total; $('bar').value = Math.min(got, total); } else $('bar').removeAttribute('value');
  $('progressText').textContent = `${T(label)} ${got}${total ? ` / ${total}` : ''}${extra}`;
}
const waitText = (ms) => (ms > 9e4 ? T('{n} 分钟', { n: Math.ceil(ms / 6e4) }) : T('{n} 秒', { n: Math.max(1, Math.ceil(ms / 1e3)) }));
const progressOf = (label) => (m) =>
  showProgress(label, m.got, m.total, m.waitUntil > Date.now() ? T('，X 限流，约 {t}后继续', { t: waitText(m.waitUntil - Date.now()) }) : m.hidden ? T('，请切回 X 标签页，后台加载不动') : '');

async function openList(tabId, path) {
  await chrome.tabs.update(tabId, { url: `https://x.com/${me.handle}/${path}`, active: true });
  await sleep(800);
  for (let i = 0; i < 20; i++) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return false;
    if (t.status === 'complete' && (await ask(tabId, { type: 'hello' }, 1500)).viewerId === me.viewerId) return true;
    await sleep(700);
  }
  return false;
}

async function scan() {
  if (busy || !me) return;
  if (!me.handle) {
    await connect(); // 连接时 X 可能还没画出导航栏
    if (busy || !me) return;
    if (!me.handle) return say(T('没读到你的用户名，等 X 页面加载完再试'), true);
  }
  let stopped = false;
  const first = !state.based;
  setBusy(true);
  say('');
  const t = await findTab();
  if (!t) { setBusy(false); return connect(); }
  const run = async (msg, label) => {
    const c = call(t.id, msg, { onProgress: progressOf(label) });
    stopWork = () => { stopped = true; c.stop(); };
    if (stopped) c.stop();
    return c.done;
  };
  stopWork = () => (stopped = true);
  const notes = [];
  try {
    showProgress('正在关注', 0);
    let r = await run({ type: 'following' }, '正在关注');
    if (!r.ok && !stopped && (await openList(t.id, 'following'))) r = await run({ type: 'scroll', op: 'Following' }, '正在关注');
    if (!r.ok) throw new Error(T('读取「正在关注」失败：{e}', { e: reason(r.error) }));
    const fullFollowing = !!r.end;
    state = R.applyFollowing(state, r.users, { complete: fullFollowing, now: Date.now() });
    await save();
    render();
    if (!fullFollowing) notes.push(T('「正在关注」没扫全'));

    let counts = r.counts;
    if (!stopped) {
      showProgress('粉丝', 0);
      if (!(await openList(t.id, 'followers'))) throw new Error(T('打不开粉丝页，「正在关注」的结果已保存'));
      r = await run({ type: 'scroll', op: 'Followers' }, '粉丝');
      if (!r.ok) throw new Error(T('读取粉丝失败：{e}', { e: reason(r.error) }));
      counts = r.counts || counts;
      const full = R.isComplete(r.end, r.users.length, counts?.followers);
      state = R.applyFollowers(state, r.users, { complete: full, now: Date.now() });
      if (!full) notes.push(T('粉丝没扫全（{n}），这次只更新能确定的', { n: r.users.length + (counts?.followers ? ' / ' + counts.followers : '') }));
    }
    if (counts) state.counts = counts;
    await save();
    say(T(stopped ? '已停止。' : '扫描完成。') + (first && state.based ? T('现状已记下，下次扫描起能看到谁来了、谁走了。') : '') + notes.join(T('；')));
  } catch (e) {
    say(e.message, true);
  } finally {
    setBusy(false);
  }
}

// ---------- 关注 / 取关 ----------
async function act(ids, action, batch) {
  if (!me || busy) return;
  if ($('scan').dataset.go) return say(T('连不上 X 页面，先打开或刷新一下 X'), true);
  const verb = VERB[action];
  const viewerId = me.viewerId;
  const logKey = 'actions_' + viewerId;
  ids = ids.slice(0, caps[action]);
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
    if (batch) {
      coolUntil = (await store.get(coolKey()))[coolKey()] || 0; // 别的窗口可能刚做过一批
      if (coolUntil > Date.now()) return say(T('还在冷却，{t} 后才能批量操作', { t: R.clock(coolUntil - Date.now()) }), true);
    }
    const t = await findTab();
    if (!t) return say(T('先打开 X'), true);
    for (const [i, id] of ids.entries()) {
      let q;
      while (!stopped && !(q = R.quota((await store.get(logKey))[logKey] || [], Date.now())).left) {
        showProgress(verb, i, ids.length, T('，15 分钟内满 {n} 次了，约 {t}后继续', { n: R.WINDOW_LIMIT, t: waitText(q.resetAt - Date.now()) }));
        await sleep(1000);
      }
      if (stopped) { end = T('已停止。'); break; }
      showProgress(verb, i, ids.length);
      await store.set({ [logKey]: [...q.recent, Date.now()] }); // 先记账再动手，失败也算一次
      sent = true;
      await startCool();
      const r = await ask(t.id, { type: 'relation', action, id, viewerId }, 20000);
      picked.delete(id);
      if (r.ok) {
        ok++;
        state = R.afterAction(state, id, action, Date.now());
        await save();
        render();
      } else {
        failed.push(T('{who}：{e}', { who: '@' + (state.users[id]?.handle || id), e: reason(r.error) }));
        if (r.halt || r.lost) { end = T('遇到错误，已停下。'); break; }
      }
      if (i < ids.length - 1) for (let left = 5000 + Math.random() * 3000; left > 0 && !stopped; left -= 200) await sleep(200);
    }
    say(end + T('{verb}成功 {n} 个', { verb: T(verb), action, n: ok }) + (failed.length ? T('，失败 {n} 个（{list}）', { n: failed.length, list: failed.join(T('；')) }) : ''), !!failed.length);
  } finally {
    if (sent) await startCool();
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

async function askAct(ids, action, batch = false) {
  const key = 'actions_' + me.viewerId;
  const { left } = R.quota((await store.get(key))[key] || [], Date.now());
  const names = ids.slice(0, 3).map((id) => '@' + state.users[id].handle).join(T('、')) + (ids.length > 3 ? T(' 等') : '');
  const more = batch ? `\n${T('大约要 {n} 分钟，期间别关侧边栏和 X 页面，中途可以停。', { n: R.estimate(ids.length, left) })}${cool ? T('做完冷却 {n} 分钟。', { n: cool }) : ''}\n${T('X 不允许批量操作，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。')}` : '';
  if (await confirmBox(T('{verb} {n} 个账号？', { verb: T(VERB[action]), n: ids.length }), names + more, T(VERB[action]))) await act(ids, action, batch);
}

// ---------- 页面切换 ----------
const VIEWS = ['consent', 'today', 'roster', 'person', 'hot', 'settings'];
function go(to, focus = false) {
  if (!agreed) to = 'consent';
  $('nav').hidden = !agreed;
  view = to;
  for (const v of VIEWS) $('view-' + v).hidden = v !== to;
  const at = to === 'person' ? from : to;
  const tab = at === 'settings' ? 'today' : at;
  for (const b of document.querySelectorAll('nav button')) b.dataset.go === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  render();
  scrollTo(0, 0);
  if (focus) $('view-' + to).querySelector('h1').focus();
}
function openPerson(id) {
  if (view !== 'person') { from = view; fromY = scrollY; }
  $('back').textContent = T({ roster: '← 返回名册', settings: '← 返回设置' }[from] || '← 返回今日');
  person = id;
  $('pNote').value = state.notes[id] || '';
  go('person', true);
}
function openGroup(g) {
  group = g;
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
  return el('button', { type: 'button', onclick: () => openPerson(e.id) }, el('strong', { textContent: u.name }), el('small', { textContent: why }));
}
function renderToday() {
  if (me && !$('scan').dataset.go) {
    $('account').replaceChildren(el('span', { className: 'handle', textContent: '@' + (me.handle || me.viewerId) }), ...(state.counts ? [' ', fansOf(state.counts.followers)] : []), state.followersAt ? '\n' + T('{t} 扫过', { t: when(state.followersAt) }) : '');
    $('scan').textContent = T(state.followingAt ? '再扫一次' : '开始扫描');
  }
  $('scan').hidden = busy;
  const box = $('days');
  const list = R.days(state);
  const today = R.dayOf(Date.now());
  const out = [];
  const fresh = [...new Set(state.events.filter((e) => e.type === 'in' && Date.now() - e.at < 7 * 864e5).map((e) => e.id))];
  const fans = new Set(R.lists(state).fan.map((u) => u.id));
  const n = fresh.filter((id) => fans.has(id)).length;
  if (n) out.push(el('button', { type: 'button', className: 'todo', onclick: () => openGroup('fan') }, el('span', { textContent: T('这 7 天有 {n} 个新粉丝你没关注', { n }) }), el('span', { textContent: T('去看看') })));
  if (!list.length) out.push(el('p', { className: 'empty', textContent: T(!me ? '连上 X 后开始扫描。' : !state.based ? '第一次扫描先记下现状。下次扫描起，这里会写谁来了、谁走了。' : '扫过了，还没有人来，也没有人走。') }));
  for (const d of list.slice(0, shownDays)) {
    const col = (type, cls, label) => {
      const cells = d[type].map(cell).filter(Boolean);
      return [cells, el('div', { className: cls }, el('div', { className: 'sum' }, T(label), el('b', { textContent: cells.length })), ...cells)];
    };
    const [a, left] = col('in', 'came', '来了');
    const [b, right] = col('out', 'left', '走了');
    for (let i = Math.min(a.length, b.length); i < Math.max(a.length, b.length); i++) (a.length < b.length ? left : right).append(el('div', { className: 'blank' }));
    out.push(el('h2', { className: 'band', textContent: d.day === today ? T('{d}，今天', { d: date(d.day + 'T00:00') }) : date(d.day + 'T00:00') }), el('div', { className: 'ledger' }, left, right));
  }
  box.replaceChildren(...out);
  $('moreDays').hidden = list.length <= shownDays;
}

// ---------- 名册 ----------
const current = () => R.filterUsers(R.lists(state)[group], { q: $('q').value, blue: $('blue').value, sort: $('sort').value });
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
      el('span', {}, el('strong', {}, el('span', { className: 'name', title: u.name, textContent: u.name }), u.blue ? blueTag() : ''), el('small', { textContent: fact(u) })),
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
  const { capture } = await store.get('capture');
  const posts = await db.allPosts();
  if (seq !== hotSeq) return;
  const now = Date.now();
  const hours = +$('hHours').value;
  const mine = state.counts?.followers;
  const max = $('hSize').value === 'like' ? Math.max(5000, (mine || 0) * 3) : 0;
  const list = hotPosts(posts, { hours, sort: $('hSort').value, maxFollowers: max, now });
  $('capture').checked = !!capture;
  $('hotNote').textContent = T('来自你刷到的 {n} 条帖子，不是全站', { n: posts.length }) + (max ? T('。只看 {n} 粉以下', { n: fmt(max) }) : '');
  $('axisFrom').textContent = T('{t}前', { t: hours === 24 ? T('{n} 小时', { n: 24 }) : T('{n} 天', { n: hours / 24 }) });
  $('hotList').replaceChildren(...list.slice(0, 100).map((p) => {
    const start = Math.max(0, 100 - ((now - p.postedAt) / (hours * 36e5)) * 100);
    const end = 100 - ((now - p.seenAt) / (hours * 36e5)) * 100;
    const stale = now - p.seenAt > 2 * 36e5 && p.trend !== 'unknown' && p.trend !== 'off';
    const bar = el('i');
    bar.style.cssText = `margin-left:${start}%;width:${Math.max(0, end - start)}%`;
    return el('li', { className: 'hot' },
      el('div', { className: 'line' }, el('span', {}, el('strong', { textContent: p.name }), ' ', fansOf(p.followers)), el('b', { className: p.trend, textContent: stale ? T('{t}前{trend}', { t: ago(now - p.seenAt), trend: T(TREND[p.trend]) }) : T(TREND[p.trend]) })),
      el('p', { className: 'text', textContent: p.text }),
      el('div', { className: 'span ' + p.trend }, bar),
      el('div', { className: 'line' }, el('small', { textContent: T('发了 {t}，{views} 曝光，{saves} 收藏', { t: ago(now - p.postedAt), views: fmt(p.views), saves: fmt(p.bookmarks) }) }),
        el('a', { href: `https://x.com/${encodeURIComponent(p.handle)}/status/${p.id}`, target: '_blank', rel: 'noopener', textContent: T('看原帖') })));
  }));
  if (!list.length) $('hotList').append(el('li', { className: 'empty', textContent: T(capture ? '去 X 上刷一会儿再回来看。' : '先勾选上面的记录开关，再去刷 X。') }));
}

// ---------- 设置 ----------
function renderSettings() {
  const kept = Object.keys(state.keep).map((id) => state.users[id]).filter(Boolean);
  $('kept').replaceChildren(...kept.map((u) => el('li', { className: 'row' }, el('button', { type: 'button', className: 'who', onclick: () => openPerson(u.id) }, el('span', {}, el('strong', {}, el('span', { className: 'name', title: u.name, textContent: u.name })), el('small', { textContent: '@' + u.handle }))), el('button', { type: 'button', textContent: T('移出'), ariaLabel: T('移出 {name}', { name: u.name }), disabled: busy, onclick: () => toggleKeep(u.id) }))));
  if (!kept.length) $('kept').append(el('li', { className: 'empty', textContent: T('还没有。在个人页点「批量取关时跳过」，就会加到这里。') }));
  if (document.activeElement !== $('cool')) $('cool').value = cool;
  $('cool').disabled = $('wipe').disabled = busy;
}

const RENDER = { consent() {}, today: renderToday, roster: renderRoster, person: renderPerson, hot: renderHot, settings: renderSettings };
const render = () => RENDER[view]();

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
for (const b of document.querySelectorAll('nav button')) b.onclick = () => { if (!busy) say(''); go(b.dataset.go, true); };
$('agree').onclick = async () => { await store.set({ consent: Date.now() }); say(''); };
$('openSettings').onclick = () => go('settings', true);

// 赞赏码：放了 src/reward.png 才显示这一块
const showReward = () => { $('reward').hidden = !$('rewardImg').naturalWidth; };
$('rewardImg').onload = $('rewardImg').onerror = showReward;
showReward();
$('backToday').onclick = () => go('today', true);
$('back').onclick = () => { go(from, true); scrollTo(0, fromY); };
$('moreDays').onclick = () => { shownDays += 14; render(); };
$('scan').onclick = async () => {
  const to = $('scan').dataset.go;
  if (!to) return scan();
  const t = await findTab();
  if (to === 'open' || !t) await chrome.tabs.create({ url: 'https://x.com/home' });
  else if (to === 'login') await chrome.tabs.update(t.id, { url: 'https://x.com/login', active: true });
  else await chrome.tabs.reload(t.id);
};
$('stop').onclick = () => { $('progressText').textContent = T('正在停止…'); stopWork?.(); };
const refilter = () => { shown = 100; if (!busy) picked.clear(); render(); };
for (const id of ['q', 'blue', 'sort']) $(id).oninput = refilter;
$('morePeople').onclick = () => { shown += 100; render(); };
$('blue').onchange = () => store.set({ blue: $('blue').value });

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
$('cool').onchange = async () => {
  const n = R.cleanCool($('cool').value);
  say(String(n) === $('cool').value.trim() ? '' : T('冷却时间填 0 到 {max} 的整数，已改成 {n}', { max: R.COOL_MAX, n }), true);
  $('cool').value = cool = n;
  await store.set({ cool });
};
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
  const url = URL.createObjectURL(new Blob([R.toCsv([['用户名', '昵称', '蓝V', '粉丝', '正在关注', '简介', '备注', '主页'].map((x) => T(x)), ...rows])], { type: 'text/csv' }));
  el('a', { href: url, download: `${T('往来簿')}-${T(GROUPS[group])}-${R.dayOf(Date.now())}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
$('pNote').oninput = () => {
  const v = $('pNote').value;
  if (v.trim()) state.notes[person] = v;
  else delete state.notes[person];
  if (me) save();
};
for (const id of ['hSize', 'hHours', 'hSort']) $(id).oninput = renderHot;
$('capture').onchange = (e) => store.set({ capture: e.target.checked }).then(renderHot);
$('wipe').onclick = async () => {
  if (busy || !(await confirmBox(T('清空本机数据？'), T('名单、来往记录、备注、设置和刷到的帖子都会删除，不能恢复。'), T('清空')))) return;
  await store.clear();
  await db.clear();
  picked.clear();
  caps = { follow: R.CAP_DEFAULT, unfollow: R.CAP_DEFAULT };
  cool = R.COOL_DEFAULT;
  coolUntil = 0;
  $('blue').value = '';
  me = null;
  state = R.emptyState();
  say(T('已清空'));
};

// 冷却倒计时；别的窗口做了一批，这里也跟着冷却
setInterval(() => { if (view === 'roster' && coolUntil) { if (coolUntil <= Date.now()) coolUntil = 0; renderBatch(); } }, 1000);
store.onChanged.addListener((c) => {
  if (c.lang) { useLang(c.lang.newValue); say(''); connect(); render(); }
  if (c.consent) { // 点了同意，或者清空了数据；别的窗口也跟着变
    agreed = !!c.consent.newValue;
    if (!agreed) { me = null; state = R.emptyState(); }
    go('today', true);
    connect();
  }
  if (c.cool) cool = c.cool.newValue ?? R.COOL_DEFAULT;
  if (me && c[coolKey()]) { coolUntil = c[coolKey()].newValue || 0; if (view === 'roster') renderBatch(); }
});

chrome.tabs.onActivated.addListener(connect);
chrome.tabs.onUpdated.addListener((_, c, t) => c.status === 'complete' && t.url?.startsWith('https://x.com/') && connect());
chrome.tabs.onRemoved.addListener(connect);
db.prune().catch(console.error);
const saved = await store.get(['caps', 'blue', 'cool', 'consent', 'lang']);
agreed = !!saved.consent;
useLang(saved.lang);
document.body.hidden = false;
caps = { ...caps, ...saved.caps };
cool = saved.cool ?? R.COOL_DEFAULT;
$('blue').value = saved.blue || '';
go('today');
connect();
