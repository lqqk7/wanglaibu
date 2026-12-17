import { diagnosticReport, clearDiagnostics } from './diagnostics.js';
import { t as T } from './i18n.js';

export function initDiagnostics() {
  const $ = id => document.getElementById(id);
  const dialog = $('diagDialog'), confirm = $('diagClearDialog'), preview = $('diagPreview');
  const copy = $('diagCopy'), save = $('diagSave'), clear = $('diagClear'), status = $('diagStatus');
  let revision = 0, report = '';

  function notice(text, bad = false) {
    status.textContent = text;
    status.classList.toggle('bad', bad);
  }

  // 预览、复制和下载共用这次打开时的快照，不混入后续任务产生的日志。
  function snapshot(text) {
    report = text;
    preview.value = text;
    preview.scrollTop = 0;
    copy.disabled = save.disabled = !text;
  }

  function reset() {
    revision++;
    if (confirm.open) confirm.close();
    if (dialog.open) dialog.close();
    snapshot('');
    notice('');
  }

  async function load(clearing = false) {
    const rev = ++revision;
    clear.disabled = true;
    snapshot('');
    notice(T(clearing ? '正在清空诊断日志…' : '正在生成诊断报告…'));
    try {
      if (clearing) {
        await clearDiagnostics();
        if (rev !== revision) return;
      }
      const text = await diagnosticReport();
      if (rev !== revision) return;
      if (typeof text === 'string' && text.trim()) snapshot(text);
      notice(clearing ? T('诊断日志已清空。') : report ? '' : T('暂无可导出的诊断信息。'));
    } catch {
      if (rev === revision) notice(T(clearing ? '未能清空或重新读取日志，请重试。' : '未能读取诊断日志，请关闭后重试。'), true);
    } finally {
      if (rev === revision) clear.disabled = false;
    }
  }

  for (const button of document.querySelectorAll('[aria-controls="diagDialog"]')) {
    button.onclick = () => {
      if (dialog.open) return;
      dialog.showModal();
      load();
    };
  }
  $('diagClose').onclick = reset;
  dialog.onclose = () => { if (!dialog.open) reset(); };
  clear.onclick = () => confirm.showModal();
  $('diagClearCancel').onclick = () => confirm.close();
  $('diagClearConfirm').onclick = () => {
    confirm.close();
    load(true);
  };
  copy.onclick = async () => {
    const rev = revision;
    try {
      await navigator.clipboard.writeText(report);
      if (rev === revision) notice(T('诊断信息已复制。'));
    } catch {
      if (rev !== revision) return;
      preview.focus();
      preview.select();
      notice(T('未能访问剪贴板。请手动复制已选中的内容。'), true);
    }
  };
  save.onclick = () => {
    let url;
    try {
      const a = document.createElement('a');
      url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' }));
      a.href = url;
      a.download = 'wanglaibu-diagnostics-' + new Date().toISOString().slice(0, 10) + '.txt';
      a.click();
      notice(T('已请求下载，请在浏览器中确认。'));
    } catch {
      notice(T('未能下载诊断文件，请改为复制。'), true);
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };
  return { reset };
}
