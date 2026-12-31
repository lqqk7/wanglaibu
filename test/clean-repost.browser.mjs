// 离线模拟 X 首页的转帖结构和按账号保存的本机规则。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const source = path => readFileSync(process.env.WLB_UNPACKED
  ? process.env.WLB_UNPACKED + '/src/' + path : new URL('../src/' + path, import.meta.url), 'utf8');
const context = text => `<span data-testid="socialContext">${text}</span>`;
const inside = context('<a href="/LuFan">陆帆</a> 已转帖');
const outside = `<a role="link" href="/LuFan">${context('Lu Fan reposted')}</a>`;
function article(id, header = inside, text = '互关', author = 'Author', extra = '') {
  return `<article data-testid="tweet" id="p${id}"><div>${header}
    <div data-testid="User-Name"><a href="/${author}">@${author}</a>
    <a href="/${author}/status/${id}"><time>1h</time></a></div>
    <div data-testid="tweetText">${text}</div>${extra}
    <a href="/${author}/status/${id}/analytics">100</a></div></article>`;
}
const sample = '周六早上好！互动开始！真诚浇友，有关必回。' +
  ['蓝V互关', '真诚交友', '浇朋友真诚'].map(tag => `<a href="/hashtag/${tag}?src=hashtag_click">#${tag}</a>`).join(' ');
const feed = [
  article(1), article(2, outside), article(3, context('陸帆 已轉發'), '互关', 'Second'),
  article(4, `<div role="link">${context('你已转帖')}</div>`, '互关', 'Second'),
  article(5, inside, sample, 'Third'),
  article(6, outside, '来组个队', 'Fourth'),
  article(7, '', '来组个队', 'Fourth'),
  article(8, inside, '互关', 'Me'),
  article(9, inside, '互关', 'Allowed'),
  article(10, context('互关 已转帖'), '周六早上好！'),
  article(11, context('陆帆 喜欢了')), article(12, context('Pinned')), article(13, context('')),
  article(14, context('Lu Fan reposted') + context('Pinned')),
  article(15, context('<a href="https://example.test/">陆帆</a> 已转帖')),
  article(16, context('Lu Fan reposted this reply')),
  article(17, inside, '来组个队，我们明天一早出发。'),
  article(18, inside, '互关').replace('href="/Author"', 'href="/LuFan"'),
  article(19, inside, '互关<a href="https://example.test/">互关</a>'),
  ...['<div role="link">引用</div>', '<div data-testid="quoteTweet"></div>', '<div data-testid="replyingTo"></div>',
    '<a href="/LuFan">回复 @LuFan</a>', '<div data-testid="tweetPhoto"></div>', '<video></video>',
    '<div data-testid="placementTracking"></div>', '<div data-testid="promotedIndicator"></div>',
    '<a href="https://example.test/">外链</a>', '<div data-testid="card.wrapper"></div>',
  ].map((extra, i) => article(20 + i, inside, '互关', 'Second', extra)),
  article(30).replace('<div>', '<div role="link">'),
  article(31, `<div role="link">${inside} 引用内容</div>`),
].join('');

test('转帖仅按原帖判断，复用节点、修改规则、切号后更新', async t => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (route.request().url() === 'https://feed.test/home') return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/me">Me</a>
        <div data-testid="primaryColumn">${feed}</div>${article(99)}`,
    });
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto('https://feed.test/home');
  await page.evaluate(() => {
    document.cookie = 'twid=u%3D42; path=/';
    window.state = {
      consent: 1, lang: 'zh', wlbViewerId: '42', 'wlbClean:42': 'fold', 'wlbClean:43': 'mark',
      'wlbCleanAllow:42': ['allowed', 'lufan'], 'wlbCleanAllow:43': ['allowed', 'third'],
    };
    const listeners = new Set();
    window.setStorage = async changes => {
      Object.assign(state, changes);
      const diff = Object.fromEntries(Object.entries(changes).map(([key, newValue]) => [key, { newValue }]));
      for (const listener of listeners) listener(diff, 'local');
    };
    Object.assign(window.chrome ||= {}, {
      i18n: { getUILanguage: () => 'zh-CN' }, runtime: { id: 'test' },
      storage: {
        onChanged: { addListener: cb => listeners.add(cb) },
        local: { get: async keys => Object.fromEntries([keys].flat().map(k => [k, state[k]])), set: setStorage },
      },
    });
  });
  for (const path of ['lib/invites.js', 'clean-feed.js']) await page.addScriptTag({ content: source(path) });
  const set = changes => page.evaluate(changes => setStorage(changes), changes);
  const check = async (marked, folded = marked) => {
    const actual = await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      const ids = selector => [...document.querySelectorAll(selector)].map(el => +el.closest('article').id.slice(1));
      return [ids('[data-wlb-clean]'), ids('[data-wlb-folded]')];
    });
    assert.deepEqual(actual, [marked, folded]);
  };
  const click = (id, name) => page.locator('#p' + id).getByRole('button', { name, exact: true }).click();
  const defaults = [1, 2, 3, 4, 5];
  await check(defaults);
  assert.match(await page.locator('#p1 [data-wlb-clean]').innerText(), /^@author /);
  await click(1, '始终显示此人');
  await check([1, 3, 4, 5], [3, 4, 5]);
  assert.deepEqual(await page.evaluate(() => state['wlbCleanAllow:42']), ['allowed', 'lufan', 'author']);
  await click(1, '撤销');
  await check(defaults);

  const header = page.locator('#p2 [data-testid=socialContext]');
  await header.evaluate(el => { el.textContent = 'Pinned'; });
  await check([1, 3, 4, 5]);
  await header.evaluate(el => { el.textContent = '陸帆 已轉貼'; });
  await check(defaults);
  await page.locator('#p2 a').first().evaluate(el => el.setAttribute('href', 'https://example.test/'));
  await check([1, 3, 4, 5]);
  await page.locator('#p2 a').first().evaluate(el => el.setAttribute('href', '/Other'));
  await check(defaults);
  await click(2, '展开这条');
  await check(defaults, [1, 3, 4, 5]);
  await page.locator('#p2').evaluate(el => {
    for (const a of el.querySelectorAll('a[href*="/status/"]')) a.href = a.getAttribute('href').replace('/status/2', '/status/42');
  });
  await check(defaults);

  await set({ 'wlbCleanRules:42': { added: ['来组个队'], removed: ['互关'] } });
  await check([5, 6, 7]);
  assert.match(await page.locator('#p6 [data-wlb-clean]').innerText(), /^@fourth · 自定义规则/);
  await click(6, '展开这条');
  await click(6, '为什么标记');
  assert.match(await page.locator('#p6 [data-wlb-clean]').innerText(), /匹配了自定义规则/);
  await set({ lang: 'en' });
  await click(6, 'Why?');
  assert.match(await page.locator('#p6 [data-wlb-clean]').innerText(), /Matched a custom rule/);
  await set({ 'wlbCleanRules:42': null });
  await check(defaults);
  await set({ 'wlbCleanRules:42': { added: ['来组个队'], removed: ['互关'] } });
  await check([5, 6, 7]);
  await page.evaluate(() => { document.cookie = 'twid=u%3D43; path=/'; });
  await set({ wlbViewerId: '43' });
  await check([1, 2, 3, 4], []);
  await set({ 'wlbCleanRules:42': null });
  await check([1, 2, 3, 4], []);
  await page.evaluate(() => history.pushState({}, '', '/Author/status/1'));
  await check([]);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
