// 从已解压的 0.3.4 升级。两次独立启动 Chrome，共用本测试创建的资料和扩展路径。
// WLB_PREVIOUS_UNPACKED 指定旧包，WLB_UNPACKED 指定新包，未指定新包时使用工作区。
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const previous = process.env.WLB_PREVIOUS_UNPACKED;
const current = process.env.WLB_UNPACKED || fileURLToPath(new URL('..', import.meta.url));
const version = dir => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).version;
assert.ok(previous, '请用 WLB_PREVIOUS_UNPACKED 指定解压后的 0.3.4 目录');
assert.equal(version(previous), '0.3.4');
assert.notEqual(version(current), '0.3.4');
const dir = mkdtempSync(join(tmpdir(), 'wlb-upgrade-'));
const ext = join(dir, 'extension'), errors = [];
let browser;
async function load(source) {
  for (const file of ['manifest.json', 'icons', '_locales', 'src']) cpSync(join(source, file), join(ext, file), { recursive: true });
  browser = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: process.env.CHROME, headless: true, locale: 'zh-CN',
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server',
      '--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  browser.setDefaultTimeout(8000);
  await browser.route(/^https?:/, route => {
    const url = route.request().url();
    if (url === 'https://x.com/home') return route.fulfill({ contentType: 'text/html', body:
      '<html><meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/visitor">本人</a><main data-testid="primaryColumn"></main></html>' });
    if (!url.endsWith('/favicon.ico')) errors.push(url);
    return route.abort();
  });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const id = await worker.evaluate(() => chrome.runtime.id);
  assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().version), version(source));
  await browser.addCookies([{ name: 'twid', value: 'u%3D1', url: 'https://x.com/' }]);
  await (await browser.newPage()).goto('https://x.com/home');
  const panel = await browser.newPage();
  panel.on('pageerror', e => errors.push(e.message));
  await panel.goto('chrome-extension://' + id + '/src/panel.html');
  return { id, panel };
}
try {
  const old = await load(previous);
  await old.panel.locator('#agree').click();
  await old.panel.waitForFunction(() => document.querySelector('#account')?.textContent.includes('@visitor'));
  const snapshot = await old.panel.evaluate(async () => {
    const R = await import('./lib/relations.js');
    const { finishScan } = await import('./lib/scan-merge.js');
    const { make } = await import('./lib/backup.js');
    const { updateTrail } = await import('./lib/trail.js');
    const { savePosts } = await import('./lib/db.js');
    const now = Date.now(), day = 864e5;
    const user = (id, followsMe) => ({ id, name: '联系人' + id, handle: 'user' + id, iFollow: true, followsMe, blue: true });
    let s = finishScan(R.emptyState(), [user('7', false), user('8', true)], [user('8', true), user('9', true)],
      { followers: 2, following: 2 }, now - day);
    s.met[7] = now - 80 * day;
    s = R.afterAction(s, '8', 'unfollow', now - 5000);
    s.notes[8] = '原备注';
    s.tags[8] = ['产品'];
    const post = { id: '111', uid: '7', viewerId: '1', handle: 'user7', name: '作者', types: [], text: '同一份资料里的旧收藏', postedAt: now - day, views: 10 };
    const later = { ...post, id: '222', text: '这条别忘了回' };
    let trail = updateTrail(null, { action: 'enable', value: true }, now);
    trail = updateTrail(trail, { action: 'saved', id: post.id, value: true, post }, now);
    trail = updateTrail(trail, { action: 'later', id: later.id, value: true, post: later }, now);
    await savePosts([post]);
    await chrome.storage.local.set({ state_1: s, 'wlbTrail:1': trail, capture: true, 'wlbClean:1': 'fold',
      'wlbCleanAllow:1': ['user8'], reading_1: { ideas: [{ id: post.id, title: '旧版选题', note: '旧版笔记', at: now }] } });
    return JSON.stringify(make(await chrome.storage.local.get(), [post], [], now, [], true));
  });
  assert.equal(JSON.parse(snapshot).accounts['1'].followHistory, undefined);
  await browser.close();
  const { id, panel } = await load(current);
  assert.equal(id, old.id);
  await panel.waitForFunction(() => document.querySelector('#account')?.textContent.includes('@visitor'));
  await panel.locator('[data-inbox=toggle]').click();
  await panel.locator('[data-inbox=done-222]').waitFor();
  assert.match(await panel.locator('#replyInbox').innerText(), /这条别忘了回/);
  assert.equal(await panel.locator('[data-inbox=show]').isChecked(), true);
  assert.equal(await panel.locator('[data-inbox=notify]').isChecked(), false);
  await panel.locator('[data-go=read]').click();
  await panel.locator('#readClean [data-clean-mode=fold][aria-pressed=true]').waitFor();
  await panel.locator('[data-target=ideas]').click();
  await panel.locator('#ideaList .ideaEdit').waitFor();
  assert.equal(await panel.locator('#ideaList .ideaSimilar').count(), 1, '同一条收藏和灵感合并为一张卡片');
  assert.match(await panel.locator('#ideaList').innerText(), /旧版笔记/);
  const outcomes = await panel.evaluate(async text => {
    const { read } = await import('./lib/backup.js');
    const { withGap, emptyState, lists } = await import('./lib/relations.js');
    const { overdue, idlePlan } = await import('./lib/stats.js');
    const { allPosts } = await import('./lib/db.js');
    const restored = read(text), stored = await chrome.storage.local.get();
    const inspect = s => [s.notes[8], s.tags[8][0], s.followHistory[8].type, overdue(s, 7, Date.now()).length,
      lists(s).fan.map(u => u.id).sort(), idlePlan(s, { days: 7, now: Date.now() }).follow];
    return [inspect(withGap({ ...emptyState(), ...stored.state_1 })), inspect(restored.accounts[1]),
      restored.trails[1].items.filter(p => p.saved || p.later).length, restored.readings[1].ideas[0].note,
      restored.cleans[1].allow, (await allPosts('1')).find(p => p.id === '111')?.text];
  }, snapshot);
  const same = ['原备注', '产品', 'unfollow', 0, ['8', '9'], ['9']];
  assert.deepEqual(outcomes, [same, same, 2, '旧版笔记', ['user8'], '同一份资料里的旧收藏']);
  assert.deepEqual(errors, []);
  console.log('PASS 0.3.4 → ' + version(current) + ' 同扩展路径与资料，名册、操作保护、回关日期、旧格式备份、收藏去重、待回、笔记、清爽模式和 IndexedDB 正文');
} finally {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}
