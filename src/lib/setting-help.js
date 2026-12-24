// 浮层使用浏览器顶层，不挤动选项，也不会被折叠栏或底部导航裁掉。
let active, timer, serial = 0;
export function closeHelp() {
  clearTimeout(timer);
  if (!active) return;
  if (active.tip.matches(':popover-open')) active.tip.hidePopover();
  active.button.ariaExpanded = 'false';
  active = null;
}

function placeHelp() {
  if (!active) return;
  const { tip, button } = active;
  const r = button.getBoundingClientRect();
  if (!r.width || r.bottom < 0 || r.top > innerHeight) return closeHelp();
  const above = r.top - 16, below = innerHeight - r.bottom - 16;
  tip.style.maxHeight = Math.max(above, below) + 'px';
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = Math.max(10, Math.min(r.left + r.width / 2 - width / 2, document.documentElement.clientWidth - width - 10)) + 'px';
  tip.style.top = (height <= below || below >= above ? r.bottom + 6 : r.top - height - 6) + 'px';
}

export function bindHelp(tip) {
  const label = tip.previousElementSibling;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'setting-help';
  button.textContent = '?';
  tip.id = 'setting-tip-' + ++serial;
  tip.popover = 'manual';
  tip.role = 'tooltip';
  label.id ||= 'setting-label-' + serial;
  button.setAttribute('aria-labelledby', label.id + ' help-caption');
  button.setAttribute('aria-describedby', tip.id);
  button.ariaExpanded = 'false';
  tip.before(button);
  const open = () => {
    clearTimeout(timer);
    if (active?.button === button) return;
    closeHelp();
    active = { button, tip };
    button.ariaExpanded = 'true';
    tip.showPopover();
    tip.scrollTop = 0;
    placeHelp();
  };
  const leave = () => {
    if (active?.button === button && !active.pinned) timer = setTimeout(closeHelp, 180);
  };
  button.onmouseenter = open;
  button.onmouseleave = tip.onmouseleave = leave;
  tip.onmouseenter = () => clearTimeout(timer);
  button.onfocus = () => { if (button.matches(':focus-visible')) open(); };
  button.onblur = () => { if (active?.button === button && !tip.matches(':hover')) closeHelp(); };
  button.onclick = () => {
    if (active?.button === button && active.pinned) return closeHelp();
    open();
    active.pinned = true;
  };
}
document.addEventListener('pointerdown', e => {
  if (active && !active.tip.contains(e.target) && e.target !== active.button) closeHelp();
}, true);
document.addEventListener('keydown', e => {
  if (active && e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeHelp();
  }
}, true);
window.addEventListener('resize', placeHelp);
window.addEventListener('scroll', placeHelp, { passive: true });
