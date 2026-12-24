// 用户路径联调。临时浏览器仅载入合成首页，校验真实 panel.html 与内容脚本之间的设置、时间和账号边界。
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
const errors = [], unexpected = [];
browser.on('page', p => p.on('pageerror', e => errors.push(String(e))));
browser.setDefaultTimeout(8000);
const shot = async (p, name) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png' });
};
const me = user(1, { handle: 'visitor' }), lin = user(2, { handle: 'lin_write', name: '小林的开发日记' });
const people = [user(3, { handle: 'hello', name: '清风' }), lin, user(4, { handle: 'bean', name: '阿豆' })];
const texts = ['互关互赞，有关必回！', '周末试了个新办法，先把定价页上的三个套餐换成两个。今天才发现，有人在意的是能不能买断。', '互关一千人，半年后能叫上名字的只有三个。'];
const html = `<!doctype html><meta charset="utf-8"><title>往来簿 · 离线模拟首页</title>
<style>
body{color:#0f1419;margin:0 auto;max-width:600px;background:#fff;font:16px/1.58 system-ui}
a{text-decoration:none;color:inherit}nav,article{padding:18px 20px;border-bottom:1px solid #e3e8ed}
nav{display:flex;justify-content:space-between;align-items:center}small,time{color:#637381;font-size:14px}
[data-testid=tweetText]{margin-top:9px} [data-testid=User-Name] a:first-child{font-weight:700}
</style><nav><b>主页</b><small>模拟页面 · <a href="/visitor" data-testid="AppTabBar_Profile_Link">@visitor</a></small></nav>
<main data-testid="primaryColumn">${people.map(({ core: { name, screen_name: handle } }, i) =>
  '<article data-testid="tweet" id="p'+i+'"><div><div data-testid="User-Name"><a href="/'+handle+'">'+name+'</a> '+
  '<small>@'+handle+'</small> <a href="/'+handle+'/status/'+(100+i)+'"><time> · 1 小时</time></a></div>'+
  '<div data-testid="tweetText">'+texts[i]+'</div></div></article>').join('')}</main>`;
let requests = 0;
await browser.route('https://**/*', route => {
  const url = new URL(route.request().url());
  if (url.href === 'https://x.com/home') return route.fulfill({ contentType: 'text/html', body: html });
  if (url.href === 'https://x.com/i/api/graphql/Q/HomeTimeline' && route.request().method() === 'GET') {
    requests++;
    const hour = Date.now() - 3600000;
    const reply = (id, uid) => ({ in_reply_to_status_id_str: String(id), in_reply_to_user_id_str: String(uid) });
    return route.fulfill({ json: feed([
      post(90, lin, { text: '我把定价页改了三次，还没决定要不要保留月付。', at: hour - 900000 }),
      post(91, me, { text: '你有问过买过的人，当初为什么选月付吗？', at: hour - 700000, legacy: reply(90, 2) }),
      post(92, lin, { text: '有两位说只是临时用一个月。我准备把月付入口挪到下面试试。', at: hour - 600000, legacy: reply(91, 1) }),
      ...people.map((u, i) => post(100 + i, u, { text: texts[i], at: hour })),
    ]) });
  }
  if (url.pathname !== '/favicon.ico') unexpected.push(url.href);
  return route.abort();
});

try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const ext = await worker.evaluate(() => chrome.runtime.id);
  await browser.addCookies([{ name: 'twid', value: 'u%3D1', url: 'https://x.com/' }]);
  const x = await browser.newPage(), panel = await browser.newPage();
  await x.setViewportSize({ width: 610, height: 640 });
  await panel.setViewportSize({ width: 360, height: 760 });
  await x.goto('https://x.com/home');
  await panel.goto('chrome-extension://' + ext + '/src/panel.html');
  const setting = key => panel.evaluate(async k => (await chrome.storage.local.get(k))[k], key);
  const click = selector => panel.locator(selector).click();
  const wait = selector => panel.locator(selector).waitFor({ state: 'visible' });
  // 逐次等待 storage 返回，不能把 Promise 已创建当成条件已满足。
  async function stored(key, check) {
    const deadline = Date.now() + 8000;
    do {
      const value = await setting(key);
      if (check(value)) return value;
      await panel.waitForTimeout(50);
    } while (Date.now() < deadline);
    assert.fail('未等到设置变化 ' + key + ' ' + JSON.stringify(await setting(key)));
  }
  const waitForTrail = id => stored('wlbTrail:1', v => v?.items.some(p => p.id === id));
  await click('#agree');
  await panel.waitForFunction(() => document.getElementById('account').textContent.includes('@visitor'));
  await click('[data-go=read]');
  await wait('#readClean [data-clean-mode=off][aria-pressed=true]:enabled');
  await click('#readClean [data-clean-mode=mark]');
  await x.locator('#p0 [data-wlb-clean]').waitFor();
  assert.equal(await x.locator('[data-wlb-clean]').count(), 1);
  assert.equal(await x.locator('#p0 [data-testid=tweetText]').isVisible(), true);
  await click('#readClean [data-clean-mode=fold]');
  await x.locator('#p0[data-wlb-folded]').waitFor();
  assert.equal(await x.locator('#p0 [data-testid=tweetText]').isVisible(), false);
  await click('[data-go=settings]');
  await click('#options-pages > summary');
  await wait('#pageClean [data-clean-mode=fold][aria-pressed=true]');
  assert.equal(await panel.locator('#showLastChat').isChecked(), false);
  await click('label[for=showLastChat]');
  await stored('showLastChat', v => v === true);
  assert.ok(!await setting('capture'));
  assert.ok(!await setting('wlbTrail:1'));
  await wait('#chatRecording');
  await click('#chatRecordingGo');
  await wait('#view-hot');
  assert.equal(await panel.locator('#capture').isChecked(), false);
  await click('[data-target=trail]');
  await wait('#trailEnabled');
  assert.equal(await panel.locator('#trailEnabled').isChecked(), false);
  await click('#trailEnabled');
  await stored('capture', v => v === true);
  await x.bringToFront();
  await x.evaluate(() => fetch('/i/api/graphql/Q/HomeTimeline').then(r => r.json()));
  await waitForTrail('101');
  await waitForTrail('102');
  assert.ok(!(await setting('wlbTrail:1')).items.some(p => p.id === '100'));
  const chat = x.locator('#p1 [data-wlb-last-chat]');
  await chat.waitFor();
  assert.equal(await chat.innerText(), '上次聊过');
  await shot(x, '清爽时间线');
  await chat.click();
  const cdp = await browser.newCDPSession(x);
  const dom = async () => JSON.stringify((await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root);
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && !(await dom()).includes('月付入口')) await x.waitForTimeout(80);
  assert.match(await dom(), /改了三次.*为什么选月付.*月付入口/);
  assert.doesNotMatch(await x.locator('body').innerText(), /月付入口/);
  await shot(x, '上次聊过什么');
  await x.keyboard.press('Escape');
  await x.locator('#p0 [data-wlb-clean]').getByText('展开这条').click();
  assert.ok(!(await setting('wlbTrail:1')).items.some(p => p.id === '100'));
  await waitForTrail('100');
  await x.locator('#p0 [data-wlb-clean]').getByText('始终显示此人').click();
  await x.locator('#p0 [data-wlb-clean]').getByText('撤销').waitFor();
  assert.deepEqual(await setting('wlbCleanAllow:1'), ['hello']);
  await x.locator('#p0 [data-wlb-clean]').getByText('撤销').click();
  await stored('wlbCleanAllow:1', v => v?.length === 0);
  console.log('PASS 两处设置同步，折叠排除足迹，真实点击展开后计时，例外和撤销，帖子响应自动形成上次对话');
  await panel.bringToFront();
  await click('#trailMemory');
  await panel.locator('#trailSearch').fill('定价 买断');
  await panel.locator('#trailSearch').press('Enter');
  await wait('#trailList .hot');
  assert.equal(await panel.locator('#trailList .hot').count(), 1);
  assert.match(await panel.locator('#trailList .trailReason').innerText(), /定价.*买断/);
  assert.equal(await panel.locator('#trailList .hot a').first().getAttribute('href'), 'https://x.com/lin_write/status/101');
  for (const [lang, theme, width] of [['zh','light',360], ['zh','dark',320], ['en','light',300], ['en','dark',400]]) {
    await panel.setViewportSize({ width, height: 760 });
    await panel.emulateMedia({ colorScheme: theme });
    await panel.evaluate(lang => chrome.storage.local.set({ lang }), lang);
    await panel.waitForFunction(lang => document.documentElement.lang.startsWith(lang), lang);
    await click('#trailMemory');
    await panel.locator('#trailSearch').fill('定价 买断');
    await click('#trailFind');
    await wait('#trailList .hot');
    assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang + ' ' + width);
    await panel.evaluate(() => scrollTo(0, 0));
    await shot(panel, '文字线索-' + lang + '-' + width);
  }
  await panel.evaluate(() => chrome.storage.local.clear());
  await wait('#agree');
  assert.equal(await panel.locator('#trail').innerText(), '');
  await x.locator('[data-wlb-clean],[data-wlb-last-chat]').first().waitFor({ state: 'detached' });
  assert.equal(requests, 1);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log('PASS 足迹检索回到原帖，中英、明暗、300 至 400 像素，撤销同意，零额外请求');
} finally {
  await browser.close();
}
