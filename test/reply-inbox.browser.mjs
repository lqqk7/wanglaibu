// 独立的临时 Chrome 配置，所有 X 请求都用合成响应，绝不访问真实账号。
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { user, post, feed } from './fixtures.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = process.env.WLB_UNPACKED || fileURLToPath(new URL('..', import.meta.url));
const browser = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : 'chromium',
  headless: true, locale: 'zh-CN', deviceScaleFactor: 1,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server',
    '--disable-extensions-except=' + dir, '--load-extension=' + dir],
});
browser.setDefaultTimeout(7000);
const errors = [], unexpected = [];
browser.on('page', page => {
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('favicon.ico')) errors.push(m.text()); });
});
const me = user(1, { handle: 'visitor' });
const lin = user(2, { handle: 'lin_write', name: '小林的开发日记' });
const other = user(3, { handle: 'maple', name: '枫叶' });
const note = '试了把年付入口挪到第二屏，反倒有更多人问起了买断。你那边怎么样？';
const texts = [note, '猫把水碗打翻了。', '原来月底也可以导出明细，步骤写在这里。'];
let owner = 1, replies = [];
const mock = () => '<!doctype html><meta charset="utf-8"><title>往来簿 X 离线模拟</title>' +
  '<style>body{font:16px/1.6 system-ui;color:#182135;margin:2em}article{padding:20px;border-bottom:1px solid #dde3ee}a{color:inherit}</style>' +
  '<a data-testid="AppTabBar_Profile_Link" href="/' + (owner === 1 ? 'visitor' : 'visitor2') + '">我</a>' +
  '<main data-testid="primaryColumn">' + texts.map((s, i) =>
    '<article data-testid="tweet" id="p' + i + '"><div><div data-testid="User-Name"><a href="/lin_write">小林的开发日记</a>' +
    ' @lin_write <a href="/lin_write/status/' + (100 + i) + '"><time>1小时前</time></a></div>' +
    '<div data-testid="tweetText">' + s + '</div></div></article>').join('') + '</main>';
await browser.route('https://**/*', route => {
  const url = new URL(route.request().url());
  if (url.href === 'https://x.com/home') return route.fulfill({ contentType: 'text/html', body: mock() });
  if (url.href === 'https://x.com/i/api/graphql/Q/HomeTimeline' && route.request().method() === 'GET')
    return route.fulfill({ json: feed(replies) });
  if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
  unexpected.push(url.href);
  return route.abort();
});
const reply = (id, author, parent, uid, text, at = Date.now()) => post(id, author, {
  text, at, legacy: { in_reply_to_status_id_str: String(parent), in_reply_to_user_id_str: String(uid) },
});
const cookie = async id => {
  owner = id;
  await browser.addCookies([{ name: 'twid', value: 'u%3D' + id, url: 'https://x.com/' }]);
};
let panel;
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const ext = await worker.evaluate(() => chrome.runtime.id);
  await cookie(1);
  const x = await browser.newPage();
  panel = await browser.newPage();
  await x.setViewportSize({ width: 640, height: 710 });
  await panel.setViewportSize({ width: 360, height: 830 });
  await x.goto('https://x.com/home');
  await panel.goto('chrome-extension://' + ext + '/src/panel.html');
  const box = panel.locator('#replyInbox');
  const button = key => box.locator('[data-inbox="' + key + '"]');
  const click = key => button(key).click();
  const trail = () => panel.evaluate(async () => (await chrome.storage.local.get('wlbTrail:1'))['wlbTrail:1']);
  const set = obj => panel.evaluate(p => chrome.storage.local.set(p), obj);
  const activity = async rows => {
    replies = rows;
    await x.evaluate(() => fetch('/i/api/graphql/Q/HomeTimeline').then(r => r.json()));
  };
  const shot = async name => {
    await panel.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name + ' 页面横向溢出');
    assert.equal(await panel.locator('dialog:modal').count(), 0);
    assert.ok(await panel.evaluate(() => document.elementFromPoint(20, innerHeight - 16)?.closest('nav')?.id === 'nav'), name + ' 主导航未显示');
    if (!process.env.SHOTS) return;
    mkdirSync(process.env.SHOTS, { recursive: true });
    await panel.screenshot({ path: process.env.SHOTS + '/' + name + '.png' });
  };
  await panel.locator('#agree').click();
  await panel.waitForFunction(() => document.querySelector('#account').textContent.includes('@visitor'));
  await click('toggle');
  assert.equal(await button('show').isChecked(), false);
  assert.equal(await x.locator('[data-wlb-later]').count(), 0);
  await click('show');
  await x.bringToFront();
  const first = x.locator('#p0 [data-wlb-later]');
  await first.waitFor();
  await x.waitForTimeout(820);
  assert.equal((await trail()).items.length, 0);
  await first.click();
  await x.locator('#p0 [data-wlb-later][aria-pressed=true]').waitFor();
  await button('done-100').waitFor();
  assert.deepEqual((await trail()).items.map(p => p.text), [note]);
  assert.equal((await trail()).enabled, false);
  assert.ok(!await panel.evaluate(async () => (await chrome.storage.local.get('capture')).capture));
  await panel.bringToFront();
  await button('remind-100').selectOption('hour');
  await box.locator('.inboxTime').waitFor();
  const remaining = (await trail()).items[0].remindAt - Date.now();
  assert.ok(remaining > 3550000 && remaining <= 3600000);
  await shot('待回清单-单条保存');
  await panel.reload();
  await click('toggle');
  await box.locator('.inboxTime').waitFor();
  await button('remind-100').selectOption('cancel');
  await box.locator('.inboxTime').waitFor({ state: 'detached' });
  assert.ok(!(await trail()).items[0].remindAt);
  await click('done-100');
  await click('done');
  await button('later-100').waitFor();
  assert.match(await box.innerText(), /手动标记/);
  await click('later-100');
  await click('pending');
  await button('remind-100').selectOption('tomorrow');
  await box.locator('.inboxTime').waitFor();
  const saved = await trail();
  assert.equal(new Date(saved.items[0].remindAt).getHours(), 9);
  saved.items[0].remindAt = Date.now() - 1000;
  await set({ 'wlbTrail:1': saved });
  await box.locator('.inboxToggle .inboxDue').waitFor();
  assert.match(await box.innerText(), /1 条到期/);
  assert.equal(await button('notify').isChecked(), false);
  console.log('PASS 手动入口与记录开关解耦，仅存点击项，重载、取消、重开与侧栏到期提示');
  await click('capture');
  await panel.locator('#capture').check();
  await panel.waitForFunction(async () => !!(await chrome.storage.local.get('capture')).capture);
  await panel.locator('[data-go=today]').click();
  await activity([
    reply(104, lin, 80, 1, '组合年付和买断，退款是按哪个方案算？', Date.now() - 20000),
    reply(105, other, 82, 1, '补了一组数据，图在二楼。', Date.now() - 10000),
    reply(106, me, 103, 2, '给同一作者的另一条回复。'),
    reply(109, other, 100, 2, '其他人回了这条。'),
  ]);
  await panel.waitForFunction(() => document.querySelector('[data-inbox=missed]')?.textContent.includes('2'));
  assert.ok((await trail()).items[0].later, '同作者或他人回复不能归档');
  await panel.emulateMedia({ colorScheme: 'dark' });
  await panel.setViewportSize({ width: 390, height: 810 });
  await shot('待回清单-到期');
  await click('missed');
  await button('ignore-104').waitFor();
  await click('ignore-104');
  await button('undo').waitFor();
  assert.equal(await button('ignore-104').count(), 0);
  await click('undo');
  await button('ignore-104').waitFor();
  await panel.emulateMedia({ colorScheme: 'light' });
  await panel.setViewportSize({ width: 320, height: 900 });
  await shot('待回清单-可能漏回');
  await click('later-104');
  await click('pending');
  await button('done-104').waitFor();
  await x.waitForTimeout(1100); // 合成响应的 X 时间只到秒，晚于重新加入的时间
  await activity([reply(112, me, 100, 2, '这次我们改成按月整理数据。'), reply(113, me, 105, 3, '看到了，谢谢。')]);
  await panel.waitForFunction(() => document.querySelector('[data-inbox=done]')?.textContent.includes('2'));
  const archived = (await trail()).items.find(p => p.id === '100');
  assert.ok(archived.repliedAt && !archived.remindAt && !archived.later && !archived.byHand);
  await click('done');
  await button('later-100').waitFor();
  await button('later-105').waitFor();
  assert.match(await box.innerText(), /已找到回复/);
  await activity([
    reply(114, lin, 82, 1, '八天前收到，当时没空回。', Date.now() - 8 * 864e5),
    reply(115, lin, 83, 1, '九天前的来帖不再提示漏回。', Date.now() - 9 * 864e5),
    reply(116, me, 114, 2, '昨天才回复了这条。', Date.now() - 864e5),
  ]);
  await button('later-114').waitFor();
  assert.match(await button('missed').innerText(), /0/);
  assert.equal(await button('later-115').count(), 0);
  await set({ lang: 'en' });
  await panel.waitForFunction(() => document.querySelector('[data-inbox=toggle]')?.innerText.includes('Reply list'));
  await shot('待回清单-英文窄屏');
  assert.doesNotMatch(await button('done').innerText(), /[\u4e00-\u9fa5]/);
  await panel.setViewportSize({ width: 800, height: 850 });
  await shot('待回清单-英文桌面');
  console.log('PASS 可能漏回按直接父帖核对、忽略与撤销、自动归档并清提醒、双语窄屏和桌面');
  await panel.evaluate(async () => {
    const { emptyState } = await import('./lib/relations.js');
    const { finishScan } = await import('./lib/scan-merge.js');
    const db = await import('./lib/db.js');
    const now = Date.now(), day = 864e5;
    const names = { 21: 'lin_studio', 22: 'yu_design', 23: 'kiki_lab', 24: 'maple_daily' };
    const u = n => ({ id: String(n), handle: names[n], name: ['小林工作室', '小宇的设计笔记', '阿琪', '枫叶日记'][n - 21] });
    const mine = [21, 22, 23];
    const scan = (s, fans, age) => finishScan(s, mine.map(u), fans.map(u), { following: 3, followers: fans.length }, now - age * day);
    let s = scan(emptyState(), mine, 35);
    s.starred = { 21: now - 10 * day };
    s = scan(s, [], 6);
    s = scan(s, [21, 22, 24], 5);
    const r = (uid, n, age, out = false) => ({ id: String(uid * 100 + n), me: '1', uid: String(uid), at: now - age * day,
      ...(out ? { direction: 'out' } : {}) });
    await db.restore([], [r(23, 1, 9), r(23, 3, 8), r(24, 1, 4), r(24, 3, 2)],
      [r(23, 2, 9, true), r(24, 2, 3, true), r(24, 4, 1, true)]);
    await chrome.storage.local.set({ state_1: s, lang: 'zh' });
  });
  await panel.setViewportSize({ width: 380, height: 900 });
  await panel.reload();
  await panel.locator('.relationship-more').click();
  const alerts = panel.locator('#days .relationship-alert');
  assert.equal(await alerts.count(), 4);
  assert.match(await alerts.first().innerText(), /新往来 · @maple_daily/);
  assert.match(await alerts.nth(1).innerText(), /★ @lin_studio 又关注了你/);
  assert.match(await alerts.nth(2).innerText(), /@yu_design 又关注了你/);
  assert.match(await alerts.last().innerText(), /@kiki_lab 已取消互关/);
  await panel.evaluate(() => scrollTo(0, 0));
  await shot('今日-推友动态');
  await alerts.first().click();
  await panel.locator('#view-person').waitFor();
  assert.match(await panel.locator('#pName').innerText(), /枫叶日记/);
  await panel.locator('#pActs .solid').waitFor();
  assert.match(await panel.locator('#pActs').innerText(), /回关/);
  await panel.locator('#back').click();
  // 在 IndexedDB 返回之前检查，不能让上一位联系人的操作跟着新标题一起出现。
  const nextPerson = await alerts.nth(1).evaluate(button => {
    button.click();
    const text = id => document.getElementById(id).textContent;
    return { name: text('pName'), buttons: text('pActs'), description: text('pSay'), log: text('pLog') };
  });
  assert.match(nextPerson.name, /小林工作室/);
  assert.match(nextPerson.buttons, /取关/);
  assert.doesNotMatch(nextPerson.buttons, /回关/);
  assert.match(nextPerson.description, /互相关注/);
  assert.doesNotMatch(nextPerson.log, /回复了你/);
  await panel.locator('#back').click();
  await set({ lang: 'en' });
  await panel.waitForFunction(() => document.querySelector('.relationship-alert')?.textContent.includes('New contact'));
  await panel.setViewportSize({ width: 300, height: 850 });
  await shot('今日-推友动态英文窄屏');
  console.log('PASS 四类关系动态在真实今日页展示、展开去重、中英窄屏与详情返回');
  await cookie(9);
  await x.reload();
  await panel.waitForFunction(async () => (await chrome.storage.local.get('wlbViewerId')).wlbViewerId === '9');
  await click('toggle');
  assert.doesNotMatch(await box.innerText(), /买断|小林|枫叶/);
  assert.equal(await button('show').isChecked(), false);
  assert.equal(await x.locator('[data-wlb-later]').count(), 0);
  await panel.evaluate(() => chrome.storage.local.clear());
  await box.waitFor({ state: 'hidden' });
  assert.equal(await box.innerText(), '');
  // 清空扩展数据不会清除 Chrome 已授的可选权限。模拟以前只开过待回通知的用户重新同意。
  await panel.evaluate(() => { chrome.permissions.contains = async p => p.permissions?.includes('notifications'); });
  await panel.locator('#agree').click();
  await box.waitFor({ state: 'visible' });
  const modes = await panel.evaluate(async () => (await import('./lib/reply-reminders.js')).notificationModes());
  assert.deepEqual(modes, { scan: false, reply: false });
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log('PASS 切号和撤回授权清空界面，无外部请求、页面异常或控制台错误');
} catch (e) {
  console.error(errors, unexpected, await panel?.locator('body').innerText().catch(() => ''));
  throw e;
} finally {
  await browser.close();
}
