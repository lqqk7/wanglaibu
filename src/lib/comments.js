// 只提供可以追问的问题。原文不会自动写入草稿。
export function replyAngles(text, t) {
  const s = text.replace(/https?:\/\/\S+|@[\w_]+/gi, ' ').normalize('NFKC');
  if (/互[关關粉]|互相[关關]注|mutuals?\b|follow(?:ing|ed)? each other/i.test(s)) return [
    t('你说的交流，互关当天打个招呼也算，还是后来又聊过才算？', 'Do you count a quick hello on day one, or only conversations that continued later?'),
    t('后来还能聊起来的人，最早是因为哪条帖子认识的？', 'For the people who kept talking, which post started the conversation?'),
  ];
  if (/收藏|书签|書籤|bookmarks?/i.test(s)) return [
    t('有没有读者回来告诉你，收藏之后实际用上了哪一部分？', 'Has anyone come back to tell you which part they used after bookmarking it?'),
    t('大家最常收藏的内容，和最愿意留言聊的内容一样吗？', 'Do people comment on the same things they bookmark?'),
  ];
  if (/耗时|用时|延迟|\d\s*(?:毫秒|秒|ms\b)|latency|load time/i.test(s)) return [
    t('第一次跑和第二次跑，耗时差多少？', 'How much did the timing change between the first and second runs?'),
    t('如果把数据量翻一倍，最先慢下来的是哪一步？', 'If you doubled the amount of data, which step would slow down first?'),
  ];
  if (/\d+(?:\.\d+)?\s*%|转化率|留存率|retention|conversion/i.test(s)) return [
    t('方便说下这组数据一共统计了多少个样本吗？', 'How many observations went into this figure?'),
    t('把观察时间拉长一倍，结果还会这么明显吗？', 'Would the pattern hold over twice the observation period?'),
  ];
  if (/[?？]|怎么|如何|求助/.test(s)) return [
    t('你已经试过哪些办法，具体卡在哪一步？', 'What have you tried so far, and where did you get stuck?'),
    t('如果只能先解决一个问题，你最想先解决哪个？', 'If you could solve just one part first, which would it be?'),
  ];
  if (/步骤|先.+再|分组|做法|改成|first.+then|step \d/i.test(s)) return [
    t('第一次照着做，哪一步最容易出错？', 'Which step is easiest to get wrong on the first try?'),
    t('如果只保留一个步骤，你会留下哪一步？', 'If you kept just one step, which would it be?'),
  ];
  return [
    t('有没有一个具体的瞬间，让你开始这么想？', 'Was there a particular moment that led you to think this?'),
    t('有没有遇到过刚好相反的例子？当时有什么不同？', 'Have you seen the opposite happen? What was different then?'),
  ];
}

export function openComment({ post, sourceLink, t, el, btn, live }) {
  const dialog = el('dialog', { id: 'commentEditor', className: 'reading', ariaLabel: t('写评论', 'Draft reply') });
  function close() {
    draft.value = '';
    if (dialog.open) dialog.close();
    dialog.remove();
  }
  dialog.onclose = close;
  const draft = el('textarea', { rows: 4, id: 'commentDraft', autofocus: true,
    placeholder: t('写下你的想法，或选一句追问再改。', 'Write a reply or edit a question below.') });
  const status = el('div', { role: 'status', className: 'dim' });
  const copy = btn(t('复制评论', 'Copy reply'), 'solid commentCopy', async () => {
    if (!live() || !draft.value.trim()) return;
    const value = draft.value;
    try {
      await navigator.clipboard.writeText(value);
      if (draft.value === value) status.textContent = t('已复制，请自行到原帖粘贴。', 'Copied. Paste it on X yourself.');
    } catch {
      if (!dialog.open || !live()) return;
      draft.select();
      status.textContent = t('请手动复制选中的文字。', 'Copy the selected text manually.');
    }
  });
  copy.disabled = true;
  function append(text) {
    if (!live() || !dialog.open) return;
    draft.value += (draft.value && !draft.value.endsWith('\n') ? '\n' : '') + text;
    draft.oninput();
    draft.focus();
  }
  const angles = replyAngles(post.text, t).map((question) => btn(question, 'commentAngle', () => append(question)));
  const source = el('div', { className: 'readRef' });
  const sentences = new Intl.Segmenter(t('zh', 'en'), { granularity: 'sentence' }).segment(post.text);
  for (const { segment } of sentences) {
    const sentence = segment.trim();
    if (!sentence) continue;
    const quote = btn(sentence, 'commentQuote', () => append(t('「' + sentence + '」', '“' + sentence + '”') + '\n'));
    source.append(quote, ' ');
  }
  if (post.truncated) source.append(t('… 原帖未显示完整', '… Partial post'));
  draft.oninput = () => {
    status.textContent = '';
    copy.disabled = !draft.value.trim();
    for (const angle of angles) angle.disabled = draft.value.includes(angle.textContent);
  };
  dialog.append(
    el('header', {}, el('h2', {}, t('写评论', 'Draft reply')), btn(t('关闭', 'Close'), 'commentClose', close)),
    el('div', { className: 'commentSource' }, el('header', {}, sourceLink,
      el('span', { className: 'dim' }, t('点原句引用', 'Click to quote'))), source),
    el('label', { htmlFor: draft.id }, t('评论草稿', 'Reply draft')), draft,
    el('footer', {}, el('span', { className: 'dim' }, t('仅在侧栏编辑，关闭即清空', 'Local draft, cleared on close')), copy), status,
    el('section', { className: 'commentAngles' }, el('strong', {}, t('可以这样追问', 'Questions to consider')), ...angles));
  document.body.append(dialog);
  dialog.showModal();
  dialog.scrollTop = 0;
}
