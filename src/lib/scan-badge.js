// 工具栏只显示一个角标。选用单色字符，避免彩色 emoji 遮住背景色。
const badges = {
  running: ['↻', '#2563EB', '正在扫描', 'Scanning'],
  paused: ['Ⅱ', '#BF5700', '扫描已暂停', 'Scan paused'],
  waiting: ['Ⅱ', '#BF5700', '等待自动重试', 'Waiting to retry'],
  verifying: ['Ⅱ', '#BF5700', '等待自动复核', 'Waiting to verify'],
  complete: ['✓', '#15803D', '扫描已完成', 'Scan complete'],
  error: ['!', '#DC2626', '扫描出错，请打开侧栏查看', 'Scan error. Open the panel for details'],
};

export function scanBadgeState(job) {
  if (!job?.phase || job.phase === 'cancelled') return '';
  if (job.resumeOnStartup || job.phase === 'paused') return 'paused';
  if (job.phase === 'waiting') return job.verifyAt ? 'verifying' : 'waiting';
  if (job.phase === 'scanning' || job.phase === 'checking' || job.phase === 'running') return 'running';
  return job.phase === 'complete' ? 'complete' : 'error';
}

export async function setScanBadge(state, en, kind) {
  const badge = badges[state];
  const task = kind === 'idle' ? (en ? 'Idle mode' : '睡眠挂机') : (en ? 'Batch' : '批量操作');
  const taskStates = {
    running: ['进行中', 'Running'], paused: ['已暂停', 'Paused'], waiting: ['等待中', 'Waiting'],
    complete: ['已结束', 'Finished'], error: ['出错，请打开侧栏查看', 'Error. Open the panel for details'],
  };
  const status = kind && taskStates[state] ? task + ' · ' + taskStates[state][en ? 1 : 0] : badge?.[en ? 3 : 2];
  const title = badge ? chrome.i18n.getMessage('shortName') + ' · ' + status : chrome.i18n.getMessage('open');
  const action = chrome.action;
  await Promise.all([
    action.setTitle({ title }),
    ...(badge ? [action.setBadgeBackgroundColor({ color: badge[1] }), action.setBadgeTextColor({ color: '#FFFFFF' })] : []),
    action.setBadgeText({ text: badge?.[0] || '' }),
  ]);
}
