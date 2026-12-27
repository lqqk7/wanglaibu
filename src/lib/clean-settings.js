import { bindHelp } from './setting-help.js';
import { ruleEditor } from './clean-rules.js';

// 设置页和「值得读」共用同一份账号设置。切号时立即丢弃上个账号的界面及异步回调。
const panels = new WeakMap();

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function cleanHeading(en, title, modes) {
  const heading = element('div'), tip = element('div');
  heading.className = 'cleanHeading';
  tip.className = 'setting-tip';
  tip.append(element('p', en
    ? 'On X Home, local rules look for short posts asking for follows, likes or check-ins, such as “Follow for follow”.'
    : '本机只在 X 首页识别互关、互赞和报到交友短帖，如「互关互赞，有关必回」。'));
  const descriptions = en ? {
    off: 'Leave posts untouched.',
    mark: 'Keep the full post and add an “Invitation” label. Check why or collapse it yourself.',
    fold: 'Show the author and reason. Select “Show post” to read the full text.',
  } : {
    off: '不标记也不收起，照常显示。',
    mark: '保留全文，标为「互动邀请」。可查看原因或手动收起。',
    fold: '自动折叠，只留作者和原因。点「展开这条」看全文。',
  };
  for (const [mode, label] of Object.entries(modes)) {
    const line = element('p');
    line.append(element('strong', label), en ? ' — ' : '　', descriptions[mode]);
    tip.append(line);
  }
  tip.append(element('p', en
    ? 'Reposts use the original text and author. Quotes, photos, videos and external links are skipped. Edit rules in Settings → X pages.'
    : '转帖按原文和原作者判断。跳过引用帖和带图、视频或外链的帖子。可在「设置 → X 页面」增删规则。'));
  tip.append(element('p', en
    ? 'Choose “Always show this author” to leave their posts untouched.'
    : '点「始终显示此人」可将作者设为例外。'));
  heading.append(title, tip);
  bindHelp(tip);
  return heading;
}

export async function renderCleanSettings({ box, viewer, en }) {
  const previous = panels.get(box);
  if (previous) chrome.storage.onChanged.removeListener(previous);
  const key = 'wlbClean:' + viewer, list = 'wlbCleanAllow:' + viewer;
  const current = () => panels.get(box) === changed;
  const valid = state => !!(state.consent && /^\d{1,25}$/.test(viewer) && (!state.wlbViewerId || state.wlbViewerId === viewer));
  const ruleKey = 'wlbCleanRules:' + viewer;
  const editor = box.id === 'pageClean' ? ruleEditor(en, ruleKey, update) : null;
  const keys = ['consent', 'wlbViewerId', key, list];
  if (editor) keys.push(ruleKey);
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
  const modes = en ? { off: 'Off', mark: 'Mark only', fold: 'Collapse' } : { off: '关闭', mark: '只标记', fold: '收起' };
  box.classList.add('cleanSettings');
  box.replaceChildren(cleanHeading(en, title, modes), switches, note, details);
  if (editor) box.append(editor.box);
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
    note.textContent = ready ? '' : (en ? 'Connect your X account to change this setting.' : '连接 X 账号后可设置。');
    editor?.show(ready, state[ruleKey]);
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
      const patch = makeChange(data);
      if (!patch) return;
      await chrome.storage.local.set(patch);
      if (current() && n === seq) await update();
      return current();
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
