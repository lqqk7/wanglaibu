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

// 独立实例只模拟模型接口。验证未安装、已安装、失败和关闭时仍有在途结果，不下载真实权重。
async function compareModel(panel) {
  const result = await panel.evaluate(async () => {
    const { initIdeaCompare } = await import('./lib/ideas-compare.js');
    const host = document.body.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'closed' });
    const el = (tag, props = {}, ...kids) => {
      const n = Object.assign(document.createElement(tag), props);
      n.append(...kids.filter(k => k != null));
      return n;
    };
    root.append(el('div', { id: 'ideaEditor' }));
    const calls = [];
    const searchTools = { available: false, async searchHistory({ viewer, posts }) {
      calls.push([viewer, posts.map(p => p.id)]);
      return [{ id: '3', score: .9 }];
    } };
    const compare = initIdeaCompare({ $: id => root.getElementById(id), el, t: zh => zh,
      btn: (textContent, className, onclick) => el('button', { textContent, className, onclick }),
      link: (_, text) => text, postHref: id => id, searchTools });
    const rows = ['产品定价', '商店定价', '收费策略'].map((title, i) => ({ id: String(i + 1), idea: { title } }));
    const open = () => compare.show(rows[0], rows, '1');
    const texts = () => root.querySelector('#ideaCandidates').textContent;
    await open();
    const offline = texts();
    compare.close();
    searchTools.available = true;
    await open();
    const semantic = texts();
    compare.close();
    searchTools.searchHistory = async () => { throw Error('model unavailable'); };
    await open();
    const fallback = texts();
    compare.close();
    let signal, finish;
    searchTools.searchHistory = opts => new Promise(resolve => { signal = opts.signal; finish = resolve; });
    const pending = open();
    compare.close();
    finish([{ id: '3', score: .9 }]);
    await pending;
    const cleared = signal.aborted && !root.querySelector('dialog').open && !root.querySelector('dialog').textContent;
    host.remove();
    return { calls, offline, semantic, fallback, cleared };
  });
  assert.deepEqual(result.calls, [['1', ['2', '3']]]);
  assert.match(result.offline, /商店定价/);
  assert.doesNotMatch(result.offline, /收费策略/);
  assert.match(result.semantic, /语义相近.*收费策略/);
  assert.equal(result.fallback, result.offline);
  assert.equal(result.cleared, true);
  console.log('PASS 可选 BGE 接口模拟：按需比对、仅传候选、失败保留文字结果、关闭后丢弃迟到响应');
}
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
  assert.equal(await panel.locator('#trailList .trailReason[data-match=all]').innerText(), '全部线索命中 · 定价、买断');
  assert.match(await panel.locator('#trailList .hot p').innerText(), /定价.*买断/);
  assert.equal(await panel.locator('#trailList .hot a').first().getAttribute('href'), 'https://x.com/lin_write/status/101');
  // 只在临时浏览器上下文中记录写入内容，测试不触碰用户的系统剪贴板。
  await panel.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
  });
  const saveIdea = async (folder, title, note) => {
    await panel.locator('#ideaFolder').fill(folder);
    await panel.locator('#ideaTitle').fill(title);
    await panel.locator('#ideaNote').fill(note);
    await click('#ideaSave');
    await panel.locator('#ideaEditor').waitFor({ state: 'hidden' });
  };
  const one = '#ideaList [data-id="101"]', two = '#ideaList [data-id="201"]';
  await panel.locator('#trailList').getByRole('button', { name: '记灵感' }).click();
  await wait('#ideaEditor');
  assert.equal(await panel.locator('#ideaNote').inputValue(), '');
  await panel.locator('#ideaNote').fill('自己的想法');
  await click('#ideaAngles button:first-child');
  await click('#ideaAngles button:first-child');
  assert.equal(await panel.locator('#ideaNote').inputValue(), '自己的想法');
  await saveIdea('独立开发', '定价页该留几个套餐？', '先问清楚用户需要买断的原因。');
  assert.equal(await panel.locator('#trailSearch').inputValue(), '定价 买断');
  assert.equal(await panel.locator('#trailList .hot').count(), 1);
  const saved = await setting('reading_1');
  assert.equal(saved.ideas[0].folder, '独立开发');
  assert.doesNotMatch(JSON.stringify(saved), /周末试了个新办法|lin_write/);
  // 另外一个账号同名专题的私密笔记、普通足迹不能混入本机收藏。
  await panel.evaluate(async () => {
    const key = 'wlbTrail:1';
    const data = (await chrome.storage.local.get(key))[key];
    data.items.push({ id: '201', handle: 'indie', name: '独立开发日记', seenAt: Date.now(), saved: true, text: '定价实验：按月订阅比按年订阅更适合季节性需求。' });
    await chrome.storage.local.set({ [key]: data, reading_2: { ideas: [{ id: '201', at: Date.now(), title: '别的账号', note: '私密笔记', folder: '独立开发' }] } });
  });
  await click('[data-target=ideas]');
  await wait(one + ' .ideaEdit');
  assert.equal(await panel.locator('#ideaList .hot').count(), 2);
  assert.doesNotMatch(await panel.locator('#ideaList').innerText(), /私密笔记|别的账号/);
  await click(two + ' .ideaCollect');
  assert.equal(await panel.locator('#ideaFolders option').first().getAttribute('value'), '独立开发');
  await saveIdea('定价实验', '季节性产品的定价', '把按月和按年放在一起比较。');
  assert.equal(await panel.locator(two).count(), 1);
  await panel.locator('#ideaFolderFilter').selectOption('独立开发');
  assert.equal(await panel.locator('#ideaList .hot').count(), 1);
  await click(one + ' .ideaCopyNotes');
  await panel.waitForFunction(() => !!window.copied);
  const firstCopy = 'https://x.com/i/status/101\n先问清楚用户需要买断的原因。';
  assert.equal(await panel.evaluate(() => window.copied), firstCopy);
  await click(one + ' .ideaSimilar');
  await wait('#ideaCandidates .ideaCandidate');
  assert.match(await panel.locator('#ideaCandidates').innerText(), /定价/);
  await click('#ideaCandidates .ideaCandidate');
  assert.equal(await panel.locator('.ideaSide').count(), 2);
  assert.match(await panel.locator('.ideaPair').innerText(), /lin_write[\s\S]*周末试了[\s\S]*买断的原因[\s\S]*indie[\s\S]*定价实验[\s\S]*放在一起比较/);
  await click('#ideaCompare .solid');
  await panel.waitForFunction(() => window.copied.includes('/201'));
  assert.equal(await panel.evaluate(() => window.copied), firstCopy + '\n\nhttps://x.com/i/status/201\n把按月和按年放在一起比较。');
  await panel.keyboard.press('Escape');
  await panel.locator('#ideaFolderFilter').selectOption('');
  await panel.locator('#ideaFilter').selectOption('saved');
  assert.equal(await panel.locator('#ideaList .hot').count(), 1);
  assert.equal(await panel.locator(two).count(), 1);
  await panel.locator('#ideaFilter').selectOption('');
  console.log('PASS 凭记忆找后直接记灵感，原查询保留；收藏去重、专题筛选、跨专题对照与复制原帖链接和笔记');
  await compareModel(panel);
  await click('[data-target=read]');
  await click('#readList [data-id="101"] .readIdea');
  assert.equal(await panel.locator('#ideaFolder').inputValue(), '独立开发');
  assert.equal(await panel.locator('#ideaNote').inputValue(), '先问清楚用户需要买断的原因。');
  await saveIdea('独立开发', '定价页留几个套餐？', '先问清楚用户需要买断的原因。');
  assert.equal((await setting('reading_1')).ideas.length, 2);
  for (const [lang, theme, width] of [['zh','light',360], ['zh','dark',320], ['en','light',300], ['en','dark',400]]) {
    await panel.setViewportSize({ width, height: 760 });
    await panel.emulateMedia({ colorScheme: theme });
    await panel.evaluate(lang => chrome.storage.local.set({ lang }), lang);
    await panel.waitForFunction(lang => document.documentElement.lang.startsWith(lang), lang);
    await click('[data-target=ideas]');
    await wait(one + ' .ideaSimilar');
    assert.equal(await panel.locator(one + ' .ideaSimilar').innerText(), lang === 'en' ? 'Find similar' : '找相似');
    await shot(panel, '专题灵感-' + lang + '-' + width);
    await click(one + ' .ideaSimilar');
    await panel.locator('#ideaOther').selectOption('201');
    await wait('.ideaSide + .ideaSide');
    assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('#ideaCompare').scrollWidth <= document.querySelector('#ideaCompare').clientWidth), lang + ' 对照 ' + width);
    await shot(panel, '观点对照-' + lang + '-' + width);
    await panel.keyboard.press('Escape');
    await click('[data-target=trail]');
    await click('#trailMemory');
    await panel.locator('#trailSearch').fill('定价 买断');
    await click('#trailFind');
    await wait('#trailList .trailReason[data-match=all]');
    assert.equal(await panel.locator('#trailList .hot').count(), 2);
    assert.equal(await panel.locator('#trailList .hot a').first().getAttribute('href'), 'https://x.com/lin_write/status/101');
    assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang + ' ' + width);
    await panel.evaluate(() => scrollTo(0, 0));
    await shot(panel, '文字线索-' + lang + '-' + width);
  }
  await click('[data-target=ideas]');
  await click(one + ' .ideaSimilar');
  await panel.locator('#ideaOther').selectOption('201');
  await panel.evaluate(() => chrome.storage.local.remove('wlbTrail:1'));
  await panel.locator('#ideaCompare').waitFor({ state: 'hidden' });
  assert.doesNotMatch(await panel.locator('#ideaList').innerText(), /季节性需求/);
  assert.match(await panel.locator(two).innerText(), /放在一起比较/);
  await click(two + ' .ideaEdit');
  await panel.evaluate(() => chrome.storage.local.set({ wlbViewerId: '2' }));
  await panel.locator('#ideaEditor').waitFor({ state: 'hidden' });
  assert.equal(await panel.locator('#ideaNote').inputValue(), '');
  assert.equal(await panel.locator('#ideaList').textContent(), '');
  assert.equal(await panel.locator('#ideaFolders').textContent(), '');
  await panel.evaluate(() => chrome.storage.local.set({ wlbViewerId: '1' }));
  await click('[data-target=ideas]');
  await click(two + ' .ideaEdit');
  await panel.evaluate(() => chrome.storage.local.clear());
  await wait('#agree');
  assert.equal(await panel.locator('#trail').innerText(), '');
  assert.equal(await panel.locator('#ideaEditor').isVisible(), false);
  assert.equal(await panel.locator('#ideaList').textContent(), '');
  assert.equal(await panel.locator('#ideaNote').inputValue(), '');
  assert.equal(await panel.locator('#ideaFolder').inputValue(), '');
  await x.locator('[data-wlb-clean],[data-wlb-last-chat]').first().waitFor({ state: 'detached' });
  assert.equal(requests, 1);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log('PASS 足迹检索回到原帖，中英、明暗、300 至 400 像素，撤销同意，零额外请求');
} finally {
  await browser.close();
}
