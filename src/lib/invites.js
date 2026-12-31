// 内容脚本和侧栏共用同一份词表。用户只输入文字，不执行正则或脚本。
(() => {
  const groups = {
    mutual: ['互关', '互粉', '互赞', '互访', '互fo', '互相关注', '互相点赞', '互评', '互转', '互暖',
      '有关必回', '有粉必回', '有赞必回', '关必回', '粉必回', '赞必回', '关注必回', '关注必回关',
      'F4F', 'L4L', 'Follow for follow', 'Like for like'],
    social: ['在线的集合', '在线的报到', '在线的签到', '评论区扣1', '评论区打1', '评论区留1',
      '来交个朋友', '来认识新朋友', '来扩列', '来报到', '来签到'],
    extra: ['互动开始', '开始互动', '真诚交友', '真诚浇友', '真诚互助', '留言必回', '评论必回',
      '回关', '回赞', '在线的', '交个朋友', '认识新朋友', '扩列', '报到', '签到', '扣1', '打1'],
    tags: ['#互关', '#互粉', '#互赞', '#互访', '#互fo', '#互相关注', '#互相点赞', '#蓝V互关',
      '#蓝V互粉', '#扩列', '#交友', '#真诚交友', '#浇朋友真诚', '#交朋友真诚', '#F4F', '#L4L'],
  };
  const limit = 100;
  const normalize = s => s.normalize('NFKC').toLowerCase().replace(/關/g, '关').replace(/讚/g, '赞')
    .replace(/評/g, '评').replace(/論/g, '论').replace(/區/g, '区').replace(/報/g, '报')
    .replace(/線/g, '线').replace(/藍/g, '蓝').replace(/誠/g, '诚').replace(/動/g, '动').replace(/開/g, '开')
    .replace(/簽/g, '签').replace(/來/g, '来').replace(/歡/g, '欢').replace(/轉/g, '转').replace(/個/g, '个')
    .replace(/週/g, '周').replace(/點/g, '点');
  const key = s => normalize(s).replace(/\s+/g, '');
  const defaults = new Map(Object.values(groups).flat().map(s => [key(s), s]));
  function format(value) {
    if (typeof value !== 'string' || value.length > 100) return '';
    const s = value.normalize('NFKC').trim().replace(/ +/g, ' ');
    return /^#?[\p{L}\p{N}][\p{L}\p{N}_ ]*$/u.test(s) && !(s.startsWith('#') && s.includes(' ')) &&
      s.replace(/^#/, '').length <= 32 ? s : '';
  }

  function clean(value) {
    const added = new Map(), removed = new Set();
    if (Array.isArray(value?.removed)) for (const item of value.removed) {
      const name = defaults.get(key(format(item)));
      if (name) removed.add(name);
    }
    if (Array.isArray(value?.added)) for (const item of value.added) {
      const name = format(item), k = key(name);
      if (name && !defaults.has(k) && !added.has(k)) added.set(k, name);
      if (added.size >= limit) break;
    }
    return { added: [...added.values()], removed: [...removed] };
  }

  // 侧栏编辑、预览与 X 页面选择使用同一套去重和恢复逻辑。
  function addRule(rules, value) {
    const name = format(value);
    if (!name) return 'invalid';
    const preset = defaults.get(key(name));
    if (preset && rules.removed.includes(preset)) rules.removed = rules.removed.filter(n => n !== preset);
    else if (preset || rules.added.some(n => key(n) === key(name))) return 'exists';
    else if (rules.added.length >= limit) return 'full';
    else rules.added.unshift(name);
    return 'added';
  }

  // 只允许装饰符，未知符号（尤其是否定、疑问）始终保留。文字和图片表情共用。
  const decoration = /[❤💕💙💛💚💜💖💗💓💞🔥🌹✨🎉🚀💯🤝👏👍🙌👋👇👆🙏🫶]\uFE0F?[🏻-🏿]?/gu;
  const decorative = s => !!s && !s.replace(decoration, '');
  const keep = skip => ({ kind: '', skip });

  const greeting = /^(?:(?:周|星期|礼拜)[一二三四五六日天]|周末)?(?:大家)?(?:早安|晚安|早上好|上午好|中午好|下午好|晚上好|早呀|早啊)|^大家好|^周末(?:快乐|愉快|好)/;
  const aliases = [
    [/^(?:欢迎|一起|来)(交个?朋友|认识新朋友|扩列|报到|签到)/, m => '来' + m[1].replace('交朋友', '交个朋友')],
    [/^在线的(?:朋友们?)?来?(集合|报到|签到)/, m => '在线的' + m[1]],
    [/^(评论区)?(扣|留|打)个?1/, m => (m[1] || '') + m[2] + '1'],
    [/^交朋友/, () => '交个朋友'],
    [/^(?:蓝v|欢迎|一起|来|求)(互相关注|互相点赞|互关|互粉|互赞|互访|互fo|互评|互转|互暖)/, m => m[1]],
  ];

  function compile(value) {
    const { added, removed } = clean(value);
    const rules = new Map();
    for (const [kind, names] of Object.entries(groups)) {
      for (const name of names) if (!removed.includes(name)) rules.set(key(name), kind);
    }
    for (const name of added) rules.set(key(name), 'custom');
    // 两个邀约可以连写。按长词优先，标签和自定义词始终整项匹配。
    const words = [...rules.keys()].filter(s => !s.startsWith('#') && rules.get(s) !== 'custom')
      .sort((a, b) => b.length - a.length);
    const labels = new Map([...defaults, ...added.map(name => [key(name), name])]);
    function explain(text) {
      if (typeof text !== 'string' || text.length > 160) return keep('length');
      const plain = normalize(text);
      if (/[.。]{2}|[?？❓❔@“”"'「」『』]/.test(plain)) return keep('context');
      // 标签结束后的正文另起一段，避免把 #互关心得 按 #互关 命中。
      const parts = plain.replace(/(#[\p{L}\p{N}_]+)\s+/gu, '$1,')
        .replace(decoration, ',').split(/[,。;、!~.\n\r]+/u).map(s => s.trim()).filter(Boolean);
      if (!parts.length) return keep('weak');
      if (parts.join('').length > 48) return keep('length');
      let mutual, social, custom, extra, tag;
      for (const part of parts) {
        const [body, ...tags] = part.split('#');
        for (const raw of tags) {
          const name = '#' + raw.trim();
          const kind = rules.get(name);
          if (!kind) return keep('other');
          if (kind === 'custom') custom ||= name;
          else if (/^#(?:蓝v)?互|^#(?:f4f|l4l)$/.test(name)) tag ||= name;
        }
        let rest = body.replace(/\s+/g, '');
        if (rules.get(rest) === 'custom') { custom ||= rest; continue; }
        // 同一行的“大家早上好 互关”也可匹配，问候本身不贡献邀约信号。
        rest = rest.replace(greeting, '');
        if (rules.get(rest) === 'custom') { custom ||= rest; continue; }
        while (rest) {
          // 仅作为明确互关、互赞信号的后缀。单独的「必回」可能是普通承诺。
          if (mutual && /^(?:必回|必回关)$/.test(rest)) break;
          let word = words.find(w => rest.startsWith(w)), length = word?.length;
          for (const [pattern, base] of aliases) {
            const match = rest.match(pattern);
            if (match && match[0].length > (length || 0) && rules.has(base(match))) {
              word = base(match);
              length = match[0].length;
            }
          }
          if (!word) return keep('other');
          const kind = rules.get(word);
          if (kind === 'mutual') mutual ||= word;
          if (kind === 'social') social ||= word;
          if (kind === 'extra') extra ||= word;
          rest = rest.slice(length);
        }
      }
      if (custom) return { kind: 'custom', rule: labels.get(custom) };
      if (mutual) return { kind: 'mutual', rule: labels.get(mutual) };
      if (tag && extra) return { kind: 'mutual', rule: labels.get(extra) + ' + ' + labels.get(tag) };
      return social ? { kind: 'social', rule: labels.get(social) } : keep('weak');
    }
    return Object.assign(text => explain(text).kind, { explain });
  }

  globalThis.wlbInvites = { groups, defaults, limit, key, format, clean, compile, decorative, addRule };
  globalThis.wlbInviteReason = compile();
})();
