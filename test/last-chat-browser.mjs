// 使用临时资料目录和离线模拟页面。PLAYWRIGHT_CORE 可指定本机 playwright-core/index.mjs，CHROME 指向 Chrome for Testing。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { user, post, feed } from './fixtures.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const path = process.env.WLB_UNPACKED ? process.env.WLB_UNPACKED + '/' : fileURLToPath(new URL('..', import.meta.url));
const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : 'chromium', headless: true,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server',
    '--disable-extensions-except=' + path, '--load-extension=' + path],
});
const errors = [], unexpected = [];
let requestedFeeds = 0, servedFeeds = 0;
context.setDefaultTimeout(5000);
context.on('page', p => p.on('pageerror', e => errors.push(String(e))));
const markup = '<!doctype html><body style="background:white">' + ['alice', 'bob', 'unseen', 'me'].map((handle, i) =>
  `<article data-testid="tweet" id="${handle}"><div data-testid="User-Name"><a href="/${handle}">@${handle}</a></div>
  <a href="/${handle}/status/${100+i}"><time>today</time></a><div data-testid="tweetText">Post</div></article>`).join('');
await context.route('https://**/*', route => {
  const url = new URL(route.request().url());
  if (url.hostname === 'x.com' && url.pathname === '/home') return route.fulfill({ body: markup, contentType: 'text/html' });
  if (url.hostname === 'x.com' && url.pathname === '/i/api/graphql/Q/HomeTimeline') {
    servedFeeds++;
    return route.fulfill({ json: feed(['me', 'alice', 'bob', 'unseen'].map((handle, i) => post(i + 100, user(i + 1, { handle })))) });
  }
  if (url.hostname.endsWith('.invalid')) {
    if (url.pathname === '/') return route.fulfill({ body: '<!doctype html>', contentType: 'text/html' });
    if (/^\/(?:db|heat|last-chat)\.js$/.test(url.pathname)) {
      return route.fulfill({ body: readFileSync(path + 'src/lib' + url.pathname), contentType: 'application/javascript' });
    }
  }
  if (url.pathname !== '/favicon.ico') unexpected.push(url.href);
  return route.abort();
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const ext = await worker.evaluate(() => chrome.runtime.id);
  // 每种旧库使用独立 origin。真实 IndexedDB 验证同事务迁移、索引以及受阻后的恢复。
  for (const version of [0, 2, 3, 'blocked']) {
    const p = await context.newPage();
    await p.goto(`https://v${version}.invalid/`);
    const result = await p.evaluate(async version => {
      const now = Date.now(), saved = { viewerId: '1', id: '12', uid: '2', postedAt: now - 1, replyTo: '1', replyToPost: '11', text: 'old' };
      const old = version && await new Promise((resolve, reject) => {
        const q = indexedDB.open('wanglaibu', version === 2 ? 2 : 3);
        q.onerror = () => reject(q.error);
        q.onsuccess = () => resolve(q.result);
        q.onupgradeneeded = () => {
          const d = q.result;
          const posts = d.createObjectStore('posts', { keyPath: version === 2 ? 'id' : ['viewerId', 'id'] });
          posts.createIndex('postedAt', 'postedAt');
          posts.put(saved);
          const replies = d.createObjectStore('replies', { keyPath: 'id' });
          replies.createIndex('who', ['me', 'uid']);
          replies.put({ me: '1', uid: '2', id: '12', at: saved.postedAt });
          const kv = d.createObjectStore('kv');
          kv.put('preserved', 'probe');
          if (version !== 2) {
            const sent = d.createObjectStore('sent', { keyPath: 'id' });
            sent.createIndex('me', 'me');
            sent.put({ me: '1', uid: '2', id: '11', at: now - 2, direction: 'out' });
            posts.put({ ...saved, id: '11', uid: '1', postedAt: now - 2, replyTo: '2', replyToPost: '10', text: 'mine' });
          }
        };
      });
      const db = await import('/db.js');
      if (version === 'blocked') {
        const message = await db.chatRecords('1', ['2']).then(() => 'unexpected', e => e.message);
        if (!message.includes('blocked')) throw new Error('未按时返回');
        const unlocked = new Promise((resolve, reject) => {
          const req = indexedDB.open('wanglaibu', 4);
          req.onsuccess = () => { req.result.close(); resolve(); };
          req.onerror = () => reject(req.error);
        });
        old.close();
        await unlocked;
      } else if (old) old.close();
      if (!version) await db.savePosts([{ ...saved, toMe: '1' }], now);
      const kv = await db.getKV('probe');
      const all = await db.allPosts();
      const original = IDBObjectStore.prototype.get;
      const reads = [];
      IDBObjectStore.prototype.get = function (key) { reads.push(key); return original.call(this, key); };
      for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype]) proto.getAll = () => { throw new Error('不应扫描全表'); };
      const summary = await db.chatRecords('1', ['2', '3'], false, now);
      const other = await db.chatRecords('9', ['2'], false, now);
      const summaryReads = reads.length;
      const detail = await db.chatRecords('1', ['2'], true, now);
      const expired = await db.chatRecords('1', ['2'], true, now + 30 * 864e5);
      await db.clear();
      const cleared = await db.chatRecords('1', ['2'], false, now);
      return { kv, all, summary, summaryReads, detail, other, expired, cleared };
    }, version);
    assert.equal(result.kv, version ? 'preserved' : undefined);
    assert.equal(result.summaryReads, 0);
    assert.deepEqual(result.other, []);
    assert.deepEqual(result.cleared, []);
    assert.deepEqual(result.summary, [{ uid: '2', kind: version === 3 || version === 'blocked' ? 'chat' : 'reply' }]);
    assert.deepEqual(result.detail.lines.map(line => line.text), version === 2 ? [undefined] : !version ? ['old'] : ['mine', 'old']);
    assert.equal(result.all[0].viewerId, version === 2 ? '' : '1');
    assert.equal(result.expired.lines[0].id, '12');
    assert.equal(result.expired.lines[0].text, undefined);
    console.log('PASS IndexedDB', version);
    await p.close();
  }

  const panel = await context.newPage();
  await panel.goto('chrome-extension://' + ext + '/src/offscreen.html');
  const settings = data => panel.evaluate(data => chrome.storage.local.set(data), data);
  await settings({ consent: true, lang: 'zh', capture: false });
  await panel.evaluate(async () => {
    window.db = await import('./lib/db.js');
    const now = Date.now();
    const post = (id, uid, replyTo, replyToPost, text) => ({
      viewerId: '1', id, uid, postedAt: now - 6000 + Number(id), replyTo, replyToPost, text, toMe: replyTo === '1' ? '1' : '',
    });
    await db.savePosts([post('10', '2', '', '', '第一句'), post('11', '1', '2', '10', '第二句'), post('12', '2', '1', '11', '<img>第三句'),
      { ...post('13', '1', '3', '8', '旧正文'), postedAt: now - 31 * 864e5 }]);
  });
  await context.addCookies([{ name: 'twid', value: 'u%3D1', url: 'https://x.com/' }]);
  const page = await context.newPage();
  await page.goto('https://x.com/home');
  const cdp = await context.newCDPSession(page);
  const dom = async () => JSON.stringify((await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root);
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  });
  // 由模拟页面载入一次时间线，覆盖 content.js → MAIN world → follow.js 的真实关系开关。
  const rels = async () => {
    requestedFeeds++;
    await page.evaluate(() => fetch('/i/api/graphql/Q/HomeTimeline').then(response => response.json()));
  };
  const selector = '[data-wlb-last-chat]';
  const alice = page.locator('#alice ' + selector), bob = page.locator('#bob ' + selector);
  const dialog = page.locator('[data-wlb-chat-dialog]');
  await rels(); await settle();
  assert.equal(await page.locator(selector).count(), 0);
  await settings({ showLastChat: true });
  await settle(); await rels();
  await alice.waitFor();
  assert.equal(await alice.textContent(), '上次聊过');
  assert.equal(await bob.textContent(), '上次回复');
  assert.equal(await page.locator(selector).count(), 2);
  assert.equal(await page.locator('[data-wlb-follow]').count(), 0);
  assert.doesNotMatch(await dom(), /第一句|第二句|第三句/);
  await alice.evaluate(b => b.click());
  assert.equal(await dialog.count(), 0);
  await alice.click();
  await dialog.waitFor({ state: 'attached' });
  await settle();
  const snapshot = await dom();
  assert.match(snapshot, /第一句.*第二句.*<img>第三句/);
  for (const id of [10, 11, 12]) assert.ok(snapshot.includes('https://x.com/i/status/' + id));
  assert.equal(await dialog.evaluate(n => n.shadowRoot), null);
  assert.doesNotMatch(await page.locator('body').innerText(), /第一句|第二句|第三句/);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.count(), 0);
  assert.ok(await alice.evaluate(b => b === document.activeElement));
  await bob.click(); await settle();
  assert.match(await dom(), /本机只记下了这次回复的时间和帖子编号/);
  assert.doesNotMatch(await dom(), /旧正文/);
  await page.keyboard.press('Enter'); // 原生 dialog 默认聚焦关闭按钮
  assert.equal(await dialog.count(), 0);
  assert.ok(await bob.evaluate(b => b === document.activeElement));
  console.log('PASS 默认关闭、入口、可信点击、隔离弹窗、三句、时间链接、键盘和焦点');
  await page.evaluate(() => {
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.append(modal);
  });
  await alice.click();
  assert.equal(await dialog.count(), 0);
  await page.evaluate(() => document.querySelector('[role="dialog"]').remove());
  // 非模态悬浮卡片（无 aria-modal）不应阻止或误关上次聊过弹窗
  await page.evaluate(() => {
    const hover = document.createElement('div');
    hover.setAttribute('role', 'dialog');
    hover.id = 'hover-card';
    document.body.append(hover);
  });
  await alice.click();
  await dialog.waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  assert.equal(await dialog.count(), 0);
  await page.evaluate(() => document.getElementById('hover-card').remove());
  await page.evaluate(() => { history.replaceState(null, '', '/alice/status/100'); });
  await alice.click(); await settle();
  await page.evaluate(() => { document.body.style.backgroundColor = '#111'; });
  await settle();
  assert.equal(await dialog.getAttribute('data-dark'), '');
  await page.keyboard.press('Escape');
  assert.ok(await alice.evaluate(b => b === document.activeElement));
  await page.evaluate(() => { history.replaceState(null, '', '/home'); });
  // 让查询确实停在事务中，此时撤销开关。即使稍后解锁，旧正文也不得回到页面。
  await panel.evaluate(() => new Promise(resolve => {
    const q = indexedDB.open('wanglaibu');
    q.onsuccess = () => {
      const store = q.result.transaction('posts', 'readwrite').objectStore('posts');
      window.unlock = () => { window.unlock = null; q.result.close(); };
      const repeat = () => { if (window.unlock) store.get(['1', '10']).onsuccess = repeat; };
      repeat();
      resolve();
    };
  }));
  try {
    await alice.click(); await settle();
    assert.match(await dom(), /正在读取本机记录/);
    await settings({ showLastChat: false });
    await dialog.waitFor({ state: 'detached' });
  } finally {
    await panel.evaluate(() => unlock());
  }
  await settle();
  assert.doesNotMatch(await dom(), /第一句|第二句|第三句/);
  await settings({ showLastChat: true });
  await settle(); await rels(); await alice.waitFor();
  console.log('PASS X 弹层互斥、帖子页、即时换色、受阻时关闭开关');
  await alice.click();
  await page.locator('#alice').evaluate(n => n.setAttribute('data-wlb-folded', ''));
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await alice.count(), 0);
  await page.locator('#alice').evaluate(n => n.removeAttribute('data-wlb-folded'));
  await alice.click();
  await page.locator('#alice [data-testid="User-Name"] a').evaluate(n => n.setAttribute('href', '/bob'));
  await dialog.waitFor({ state: 'detached' });
  await settle();
  assert.equal(await alice.textContent(), '上次回复');
  await settings({ lang: 'en' });
  await page.getByText('Last reply', { exact: true }).first().waitFor();
  await page.evaluate(() => { document.body.style.backgroundColor = '#111'; });
  await bob.click(); await settle();
  assert.match(await dom(), /Only the time and post ID/);
  assert.equal(await dialog.getAttribute('data-dark'), '');
  await settings({ consent: false });
  await dialog.waitFor({ state: 'detached' });
  await bob.waitFor({ state: 'detached' });
  await settings({ consent: true });
  await settle(); await rels(); await bob.click();
  await page.evaluate(() => { document.cookie = 'twid=u%3D9; path=/'; });
  await dialog.waitFor({ state: 'detached' });
  await settle(); await rels(); await settle();
  assert.equal(await page.locator(selector).count(), 0);
  await page.evaluate(() => { document.cookie = 'twid=u%3D1; path=/'; });
  await settle(); await rels(); await bob.click();
  await panel.evaluate(() => db.clear());
  await dialog.waitFor({ state: 'detached' });
  await bob.waitFor({ state: 'detached' });
  await panel.evaluate(() => db.savePosts([{ id: '22', viewerId: '1', uid: '3', toMe: '1', replyTo: '1',
    replyToPost: '21', text: '一条新回复', postedAt: Date.now() - 1000 }]));
  await bob.click(); await settle();
  assert.match(await dom(), /一条新回复/);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  assert.equal(servedFeeds, requestedFeeds);
  console.log('PASS 折叠、节点复用、语言与主题、撤销同意、切号、清空、无额外请求');
} finally {
  await context.close();
}
