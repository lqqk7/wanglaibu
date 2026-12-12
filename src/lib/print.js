// 分享 PNG 使用 1200 逻辑像素宽的版心。文字以中线定位，长数字等比缩小。
import { t as T } from './i18n.js';

export const ink = '#14253C', muted = '#536477', blue = '#174EC9', red = '#C3432E';
export const line = '#C9CECD', paper = '#FBF9F2';
const display = 'Georgia, "Songti SC", "Noto Serif CJK SC", SimSun, serif';
const sans = '"Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif';

export function sheet(canvas, height = 675, scale = 1) {
  canvas.width = Math.ceil(1200 * scale);
  canvas.height = Math.ceil(height * scale);
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  function box(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function rule(y, x = 60, w = 1080, color = line, thickness = 2) {
    box(x, y, w, thickness, color);
  }
  function text(content, x, y, size, color = ink, { weight = 500, align = 'left', max = 1080, serif = false } = {}) {
    const family = serif ? display : sans;
    c.font = weight + ' ' + size + 'px ' + family;
    const width = c.measureText(content).width;
    if (width > max) c.font = weight + ' ' + (size * max / width) + 'px ' + family;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(content, x, y, max);
  }
  function header(title, side) {
    box(60, 42, 8, 50, red);
    box(74, 42, 3, 50, red);
    text(title, 96, 68, 54, ink, { serif: true, weight: 800, max: 625 });
    text(side, 1140, 71, 30, muted, { align: 'right', max: 390 });
    rule(119, 60, 1080, ink, 3);
  }
  function footer(rightText) {
    const y = height - 40;
    rule(height - 78, 60, 1080, ink);
    // 取自扩展图标的两枚进出箭头和账本双线。
    for (const [x, color] of [[60, blue], [108, red]]) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 27, y);
      c.moveTo(x + 16, y - 11);
      c.lineTo(x + 27, y);
      c.lineTo(x + 16, y + 11);
      c.strokeStyle = color;
      c.lineWidth = 5;
      c.stroke();
    }
    for (const x of [96, 101]) box(x, y - 15, 2, 30, red);
    text(T('往来簿 for X'), 155, y + 1, 28, ink, { weight: 700 });
    if (rightText) text(rightText, 1140, y + 1, 26, muted, { align: 'right', max: 740 });
  }
  box(0, 0, canvas.width / scale, canvas.height / scale, paper);
  return { c, box, text, rule, header, footer };
}
