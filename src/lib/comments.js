// 草稿仅在这个对话框中，原句由用户逐句选择，不自动填入或发送。
export function openComment({ post, sourceLink, t, el, btn, live }) {
  const dialog = el('dialog', { id: 'commentEditor', className: 'reading', ariaLabel: t('写评论', 'Draft reply') });
  function close() {
    draft.value = '';
    if (dialog.open) dialog.close();
    dialog.remove();
  }
  dialog.onclose = close;
  const draft = el('textarea', { rows: 4, id: 'commentDraft', autofocus: true,
    placeholder: t('写下你的想法，可点击上方原句引用。', 'Write a reply. Click a sentence above to quote it.') });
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
  };
  dialog.append(
    el('header', {}, el('h2', {}, t('写评论', 'Draft reply')), btn(t('关闭', 'Close'), 'commentClose', close)),
    el('div', { className: 'commentSource' }, el('header', {}, sourceLink,
      el('span', { className: 'dim' }, t('点原句引用', 'Click to quote'))), source),
    el('label', { htmlFor: draft.id }, t('评论草稿', 'Reply draft')), draft,
    el('footer', {}, el('span', { className: 'dim' }, t('仅在侧栏编辑，关闭即清空', 'Local draft, cleared on close')), copy), status);
  document.body.append(dialog);
  dialog.showModal();
  dialog.scrollTop = 0;
}
