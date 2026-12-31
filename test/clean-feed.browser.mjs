// 本地假页面，所有请求由 Playwright 拦截。PLAYWRIGHT_CORE 可指定 playwright-core/index.mjs。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const source = path => readFileSync(process.env.WLB_UNPACKED
  ? process.env.WLB_UNPACKED + '/src/' + path : new URL('../src/' + path, import.meta.url), 'utf8');
function article(id, author, text, extra = '') {
  return `<article data-testid="tweet" id="p${id}"><div class="content">
    <div data-testid="User-Name"><a href="/${author}">@${author}</a>
    <a href="/${author}/status/${id}"><time>1h</time></a></div>
    <div data-testid="tweetText">${text}</div>${extra}
    <a href="/${author}/status/${id}/analytics">100</a></div></article>`;
}
const feed = [
  article(1, 'Test_A', '互关互赞，有关必回！<a href="/hashtag/%E4%BA%92%E5%85%B3?src=hashtag_click">#互关</a>'),
  article(2, 'test_a', '互粉互关，留言必回！'),
  article(3, 'Test_B', '在线的集合！评论区扣 1，来交个朋友。'),
  article(4, 'Test_A', '互关一千人，半年后能叫上名字的只有三个。'),
  article(5, 'ME', '互关'),
  article(6, 'Test_B', '<a href="/Test_B">互关</a>'),
  article(7, 'Test_B', '互关<img alt="❓">'),
  article(8, 'Test_B', '互关互赞 <a href="/hashtag/AI">#AI</a>'),
  ...['<div data-testid="tweetPhoto"></div>', '<video></video>', '<div data-testid="socialContext"></div>',
    '<div data-testid="card.wrapper"></div>', '<div role="link">引用</div>', '<div data-testid="quoteTweet"></div>',
    '<div data-testid="tweet-text-show-more-link"></div>', '<a href="/other">回复 @other</a>',
    '<div data-testid="placementTracking"></div>', '<div data-testid="tweetText">更多</div>',
  ].map((extra, i) => article(i + 10, 'Test_B', '互赞', extra)),
  article(21, 'Test_B', '互关').replace('<time>1h</time>', ''),
  article(22, 'Test_B', '互关').replace('href="/Test_B"', 'href="/Test_C"'),
  '<div role="dialog">' + article(23, 'Test_B', '互关') + '</div>',
].join('');
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:white;color:black} article{display:flex;padding:5px}.content{min-width:0;flex:1}</style>
  <a data-testid="AppTabBar_Profile_Link" href="/me">Me</a>
  <div data-testid="primaryColumn">${feed}</div>${article(24, 'Test_B', '互关')}
  <span id="help-caption" hidden>帮助</span><aside id="one"></aside><aside id="pageClean"></aside>`;

test('首页控件、侧栏两处同步、失效恢复及节点复用', async t => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 310, height: 760 } });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => {
    if (route.request().url() === 'https://feed.test/home') return route.fulfill({ contentType: 'text/html', body: html });
    const module = route.request().url().match(/^https:\/\/feed\.test\/(lib\/(?:clean-settings|setting-help|clean-rules|clean-report|clean-stats|print|i18n|invites)\.js)$/);
    if (module) return route.fulfill({ contentType: 'text/javascript', body: source(module[1]) });
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto('https://feed.test/home');
  await page.evaluate(() => {
    document.cookie = 'twid=%22u%3D42%22; path=/';
    window.state = { lang: 'zh', wlbViewerId: '42', capture: false };
    const listeners = new Set();
    window.setStorage = async changes => {
      Object.assign(state, changes);
      const diff = Object.fromEntries(Object.entries(changes).map(([key, newValue]) => [key, { newValue }]));
      for (const listener of listeners) listener(diff, 'local');
    };
    Object.assign(window.chrome ||= {}, {
      i18n: { getUILanguage: () => 'zh-CN' }, runtime: { id: 'test' },
      storage: {
        onChanged: { addListener: cb => listeners.add(cb), removeListener: cb => listeners.delete(cb) },
        local: { get: async keys => Object.fromEntries([keys].flat().map(k => [k, state[k]])), set: setStorage },
      },
    });
    window.nativeClicks = 0;
    document.addEventListener('click', e => { if (e.target.closest('article')) nativeClicks++; });
    window.mutations = 0;
    new MutationObserver(list => { mutations += list.length; }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  for (const path of ['lib/invites.js', 'clean-feed.js']) await page.addScriptTag({ content: source(path) });
  for (const path of ['panel.css', 'clean.css']) await page.addStyleTag({ content: source(path) });
  await page.addScriptTag({ type: 'module', content: "import { renderCleanSettings } from '/lib/clean-settings.js'; window.renderSettings = renderCleanSettings;" });
  await page.waitForFunction(() => typeof window.renderSettings === 'function');
  const render = (viewer, en = false) => page.evaluate(([viewer, en]) =>
    Promise.all([...document.querySelectorAll('aside')].map(box => renderSettings({ box, viewer, en }))), [viewer, en]);
  const set = changes => page.evaluate(changes => setStorage(changes), changes);
  const settle = () => page.evaluate(() => new Promise(resolve => {
    let left = 4;
    function tick() { if (--left > 0) requestAnimationFrame(tick); else resolve(); }
    requestAnimationFrame(tick);
  }));
  const counts = async (marks, folds) => {
    await settle();
    assert.deepEqual(await page.evaluate(() => [
      document.querySelectorAll('[data-wlb-clean]').length,
      document.querySelectorAll('[data-wlb-folded]').length,
    ]), [marks, folds]);
  };
  const click = (selector, label) => page.locator(selector).getByRole('button', { name: label, exact: true }).click();
  const navigate = path => page.evaluate(path => history.pushState({}, '', path), path);

  await render('42');
  assert.ok(await page.locator('#one [data-clean-mode=mark]').isDisabled());
  await counts(0, 0);
  await set({ consent: 1 });
  await counts(0, 0);
  for (const id of ['#one', '#pageClean']) {
    const help = page.locator(id).getByRole('button', { name: '清爽时间线 帮助' });
    const tip = page.locator(id + ' > .cleanHeading [role=tooltip]');
    await help.hover();
    await tip.waitFor({ state: 'visible' });
    assert.equal(await help.getAttribute('aria-describedby'), await tip.getAttribute('id'));
    assert.match(await tip.innerText(), /X 首页.*关闭.*只标记.*互动邀请.*收起.*展开这条.*转帖.*始终显示此人/s);
    assert.ok(await tip.evaluate(t => {
      const r = t.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    }));
    await page.mouse.move(1, 1);
    await tip.waitFor({ state: 'hidden' });
  }
  assert.equal(await page.locator('[data-clean-mode=off][aria-pressed=true]').count(), 2);
  await counts(0, 0);
  const editor = '#pageClean .cleanRules';
  const input = page.locator('#cleanRuleInput');
  await page.locator(editor + ' summary').click();
  await input.fill('.*');
  await click(editor, '添加');
  assert.match(await page.locator(editor + ' [role=status]').innerText(), /请输入/);
  await input.fill('来组个队');
  const preview = page.locator(editor + ' .cleanPreview');
  const result = page.locator(editor + ' .cleanResult');
  await preview.fill('早安！来组个队👋🏻');
  assert.match(await result.innerText(), /添加后.*命中「来组个队」/);
  assert.equal(await page.evaluate(() => state['wlbCleanRules:42']), undefined);
  await preview.fill('来组个队？');
  assert.match(await result.innerText(), /保留.*问句/);
  await preview.fill('今天没空来组个队');
  assert.match(await result.innerText(), /保留.*其他内容/);
  await preview.fill('早安！来组个队👋🏻');
  await input.press('Enter');
  await page.locator(editor).getByRole('button', { name: '删除 来组个队' }).waitFor();
  assert.match(await result.innerText(), /当前规则.*命中「来组个队」/);
  await page.locator('#one .cleanRules summary').click();
  await page.locator('#one .cleanRules').getByRole('button', { name: '删除 来组个队' }).waitFor();
  await page.locator('#one .cleanRules summary').click();
  await input.fill('来组个队');
  await click(editor, '添加');
  assert.match(await page.locator(editor + ' [role=status]').innerText(), /已.*存在/);
  assert.deepEqual(await page.evaluate(() => state['wlbCleanRules:42']), { added: ['来组个队'], removed: [] });
  const original = await page.locator('#p4 [data-testid=tweetText]').innerText();
  const changeText = text => page.locator('#p4 [data-testid=tweetText]').evaluate((el, value) => { el.textContent = value; }, text);
  await changeText('早安！来组个队');
  await counts(0, 0);
  await click('#one', '只标记');
  await counts(4, 0);
  const start = Date.now();
  await click('#pageClean', '暂停 30 分钟');
  await counts(0, 0);
  const until = await page.evaluate(() => state['wlbCleanPause:42']);
  assert.ok(until >= start + 1800000 && until <= Date.now() + 1800000);
  assert.match(await page.locator('#one > [role=status]').innerText(), /暂停过滤和统计.*自动恢复/);
  await click('#one', '立即恢复');
  await counts(4, 0);
  await set({ 'wlbCleanPause:42': Date.now() + 450 });
  await counts(0, 0);
  await page.locator('#p4 [data-wlb-clean]').waitFor();
  await page.locator('#pageClean').getByRole('button', { name: '暂停 30 分钟' }).waitFor();
  await counts(4, 0);
  assert.match(await page.locator('#p4 [data-wlb-clean]').innerText(), /自定义规则/);
  await click(editor, '删除 来组个队');
  await counts(3, 0);
  await click(editor, '删除 互关');
  await counts(1, 0);
  await click(editor, '恢复 互关');
  await counts(3, 0);
  await input.fill('#一起跑步');
  await click(editor, '添加');
  await changeText('#一起跑步');
  await counts(4, 0);
  await changeText(original);
  await page.locator(editor + ' summary').click();
  await counts(3, 0);
  assert.equal(await page.locator('#pageClean [aria-pressed=true]').innerText(), '只标记');
  await click('#p1', '为什么标记');
  assert.match(await page.locator('#p1 [data-wlb-clean]').innerText(), /匹配了互关、互赞邀约规则。/);
  await click('#p1', '收起这条');
  await counts(3, 1);
  assert.ok(await page.locator('#p1 [data-testid=tweetText]').isHidden());
  await page.keyboard.press('Enter');
  await counts(3, 0);
  await click('#pageClean', '收起');
  await counts(3, 3);
  await click('#p1', '展开这条');
  await counts(3, 2);
  await click('#p1', '始终显示此人');
  await counts(2, 1);
  assert.deepEqual(await page.evaluate(() => state['wlbCleanAllow:42']), ['test_a']);
  await click('#p1', '撤销');
  await counts(3, 2);
  await click('#p2', '始终显示此人');
  await page.locator('#one summary').filter({ hasText: '始终显示' }).click();
  await click('#one', '移除 @test_a');
  await counts(3, 2);
  assert.deepEqual(await page.evaluate(() => state['wlbCleanAllow:42']), []);
  assert.equal(await page.evaluate(() => nativeClicks), 0);

  await page.evaluate(() => {
    document.body.style.background = 'rgb(21, 32, 43)';
    document.querySelector('#p1 [data-testid=tweetText]').firstChild.data = '我们以前互关过。';
    document.querySelector('#p2').replaceWith(document.querySelector('#p2').cloneNode(true));
  });
  await counts(2, 2);
  assert.ok(await page.locator('#p2 [data-wlb-clean][data-dark]').isVisible());
  await page.evaluate(() => {
    const p = document.querySelector('#p2');
    p.replaceChildren(...p.cloneNode(true).childNodes);
  });
  await counts(2, 2);
  await click('#p2', '展开这条');
  await page.evaluate(() => {
    for (const link of document.querySelectorAll('#p2 a[href*="/status/"]')) link.href = link.getAttribute('href').replace('/status/2', '/status/102');
  });
  await counts(2, 2);
  await set({ lang: 'en' });
  await render('42', true);
  await settle();
  await page.locator('#one .cleanRules summary').click();
  const enPreview = page.locator('#one .cleanPreview');
  await enPreview.fill('F4F?');
  assert.match(await page.locator('#one .cleanResult').innerText(), /Keep.*Question/);
  await enPreview.fill('Like for like!');
  assert.match(await page.locator('#one .cleanResult').innerText(), /Current rules.*Matches.*Like for like/);
  await page.locator('#one .cleanRules summary').click();
  await page.locator('#pageClean > .cleanHeading .setting-help').click();
  assert.match(await page.getByRole('tooltip').innerText(), /X Home.*Off.*Mark only.*Collapse.*Always show this author/s);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':popover-open').count(), 0);
  assert.ok(await page.locator('#p2').getByRole('button', { name: 'Show post' }).isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const before = await page.evaluate(() => mutations);
  await settle();
  assert.equal(await page.evaluate(() => mutations), before, '静止页面不应有循环写入');

  for (const path of ['/i/lists/123', '/Test_A/status/2', '/messages', '/explore']) {
    await navigate(path);
    await counts(0, 0);
    await navigate('/home');
    await counts(2, 2);
  }
  await page.evaluate(() => document.querySelector('[data-testid=AppTabBar_Profile_Link]').removeAttribute('href'));
  await counts(0, 0);
  await page.evaluate(() => document.querySelector('[data-testid=AppTabBar_Profile_Link]').setAttribute('href', '/me'));
  await counts(2, 2);
  await page.evaluate(() => { document.cookie = 'twid=u%3D43; path=/'; });
  await set({ wlbViewerId: '43' });
  await render('43', true);
  await counts(0, 0);
  await page.locator(editor + ' summary').click();
  await page.locator(editor + ' .ruleList button').first().waitFor();
  assert.doesNotMatch(await page.locator(editor).innerText(), /一起跑步/);
  assert.deepEqual(await page.evaluate(() => state['wlbCleanRules:42']), { added: ['#一起跑步'], removed: [] });
  await page.locator(editor + ' summary').click();
  await click('#pageClean', 'Mark only');
  await counts(2, 0);
  assert.deepEqual(await page.evaluate(() => [state['wlbClean:42'], state['wlbClean:43']]), ['fold', 'mark']);
  await click('#one', 'Off');
  await counts(0, 0);
  await click('#one', 'Collapse');
  await counts(2, 2);
  // 合成前后台切换，不依赖无头浏览器对不同标签的可见性实现。
  await page.evaluate(() => {
    window.views = [];
    chrome.runtime.sendMessage = async msg => { views.push(msg); return { ok: true }; };
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(800);
  assert.deepEqual(await page.evaluate(() => views), []);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => views.length > 0);
  const [visit] = await page.evaluate(() => views);
  assert.equal(visit.viewer, '43');
  assert.equal(visit.type, 'wlbCleanView');
  assert.ok(visit.rows.some(row => row.reason === 'mutual' && row.folded));
  assert.ok(visit.rows.every(row => Object.keys(row).sort().join() === 'folded,id,reason'));
  await set({ consent: null });
  await render(null, true);
  await counts(0, 0);
  assert.ok(await page.locator('#p2 [data-testid=tweetText]').isVisible());
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
