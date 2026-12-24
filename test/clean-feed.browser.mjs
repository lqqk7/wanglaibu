// 本地假页面，所有请求由 Playwright 拦截。PLAYWRIGHT_CORE 可指定 playwright-core/index.mjs。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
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
  <aside id="one"></aside><aside id="two"></aside>`;

test('首页控件、侧栏两处同步、失效恢复及节点复用', async t => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 310, height: 760 } });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => {
    if (route.request().url() === 'https://feed.test/home') return route.fulfill({ contentType: 'text/html', body: html });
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
  await page.addScriptTag({ type: 'module', content: source('lib/clean-settings.js') + '\nwindow.renderSettings = renderCleanSettings;' });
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
  await click('#one', '只标记');
  await counts(3, 0);
  assert.equal(await page.locator('#two [aria-pressed=true]').innerText(), '只标记');
  await click('#p1', '为什么标记');
  assert.match(await page.locator('#p1 [data-wlb-clean]').innerText(), /仅互关、互赞邀约/);
  await click('#p1', '收起这条');
  await counts(3, 1);
  assert.ok(await page.locator('#p1 [data-testid=tweetText]').isHidden());
  await page.keyboard.press('Enter');
  await counts(3, 0);
  await click('#two', '收起');
  await counts(3, 3);
  await click('#p1', '展开这条');
  await counts(3, 2);
  await click('#p1', '始终显示此人');
  await counts(2, 1);
  assert.deepEqual(await page.evaluate(() => state['wlbCleanAllow:42']), ['test_a']);
  await click('#p1', '撤销');
  await counts(3, 2);
  await click('#p2', '始终显示此人');
  await page.locator('#one summary').click();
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
  await click('#two', 'Mark only');
  await counts(2, 0);
  assert.deepEqual(await page.evaluate(() => [state['wlbClean:42'], state['wlbClean:43']]), ['fold', 'mark']);
  await click('#one', 'Off');
  await counts(0, 0);
  await click('#one', 'Collapse');
  await counts(2, 2);
  await set({ consent: null });
  await render(null, true);
  await counts(0, 0);
  assert.ok(await page.locator('#p2 [data-testid=tweetText]').isVisible());
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
