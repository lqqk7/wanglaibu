import { t as T, locale } from './i18n.js';
import { sheet, ink, blue, red, line, muted, paper } from './print.js';

const num = (v) => v.toLocaleString(locale());
const signed = (v) => (v < 0 ? '−' : v > 0 ? '+' : '') + num(Math.abs(v));
const changeColor = (v) => v < 0 ? red : v > 0 ? blue : ink;
const center = { align: 'center', weight: 700 };
const strong = { weight: 700 };

// 独立报表和拼图复用同一个版心，身份信息只在外层按打码开关传入。
export function printReport(canvas, sections, footer, cover) {
  const page = sheet(canvas, cover ? 200 + sections.length * 570 : 675);
  const { c, text, header, rule } = page;
  if (cover) header(cover.title, cover.side);
  sections.forEach(({ title, side, draw }, i) => {
    const y = 122 + i * 570;
    if (cover) {
      if (i) rule(y, 60, 1080, ink, 3);
      text(String(i + 1).padStart(2, '0'), 60, y + 49, 37, red, { serif: true, weight: 700 });
      text(title, 129, y + 51, 40, ink, { weight: 700, max: 570 });
      text(side, 1140, y + 51, 28, muted, { align: 'right', max: 415 });
      rule(y + 94);
    } else header(title, side);
    c.save();
    c.translate(0, y + (cover ? 95 : 0));
    draw(page);
    c.restore();
  });
  page.footer(footer);
}

export function daily({ text, box, rule }, d, { metrics, progress, fmt, dayName }) {
  const many = d.days.length > 1;
  const end = progress ? 246 : 305;
  const start = many ? 60 : 600;
  const align = many ? 'left' : 'center';
  text(T('曝光'), start, many ? 47 : 50, 32, muted, { align });
  text(num(d.views), start - (many ? 5 : 0), end / 2 + (many ? 0 : 24), many ? 112 : 138, blue,
    { weight: 800, max: many ? 490 : 1060, align });
  if (many) {
    text(T('近 {d} 天共 {n}', { d: d.days.length, n: num(d.week.views) }), 60, end - 39, 28, muted, { max: 482 });
    const max = Math.max(1, ...d.days.map((r) => r.views));
    const step = 560 / d.days.length;
    const base = end - 56;
    for (const part of [0, 0.5, 1]) rule(base - (base - 58) * part, 580, 560, line, 1.5);
    d.days.forEach((r, i) => {
      const last = r.day === d.day;
      const x = 580 + step * (i + 0.5);
      const h = (r.views / max) * (base - 58);
      const width = Math.min(78, step * 0.58);
      box(x - width / 2, base - h, width, h, last ? blue : '#95B1E8');
      const label = { align: 'center', max: step - 5, weight: last ? 750 : 500 };
      text(fmt(r.views), x, base - h - 21, 22, last ? blue : ink, label);
      text(dayName(r.day), x, base + 28, 22, last ? blue : muted, label);
    });
  }
  rule(end);
  const step = 1080 / metrics.length;
  const band = progress ? 128 : 167;
  metrics.forEach(([name, value], i) => {
    const x = 60 + step * (i + 0.5);
    if (i) box(x - step / 2, end + 25, 2, band - 50, line);
    text(T(name), x, end + band / 2 - 24, 26, muted, { align: 'center', max: step - 14 });
    text(value, x, end + band / 2 + 23, 46, name === '涨粉' ? changeColor(d.net) : ink, { ...center, max: step - 20 });
  });
  if (progress) {
    rule(end + band);
    text(progress.label, 60, 413, 27, ink, { max: 1080 });
    box(60, 445, 1080, 10, '#DCE2EB');
    box(60, 445, 1080 * progress.done, 10, blue);
  }
}

function movement({ text, rule, box }, label, added, lost, width, height) {
  const net = added - lost;
  text(label, 60, 54, 32, muted, { max: width });
  text(signed(net), 55, height * 0.4, Math.min(146, width * 0.34), changeColor(net), { weight: 800, max: width });
  const y = height * 0.65;
  rule(y, 60, width);
  box(60 + width / 2, y + 27, 2, height - y - 54, line);
  for (const [i, name, value, color] of [[0, '来了', added, blue], [1, '走了', lost, red]]) {
    const x = 60 + width * (i + 0.5) / 2;
    text(T(name), x, y + (height - y) / 2 - 24, 26, muted, { align: 'center', max: width / 2 - 15 });
    text(num(value), x, y + (height - y) / 2 + 22, 46, color, { ...center, max: width / 2 - 15 });
  }
}

export function week(page, w, days, top) {
  const { text, box, rule } = page;
  movement(page, T('近 7 天净增'), w.in, w.out, 415, 374);
  const peak = Math.max(1, ...days.flatMap((d) => [d.in, d.out]));
  const step = 590 / days.length;
  rule(168, 550, 590, muted);
  days.forEach((d, i) => {
    const x = 550 + step * (i + 0.5);
    for (const [sign, value, color] of [[-1, d.in, blue], [1, d.out, red]]) {
      const length = value * 105 / peak;
      box(x - 23, 169, 46, sign * length, color);
      if (value) text(num(value), x, 169 + sign * (length + 22), 24, color, { ...center, max: step - 6 });
    }
    if (!d.in && !d.out) text('0', x, 145, 23, muted, center);
    text((new Date(d.at).getMonth() + 1) + '/' + new Date(d.at).getDate(), x, 337, 23, muted, center);
  });
  rule(374);
  text(top || T('近 7 天暂无回复记录'), 60, 425, 32, top ? ink : muted, { weight: 600 });
}

export function month(page, m, who, includeName) {
  const { text, rule } = page;
  movement(page, T('本月净增'), m.in, m.out, 415, 374);
  text(T('最常串门'), 550, 55, 32, ink, strong);
  if (!m.tops.length) text(T('本月还没记到回复记录'), 550, 200, 28, muted, { max: 590 });
  m.tops.forEach(({ u, n }, i) => {
    const y = 133 + i * 88;
    rule(y - 43, 550, 590);
    text('0' + (i + 1), 550, y, 33, i ? muted : red, { serif: true, weight: 700 });
    text(who(u), 620, y + 2, 34, ink, { weight: 650, max: 372 });
    text(T('{n} 次', { n: num(n) }), 1140, y + 2, 33, blue, { align: 'right', weight: 700, max: 133 });
  });
  rule(374);
  text(T('本月回头客：{n} 人', { n: num(m.bounced) }), 60, 425, 31, ink, { weight: 600, max: 465 });
  if (includeName && m.bouncerTop) text(T('代表人物：{who}', { who: who(m.bouncerTop) }), 1140, 425, 29, muted, { align: 'right', max: 590 });
}

export function heat(page, cells) {
  const { text, box, rule } = page;
  const active = cells.filter((d) => !d.future);
  const sum = (key) => active.reduce((v, d) => v + d[key], 0);
  movement(page, T('近 16 周净增'), sum('in'), sum('out'), 320, 392);
  const colors = [red, '#E48971', '#F1C6B6', '#E1E3E1', '#B6CEF6', '#648EDF', blue];
  const step = 41, x0 = 488, y0 = 78;
  for (const [row, day] of [[0, '一'], [2, '三'], [4, '五']]) {
    text(T(day), x0 - 15, y0 + row * step + 18, 22, muted, { align: 'right' });
  }
  let lastMonth, lastX = -Infinity;
  cells.forEach((d, i) => {
    const x = x0 + Math.floor(i / 7) * step, y = y0 + i % 7 * step;
    if (!(i % 7)) {
      const month = new Date(d.at).toLocaleDateString(locale(), { month: 'short' });
      if (month !== lastMonth && x - lastX > 60) {
        text(month, x + 17, 47, 23, muted, center);
        lastMonth = month;
        lastX = x;
      }
    }
    if (!d.future) box(x, y, 35, 35, colors[d.level + 3]);
  });
  rule(392);
  text(T('掉粉'), 60, 433, 26, red, strong);
  text(T('净增'), 1140, 433, 26, blue, { align: 'right', weight: 700 });
  ['≤−6', '−5~−3', '−2~−1', '0', '+1~+2', '+3~+5', '≥+6'].forEach((label, i) => {
    const x = 166 + 126 * i;
    box(x, 420, 24, 24, colors[i]);
    text(label, x + 31, 433, 24, ink, { max: 86 });
  });
}


// 两枚交叠的印刷圆环，交叉处一上一下。
function linkedRings(c) {
  c.save();
  c.translate(906, 359);
  c.rotate(-Math.PI / 5);
  function ring(x, color, start = 0, end = 2 * Math.PI) {
    for (let i = -1; i <= 11; i++) {
      c.beginPath();
      c.arc(x, 0, i < 0 ? 115 : 82 + 6 * i, start, end);
      c.strokeStyle = i < 0 ? paper : color;
      c.lineWidth = i < 0 ? 80 : 3;
      c.stroke();
    }
  }
  ring(-72, blue);
  ring(72, red);
  ring(-72, blue, -1.6, -0.05);
  c.restore();
}

export function anniversary(canvas, { head, date, pair, big, sub, note, name }) {
  const { c, header, text, rule, footer } = sheet(canvas);
  header(head, date);
  linkedRings(c);
  text(pair, 60, 193, 36, ink, { weight: 700, max: 590 });
  text(name, 60, 249, 28, muted, { max: 590 });
  text(big, 54, 373, 114, blue, { weight: 800, max: 580, serif: true });
  rule(474, 60, 560);
  text(sub, 60, 531, 29, ink, { max: 600 });
  footer(note);
}

// 三种推友报告共用标题和落款，分别突出亲密度、总曝光和年度往来。
export function social(canvas, title, period, rows, source, kind, chart) {
  const { header, footer, text, rule, box } = sheet(canvas);
  header(title, period);
  footer(source);
  if (kind === 'ranking') {
    const step = Math.min(125, 445 / rows.length);
    const start = 360 - step * (rows.length - 1) / 2;
    rows.forEach(([key, value], i) => {
      const y = start + step * i;
      if (i) rule(y - step / 2);
      text(String(i + 1).padStart(2, '0'), 60, y, 45, i ? muted : red, { serif: true, weight: 700 });
      text(key, 146, y, 35, ink, { weight: 700, max: 377 });
      box(552, y - 7, 203, 14, '#DEE5ED');
      box(552, y - 7, 203 * chart[i] / chart[0], 14, blue);
      text(value, 1140, y + 1, 29, ink, { align: 'right', max: 363, weight: 600 });
    });
  } else if (kind === 'comments') {
    const peak = Math.max(...chart);
    const showChart = peak > 0 && chart.filter((n) => n != null).length > 1;
    const align = showChart ? 'left' : 'center';
    text(rows[1][0], showChart ? 60 : 600, 193, 33, muted, { align });
    text(rows[1][1], showChart ? 54 : 600, 310, 132, blue, { weight: 800, align, max: showChart ? 505 : 1080 });
    if (showChart) {
      const step = 529 / chart.length;
      const width = Math.min(step * 0.72, 55);
      text(T('按回复发布日期汇总曝光'), 611, 185, 25, muted);
      rule(355, 611, 529);
      chart.forEach((value, i) => {
        const x = 611 + step * (i + 0.5);
        const h = value * 129 / peak;
        if (value != null) box(x - width / 2, 355 - h, width, h, value === peak ? blue : '#92AFE6');
        if (i === 0 || i === chart.length - 1 || ((i + 1) % 5 === 0 && i < chart.length - 3)) {
          text(String(i + 1), x, 384, 22, muted, center);
        }
      });
    }
    rule(429);
    [rows[0], rows[2], rows[3]].forEach(([key, value], i) => {
      const x = 60 + 360 * i;
      if (i) box(x, 465, 2, 95, line);
      text(key, x + 180, 481, 27, muted, { align: 'center', max: 340 });
      text(value, x + 180, 539, 45, ink, { ...center, max: 340 });
    });
  } else {
    const end = rows.length === 2 ? 597 : 332;
    const middle = (122 + end) / 2;
    box(599, 158, 2, end - 194, line);
    rows.slice(0, 2).forEach(([name, score], i) => {
      const x = 330 + 540 * i;
      text(name, x, middle - 49, 29, muted, { align: 'center', max: 490 });
      text(score, x, middle + 32, 75, i ? blue : ink, { ...center, max: 494 });
    });
    if (rows.length === 2) return;
    const step = Math.min(85, 265 / (rows.length - 2));
    rows.slice(2).forEach(([key, value], i) => {
      const y = end + i * step;
      rule(y);
      text(key, 60, y + step / 2, 28, muted, { max: 350 });
      text(value, 1140, y + step / 2, 31, ink, { weight: 650, align: 'right', max: 706 });
    });
  }
}
