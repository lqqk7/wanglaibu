import { savePosts, prune } from './lib/db.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
chrome.runtime.onStartup.addListener(() => prune().catch(console.error));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'posts' || sender.id !== chrome.runtime.id || !Array.isArray(msg.posts)) return;
  (async () => {
    const { consent, capture } = await chrome.storage.local.get(['consent', 'capture']);
    if (consent && capture) await savePosts(msg.posts.slice(0, 200));
  })().catch(console.error).finally(() => reply(true));
  return true;
});
