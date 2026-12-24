// 截图、稍后再回共用帖子标题行的一个位置，不改 X 的底部操作栏或「更多」菜单。
(() => {
  const hosts = new WeakMap();
  const style = document.createElement('style');
  style.textContent = `
    [data-wlb-tools] { display:inline-flex; flex:none; align-items:center; align-self:center; justify-content:center;
      vertical-align:middle; width:28px; height:20px; margin-inline-end:5px; color:#71767b; }
    [data-wlb-tools] button { all:unset; display:inline-flex; align-items:center; justify-content:center; flex:none;
      box-sizing:border-box; width:28px; height:28px; cursor:pointer; border-radius:50%; color:inherit; }
    [data-wlb-tools] button[hidden] { display:none; }
    [data-wlb-tools] button:is(:hover,:focus-visible,[aria-expanded=true]) { background:#1d9bf01a; color:#1d9bf0; }
    [data-wlb-tools] button:focus-visible { outline:2px solid #1d9bf0; }
    [data-wlb-tools] button:disabled { opacity:.65; cursor:wait; }
    [data-wlb-tools] svg { display:block; width:17px; height:17px; pointer-events:none; }
    [data-wlb-tools] [aria-pressed=true], [data-wlb-tools]:has([aria-pressed=true]) [data-wlb-tools-toggle] { color:#1d9bf0; }
    [data-wlb-tools-actions]:not([popover]) { display:contents; }
    [data-wlb-tools-actions]:popover-open { display:grid; position:fixed; inset:auto; margin:0; padding:5px;
      max-width:calc(100vw - 16px); max-height:calc(100vh - 16px); box-sizing:border-box;
      background:white; color:#0f1419; border:1px solid #cfd9de; border-radius:15px; box-shadow:0 4px 20px #0f141926; }
    [data-wlb-tools-actions][data-dark]:popover-open { background:#16181c; color:#eff3f4; border-color:#333639; box-shadow:0 5px 20px #0005; }
    [data-wlb-tools-actions]:popover-open > button { width:100%; height:38px; padding:0 14px 0 10px; gap:10px;
      border-radius:10px; justify-content:flex-start; font:600 14px/1.3 system-ui,sans-serif; white-space:nowrap; }
    [data-wlb-tools-actions]:popover-open > button::after { content:attr(aria-label); }
    [data-wlb-tools] button[data-error], [data-wlb-tools]:has([data-error]) [data-wlb-tools-toggle] { color:#f4212e; }
  `;

  function icon(button, path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round';
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    button.replaceChildren(svg);
  }

  let opened;
  function close() {
    if (opened?.matches(':popover-open')) opened.hidePopover();
    opened = null;
  }
  window.addEventListener('scroll', close, { passive: true });
  window.addEventListener('resize', close);

  function create() {
    const host = document.createElement('span');
    const toggle = document.createElement('button');
    const actions = document.createElement('span');
    host.dataset.wlbTools = '';
    toggle.dataset.wlbToolsToggle = '';
    toggle.type = 'button';
    toggle.hidden = true;
    icon(toggle, 'M3 3h7v7H3zM3 14h7v7H3zM14 14h7v7h-7zM17.5 2.5v8m-4-4h8');
    actions.dataset.wlbToolsActions = '';
    host.append(toggle, actions);
    // 原生弹出层负责点击空白、再次点击入口、Escape 和焦点恢复。
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click', 'keydown']) {
      host.addEventListener(type, e => e.stopPropagation());
    }
    actions.addEventListener('click', e => {
      if (actions.matches(':popover-open') && e.target.closest('button')) actions.hidePopover();
    }, true);
    actions.onbeforetoggle = e => {
      const open = e.newState === 'open';
      toggle.ariaExpanded = String(open);
      if (!open) {
        if (opened === actions) opened = null;
        return;
      }
      opened = actions;
      const rgb = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
      actions.toggleAttribute('data-dark', !!rgb && +rgb[0] + +rgb[1] + +rgb[2] < 280);
      // 打开前就按入口坐标定位，贴近窗口下沿时向上展开。
      const r = toggle.getBoundingClientRect();
      const below = innerHeight - r.bottom;
      const above = below < 104 && r.top > below;
      const right = document.documentElement.clientWidth - r.right;
      actions.style.left = r.right < 210 ? '8px' : 'auto';
      actions.style.right = r.right < 210 ? 'auto' : Math.max(8, right) + 'px';
      actions.style.top = above ? 'auto' : r.bottom + 6 + 'px';
      actions.style.bottom = above ? innerHeight - r.top + 6 + 'px' : 'auto';
      actions.style.maxHeight = Math.max(0, (above ? r.top : below) - 14) + 'px';
    };
    return { host, toggle, actions };
  }

  function slot(art, english) {
    if (art.parentElement.closest('article[data-testid="tweet"]')) return;
    const own = selector => [...art.querySelectorAll(selector)].find(n =>
      n.closest('article, [role="link"]:not(a), [role="group"], [data-testid="quoteTweet"], [data-testid="quotedTweet"]') === art);
    const caret = own('[data-testid="caret"]');
    const anchor = caret || own('[data-testid="User-Name"]');
    let kit = hosts.get(art);
    if (!anchor) {
      kit?.host.remove();
      hosts.delete(art);
      return;
    }
    if (!kit || !art.contains(kit.host)) {
      // 整张帖子被复制替换时，旧图标还在，事件监听已经丢失。
      for (const old of art.querySelectorAll('[data-wlb-tools]')) {
        if (old.closest('article') === art) old.remove();
      }
      if (!style.isConnected) (document.head || document.documentElement).append(style);
      kit = create();
      hosts.set(art, kit);
    }
    const { host, toggle, actions } = kit;
    if (kit.english !== english) {
      kit.english = english;
      toggle.ariaLabel = toggle.title = english ? 'Wanglaibu · Screenshot and reply later' : '往来簿 · 截图和稍后再回';
    }
    if (kit.anchor === anchor && host.isConnected) return actions;
    kit.anchor = anchor;
    if (caret) {
      // X 的「更多」可能被多层纵向容器包住。插到横排里的整个按钮之前，避开原生点击区。
      const control = caret.closest('button, [role="button"]');
      let before = control && control !== art && art.contains(control) ? control : caret;
      for (let n = before; n.parentElement && n.parentElement !== art; n = n.parentElement) {
        const s = getComputedStyle(n.parentElement);
        if (s.display.includes('flex') && s.flexDirection.startsWith('row')) { before = n; break; }
      }
      before.before(host);
    } else {
      // 简版标题的长用户名通常带省略号，把入口放在裁剪区外。
      const row = getComputedStyle(anchor.parentElement);
      if (row.display.includes('flex') && row.flexDirection.startsWith('row')) anchor.after(host);
      else anchor.append(host);
    }
    return actions;
  }

  function update(actions) {
    const toggle = actions.previousElementSibling;
    const both = actions.childElementCount > 1;
    if (!both && actions.matches(':popover-open')) actions.hidePopover();
    toggle.hidden = !both;
    actions.popover = both ? 'auto' : null;
    toggle.popoverTargetElement = both ? actions : null;
    if (!both) actions.style.cssText = '';
    if (!actions.childElementCount) actions.parentElement.remove();
  }

  function add(actions, button) {
    if (button.hasAttribute('data-wlb-postcard')) {
      icon(button, 'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0');
      actions.prepend(button);
    } else {
      icon(button, 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6.5V12l4 2.5');
      actions.append(button);
    }
    update(actions);
  }
  function remove(button) {
    const actions = button?.parentElement;
    button?.remove();
    if (actions?.hasAttribute('data-wlb-tools-actions')) update(actions);
  }
  globalThis.wlbPostTools = { slot, add, remove };
})();
