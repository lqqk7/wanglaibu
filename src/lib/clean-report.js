import { sheet, ink, blue, red, muted, line } from './print.js';
import { todayStats } from './clean-stats.js';

const teal = '#137968';
const labels = en => en ? ['Follows & likes', 'Social invites', 'Custom rules'] : ['互关互赞', '报到交友', '自定义规则'];
const matched = d => d.mutual + d.social + d.custom;
const percent = n => +(n * 100).toFixed(1) + '%';

// 和其他分享图共用版心。只绘制当日汇总，不传入账号、规则或帖子信息。
export function printCleanReport(canvas, d, en) {
  const { text, box, header, footer, rule } = sheet(canvas);
  const total = matched(d);
  const locale = en ? 'en-US' : 'zh-CN';
  const num = n => n.toLocaleString(locale);
  const colors = [blue, teal, red], names = labels(en);
  const parts = [d.mutual, d.social, d.custom];
  header(en ? 'Clean timeline' : '今日清爽时间线', d.day);
  const figures = [num(d.seen), num(total), percent(d.seen ? total / d.seen : 0)];
  const titles = en ? ['Posts on Home', 'Matched', 'Match rate'] : ['首页刷到', '命中规则', '命中占比'];
  figures.forEach((value, i) => {
    const x = 60 + i * 366;
    if (i) box(x - 32, 169, 2, 126, line);
    text(titles[i], x, 178, 31, muted, { max: 320 });
    text(value, x - 3, 263, 88, i === 1 ? blue : ink, { weight: 800, max: 316 });
  });
  box(60, 341, 1080, 23, '#E2E6E9');
  let edge = 60;
  parts.forEach((n, i) => {
    const width = d.seen ? n / d.seen * 1080 : 0;
    box(edge, 341, width, 23, colors[i]);
    edge += width;
    const x = 60 + i * 366;
    box(x, 413, 17, 17, colors[i]);
    const countWidth = Math.min(104, num(n).length * 21);
    text(names[i], x + 29, 423, 26, ink, { max: 268 - countWidth });
    text(num(n), x + 313, 422, 34, colors[i], { weight: 750, align: 'right', max: countWidth });
  });
  rule(478);
  text(en ? 'On first view' : '首次刷到时', 60, 536, 30, muted);
  const shown = num(total - d.folded), folded = num(d.folded);
  text(en ? shown + ' marked   ·   ' + folded + ' collapsed' : '只标记 ' + shown + ' 条　·　收起 ' + folded + ' 条',
    1140, 536, 36, ink, { align: 'right', weight: 700, max: 810 });
  footer(en ? 'Unique Home posts visible ≥ 0.65 s while on' : '仅统计开启时首页可见满 0.65 秒的原帖，按帖去重');
}

export function cleanReport(en) {
  const box = document.createElement('details');
  box.className = 'cleanReport';
  const summary = document.createElement('summary');
  const labelsLine = document.createElement('p'), totalLine = document.createElement('p');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  const note = document.createElement('p');
  note.className = 'dim';
  note.textContent = en
    ? 'On X Home, each post or collapsed notice counts once per local day after 0.65 s in view. Paused time and ads are excluded. Only counts and local deduplication hashes are kept for the day.'
    : '仅统计开启期间的 X 首页。帖子或折叠条连续可见 0.65 秒才计入，同一原帖每天只算一次。跳过广告和暂停时段。本机只留当天计数与去重摘要。';
  const actions = document.createElement('div'), copy = document.createElement('button'), download = document.createElement('button');
  actions.className = 'cleanActions';
  copy.className = 'solid';
  copy.type = download.type = 'button';
  copy.textContent = en ? 'Copy image' : '复制图片';
  download.textContent = en ? 'Download PNG' : '下载图片';
  const status = document.createElement('p');
  status.className = 'dim';
  status.role = 'status';
  actions.append(copy, download);
  box.append(summary, totalLine, labelsLine, canvas, actions, status, note);
  let current;
  function draw() {
    if (box.open && current?.seen) printCleanReport(canvas, current, en);
  }
  box.ontoggle = draw;
  function show(value, enabled) {
    const d = todayStats(value);
    if (current?.seen !== d.seen) status.textContent = '';
    current = d;
    const total = matched(d);
    box.hidden = !enabled && !d.seen;
    canvas.hidden = actions.hidden = !d.seen;
    if (box.hidden || !d.seen) {
      status.textContent = '';
      canvas.width = 0;
      if (box.hidden) box.open = false;
    }
    summary.textContent = en ? 'Today · ' + d.seen + ' seen · ' + total + ' matched' :
      '今日刷到 ' + d.seen + ' · 命中 ' + total;
    const kinds = [d.mutual, d.social, d.custom];
    labelsLine.textContent = labels(en).map((name, i) => name + ' ' + kinds[i]).join(' · ');
    totalLine.textContent = en ? (total - d.folded) + ' marked · ' + d.folded + ' collapsed' :
      '只标记 ' + (total - d.folded) + ' 条 · 收起 ' + d.folded + ' 条';
    canvas.ariaLabel = [summary.textContent, totalLine.textContent, labelsLine.textContent].join(' · ');
    if (d.seen) summary.append(en ? ' · Share' : ' · 分享图');
    draw();
  }
  function active() {
    return box.isConnected && box.open && !box.hidden && todayStats(current).seen > 0;
  }
  copy.onclick = async () => {
    if (!active()) return;
    try {
      const blob = new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(), 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      if (active()) status.textContent = en ? 'Image copied.' : '图片已复制。';
    } catch {
      if (active()) status.textContent = en ? 'Could not copy. Try downloading.' : '复制失败，可改用下载图片。';
    }
  };
  download.onclick = () => {
    if (!active()) return;
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = 'wanglaibu-clean-' + current.day + '.png';
    link.click();
  };
  return { box, show };
}
