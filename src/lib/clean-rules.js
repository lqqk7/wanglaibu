import './invites.js';
import { bindHelp } from './setting-help.js';

const { groups, defaults, key, format, clean, limit } = globalThis.wlbInvites;

// 只保存相对内置词表的增删。换账号时由父组件销毁整个编辑器。
export function ruleEditor(en, storageKey, update) {
  const text = (zh, english) => en ? english : zh;
  const box = document.createElement('details');
  box.className = 'cleanRules';
  const summary = document.createElement('summary');
  const form = document.createElement('form');
  const heading = document.createElement('div');
  heading.className = 'cleanHeading';
  const label = document.createElement('label');
  label.textContent = text('添加短语或话题标签', 'Add a phrase or hashtag');
  const tip = document.createElement('div');
  tip.className = 'setting-tip';
  for (const line of [
    text('输入一条完整短语或带 # 的标签。比如「来组个队」能匹配「早安！来组个队」，不会匹配「今天没空来组个队」。',
      'Enter a whole phrase or a #hashtag. “Join my team” matches “Join my team!” but not “Do not join my team.”'),
    text('内置的辅助词、话题标签单独出现时不处理。自定义规则可以单独生效。遇到其他正文、问句或引用会保留原帖。',
      'Built-in supporting phrases and hashtags need other signals. Your own rules can match on their own. Other text, questions and quotes are kept.'),
    text('点 × 删除，点 + 恢复内置规则。仅对当前账号生效，关闭时也可编辑。',
      'Use × to remove or + to restore a default. Rules apply to this account only. You can edit them even when filtering is off.'),
  ]) {
    const p = document.createElement('p');
    p.textContent = line;
    tip.append(p);
  }
  heading.append(label, tip);
  bindHelp(tip);
  const input = document.createElement('input');
  label.htmlFor = input.id = 'cleanRuleInput';
  input.autocomplete = 'off';
  input.placeholder = text('来组个队 或 #互助圈', 'Join us or #TeamUp');
  const add = document.createElement('button');
  add.type = 'submit';
  add.textContent = text('添加', 'Add');
  const status = document.createElement('p');
  status.className = 'dim';
  status.role = 'status';
  const list = document.createElement('div');
  list.className = 'ruleList';
  form.append(input, add);
  box.append(summary, heading, form, status, list);

  let rules, busy = false;
  async function save(change) {
    if (busy) return;
    busy = true;
    add.disabled = true;
    try {
      return await update(data => {
        const next = clean(data[storageKey]);
        if (change(next) === false) return;
        return { [storageKey]: next };
      });
    } finally {
      busy = false;
      add.disabled = false;
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const raw = input.value, name = format(raw);
    if (!name) {
      status.textContent = text('请输入 1–32 个字的短语或 #标签，只用文字、数字、下划线。短语可含空格。',
        'Enter a phrase or #hashtag of 1–32 letters, digits or underscores. Phrases can contain spaces.');
      return;
    }
    const preset = defaults.get(key(name));
    const saved = await save(next => {
      if (preset && next.removed.includes(preset)) next.removed = next.removed.filter(n => n !== preset);
      else if (preset || next.added.some(n => key(n) === key(name))) {
        status.textContent = text('这条规则已经存在。', 'This rule already exists.');
        return false;
      } else if (next.added.length >= limit) {
        status.textContent = text('自定义规则最多 ' + limit + ' 条。', 'Up to ' + limit + ' custom rules.');
        return false;
      } else next.added.unshift(name);
    });
    if (!saved) return;
    if (input.value === raw) input.value = '';
    list.scrollTop = 0;
    status.textContent = text('已添加 ', 'Added ') + (preset || name);
    input.focus();
  };

  function group(title, names, action) {
    if (!names.length) return;
    const h = document.createElement('strong');
    h.textContent = title;
    list.append(h);
    for (const name of names) {
      const b = document.createElement('button');
      const restore = action === 'restore';
      b.type = 'button';
      b.textContent = name + (restore ? ' ＋' : ' ×');
      b.ariaLabel = (restore ? text('恢复 ', 'Restore ') : text('删除 ', 'Remove ')) + name;
      b.onclick = async () => {
        const saved = await save(next => {
          if (restore) next.removed = next.removed.filter(n => n !== name);
          else if (action === 'custom') next.added = next.added.filter(n => n !== name);
          else if (!next.removed.includes(name)) next.removed.unshift(name);
        });
        if (saved) status.textContent = (restore ? text('已恢复 ', 'Restored ') : text('已删除 ', 'Removed ')) + name;
      };
      list.append(b);
    }
  }

  function render() {
    if (!box.open || !rules) return;
    const scroll = list.scrollTop;
    list.replaceChildren();
    group(text('已删除的内置规则', 'Removed defaults'), rules.removed, 'restore');
    group(text('我的规则', 'My rules'), rules.added, 'custom');
    const titles = { mutual: text('互关与互赞', 'Follow and like exchanges'), social: text('报到与交友', 'Check-ins and friends'),
      extra: text('辅助短语', 'Supporting phrases'), tags: text('辅助标签', 'Supporting hashtags') };
    for (const [kind, names] of Object.entries(groups)) group(titles[kind], names.filter(n => !rules.removed.includes(n)));
    list.scrollTop = scroll;
  }
  box.ontoggle = render;
  function show(ready, value) {
    box.hidden = !ready;
    if (!ready) {
      box.open = false;
      input.value = status.textContent = '';
      list.replaceChildren();
      rules = null;
      return;
    }
    rules = clean(value);
    summary.textContent = text('自定义规则', 'Customize rules') + ' · ' + (defaults.size - rules.removed.length + rules.added.length);
    render();
  }
  return { box, show };
}
