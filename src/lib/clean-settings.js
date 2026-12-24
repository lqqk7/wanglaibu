// 设置页和「值得读」共用同一份账号设置。切号时立即丢弃上个账号的界面及异步回调。
const panels = new WeakMap();

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

export async function renderCleanSettings({ box, viewer, en }) {
  const previous = panels.get(box);
  if (previous) chrome.storage.onChanged.removeListener(previous);
  const key = 'wlbClean:' + viewer, list = 'wlbCleanAllow:' + viewer;
  const current = () => panels.get(box) === changed;
  const valid = state => !!(state.consent && /^\d{1,25}$/.test(viewer) && (!state.wlbViewerId || state.wlbViewerId === viewer));
  const keys = ['consent', 'wlbViewerId', key, list];
  const title = element('strong', en ? 'Clean timeline' : '清爽时间线');
  const switches = element('div');
  switches.className = 'cleanModes';
  switches.setAttribute('role', 'group');
  switches.ariaLabel = title.textContent;
  const note = element('p');
  note.className = 'dim';
  note.setAttribute('role', 'status');
  const details = element('details'), summary = element('summary'), names = element('ul');
  details.hidden = true;
  details.append(summary, names);
  box.classList.add('cleanSettings');
  box.replaceChildren(title, switches, note, details);
  const modes = en ? { off: 'Off', mark: 'Mark only', fold: 'Collapse' } : { off: '关闭', mark: '只标记', fold: '收起' };
  for (const [mode, label] of Object.entries(modes)) {
    const b = element('button', label);
    b.disabled = true;
    b.type = 'button';
    b.dataset.cleanMode = mode;
    b.onclick = () => update(() => ({ [key]: mode }));
    switches.append(b);
  }

  function show(state) {
    const ready = valid(state);
    const mode = ready && ['mark', 'fold'].includes(state[key]) ? state[key] : 'off';
    for (const b of switches.children) {
      b.disabled = !ready;
      b.setAttribute('aria-pressed', String(b.dataset.cleanMode === mode));
    }
    note.textContent = !ready ? (en ? 'Connect your X account to change this setting.' : '连接 X 账号后可设置。') :
      (en ? 'Only on X Home. Looks for short follow, like or check-in requests on this device. You can always expand a post.'
        : '仅在 X 首页识别纯互关、互赞或报到交友邀约。在本机判断，收起后可随时展开。');
    const authors = ready && Array.isArray(state[list]) ? state[list].filter(h => /^\w{1,15}$/.test(h)) : [];
    details.hidden = !authors.length;
    summary.textContent = (en ? 'Always show' : '始终显示') + ' (' + authors.length + ')';
    const focused = names.contains(document.activeElement);
    names.replaceChildren();
    for (const author of authors) {
      const row = element('li'), remove = element('button', en ? 'Remove' : '移除');
      remove.type = 'button';
      remove.ariaLabel = remove.textContent + ' @' + author;
      remove.onclick = () => update(data => ({ [list]: (data[list] || []).filter(h => h !== author) }));
      row.append(element('span', '@' + author), remove);
      names.append(row);
    }
    if (focused) (details.hidden ? switches.querySelector('[aria-pressed=true]') : summary).focus();
  }

  let seq = 0;
  async function update(makeChange) {
    const n = ++seq;
    try {
      const data = await chrome.storage.local.get(keys);
      if (!current() || n !== seq) return;
      if (!makeChange || !valid(data)) return show(data);
      await chrome.storage.local.set(makeChange(data));
      if (current() && n === seq) await update();
    } catch {
      if (current() && n === seq) note.textContent = en ? 'Could not access settings. Please retry.' : '读写设置失败，请重试。';
    }
  }
  function changed(changes, area) {
    if (area !== 'local' || !keys.some(k => changes[k])) return;
    if (!box.isConnected) return chrome.storage.onChanged.removeListener(changed);
    if (changes.consent && !changes.consent.newValue) { ++seq; show({}); return; }
    update();
  }
  panels.set(box, changed);
  chrome.storage.onChanged.addListener(changed);
  if (!viewer) show({});
  else await update();
}
