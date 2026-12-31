// 临时扩展配置和合成页面。阻断外网，不读用户浏览器、真实 X、磁盘下载目录或系统剪贴板。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = process.env.WLB_UNPACKED || fileURLToPath(new URL('..', import.meta.url));
const page = content => `<!doctype html><meta charset="utf-8">
  <style>body{font:16px/1.4 system-ui} article{padding:10px} a{margin-right:10px}</style>
  <a href="/visitor" data-testid="AppTabBar_Profile_Link">@visitor</a>
  <main data-testid="primaryColumn">${content}</main>`;
function post(id, text, attrs = '', extra = '', detail = false) {
  const time = '<a href="/writer/status/' + id + '"><time>1h</time></a>';
  return `<article data-testid="tweet" id="p${id}" ${attrs}>
    <div data-testid="User-Name"><a href="/writer">作者</a>${detail ? '' : time}</div>
    <div data-testid="tweetText">${text}</div>${detail ? time : ''}${extra}</article>`;
}
const home = page(post(701, '互关必回！<img alt="🔥">') + post(702, '在线的集合') + post(703, '来组个队') +
  post(704, '来组个队<img alt="👋🏻">', 'hidden') + post(705, '广告短语', '', '<div data-testid="placementTracking"></div>') +
  post(706, '装饰测试', 'style="visibility:hidden"') + post(707, '一闪而过', 'hidden') +
  post(708, '评论区扣1', 'hidden') +
  '<div style="height:1300px"></div>' + post(800, '屏幕外的帖子'));
const detail = page(post(987, '周末打卡', '', '', true) + post(988, '其他人的回复') + post(989, '互关必回！'));
const button = '[data-wlb-add-rule]';

test('真实扩展离线联调：曝光去重、两处设置、显式划词、详情页边界、分享 PNG 和撤销', async t => {
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROME_PATH || process.env.CHROME, headless: true, locale: 'zh-CN',
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server',
      '--disable-extensions-except=' + dir, '--load-extension=' + dir],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  const errors = [], unexpected = [];
  context.on('page', p => p.on('pageerror', err => errors.push(err.message)));
  await context.route('https://**/*', route => {
    const url = route.request().url();
    if (url === 'https://x.com/home') return route.fulfill({ contentType: 'text/html', body: home });
    if (url === 'https://x.com/writer/status/987') return route.fulfill({ contentType: 'text/html', body: detail });
    if (!url.endsWith('/favicon.ico')) unexpected.push(url);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const ext = await worker.evaluate(() => chrome.runtime.id);
  await context.addCookies([{ name: 'twid', value: 'u%3D1', url: 'https://x.com/' }]);
  const x = await context.newPage(), panel = await context.newPage();
  await x.setViewportSize({ width: 600, height: 850 });
  await panel.setViewportSize({ width: 310, height: 760 });
  await x.goto('https://x.com/home');
  await panel.goto('chrome-extension://' + ext + '/src/panel.html');
  const value = key => panel.evaluate(async k => (await chrome.storage.local.get(k))[k], key);
  const stats = () => value('wlbCleanDay:1');
  async function stored(key, test) {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      if (test(await value(key))) return;
      await panel.waitForTimeout(50);
    }
    assert.fail('未等到 ' + key + ' 变化，实际 ' + JSON.stringify(await value(key)));
  }
  const counted = seen => stored('wlbCleanDay:1', d => d?.seen === seen);
  const select = async (p, selector) => {
    await p.locator(selector + ' [data-testid=tweetText]').evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await p.keyboard.press('Shift');
  };
  await panel.click('#agree');
  await panel.waitForFunction(() => document.getElementById('account').textContent.includes('@visitor'));
  await panel.click('[data-go=read]');
  await panel.waitForSelector('#readClean [data-clean-mode=off][aria-pressed=true]:enabled');
  await select(x, '#p703');
  assert.equal(await x.locator(button).count(), 0);
  assert.equal(await stats(), undefined);
  await panel.click('#readClean [data-clean-mode=fold]');
  await x.bringToFront();
  await x.waitForSelector('#p701[data-wlb-folded]');
  await x.locator('#p707').evaluate(e => { e.hidden = false; setTimeout(() => { e.hidden = true; }, 100); });
  await counted(3);
  const first = await stats();
  assert.deepEqual(first, { day: first.day, seen: 3, mutual: 1, social: 1, custom: 0, folded: 2 });
  await select(x, '#p705');
  assert.equal(await x.locator(button).count(), 0);
  await select(x, '#p703');
  await x.waitForSelector(button);
  await x.locator(button).evaluate(b => b.click());
  assert.equal(await value('wlbCleanRules:1'), undefined);
  await x.click(button);
  await x.waitForSelector('#p703[data-wlb-folded]');
  assert.deepEqual(await value('wlbCleanRules:1'), { added: ['来组个队'], removed: [] });
  await x.locator('#p704').evaluate(e => { e.hidden = false; });
  await x.waitForSelector('#p704[data-wlb-folded]');
  await counted(4);
  assert.deepEqual(await stats(), { ...first, seen: 4, custom: 1, folded: 3 });
  const second = await context.newPage();
  await second.goto('https://x.com/home');
  await second.waitForSelector('#p703[data-wlb-folded]');
  await second.locator('#p708').evaluate(e => { e.hidden = false; });
  await counted(5);
  assert.deepEqual(await stats(), { ...first, seen: 5, custom: 1, social: 2, folded: 4 });
  await second.close();

  await panel.click('#readClean .cleanPause');
  await x.locator('[data-wlb-clean]').first().waitFor({ state: 'detached' });
  await x.bringToFront();
  await x.locator('#p707').evaluate(e => { e.hidden = false; });
  await x.waitForTimeout(850);
  assert.equal((await stats()).seen, 5);
  await x.goto('https://x.com/writer/status/987');
  await select(x, '#p987');
  assert.equal(await x.locator(button).count(), 0);
  await panel.locator('#readClean').getByRole('button', { name: '立即恢复' }).click();
  await x.bringToFront();
  await x.waitForFunction(() => [...document.querySelectorAll('style')].some(s => s.textContent.includes('[data-wlb-add-rule]')));
  await select(x, '#p988');
  assert.equal(await x.locator(button).count(), 0);
  for (const [where, attr] of [['[data-testid=User-Name]', 'icon-lock'], ['#p987', 'quoteTweet']]) {
    await x.locator(where).first().evaluate((el, id) => {
      const skipped = document.createElement('span');
      skipped.dataset.testid = id;
      el.append(skipped);
    }, attr);
    await select(x, '#p987');
    assert.equal(await x.locator(button).count(), 0);
    await x.locator('[data-testid=' + attr + ']').evaluate(el => el.remove());
  }
  await select(x, '#p987');
  await x.waitForSelector(button);
  await x.keyboard.press('Escape');
  assert.equal(await x.locator(button).count(), 0);
  await select(x, '#p987');
  await x.click(button);
  await stored('wlbCleanRules:1', r => r?.added.includes('周末打卡'));
  assert.equal(await x.locator('[data-wlb-clean]').count(), 0);
  await panel.bringToFront();
  await panel.click('#readClean .cleanRules summary');
  await panel.locator('#readClean .cleanRules').getByRole('button', { name: '删除 周末打卡' }).waitFor();
  const editor = panel.locator('#readClean .cleanRules');
  const before = await value('wlbCleanRules:1');
  await editor.locator('form input').fill('找读书搭子');
  await editor.locator('.cleanPreview').fill('早安！找读书搭子👋');
  assert.match(await editor.locator('.cleanResult').innerText(), /添加后.*命中「找读书搭子」/);
  assert.deepEqual(await value('wlbCleanRules:1'), before);
  assert.equal(await panel.evaluate(async () => JSON.stringify(await chrome.storage.local.get()).includes('找读书搭子')), false);
  if (process.env.SHOTS) {
    mkdirSync(process.env.SHOTS, { recursive: true });
    await panel.locator('#readClean').evaluate(el => {
      document.activeElement.blur();
      el.scrollIntoView({ block: 'start' });
    });
    await panel.screenshot({ path: process.env.SHOTS + '/清爽时间线-预览.png' });
  }
  await editor.locator('.cleanPreview').fill('想找读书搭子，先读哪本？');
  assert.match(await editor.locator('.cleanResult').innerText(), /保留.*问句/);
  await panel.click('[data-go=settings]');
  await panel.click('#options-pages > summary');
  await panel.click('#pageClean .cleanRules summary');
  await panel.locator('#pageClean .cleanRules').getByRole('button', { name: '删除 来组个队' }).waitFor();
  await panel.click('#pageClean .cleanReport summary');
  const report = panel.locator('#pageClean .cleanReport');
  await report.locator('canvas[width="1200"][height="675"]').waitFor();
  assert.match(await report.innerText(), /今日刷到 5.*命中 4.*只标记 0 条.*收起 4 条.*互关互赞 1.*报到交友 2.*自定义规则 1/s);
  assert.ok(await report.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  await panel.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      write: async ([item]) => { window.copied = await (await item.getType('image/png')).arrayBuffer(); },
    } });
  });
  await report.getByRole('button', { name: '复制图片' }).click();
  await report.getByText('图片已复制。').waitFor();
  const dl = panel.waitForEvent('download');
  await report.getByRole('button', { name: '下载图片' }).click();
  const download = await dl;
  assert.equal(download.suggestedFilename(), 'wanglaibu-clean-' + first.day + '.png');
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const png = Buffer.concat(chunks);
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 675);
  if (process.env.SHOTS) {
    mkdirSync(process.env.SHOTS, { recursive: true });
    writeFileSync(process.env.SHOTS + '/清爽时间线-今日分享图.png', png);
    await report.screenshot({ path: process.env.SHOTS + '/清爽时间线-统计.png' });
  }
  assert.deepEqual(await panel.evaluate(() => [...new Uint8Array(window.copied, 0, 24)]), [...png.subarray(0, 24)]);
  // 窄栏只缩放预览，导出图使用原始版心。大数字也要为英文分类名留出间隔。
  for (const en of [false, true]) {
    const lines = await panel.evaluate(async en => {
      const { printCleanReport } = await import('./lib/clean-report.js');
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d'), lines = [];
      ctx.fillText = (text, x, y, max) => {
        const width = Math.min(max, ctx.measureText(text).width);
        const left = ctx.textAlign === 'right' ? x - width : x;
        lines.push({ left, right: left + width, y, text });
      };
      printCleanReport(canvas, { day: '2026-12-31', seen: 1234567, mutual: 12443, social: 32412,
        custom: 12887, folded: 32000, viewer: '@private', customText: '保密短语' }, en);
      return lines;
    }, en);
    assert.ok(lines.some(line => line.text === '4.7%'));
    assert.doesNotMatch(JSON.stringify(lines), /@private|保密短语/);
    for (const a of lines) for (const b of lines) {
      if (a !== b && Math.abs(a.y - b.y) < 8) assert.ok(a.right + 8 <= b.left || b.right + 8 <= a.left, a.text + ' / ' + b.text);
    }
  }
  assert.equal((await stats()).seen, 5);
  assert.equal(await value('wlbTrail:1'), undefined);
  await panel.evaluate(() => chrome.storage.local.set({ consent: false }));
  await stored('wlbCleanDay:1', d => !d);
  assert.ok(!await panel.evaluate(async () => (await chrome.storage.local.getKeys()).some(k => /^wlbClean(?:Day|Seen):/.test(k))));
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
});
