import { dayOf } from './relations.js';
import { sheet, ink, muted, blue, red, line, paper } from './print.js';

// 侧栏按钮和分享图使用同一套圆心、半径与头像位置，单位为画幅百分比。
const layouts = [
  { radii: [36], size: 24, center: 28 },
  { radii: [22, 41], size: 16, center: 20 },
  { radii: [17, 31, 43.6], size: 12, center: 16 },
  { radii: [13, 24, 35, 45], size: 9.4, center: 13 },
  { radii: [11, 19.6, 28.2, 36.8, 45.4], size: 7.8, center: 11 },
];

export function orbitLayout(rows) {
  // 每圈容纳 4、8、12… 人。超过五圈时按实际人数等距扩展。
  const rings = Math.max(1, Math.ceil((Math.sqrt(1 + 2 * rows.length) - 1) / 2));
  const gap = 50 / (rings + 0.8);
  const layout = layouts[rings - 1] || {
    radii: Array.from({ length: rings }, (_, i) => gap * (i + 1.2)),
    size: gap * 0.88,
    center: gap * 1.25,
  };
  const points = [];
  for (const [level, radius] of layout.radii.entries()) {
    const ring = rows.slice(points.length, points.length + 4 * (level + 1));
    ring.forEach((row, i) => {
      const angle = (i / ring.length - 0.25) * Math.PI * 2 + (level % 2 ? Math.PI / ring.length : 0);
      points.push({ ...row, x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle), level });
    });
  }
  return { ...layout, points };
}

async function loadAvatar(url, signal) {
  if (!/^https:\/\/pbs\.twimg\.com\//.test(url)) return null;
  try {
    // 普通跨域 img 绘入画布后可能禁止导出，仅读取浏览器允许访问的图片。
    const timeout = AbortSignal.timeout(8000);
    const res = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.any([signal, timeout]) });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.size > 4 * 1024 * 1024) return null;
    return await createImageBitmap(blob, { resizeWidth: 256, resizeHeight: 256 });
  } catch {
    return null;
  }
}

export async function drawOrbit(canvas, layout, ctx, period, signal) {
  const { t, state, me } = ctx;
  const { points, radii, size, center } = layout;
  const profiles = points.map((p) => state.users[p.id]);
  // 名单同时扩列和增行，避免大名单使画布高度超过浏览器的可编码范围。
  const columns = points.length === 4 ? 2 : Math.min(points.length, Math.max(3, Math.ceil(Math.sqrt(points.length / 16))));
  const unit = Math.min(1, 3 / columns);
  const rowHeight = 54 * unit;
  const listTop = 1372;
  const height = listTop + rowHeight * Math.ceil(points.length / columns) + 98;
  const density = Math.min(1 / unit, 2.25);
  const { c, text, rule, header, footer } = sheet(canvas, height, 1.2 * density);
  header(t('推友往来雷达', 'My connection radar'), period);
  text(me.handle ? '@' + me.handle : t('我', 'Me'), 60, 173, 36, blue, { weight: 700, max: 630 });
  text(t(points.length + ' 位推友', points.length === 1 ? '1 contact' : points.length + ' contacts'),
    1140, 173, 32, ink, { weight: 700, align: 'right', max: 430 });

  function circle(x, y, radius, fill) {
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    if (fill) { c.fillStyle = fill; c.fill(); }
  }
  // 外圈刻度作为方位参照，头像位置与侧栏相同。
  const cx = 600, cy = 746, scale = 10.2;
  c.save();
  c.translate(cx, cy);
  c.strokeStyle = muted;
  c.lineWidth = 1.5;
  for (const radius of radii) {
    circle(0, 0, radius * scale);
    c.stroke();
  }
  c.strokeStyle = line;
  circle(0, 0, 514);
  c.stroke();
  for (let i = 0; i < 120; i++) {
    const axis = i % 30 === 0, major = i % 5 === 0;
    c.beginPath();
    c.moveTo(0, -519);
    c.lineTo(0, axis ? -539 : major ? -534 : -526);
    c.lineWidth = axis ? 5 : major ? 3 : 1.5;
    c.strokeStyle = axis ? red : major ? ink : muted;
    c.stroke();
    c.rotate(Math.PI / 60);
  }
  c.restore();
  const sun = center * scale / 2;
  circle(cx, cy, sun, blue);
  circle(cx, cy, sun * 0.94, paper);
  circle(cx, cy, sun * 0.87, blue);
  const centered = { align: 'center', weight: 700 };
  text(t('我', 'Me'), cx, cy, Math.min(78, sun * 0.88), paper, { ...centered, serif: true });

  const r = size * scale / 2;
  const badge = Math.min(27, r * 0.36);
  async function drawPoint(i) {
    const { x, y } = points[i];
    const image = await loadAvatar(profiles[i].avatar, signal);
    if (signal.aborted || !canvas.isConnected) {
      image?.close();
      return;
    }
    const px = cx + (x - 50) * scale, py = cy + (y - 50) * scale;
    const color = i === 0 ? red : ink;
    circle(px, py, r, color);
    circle(px, py, r - Math.min(2, r * 0.06), paper);
    if (image) {
      c.save();
      circle(px, py, r - Math.min(6, r * 0.12));
      c.clip();
      c.drawImage(image, px - r, py - r, r * 2, r * 2);
      c.restore();
      image.close();
    } else {
      text(profiles[i].handle.slice(0, 2).toUpperCase(), px, py, r * 0.68, color, centered);
    }
    const bx = px + 0.53 * r, by = py + 0.53 * r;
    circle(bx, by, badge + Math.min(2, badge * 0.12), paper);
    circle(bx, by, badge, color);
    text(String(i + 1), bx, by, 1.13 * badge, paper, { ...centered, max: badge * 1.68 });
  }
  // 只保留正在绘制的几张位图。切换时间、收起预览或离开面板会停止取图。
  let next = 0;
  async function worker() {
    while (next < points.length && !signal.aborted && canvas.isConnected) await drawPoint(next++);
  }
  await Promise.all(Array.from({ length: Math.min(8, points.length) }, worker));
  if (signal.aborted || !canvas.isConnected) return;

  // 名单按原排名逐行绘制，与头像请求的完成顺序无关。
  text(t('亲密度排名', 'Closest contacts'), 60, 1332, 36, ink, { weight: 800, serif: true });
  text(t('越靠近中心，往来越密切', 'Closer contacts appear inside'), 1140, 1332, 26, muted, { align: 'right' });
  rule(listTop, 60, 1080, ink);
  const width = 1080 / columns;
  const numberWidth = (16 + Math.max(2, String(points.length).length) * 16) * unit;
  profiles.forEach((profile, i) => {
    const col = i % columns;
    const left = 60 + col * width;
    const top = listTop + Math.floor(i / columns) * rowHeight;
    if (!col && i) rule(top, 60, 1080, line, unit);
    const y = top + rowHeight / 2;
    text(String(i + 1).padStart(2, '0'), left, y, 26 * unit, i === 0 ? red : blue,
      { weight: 700, max: numberWidth - 10 * unit });
    text('@' + profile.handle, left + numberWidth, y, 27 * unit, ink,
      { weight: 600, max: width - numberWidth - 20 * unit });
  });
  footer(t('据本机记录', 'Local records') + '   ·   ' + dayOf(ctx.now));
}
