import { ideaMatches } from './ideas.js';

// 对照两条原帖和笔记。匹配只提供线索，不自动给作者归纳立场。
export function initIdeaCompare({ $, el, t, btn, link, postHref, copyNotes, searchTools }) {
  const dialog = el('dialog', { id: 'ideaCompare', className: 'reading' });
  dialog.setAttribute('aria-labelledby', 'ideaCompareHeading');
  $('ideaEditor').after(dialog);
  let active;
  function close() {
    if (!active) return;
    active.batch?.abort();
    active = null;
    dialog.close();
    dialog.replaceChildren();
    searchTools?.deferRelease?.();
  }
  dialog.onclose = () => { if (!dialog.open) close(); };

  function card({ id, idea, post }, mark) {
    const author = post?.handle ? ' · @' + post.handle : '';
    return el('article', { className: 'ideaSide' },
      el('div', { className: 'ideaBy' }, el('b', {}, mark), idea?.folder, link(postHref(id), t('原帖', 'Source') + author)),
      idea?.title && el('h3', {}, idea.title),
      el('p', { className: 'ideaQuote' }, post?.text ? post.text + (post.truncated ? '…' : '') :
        t('本机没有正文，请打开原帖查看。', 'No text on this device. Open the source post.')),
      idea?.note && el('div', { className: 'readNotes' }, el('b', {}, t('我的笔记', 'My notes')), idea.note));
  }
  async function show(source, rows, viewer) {
    if (dialog.open) return;
    const session = active = {};
    const others = rows.filter(row => row.id !== source.id);
    const heading = el('h2', { id: 'ideaCompareHeading', tabIndex: -1 });
    const status = el('p', { id: 'ideaCompareStatus', className: 'dim', role: 'status' });
    const picker = el('select', { id: 'ideaOther', ariaLabel: t('选择对照的帖子', 'Choose a post to compare') },
      el('option', { value: '' }, t('手选另一条对照…', 'Choose another post…')),
      ...others.map(({ id, idea, post }) => el('option', { value: id },
        [post?.handle && '@' + post.handle, idea?.title || post?.text?.slice(0, 80) || id].filter(Boolean).join(' · '))));
    const body = el('div', { className: 'ideaPair' }, card(source, 'A'));
    const candidates = el('ul', { id: 'ideaCandidates' });
    const copy = btn(t('复制两条链接和笔记', 'Copy both links and notes'), 'solid', () => copyNotes([source, selected], status));
    const back = btn(t('重选', 'Choose again'), '', () => choose(''));
    const pairActions = el('div', { className: 'btns' }, back, copy);
    const stop = btn(t('停止比对', 'Stop search'), '', () => {
      cancel();
      status.textContent = t('已停止，保留文字线索。', 'Stopped. Showing text matches.');
    });
    const plan = ideaMatches(source, rows);
    let selected, matches = plan.rank(), limit = 10;
    function cancel() {
      session.batch?.abort();
      session.batch = null;
      stop.hidden = true;
    }
    function choose(id) {
      if (active !== session) return;
      cancel();
      picker.value = id;
      selected = others.find(row => row.id === id);
      heading.textContent = selected ? t('对照观点', 'Compare posts') : t('找相似收藏', 'Similar posts');
      body.children[1]?.remove();
      pairActions.hidden = !selected;
      picker.hidden = !others.length || !!selected;
      candidates.hidden = !!selected;
      status.textContent = '';
      if (selected) body.append(card(selected, 'B'));
      else draw();
      dialog.scrollTop = 0;
      heading.focus({ preventScroll: true });
    }
    function draw() {
      status.textContent = !others.length ? t('再收藏一条帖子，就能对照观点和笔记。', 'Save another post to compare it with this one.')
        : !matches.length ? t('没有相似收藏，可以手选另一条。', 'No similar posts. Choose one above.')
          : t('找到 ' + matches.length + ' 条可能相关的收藏', matches.length + ' possible matches');
      candidates.replaceChildren(...matches.slice(0, limit).map(({ row, reason, hits }) => {
        const why = reason === 'folder' ? t('同一专题', 'Same topic') :
          reason === 'similar' ? t('语义相近', 'Similar meaning') :
          hits.length ? t('共同线索 · ', 'Shared words · ') + hits.slice(0, 3).join(' · ') : t('文字相同', 'Same text');
        const action = btn('', 'ideaCandidate', () => choose(row.id));
        action.append(el('small', {}, why), el('strong', {}, row.idea?.title || row.post?.name || '@' + row.post.handle),
          el('span', {}, row.post?.text || row.idea?.note), el('b', {}, t('对照 ›', 'Compare ›')));
        return el('li', {}, action);
      }));
      if (matches.length > limit) candidates.append(el('li', {}, btn(t('显示更多', 'Show more'), 'wide', () => {
        limit += 10;
        draw();
      })));
    }
    picker.onchange = () => choose(picker.value);
    dialog.replaceChildren(el('header', {}, heading, btn(t('关闭', 'Close'), '', close)), body, pairActions, picker,
      el('div', { className: 'ideaProgress' }, status, stop), candidates);
    dialog.showModal();
    choose('');
    // 用户点了「找相似」才读取已安装的中文模型。未安装时只给文字结果，不触发下载。
    if (!searchTools?.available || !/\p{Script=Han}/u.test(plan.query) || !plan.posts.length) return;
    const batch = session.batch = new AbortController();
    stop.hidden = false;
    status.textContent = t('正在本机比对…', 'Comparing locally…');
    try {
      const scores = await searchTools.searchHistory({
        viewer, query: plan.query, posts: plan.posts, signal: batch.signal,
        onProgress: ({ done, total }) => {
          if (active === session && !batch.signal.aborted) status.textContent = t('正在比对 ', 'Comparing ') + done + ' / ' + total;
        },
      });
      if (active !== session || batch.signal.aborted) return;
      matches = plan.rank(scores);
      draw();
    } catch {
      if (active === session && !batch.signal.aborted) status.textContent = t('语义比对不可用，保留文字线索。', 'Search unavailable. Showing text matches.');
    } finally {
      stop.hidden = true;
      session.batch = null;
    }
  }
  return { show, close };
}
