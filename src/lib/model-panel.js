import { MODELS } from './model-files.js';
import { createModels } from './models.js';

export function initModels({ $, el, locale, allowed, confirmBox }) {
  const models = createModels(allowed, progress);
  const t = (zh, en) => locale() === 'en-US' ? en : zh;
  const mb = (bytes) => (bytes / 1e6).toFixed(1) + ' MB';
  const card = $('modelCard'), dialog = $('modelDialog');
  const button = (textContent, action, onclick, className = '') => {
    const b = el('button', { type: 'button', textContent, onclick, className });
    b.dataset.action = action;
    return b;
  };
  const percent = (n, total) => Math.min(100, Math.floor(100 * n / total)) + '%';
  // 保留按钮节点，避免下载期间重绘打断鼠标点击和键盘焦点。
  function progress({ name, received }) {
    const row = card.querySelector('[data-model="' + name + '"]');
    if (!row?.querySelector('progress')) return;
    const size = MODELS[name].bytes;
    row.querySelector('.dim').textContent = mb(received) + ' / ' + mb(size);
    row.querySelector('.modelStatus').textContent = percent(received, size);
    row.querySelector('progress').value = received;
  }
  function rowView(row) {
    const { name, status, error, received } = row;
    const legacy = name === 'e5';
    const engine = name.toUpperCase();
    const title = legacy ? t('旧版 E5 · 已停用', 'Legacy E5 · Retired') : t('BGE · 中文', 'BGE · Chinese');
    const size = MODELS[name].bytes;
    const labels = {
      checking: t('检查中…', 'Checking…'), empty: t('未下载', 'Not downloaded'), saved: t('已下载', 'On disk'),
      downloading: percent(received, size), deleting: t('删除中…', 'Deleting…'),
      loading: t('加载中…', 'Loading…'), ready: t('已加载', 'Loaded'), searching: t('查找中…', 'Searching…'),
      unknown: t('读取失败', 'Unavailable'),
    };
    const messages = {
      network: t('下载失败，请检查能否访问 Hugging Face 后重试。', 'Download failed. Check access to Hugging Face and try again.'),
      integrity: row.saved ? t('文件校验失败，请删除后重新下载。', 'Verification failed. Delete the files and try again.')
        : t('文件校验失败，未保存，请重新下载。', 'Verification failed. Nothing was saved. Try again.'),
      storage: t('本机存储读写失败，请检查剩余空间后重试。', 'Could not access local storage. Check free space and retry.'),
      timeout: t('模型响应超时，已释放内存。', 'The model timed out and was unloaded.'),
      runtime: t('模型运行失败，请重新加载或检查扩展文件。', 'Model failed. Reload it or check the extension files.'),
    };
    const box = el('div', { className: 'modelRow' });
    box.dataset.model = name;
    box.dataset.status = status;
    const controls = el('div', { className: 'btns' });
    const add = (...args) => controls.append(button(...args));
    if (!legacy && status === 'empty') add(t('下载', 'Download'), 'download', () => models.download(name), 'solid');
    if (status === 'unknown') add(t('重试', 'Retry'), 'retry', () => models.refresh(name));
    if (status === 'downloading') add(t('取消', 'Cancel'), 'cancel', () => row.job?.abort());
    if (!legacy && status === 'saved') add(t('加载', 'Load'), 'load', () => models.load(name), 'solid');
    if (['loading', 'ready', 'searching'].includes(status)) add(t('卸载', 'Unload'), 'unload', () => models.unload(name));
    if (['saved', 'ready'].includes(status)) add(t('删除', 'Delete'), 'delete', async () => {
      const ok = await confirmBox(t('删除 ', 'Delete ') + engine + t('？', '?'),
        legacy ? t('将删除已停用的 E5 文件，无法在此版本中重新下载。', 'Deletes retired E5 files. This version cannot download E5 again.')
          : t('将释放内存并删除本机 BGE 文件。足迹和普通搜索不受影响。', 'Unloads and deletes BGE. History and regular search are unaffected.'),
        t('删除', 'Delete'));
      if (ok && row.saved) await models.remove(name);
    }, 'danger');
    for (const b of controls.children) b.ariaLabel = b.textContent + ' ' + engine;
    box.append(el('div', { className: 'modelLine' },
      el('strong', {}, title),
      el('span', { className: 'dim' }, status === 'downloading' ? mb(received) + ' / ' + mb(size) : mb(size)),
      el('span', { className: 'modelStatus', textContent: labels[status] })));
    if (controls.childElementCount) box.append(el('div', { className: 'modelUse' }, controls));
    if (status === 'downloading') box.append(el('progress', { max: size, value: received, ariaLabel: title }));
    if (error) box.append(el('div', { className: 'modelError', role: 'alert', textContent: messages[error] || messages.runtime }));
    return box;
  }
  function render() {
    const focus = document.activeElement;
    const name = focus?.closest('.modelRow')?.dataset.model;
    const rows = Object.values(models.rows).filter(r => r.name === 'bge' || r.saved || r.status === 'unknown');
    const cached = rows.reduce((sum, row) => sum + (row.saved ? MODELS[row.name].bytes : 0), 0);
    const used = cached ? t('占用 ', 'Uses ') + mb(cached) : t('可选', 'Optional');
    $('modelUsage').textContent = used;
    const title = t('足迹语义搜索', 'Semantic history search');
    const downloading = rows.some(r => r.status === 'downloading');
    card.replaceChildren(el('h2', {}, title, el('span', { className: 'dim' }, used)),
      el('p', { className: 'note dim' }, t('BGE 在本机比对中文帖子的意思。在足迹里「凭记忆找」，也能在灵感夹里找相似观点。',
        'BGE works offline to find Chinese posts by meaning in History and similar ideas in your notebook.')),
      ...rows.map(rowView),
      el('p', { className: 'note dim' }, downloading
        ? t('正在从 Hugging Face 下载，关闭侧栏会取消下载。', 'Downloading from Hugging Face. Closing the panel cancels the download.')
        : t('仅下载时连接 Hugging Face。点「查找」时自动加载，卸载可释放内存。搜索词和帖子留在本机。',
          'Only downloads contact Hugging Face. Search loads BGE when needed. Unload to free memory. Queries and posts stay here.')));
    if (name) {
      const row = card.querySelector('[data-model="' + name + '"]');
      const next = row?.querySelector('[data-action="' + focus.dataset.action + '"]') || row?.querySelector('[data-action]');
      next?.focus({ preventScroll: true });
    }
    $('modelClose').textContent = t('返回足迹', 'Back to history');
    dialog.ariaLabel = title;
  }
  $('modelClose').onclick = () => dialog.close();
  dialog.onclose = () => { if (!dialog.open) $('modelSlot').append(card); };
  function open() {
    if (!allowed() || dialog.open) return;
    dialog.prepend(card);
    dialog.showModal();
  }
  let idleTimer = null;
  function cancelRelease() {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  function release() {
    cancelRelease();
    if (dialog.open) dialog.close();
    models.unload('bge');
  }
  function deferRelease(ms = 3 * 60 * 1000) {
    if (dialog.open) dialog.close();
    cancelRelease();
    if (models.rows.bge.status === 'ready') {
      idleTimer = setTimeout(() => { idleTimer = null; models.unload('bge'); }, ms);
    } else if (['loading', 'searching'].includes(models.rows.bge.status)) {
      models.unload('bge');
    }
  }
  models.subscribe(render);
  window.addEventListener('pagehide', () => { cancelRelease(); models.stop(); });
  return {
    open, render, start: models.start, stop: () => { cancelRelease(); models.stop(); },
    clear: () => { cancelRelease(); return models.clear(); },
    searchHistory: (opts) => { cancelRelease(); return models.searchHistory(opts); },
    subscribe: models.subscribe,
    get available() { return models.rows.bge.saved && !models.rows.bge.job; },
    get label() {
      const row = models.rows.bge;
      if (row.status === 'downloading') return t('查看下载进度', 'Download progress');
      return row.saved || row.error ? t('管理语义搜索', 'Manage semantic search')
        : t('添加语义搜索 · ', 'Add semantic search · ') + mb(MODELS.bge.bytes);
    },
    release,
    deferRelease,
    cancelRelease,
  };
}
