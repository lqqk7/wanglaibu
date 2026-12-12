import { social as printSocial } from './reports.js';
// 推友面板与个人页共用同一份本机记录口径。
import { orbitLayout, drawOrbit } from './orbit.js';
import * as db from './db.js';
import { dayOf } from './relations.js';
import { audience, bond, comebacks, commentReport, conversationLog, conversations, retentionReport, yearReport } from './social-data.js';

function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function button(cls, text, onclick) {
  const b = node('button', cls, text);
  b.type = 'button';
  b.onclick = onclick;
  return b;
}
const note = (text) => node('p', 'dim', text);
const language = (en) => (zh, english) => en ? english : zh;
const number = (v) => v == null ? '—' : v.toLocaleString('en-US');
const percent = (n, total) => total ? +(100 * n / total).toFixed(1) + '%' : '—';
function duration(t, days, minimum = false) {
  if (!days) return t('不足 1 天', 'Less than a day');
  const prefix = minimum ? t('至少 ', 'At least ') : '';
  return prefix + days + t(' 天', days === 1 ? ' day' : ' days');
}

function section(root, title, hint) {
  const box = node('div', 'social-section');
  box.append(node('h2', '', title));
  if (hint) box.append(note(hint));
  root.append(box);
  return box;
}
function line(parent, name, value) {
  const row = node('div', 'social-line');
  row.append(node('span', '', name), node('strong', '', value));
  parent.append(row);
}
function personRow(ctx, id, info, value) {
  const user = ctx.state.users[id];
  const b = button('social-person', '', () => ctx.openPerson(id));
  const content = node('span');
  content.append(node('strong', '', '@' + user.handle), node('small', '', info));
  b.append(content, node('b', '', value));
  return b;
}
function showRows(parent, items, render, t) {
  let offset = 0;
  const more = button('social-more', t('显示更多', 'Show more'), () => {
    more.remove();
    for (const item of items.slice(offset, offset + 10)) parent.append(render(item, offset++));
    if (offset < items.length) parent.append(more);
  });
  more.onclick();
}

// 用户展开时才绘制画布，分享前可检查图片内容。
function share(parent, ctx, kind, title, rows, period, chart) {
  const { t, copyImage, download, blobOf } = ctx;
  const box = node('details', 'social-share');
  const cv = node('canvas');
  cv.id = 'socialImage';
  cv.setAttribute('role', 'img');
  cv.ariaLabel = title + ' · ' + rows.map(([k, v]) => k + ' ' + v).join(' · ');
  const buttons = node('div', 'btns');
  buttons.append(
    button('', t('复制图片', 'Copy image'), () => copyImage(cv.id)),
    button('', t('下载图片', 'Download image'), async () => download(await blobOf(cv.id), title + '-' + dayOf(ctx.now) + '.png')),
  );
  box.append(node('summary', '', t('生成分享图', 'Create share card')), cv, buttons);
  box.ontoggle = () => {
    if (!box.open || !box.isConnected) return;
    const handle = ctx.me.handle ? '@' + ctx.me.handle + ' · ' : '';
    printSocial(cv, title, period, rows, handle + t('据本机记录', 'Local records only'), kind, chart);
  };
  parent.append(box);
}

function orbit(ctx, layout) {
  const { state, t } = ctx;
  const field = node('div', 'social-orbit');
  field.dataset.rings = layout.radii.length;
  field.style.setProperty('--planet-size', layout.size + '%');
  field.style.setProperty('--sun-size', layout.center + '%');
  field.append(node('strong', 'social-sun', t('我', 'Me')));
  for (const radius of layout.radii) {
    const ring = node('div', 'social-ring');
    ring.style.inset = (50 - radius) + '%';
    field.append(ring);
  }
  for (const { id, score, x, y } of layout.points) {
    const u = state.users[id];
    const point = button('social-planet', u.handle[0].toUpperCase(), () => ctx.openPerson(id));
    point.ariaLabel = point.title = '@' + u.handle + ' · ' + score;
    point.style.left = x + '%';
    point.style.top = y + '%';
    if (/^https:\/\/pbs\.twimg\.com\//.test(u.avatar)) {
      const img = node('img');
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      img.src = u.avatar;
      point.append(img);
    }
    field.append(point);
  }
  return field;
}

function radar(ctx, ranking) {
  const { t, root, state, log, now, orbitSettings, orbitKey } = ctx;
  const title = t('推友往来雷达', 'Connection radar');
  const box = section(root, title, t('越靠内越亲近，点头像查看往来。限定时间后，只计算这段时间有过回复的推友。', 'Closer contacts appear inside. Tap a profile for details. Date filters include only contacts with replies in that period.'));
  const controls = node('div', 'orbit-controls');
  function field(name, input) {
    const label = node('label', '', name);
    label.append(input);
    controls.append(label);
    return label;
  }
  function numeric(id, value, max) {
    const input = node('input');
    Object.assign(input, { type: 'number', min: 1, id, value, inputMode: 'numeric' });
    if (max) input.max = max;
    return input;
  }
  const limit = numeric('orbitLimit', orbitSettings.limit || '');
  limit.placeholder = t('不限', 'All');
  field(t('最多人数', 'People limit'), limit);
  const period = node('select');
  period.id = 'orbitPeriod';
  period.add(new Option(t('全部记录', 'All history'), '0'));
  for (const n of [7, 30, 90, 365]) period.add(new Option(t('近 ' + n + ' 天', 'Last ' + n + ' days'), n));
  period.add(new Option(t('自定义', 'Custom'), 'custom'));
  period.value = orbitSettings.period || '0';
  field(t('统计时间', 'Period'), period);
  const days = numeric('orbitDays', orbitSettings.days ?? 30, 365);
  const dayField = field(t('最近天数 (1–365，含今天)', 'Days (1–365, including today)'), days);
  const plot = node('div', 'orbit-plot');
  const total = note('');
  const shareBox = node('details', 'social-share');
  shareBox.id = 'orbitShare';
  const preview = node('div');
  shareBox.append(node('summary', '', t('生成雷达分享图', 'Share radar image')), preview);
  box.append(controls, total, plot, shareBox);
  let layout, range, request;
  async function renderImage() {
    request?.abort();
    preview.replaceChildren();
    if (!shareBox.open || shareBox.hidden) return;
    request = new AbortController();
    const canvas = node('canvas');
    canvas.id = 'orbitImage';
    canvas.ariaLabel = title + ' · ' + range;
    canvas.hidden = true;
    const status = note(t('正在生成图片…', 'Creating image…'));
    preview.append(status, canvas);
    const signal = request.signal;
    try {
      await drawOrbit(canvas, layout, ctx, range, signal);
      if (!canvas.isConnected) return;
      status.remove();
      canvas.hidden = false;
      const buttons = node('div', 'btns');
      const copy = button('', t('复制图片', 'Copy image'), () => ctx.copyImage(canvas.id));
      const save = button('', t('下载图片', 'Download image'), async () => {
        const blob = await ctx.blobOf(canvas.id);
        if (blob) ctx.download(blob, title + '-' + dayOf(now) + '.png');
      });
      copy.id = 'orbitCopy';
      save.id = 'orbitSave';
      buttons.append(copy, save);
      preview.append(buttons);
    } catch {
      status.textContent = t('图片生成失败，请收起后重试。', 'Could not create the image. Reopen to retry.');
    }
  }
  function update() {
    limit.value = +limit.value > 0 ? Math.max(1, Math.trunc(+limit.value)) : '';
    days.value = Math.min(365, Math.max(1, Math.trunc(+days.value || 1)));
    dayField.hidden = period.value !== 'custom';
    const span = dayField.hidden ? +period.value : +days.value;
    range = period.selectedOptions[0].text;
    if (span) {
      const start = new Date(now);
      start.setDate(start.getDate() + 1 - span);
      range = dayOf(start) + ' – ' + dayOf(now);
    }
    const rows = span ? conversations(state, log, now, span).ranking : ranking;
    const visible = limit.value ? rows.slice(0, +limit.value) : rows;
    total.textContent = t('雷达与分享图共 ' + visible.length + ' 人 · 留空显示全部', 'Shown and shared: ' + visible.length + ' · Leave blank for all');
    shareBox.hidden = !visible.length;
    plot.replaceChildren();
    if (visible.length) {
      layout = orbitLayout(visible);
      const field = orbit(ctx, layout);
      if (layout.radii.length > 5) {
        field.style.minWidth = Math.ceil(2400 / layout.size) + 'px';
        plot.tabIndex = 0;
        plot.ariaLabel = t('滚动查看完整雷达', 'Scroll to explore the radar');
      } else {
        plot.removeAttribute('tabindex');
        plot.removeAttribute('aria-label');
      }
      plot.append(field);
      plot.scrollLeft = (plot.scrollWidth - plot.clientWidth) / 2;
      plot.scrollTop = (plot.scrollHeight - plot.clientHeight) / 2;
    } else {
      plot.append(note(span ? t('这段时间没有回复记录，试试更长的时段。', 'No replies in this period. Try a longer range.') :
        t('扫描名册后，在「在火」开启记录，积累互动。', 'Scan your contacts and turn on recording in Hot to collect replies.')));
    }
    renderImage();
  }
  shareBox.ontoggle = renderImage;
  controls.onchange = () => {
    update();
    Object.assign(orbitSettings, { limit: +limit.value, period: period.value, days: +days.value });
    chrome.storage.local.set({ [orbitKey]: orbitSettings });
  };
  update();
}

function friends(ctx) {
  const { root, t, state, log, now } = ctx;
  const { ranking, quiet } = conversations(state, log, now);
  radar(ctx, ranking);
  const rank = section(root, t('亲密度排行榜', 'Closest contacts'), t('只看名册中的人。每条回复 1 分，每对双向回复加 2 分，每个互动日加 3 分，互关每满 30 天加 1 分，最多加 12 分。', 'Roster only. One point per reply, two extra per pair exchanged, three per active day and one per 30 days of mutual following, up to 12 for duration.'));
  if (ranking.length) {
    const closest = ranking.slice(0, 5);
    share(rank, ctx, 'ranking', t('我的推友亲密榜', 'My closest contacts'), closest.map((r) =>
      ['@' + state.users[r.id].handle, t(r.days + ' 天互动  ·  ' + r.score + ' 分', r.days + ' active days  ·  ' + r.score + ' pts')]), dayOf(now), closest.map((r) => r.score));
    showRows(rank, ranking, (r) => personRow(ctx, r.id,
      t('我回 ' + r.sent + ' · TA 回 ' + r.received + ' · ' + r.days + ' 天', 'Sent ' + r.sent + ' · Received ' + r.received + ' · ' + r.days + ' days'),
      t(number(r.score) + ' 分', number(r.score) + ' pts')), t);
  } else rank.append(note(t('还没有分数。', 'No scores yet.')));
  const missing = section(root, t('那些年错过的人', 'Out of touch'), t('至少 3 天有过往来，近 30 天没记到新的回复。', 'Replies on at least three days, with none recorded in the last 30 days.'));
  if (!quiet.length) missing.append(note(t('暂无符合条件的推友。', 'No contacts match.')));
  showRows(missing, quiet, (r) => personRow(ctx, r.id, t('上次往来 ', 'Last seen ') + dayOf(r.last), t(r.days + ' 天', r.days + ' days')), t);
  const bounce = section(root, t('反复横跳榜', 'Back and forth'), t('只计已确认的取关。最长关注时长按有记录的关注段估算。', 'Confirmed departures only. Durations use observed follow periods.'));
  const bouncers = comebacks(state, now);
  if (!bouncers.length) bounce.append(note(t('还没记到取关后回来的人。', 'No recorded returns yet.')));
  showRows(bounce, bouncers, (r) => personRow(ctx, r.id,
    t('取关 ' + r.outs + ' 次 · 回来 ' + r.backs + ' 次', r.outs + ' departures · ' + r.backs + ' returns'),
    t('最长 ', 'Longest · ') + duration(t, r.longest)), t);
}

function audiencePage(ctx) {
  const { root, t, state, now } = ctx;
  const mix = section(root, t('粉丝成分', 'Follower profile'), t('各项按有对应资料的粉丝计算，可重叠。零发帖仅代表公开帖数为 0。', 'Each category counts followers with available data. Categories overlap. Zero posts refers to the public count.'));
  const labels = [
    t('蓝 V', 'Blue check'), t('大 V · 粉丝过万', '10K+ followers'), t('零发帖', 'Zero posts'),
    t('注册不足 30 天', 'Under 30 days old'), t('标记为同行', 'Tagged peer'),
  ];
  audience(state, now).forEach(({ total, count }, i) => {
    line(mix, labels[i], total ? number(count) + ' / ' + number(total) + ' · ' + percent(count, total) : t('暂无资料', 'No data'));
    const meter = node('div', 'social-track');
    const fill = node('div');
    fill.style.width = (total ? count / total * 100 : 0) + '%';
    meter.append(fill);
    mix.append(meter);
  });
  const report = retentionReport(state);
  const box = section(root, t('粉丝留存', 'Follower retention'),
    t('按首次发现关注的日期分组。满 7 天后首次能确认的完整扫描中，仍连续关注才计为留存。重复关注分段计，待确认者暂不计。', 'Grouped by observed follow date. The first conclusive full scan after seven days checks uninterrupted follows. Rejoins count separately. Pending cases are excluded.'));
  const ratio = (row) => row.total ? number(row.kept) + ' / ' + number(row.total) + ' · ' + percent(row.kept, row.total) : '—';
  if (report.total) {
    line(box, t('整体留存', 'Overall'), ratio(report));
    if (report.best) line(box, t('最高留存日', 'Highest retention'), report.best.day + ' · ' + percent(report.best.kept, report.best.total));
    box.append(note(t('蓝 V 和是否回关均以复查时的状态分组。', 'Blue checks and follow-backs are grouped by their status at the check.')));
    const groups = [t('蓝 V', 'Blue check'), t('非蓝 V', 'No blue check'), t('已回关', 'Followed back'), t('未回关', 'Not followed back')];
    report.groups.forEach((r, i) => line(box, groups[i], ratio(r)));
    box.append(node('h3', '', t('每日新增 · 留存 / 已复查', 'Cohorts · Retained / checked')));
    showRows(box, report.cohorts, (row) => {
      const group = node('div');
      line(group, row.day, ratio(row));
      group.append(note(t('最晚在第 ' + row.maxDays + ' 天复查', 'Last check after ' + row.maxDays + ' days')));
      return group;
    }, t);
  } else box.append(note(t('还没有复查结果。发现新粉丝满 7 天后，再进行完整扫描。', 'No results yet. Run a full scan seven days after finding new followers.')));
  const early = section(root, t('24 小时内取关', 'Departures within 24 hours'), t('按本机发现关注与取关的时间差统计。', 'Based on the time between observed changes.'));
  const brief = report.early.filter((r) => state.users[r.id]);
  if (!brief.length) early.append(note(t('未发现符合条件的账号。', 'No matches recorded.')));
  showRows(early, brief, (r) => personRow(ctx, r.id, dayOf(r.at), t('约 ', 'About ') + Math.ceil((r.end - r.at) / 36e5) + t(' 小时', ' h')), t);
}

function comments(ctx) {
  const { root, t, me, posts, now, state } = ctx;
  const data = commentReport(posts, me.viewerId, now);
  const { monthly, byPerson, commentAverage, originalAverage, originalCount, originalBest } = data;
  const summary = section(root, t('我的回复值多少', 'Reply performance'), t('近 30 天本机记到且有曝光数据的帖子，含引用。曝光以最近一次刷到时为准。', 'Posts recorded locally over 30 days, including quotes. Only posts with view counts qualify. Counts reflect the last observation.'));
  line(summary, t('回复平均曝光', 'Avg. views per reply') + ' · ' + data.comments.length, number(commentAverage));
  line(summary, t('发帖平均曝光', 'Avg. views per post') + ' · ' + originalCount, number(originalAverage));
  if (originalBest != null) line(summary, t('超过最高发帖曝光的回复', 'Replies beating your top post'), number(data.comments.filter((p) => p.views > originalBest).length));
  if (!data.comments.length) {
    summary.append(note(t('开启「在火」记录，再浏览自己发出的回复。', 'Enable recording in Hot, then browse your replies.')));
    return;
  }
  if (monthly.length) {
    const viewsByDay = Array(new Date(now).getDate()).fill(null);
    for (const post of monthly) {
      const index = new Date(post.postedAt).getDate() - 1;
      viewsByDay[index] = (viewsByDay[index] ?? 0) + post.views;
    }
    share(summary, ctx, 'comments', t('本月最佳评论员', 'My replies this month'), [
      [t('已记录的回复', 'Replies recorded'), number(monthly.length)],
      [t('回复总曝光', 'Total reply views'), number(data.monthViews)],
      [t('单条最高曝光', 'Top reply views'), number(monthly[0].views)],
      [t('最佳回复日期', 'Top reply date'), dayOf(monthly[0].postedAt)],
    ], dayOf(now).slice(0, 7), viewsByDay);
  }
  const authors = new Map(posts.filter((p) => p.viewerId === me.viewerId).map((p) => [p.uid, p.handle]));
  const target = (id) => state.users[id]?.handle || authors.get(id);
  const people = section(root, t('回复谁获得的曝光最多', 'Views by recipient'), t('按总曝光排序。只计能确认回复对象的记录。', 'Ranked by total views. Only identifiable recipients count.'));
  if (!byPerson.length) people.append(note(t('暂时没有可识别的对象。', 'No identified recipients yet.')));
  showRows(people, byPerson, (r) => {
    const sub = t(r.count + ' 条 · 平均 ' + number(r.average), r.count + ' replies · Avg. ' + number(r.average));
    if (state.users[r.id]) return personRow(ctx, r.id, sub, number(r.views));
    const row = node('div', 'social-person');
    const text = node('span');
    const a = node('a', '', target(r.id) ? '@' + target(r.id) : 'X · ' + r.id);
    a.href = 'https://x.com/i/user/' + encodeURIComponent(r.id);
    a.target = '_blank';
    a.rel = 'noreferrer';
    text.append(a, node('small', '', sub));
    row.append(text, node('b', '', number(r.views)));
    return row;
  }, t);
  const rank = section(root, t('评论曝光排行榜', 'Top replies'));
  showRows(rank, data.comments, (p) => {
    const entry = node('a', 'social-comment');
    entry.href = 'https://x.com/i/status/' + encodeURIComponent(p.id);
    entry.target = '_blank';
    entry.rel = 'noreferrer';
    const author = target(p.replyTo);
    entry.append(node('strong', '', number(p.views) + t(' 曝光', ' views')),
      node('small', '', dayOf(p.postedAt) + (author ? ' · @' + author : '')),
      node('span', '', p.text || t('打开回复', 'Open reply')));
    return entry;
  }, t);
}

function annual(ctx) {
  const { root, t, log, state, now } = ctx;
  const title = t('年度往来报告', 'Year in review');
  const box = section(root, title, t('按本机保留的记录统计。起始日期取当年最早的记录，关注变化最多保留最近 5,000 条。', 'Based on local records from the earliest available date in each year. Up to 5,000 recent relationship changes are retained.'));
  const picker = node('select');
  picker.ariaLabel = t('报告年份', 'Report year');
  const current = new Date(now).getFullYear();
  const years = new Set([current]);
  for (const r of [...state.events, ...state.history, ...log]) years.add(new Date(r.at).getFullYear());
  for (const at of Object.values(state.met)) years.add(new Date(at).getFullYear());
  for (const year of [...years].filter((y) => y >= 2006 && y <= current).sort((a, b) => b - a)) picker.add(new Option(String(year), year));
  const body = node('div', 'social-year');
  box.append(picker, body);
  picker.onchange = () => {
    const data = yearReport(state, log, now, Number(picker.value));
    body.replaceChildren();
    if (!data.from) {
      body.append(note(t('这一年还没有往来记录。', 'No records for this year.')));
      return;
    }
    const period = dayOf(data.from) + ' – ' + dayOf(data.end);
    body.append(node('strong', '', period));
    const who = (id) => state.users[id]?.handle ? '@' + state.users[id].handle : 'X · ' + id;
    const rows = [
      [t('新关注 / 取关', 'Follows / departures'), '+' + number(data.gained) + ' / −' + number(data.lost)],
      [t('双方回复合计', 'Replies exchanged'), number(data.replies)],
    ];
    if (data.first) rows.push([t('最早扫到的推友', 'First contact scanned'), who(data.first[0]) + ' · ' + dayOf(data.first[1])]);
    if (data.longest) rows.push([t('当前最长互关', 'Longest current mutual'), who(data.longest[0]) + ' · ' + duration(t, data.longest[1], true)]);
    if (data.contact) rows.push([t('最常聊天', 'Most replies'), who(data.contact[0]) + ' · ' + number(data.contact[1])]);
    if (data.peak) rows.push([t('净增最多的一天', 'Best growth day'), data.peak[0] + ' · +' + number(data.peak[1])]);
    for (const [label, value] of rows) line(body, label, value);
    share(body, ctx, 'annual', picker.value + ' · ' + title, rows, period);
  };
  picker.onchange();
}

const views = { friends, audience: audiencePage, comments, year: annual };
let activeTab = 'friends';
let socialRequest = 0;
let bondRequest = 0;

async function readLog(viewerId, now, id) {
  const [received, sent, posts] = await Promise.all([
    id ? db.repliesFrom(viewerId, id) : db.repliesSince(viewerId, 0),
    db.sentReplies(viewerId), db.allPosts(viewerId),
  ]);
  const log = conversationLog(viewerId, [...received, ...sent], posts, now);
  return { log: id ? log.filter((r) => r.uid === id) : log, posts };
}

export async function renderSocial(options) {
  const { me, en } = options;
  const request = ++socialRequest;
  const panel = document.getElementById('social');
  const t = language(en);
  const top = node('header', 'top');
  const title = node('h1', '', t('推友', 'Connections'));
  title.tabIndex = -1;
  top.append(title);
  const tabs = node('div', 'social-tabs');
  const root = node('div');
  const now = Date.now();
  panel.replaceChildren(top, tabs, root);
  if (!me?.viewerId) {
    root.append(node('p', 'empty', t('请先登录 X。', 'Sign in to X first.')));
    return;
  }
  root.append(node('p', 'empty', t('正在读取本机记录…', 'Reading local records…')));
  const orbitKey = 'orbit_' + me.viewerId;
  let records, stored;
  try {
    [records, stored] = await Promise.all([readLog(me.viewerId, now), chrome.storage.local.get(orbitKey)]);
  } catch {
    if (request === socialRequest) root.replaceChildren(node('p', 'empty', t('读取本机记录失败，请重新打开侧边栏。', 'Could not read local records. Reopen the side panel.')));
    return;
  }
  if (request !== socialRequest || !root.isConnected) return;
  const ctx = { ...options, ...records, root, now, t, orbitKey, orbitSettings: stored[orbitKey] || {} };
  const select = (name) => {
    activeTab = name;
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.social === name));
    root.replaceChildren();
    views[name](ctx);
    root.append(node('p', 'social-foot', t('互动只统计本机收录的回复，关闭记录或未刷到的内容会有缺失。', 'Only locally recorded replies count. Unseen replies and periods without recording may be missing.')));
  };
  const labels = { friends: t('往来', 'People'), audience: t('粉丝', 'Followers'), comments: t('回复', 'Replies'), year: t('年度', 'Year') };
  for (const [key, text] of Object.entries(labels)) {
    const tab = button('', text, () => select(key));
    tab.dataset.social = key;
    tabs.append(tab);
  }
  select(activeTab);
}

export async function renderBond(container, { me, state, en, id }) {
  const request = ++bondRequest;
  container.replaceChildren();
  if (!me?.viewerId || !state.users[id]) return;
  const now = Date.now();
  const t = language(en);
  let records;
  try {
    records = await readLog(me.viewerId, now, id);
  } catch {
    if (request === bondRequest) container.append(note(t('未能读取互动记录。', 'Could not read interactions.')));
    return;
  }
  if (request !== bondRequest) return;
  const row = conversations(state, records.log, now).people.get(id);
  const info = bond(state, id, row, now);
  const box = node('div', 'social-bond');
  box.append(node('strong', '', t('缘分测试', 'Our connection')));
  if (info.days != null) line(box, t('首次相遇至今', 'Since first record'), duration(t, info.days));
  const order = { me: t('你先关注', 'You followed first'), them: t('TA 先关注', 'They followed first') };
  line(box, t('关注顺序', 'Follow order'), order[info.leader] || t('无法判断', 'Unknown'));
  if (row?.mutual != null) line(box, t('互相关注', 'Mutual follow'), duration(t, row.mutual, true));
  if (row?.first) {
    line(box, t('最早记录到的回复', 'First recorded reply'), dayOf(row.first));
    line(box, t('你回复 / TA 回复', 'Sent / received'), number(row.sent) + ' / ' + number(row.received));
    line(box, t('有来往的日子', 'Active days'), t(row.days + ' 天', row.days + ' days'));
  } else box.append(note(t('本机还没有记到双方的回复。', 'No replies recorded for this contact.')));
  if (row?.score) line(box, t('亲密度', 'Closeness'), number(row.score));
  container.append(box);
}
