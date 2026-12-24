// 挂机页只读取后台任务快照。倒计时归零时仍等后台确认，不在页面触发扫描或操作。
import { t as T, locale } from './i18n.js';
import { clock } from './relations.js';

const $ = id => document.getElementById(id);
function put(id, value, tone = '') {
  const node = $(id);
  const str = String(value);
  if (node.textContent !== str) node.textContent = str;
  if ((node.dataset.tone || '') !== tone) node.dataset.tone = tone;
}
const number = n => Number.isSafeInteger(n) ? n.toLocaleString(locale()) : '—';
const counts = (got, total) => total == null ? number(got) : number(got) + ' / ' + number(total);
const roundLabel = n => T('第 {n} 轮', { n });
const time = at => new Date(at).toLocaleTimeString(locale(), { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const scanName = incremental => T(incremental ? '增量扫描' : '完整扫描');
export const elapsed = (job, now) => {
  const ms = (job.sum?.end || now) - (job.startedAt || job.sum?.at || now);
  return clock(Math.floor(Math.max(0, ms) / 1000) * 1000).padStart(8, '00:');
};
export function unfinishedScan(audit) {
  if (!audit || audit.endedAt) return '';
  const { following, followingTotal, followers, followersTotal, incremental } = audit;
  if (followers == null && following == null) return '';
  const progress = followers == null ? T('正在关注') + ' ' + counts(following, followingTotal) :
    T('粉丝') + ' ' + (incremental ? T('最近 {n} 人', { n: number(followers) }) : counts(followers, followersTotal));
  return T('本轮未扫完 · {progress}', { progress });
}

const waitLabels = {
  idle: '等待下一轮', rate: '关系核验遇到 X 限流', scanRate: '扫描遇到 X 限流',
  retry: '后台加载中断', verify: '等待重新复核', quota: '15 分钟内操作已达上限', cooldown: '等待冷却结束',
};
const resumeLabels = {
  idle: '开始下一轮', rate: '重新核验当前账号', scanRate: '从断点继续扫描',
  retry: '从断点重试', verify: '重新复核名单', quota: '继续本轮操作', cooldown: '开始扫描',
};
const checks = a => a.followingOK === false ? '关注人数不符，只回关' :
  a.followersOK === false ? '粉丝名单有差异，逐人核验' :
  a.mismatch ? '人数未核准，逐人核验' :
  a.incremental ? '增量核对完成' : '完整名册已更新';

function eventLabel(e) {
  const a = e.audit || {};
  const person = e.handle ? '@' + e.handle : e.id || '';
  const list = T(e.op === 'Following' ? '正在关注' : '粉丝');
  switch (e.type) {
    case 'start': return [T('开始挂机'), 'live'];
    case 'resume': return [T('已确认继续挂机'), 'live'];
    case 'scan': return [scanName(e.incremental), 'live'];
    case 'quality': return [T('已确认质量过滤关闭'), 'good'];
    case 'followers': return [T('正在关注') + ' ' + counts(e.following, e.followingTotal) + ' · ' + T('开始读取粉丝')];
    case 'head': return [T('补扫最新粉丝'), 'live'];
    case 'fallback': return [T(e.op ? '断点未衔接，重新读取粉丝' : '名单未衔接，已转完整扫描'), 'wait'];
    case 'wait': return [T(waitLabels[e.reason] || '等待中') + (e.until ? ' · ' + T('至 {t}', { t: time(e.until) }) : '') +
      (e.op && e.got != null ? '\n' + list + ' ' + counts(e.got, e.total) : ''), e.reason === 'idle' ? '' : 'wait'];
    case 'continue': return [T(resumeLabels[e.reason] || '继续挂机'), 'live'];
    case 'result': {
      const fanCount = a.incremental && a.followersOK == null ? T('最近 {n} 人', { n: number(a.followers) }) : counts(a.followers, a.followersTotal);
      const detail = [T('正在关注') + ' ' + counts(a.following, a.followingTotal), T('粉丝') + ' ' + fanCount];
      if (a.headCount != null && !a.incremental) detail.push(T('补扫 {n} 人', { n: a.headCount }));
      if (a.endedAt && a.startedAt) detail.push(T('用时 {t}', { t: clock(a.endedAt - a.startedAt) }));
      return [T(checks(a)) + '\n' + detail.join(' · '), a.mismatch ? 'wait' : 'good'];
    }
    case 'plan': return [e.follow || e.unfollow ? T('待回关 {a} · 待取关 {b}', { a: e.follow, b: e.unfollow }) : T('本轮没有符合条件的账号')];
    case 'action': {
      const verb = T(e.action === 'follow' ? '回关' : '取关');
      const status = T(e.result === 'ok' ? '成功' : e.result === 'skipped' ? '跳过' : e.result === 'uncertain' ? '结果待确认' : '失败');
      return [verb + ' ' + person + ' · ' + status, e.result === 'ok' ? 'good' : e.result === 'skipped' ? '' : 'bad'];
    }
    case 'round': return [T('本轮结束') + ' · ' + T('已回关 {a} · 已取关 {b}', { a: e.follow, b: e.unfollow }) +
      (e.skipped ? T('，跳过 {n} 个', { n: e.skipped }) : '') + (e.failed ? T('，失败 {n} 个', { n: e.failed }) : ''), 'good'];
    case 'missed': return [T('人数不符，已跳过本轮') + ' · ' + list + ' ' + counts(e.got, e.total), 'wait'];
    case 'pause': return [T('挂机已暂停'), 'wait'];
    case 'end': return e.reason && e.reason !== 'cancelled' ? [T('遇到错误，已停下。'), 'bad'] : [T('挂机已停止。')];
    default: return [T('状态已更新')];
  }
}

function drawEvents(node, events) {
  const fragment = document.createDocumentFragment();
  let previous;
  for (const e of events) {
    const li = document.createElement('li');
    const stamp = document.createElement('time');
    stamp.dateTime = new Date(e.at).toISOString();
    stamp.textContent = time(e.at);
    const day = new Date(e.at).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' });
    stamp.title = day + ' ' + stamp.textContent;
    const point = document.createElement('i');
    const [text, tone] = eventLabel(e);
    point.className = 'night-point';
    point.dataset.tone = tone || '';
    const label = document.createElement('span');
    label.className = 'night-event';
    if (previous !== e.round) {
      const heading = document.createElement('b');
      heading.textContent = roundLabel(e.round) + ' · ' + day;
      label.append(heading);
      previous = e.round;
    }
    label.append(text);
    li.append(stamp, point, label);
    fragment.append(li);
  }
  node.replaceChildren(fragment);
}

export function summaryEvents(events = []) {
  const section = $('nightSummary');
  const log = section.querySelector('ol');
  section.open = false;
  section.hidden = !events.length;
  log.replaceChildren();
  section.ontoggle = () => {
    if (section.open && !log.childElementCount) drawEvents(log, events.slice().reverse());
  };
}

function scanReason(child) {
  if (child?.phase !== 'waiting') return '';
  return child.retryAt ? 'retry' : child.verifyAt ? 'verify' : 'scanRate';
}

function stage(job, child, state, now, pauseText) {
  const { phase, last, got, total, pending, checkingId } = job;
  const reason = phase === 'waiting' ? job.reason : scanReason(child);
  const uid = pending || checkingId || job.remaining?.[0];
  const handle = job.checkingHandle || job.candidates?.[uid]?.handle || state.users[uid]?.handle;
  const account = handle ? ' @' + handle : '';
  const done = job.round ? T('已回关 {a} · 已取关 {b}', { a: job.round.follow, b: job.round.unfollow }) : '';
  const limit = phase === 'scanning' || phase === 'paused' || job.verify ? '' :
    job.followingOK === false ? T('关注名单未核准，只回关') :
    job.mismatch ? T('人数不符，仅处理核验通过的账号') : '';
  if (phase === 'paused') return { title: T('挂机已暂停'), detail: pauseText, note: T('确认继续后将重新完整扫描'), tone: 'wait' };
  if (reason) {
    const until = child?.retryAt || child?.verifyAt || child?.waitUntil || job.waitUntil;
    const value = until > now ? clock(until - now) : T('即将继续');
    const nextFull = last?.mismatch || !job.headIds?.length || !job.fullAt || until - job.fullAt >= 3 * 3600e3;
    let next = T(resumeLabels[reason] || '继续挂机');
    const between = reason === 'idle' || reason === 'cooldown';
    if (between) next = T(nextFull ? '开始完整扫描' : '开始增量扫描');
    if (reason === 'rate') next += account;
    if (reason === 'scanRate' && child.rechecking) next = T('继续补扫，无需重扫');
    else if (reason === 'scanRate' && child.incremental && child.op === 'Followers') next = T('重新读取最新粉丝');
    const detail = until ? T('预计 {t} 自动{next}', { t: time(until), next }) : next;
    return { title: T(waitLabels[reason] || '等待中'), tone: reason === 'idle' ? 'idle' : 'wait',
      detail, value, note: last?.mismatch && between ? T('人数不符，已跳过本轮') : limit || (between ? done : '') };
  }
  if (phase === 'scanning') {
    if (!child) return { title: T('准备扫描') };
    if (child.phase === 'checking') return { title: T('正在检测 X 质量过滤…'), detail: child.recovering ? T('正在恢复上次的扫描…') : '' };
    if (child.phase === 'complete') return { title: T('名单核对结束'), detail: T('正在筛选本轮账号') };
    if (child.rechecking) return { title: T('补扫最新粉丝'), detail: T('重新读取前几页，核对扫描期间的变化') };
    if (child.verifying) return { title: T('正在复核质量过滤和人数') };
    if (child.recovering) return { title: T('正在恢复上次的扫描…') };
    const followers = child.op === 'Followers';
    const increment = child.incremental && followers;
    return { title: T(increment ? '正在读取最新粉丝' : followers ? '正在扫描粉丝' : '正在扫描关注名单'),
      value: !increment && child.total > 0 ? Math.min(100, Math.floor(100 * child.got / child.total)) + '%' : '',
      progress: increment ? null : child, detail: child.fallback ? T('名单未衔接，已转完整扫描') :
        increment ? T('只查最新粉丝，接不上时自动全扫') : '' };
  }
  if (job.verify || !job.round) return { title: T('准备扫描') };
  const action = T(job.followIds?.includes(uid) ? '回关' : '取关');
  const title = !uid ? T('本轮结束') : pending ? T('正在{verb}', { verb: action }) + account :
    checkingId ? T('正在核验关系') + account : T('下一位 · {verb}', { verb: action }) + account;
  return { title, value: counts(got, total), detail: done, note: limit, progress: total ? job : null, tone: 'good' };
}

function renderCounts(id, values, ok, active, incremental, ended) {
  put(id, incremental && values[0] != null ? T('最近 {n} 人', { n: number(values[0]) }) : counts(...values));
  const label = ok === true ? '一致' : ok === false ? '不符' : active ? '读取中' : incremental && ended ? '仅增量' :
    ended ? '未核准' : values[0] != null ? '待核对' : '待扫描';
  put(id + 'State', T(label), ok === true ? 'good' : ok === false || (ended && !incremental) ? 'wait' : active ? 'live' : '');
}

let recent, limit = 30;
export function renderIdle(job, scan, state, pauseText) {
  const now = Date.now(), sum = job.sum || {};
  const round = job.roundNo || Math.max(1, (sum.rounds || 0) + (sum.missed || 0) + Number(job.phase === 'scanning'));
  const scanning = job.phase === 'scanning';
  const child = scanning && scan?.taskId === job.taskId && (!scan.roundNo || scan.roundNo === round) ? scan : null;
  let audit = (scanning ? child?.audit : job.audit) || {};
  // 旧任务及未走完复核的扫描，跳过本轮时可能只有 last 里有最终人数。
  if (job.phase === 'waiting' && job.last?.mismatch && ['idle', 'cooldown'].includes(job.reason)) {
    const key = job.last.op === 'Following' ? 'following' : 'followers';
    audit = { ...audit, [key]: job.last.got, [key + 'Total']: job.last.total, [key + 'OK']: false };
  }
  const incremental = child?.incremental ?? audit.incremental ?? job.incremental;
  const at = job.startedAt || sum.at;
  put('nightAccount', '@' + job.handle);
  put('nightSince', at ? T('{t} 开始', { t: time(at) }) : '');
  put('nightElapsed', elapsed(job, now));
  put('nightRound', roundLabel(round));
  const current = stage(job, child, state, now, pauseText);
  $('nightStatus').dataset.tone = current.tone || 'live';
  put('nightStep', current.title);
  put('nightValue', current.value || '');
  put('nightDetail', current.detail || '');
  put('nightNote', current.note || '');
  $('nightNote').hidden = !current.note;
  const bar = $('nightProgress');
  bar.hidden = !current.progress;
  if (current.progress?.total) {
    bar.max = current.progress.total;
    bar.value = current.progress.got || 0;
  } else bar.removeAttribute('value');

  const reading = op => child?.op === op && !child.rechecking && !child.verifying && child.phase === 'running';
  const values = (op, key) => child?.op === op && child.phase !== 'checking' ?
    [child.got, child.total] : [audit[key], audit[key + 'Total']];
  put('nightMode', (child?.fallback || audit.fallback) ? T('已转完整扫描') : scanName(incremental));
  renderCounts('nightFollowing', values('Following', 'following'), audit.followingOK, reading('Following'), false, audit.endedAt);
  renderCounts('nightFollowers', values('Followers', 'followers'), audit.followersOK, reading('Followers'),
    incremental && audit.followersOK == null, audit.endedAt);
  const quality = audit.quality || child?.quality;
  put('nightFilter', T(quality === 'off' ? '已关闭' : quality === 'filter' ? '已开启' :
    quality === 'unknown' ? '无法确认' : child?.phase === 'checking' ? '检测中' : '待检测'),
    quality === 'off' ? 'good' : quality ? 'wait' : '');
  const rate = job.reason === 'rate' || scanReason(child) === 'scanRate';
  const limited = (sum.rateCount || 0) + (child?.audit?.rateCount || 0);
  put('nightRate', rate ? T('限流中') : limited ? T('累计 {n} 次', { n: limited }) : T('未触发'), rate ? 'wait' : 'good');
  put('nightScans', T('完整 {f} · 增量 {q}', { f: sum.full || 0, q: sum.quick || 0 }));
  put('nightFollows', sum.follow?.length || 0);
  put('nightUnfollows', sum.unfollow?.length || 0);
  put('nightSkipped', sum.skipped ?? job.skipped?.length ?? 0);
  put('nightFailed', sum.failed || 0);
  $('nightFailed').dataset.error = sum.failed ? 'yes' : 'no';

  // 日志只在有新记录、翻页、换任务或切换语言时更新，逐秒刷新不重建时间线。
  if (recent?.taskId !== job.taskId) limit = 30;
  // storage 推送的数组是新副本。记录只会追加并在满额时移除最早一条。
  const changed = (a, b) => a !== b && (a?.length !== b?.length || a?.at(-1)?.at !== b?.at(-1)?.at || a?.at(-1)?.type !== b?.at(-1)?.type);
  if (changed(recent?.events, job.events) || changed(recent?.child, child?.events) || recent?.locale !== locale() || recent?.taskId !== job.taskId) {
    recent = { taskId: job.taskId, events: job.events, child: child?.events, locale: locale() };
    const events = (recent.events || []).concat(recent.child || []);
    put('nightLogCount', T('{n} 条', { n: events.length }));
    const page = () => {
      drawEvents($('nightLog'), events.slice(-limit).reverse());
      $('nightMore').hidden = events.length <= limit;
    };
    page();
    $('nightMore').onclick = () => { limit += 30; page(); };
  }
}

export function resetIdle() {
  recent = null;
  $('nightLog').replaceChildren();
  for (const id of ['nightAccount', 'nightStep', 'nightDetail', 'nightNote', 'idleText', 'idleSumWhy', 'idleSumList', 'idleSumWho']) $(id).replaceChildren();
  $('nightMore').onclick = null;
  summaryEvents();
}
