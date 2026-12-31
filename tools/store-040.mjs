// 从 0.4.0 解压包读取真实侧栏，模拟 X 登录页和本机记录。输出与工作区隔离。
// PLAYWRIGHT_CORE、CHROME 可指定本地依赖。WLB_UNPACKED 指向扩展，PROJECT_HYGIENE_TMP 指向临时目录。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const extension = resolve(process.env.WLB_UNPACKED || '.');
assert.equal(JSON.parse(readFileSync(join(extension, 'manifest.json'))).version, '0.4.0');
assert.ok(process.env.PROJECT_HYGIENE_TMP, '请指定临时输出目录 PROJECT_HYGIENE_TMP');
const output = join(process.env.PROJECT_HYGIENE_TMP, 'store', '0.4.0');
const logo = 'data:image/png;base64,' + readFileSync(join(extension, 'icons/128.png')).toString('base64');
const clock = new Date('2026-12-31T10:18:00+08:00');

async function example(en) {
  const { emptyState } = await import('./lib/relations.js');
  const { finishScan } = await import('./lib/scan-merge.js');
  const { restore, savePosts } = await import('./lib/db.js');
  const { cleanDay } = await import('./lib/clean-stats.js');
  const now = Date.now(), day = 864e5, minute = 60e3;
  const words = (zh, english) => en ? english : zh;
  const people = {
    21: ['paperplane', '纸飞机工作室', 'Paper Plane'],
    22: ['atlasroad', '阿远的相机', 'Atlas Walks'],
    23: ['kiwidesign', '奇遇设计', 'Kiwi Design'],
    24: ['linbuilds', '小林在做产品', 'Lin Builds'],
    25: ['tealetters', '一杯晚茶', 'Tea Letters'],
    26: ['mira_notes', '米拉的笔记', 'Mira’s Notes'],
    27: ['neonday', '流光日记', 'Neon Days'],
  };
  const user = key => ({ id: String(key), name: people[key][en ? 2 : 1], handle: people[key][0] });
  const regulars = Array.from({ length: 1838 }, (_, n) => ({ id: String(3000 + n), name: 'Demo ' + n, handle: 'demo_' + n }));
  const members = [21, 22, 23].map(user).concat(regulars.slice(0, 463));
  const scan = (s, fans, at) => finishScan(s, members, fans.map(user).concat(regulars),
    { following: members.length, followers: fans.length + regulars.length }, at);
  let state = scan(emptyState(), [21, 22, 23, 25, 26], now - 35 * day);
  state.starred = { 21: now - 16 * day };
  state = scan(state, [22, 25, 26], now - 8 * day);
  state = scan(state, [22, 25, 26], now - 7 * day);
  state = scan(state, [22, 25, 26, 24], now - 4 * day);
  state = scan(state, [21, 22, 24, 27], now - 18 * minute);
  const reply = (uid, n, age, out = false) => ({ id: String(uid * 100 + n), me: '1', uid: String(uid),
    at: now - age * day, ...(out ? { direction: 'out' } : {}) });
  await restore([], [reply(24, 1, 3), reply(24, 3, 1)], [reply(24, 2, 2, true), reply(24, 4, .2, true)]);
  const entry = (uid, id, text, mins, extra = {}) => {
    const u = user(uid);
    return { ...u, id: String(id), uid: u.id, viewerId: '1', text, types: [], seenAt: now - mins * minute,
      postedAt: now - mins * minute, views: 600, ...extra };
  };
  const missed = [
    entry(26, 710, words('你上次说的访谈提纲，方便分享一下吗？', 'Could you share the interview outline you mentioned?'), 26),
    entry(22, 711, words('天快黑了才到山顶，这张照片是手持拍的吗？', 'Did you take that shot at dusk without a tripod?'), 72),
  ].map((p, i) => ({ ...p, replyTo: '1', replyToPost: String(700 + i), toMe: '1' }));
  await savePosts(missed);
  const question = entry(21, 555, words('我把定价页上的三个套餐减成了两个。你们后来怎么改的？',
    'We went from three plans to two on our pricing page. What worked for you?'), 93, {
    later: true, laterAt: now - 75 * minute, remindAt: now - 15 * minute,
  });
  const first = entry(24, 501, words('改完定价页，收到最多的问题还是“能不能买断”。我把买断选项放回了第一屏。',
    'After we changed our pricing page, people still asked about a lifetime plan. We put it back at the top.'), 140, { saved: true });
  const second = entry(26, 502, words('做报税工具时发现，很多人一年只用两个月。按月订阅反而更适合他们。',
    'People use our tax app for two months a year. A monthly plan works better for them.'), 560, { saved: true });
  const third = entry(25, 503, words('这次定价调整，先问了十个老用户最常用哪个功能。',
    'Before changing our pricing, we asked ten customers which tool they use most.'), 111);
  const idea = (p, folder, title, note) => ({ id: p.id, at: p.seenAt, folder, title, note, written: false });
  const ideas = [
    idea(first, words('独立开发', 'Indie apps'), words('谁更愿意买断？', 'Who prefers a lifetime plan?'),
      words('问问老用户，为什么不想按年付费。', 'Ask current users why they avoid annual plans.')),
    idea(second, words('产品定价', 'Pricing'), words('一年只用两个月', 'Two months a year'),
      words('把使用频率和付费周期放在一起看。', 'Compare billing cycles with actual use.')),
  ];
  await chrome.storage.local.set({
    lang: en ? 'en' : 'zh', capture: true, 'state_1': state, 'reading_1': { ideas },
    'wlbTrail:1': { enabled: true, laterButton: true, items: [question, first, second, third] },
    'wlbClean:1': 'fold', 'wlbCleanRules:1': { added: en ? ['Weekend roll call', 'Join my team'] : ['周末报到', '来组个队'], removed: [] },
    'wlbCleanDay:1': { day: cleanDay(now), seen: 128, mutual: 19, social: 8, custom: 5, folded: 29 },
  });
}


const zh = [
  ['today', '推友动态', '谁<em>走了</em>，<br>谁又<strong>回来了</strong>？',
    '特别关注的推友回来了，或是最近认识了<br>聊得来的新朋友，打开「今日」就能看到。'],
  ['reply', '待回清单', '这条想回，<br><strong>晚点提醒我。</strong>',
    '点一下时钟，把帖子存进待回清单。<br>不用开启足迹，也能单独保存。'],
  ['clean', '清爽时间线', '少刷几条<br><strong>互关帖</strong>。',
    '在首页选中短语，就能添加规则。<br>也可以先粘贴一条帖子，看看会不会收起。'],
  ['compare', '灵感夹', '两种<strong>观点</strong>，<br>放在一起看。',
    '选两条原帖，对照各自的做法。<br>把两条链接和自己的笔记一起复制。'],
  ['history', '凭记忆找', '只记得<strong>几个词</strong>，<br>也能找帖子。',
    '比如「定价」和「买断」，顺序记反也没关系。<br>在本机足迹里优先看线索都对得上的帖子。'],
  ['missed', '可能漏回', '还有哪条<br><strong>忘了回</strong>？',
    '看看「在火」近 7 天记录的公开回复。<br>已经回过的，可以手动标成「已回」。'],
  ['ideas', '专题与笔记', '收藏的帖子，<br>按<strong>专题</strong>整理。',
    '把收藏和写过的笔记放在一起。<br>按专题找素材，写完还能记下成稿链接。'],
];
const en = [
  ['today', 'Recent activity', 'Who <em>left</em>?<br>Who <strong>came back</strong>?',
    'See when a starred contact follows you again<br>or a new connection turns into a conversation.'],
  ['reply', 'Reply list', 'Save it now.<br><strong>Reply later.</strong>',
    'Pick a post and set a reminder.<br>You can save just one post with History off.'],
  ['clean', 'Clean timeline', 'A cleaner<br><strong>timeline.</strong>',
    'Collapse follow-for-follow posts on Home.<br>See how many posts matched your rules today.'],
  ['compare', 'Ideas', 'Two <strong>perspectives</strong>.<br>One view.',
    'Compare two original posts, then copy<br>both links along with your own notes.'],
  ['history', 'By memory', 'Remember just<br><strong>a few words?</strong>',
    'Try “lifetime” and “pricing” in any order.<br>History puts posts that match both first.'],
  ['missed', 'Possible missed replies', 'Did I <strong>reply</strong><br>to that one?',
    'Check the past week of replies recorded by Hot.<br>Mark the ones you’ve already answered.'],
  ['ideas', 'Topics and notes', 'Organize ideas<br><strong>by topic.</strong>',
    'Keep saved posts with your notes. Find ideas<br>by topic and add a link once you publish.'],
];

async function compose(page, info, i, lang, panel, dest) {
  const [slug, label, headline, body] = info;
  const english = lang === 'en';
  const brand = english ? 'Wanglaibu for X' : '往来簿 for X';
  const sub = english ? 'Sample data. Not affiliated with X.' : '画面使用示例数据。非 X 官方产品。';
  const marker = i < 5 ? Array.from({ length: 5 }, (_, n) => '<i class="' + (i === n ? 'active' : '') + '"></i>').join('') : '';
  const ui = await panel.screenshot({ animations: 'disabled', caret: 'hide' });
  const width = panel.viewportSize().width;
  assert.equal(ui.readUInt32BE(16), width);
  assert.equal(ui.readUInt32BE(20), 800);
  await page.setContent('<!doctype html><html lang="' + (english ? 'en' : 'zh-CN') + '"><meta charset=utf-8>' +
    '<style>*{box-sizing:border-box}body{background:#fff;margin:0;width:1280px;height:800px;color:#13191e;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;-webkit-font-smoothing:antialiased}' +
    'main{position:absolute;inset:0 ' + width + 'px 0 0;padding:54px 64px 50px 66px;background:linear-gradient(to left,#cb281a 0 4px,white 4px 8px,#cb281a 8px 12px,white 12px);display:flex;flex-direction:column}' +
    'aside{position:absolute;right:0;top:0}header,footer,.tag{display:flex;align-items:center}header{font-weight:730;font-size:25px;letter-spacing:-.7px;gap:15px}' +
    'header img{width:48px;height:48px;border-radius:10px;border:1px solid #d4dce8}section{margin:auto 0}footer{justify-content:space-between;margin-right:10px;color:#617087;font-size:17px}' +
    '.tag{color:#194ed2;font-weight:610;font-size:21px;gap:13px}.tag:before{content:"";width:36px;height:4px;background:currentColor}' +
    'h1{font-size:' + (english ? '71px;line-height:1.13;letter-spacing:-2px;word-spacing:3px' : '81px;line-height:1.24;letter-spacing:-2px') + ';font-weight:760;margin:27px 0 30px;white-space:nowrap}' +
    'strong,em{font-weight:inherit;font-style:normal}strong{color:#174ac8}em{color:#c32a1b}p{font-size:' +
      (english ? '27px;line-height:1.55;letter-spacing:-.6px' : '28px;line-height:1.72') + ';margin:0;color:#435266;font-weight:450;white-space:nowrap}' +
    'i{display:inline-block;width:17px;height:5px;border-radius:4px;background:#dce4f2;margin:0 2px 4px}i.active{background:#1f50da;width:31px}</style>' +
    '<main><header><img alt="" src="' + logo + '">' + brand + '</header><section><div class="tag">' + label +
    '</div><h1>' + headline + '</h1><p>' + body + '</p></section><footer>' + sub + '<div>' + marker + '</div></footer></main>' +
    '<aside><img alt="" src="data:image/png;base64,' + ui.toString('base64') + '"></aside></html>');
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(image => image.decode()));
    await document.fonts.ready;
    for (const el of document.querySelectorAll('h1,p')) {
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth && size > 20) el.style.fontSize = --size + 'px';
      if (el.scrollWidth > el.clientWidth || size < (el.tagName === 'P' ? 23 : 58)) throw Error('排版空间不足 ' + el.innerText);
    }
    const ui = document.querySelector('aside img');
    if (ui.x + ui.width !== 1280 || ui.height !== 800 || document.querySelector('section').getBoundingClientRect().bottom >= 710) throw Error('版面越界');
  });
  const name = String(i + 1).padStart(2, '0') + '-' + slug + '.png';
  const result = await page.screenshot({ path: join(dest, name) });
  assert.equal(result.readUInt32BE(16), 1280);
  assert.equal(result.readUInt32BE(20), 800);
  assert.equal(result[25], 2, '截图应为无透明通道的 RGB PNG');
  console.log(lang, name);
}


async function render(lang) {
  const enMode = lang === 'en';
  const dir = join(output, lang);
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROME, headless: true, deviceScaleFactor: 1,
    timezoneId: 'Asia/Shanghai', locale: enMode ? 'en-US' : 'zh-CN', colorScheme: 'light',
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server',
      '--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const failures = [];
  browser.setDefaultTimeout(8000);
  try {
    await browser.route(/^https?:/, route => {
      const req = route.request();
      if (req.url() === 'https://x.com/home' && req.method() === 'GET') return route.fulfill({
        contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><a data-testid="AppTabBar_Profile_Link" href="/paperdays">Account</a><main data-testid="primaryColumn"></main>' });
      if (!req.url().endsWith('/favicon.ico')) failures.push(req.url());
      return route.abort();
    });
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const id = await worker.evaluate(() => chrome.runtime.id);
    await browser.addCookies([{ name: 'twid', value: 'u%3D1', url: 'https://x.com/' }]);
    const frame = await browser.newPage();
    const panel = await browser.newPage();
    for (const p of [frame, panel]) p.on('pageerror', err => failures.push(String(err)));
    await frame.setViewportSize({ width: 1280, height: 800 });
    await (await browser.newPage()).goto('https://x.com/home');
    await panel.setViewportSize({ width: enMode ? 454 : 440, height: 800 });
    await panel.clock.setFixedTime(clock);
    await panel.goto('chrome-extension://' + id + '/src/panel.html');
    const node = selector => panel.locator(selector);
    const click = selector => node(selector).click();
    const wait = selector => node(selector).first().waitFor({ state: 'visible' });
    const shoot = async (i, top = true) => {
      await panel.evaluate(async top => {
        document.activeElement.blur();
        if (top) scrollTo(0, 0);
        await document.fonts.ready;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (document.documentElement.scrollWidth > innerWidth) throw Error('侧栏横向溢出');
        const dialog = document.querySelector('dialog:modal');
        if (dialog && (dialog.scrollWidth > dialog.clientWidth + 1 || dialog.scrollHeight > dialog.clientHeight + 1))
          throw Error('对照弹窗内容未完整显示');
      }, top);
      const txt = await panel.locator('body').innerText();
      if (enMode) assert.doesNotMatch(txt, /[\u4e00-\u9fff]/);
      assert.doesNotMatch(txt, /undefined|NaN|Invalid Date/);
      await compose(frame, (enMode ? en : zh)[i], i, lang, panel, dir);
    };
    await click('#agree');
    const connected = () => panel.waitForFunction(() => document.querySelector('#account').textContent.includes('@paperdays'));
    await connected();
    await panel.evaluate(example, enMode);
    await panel.reload();
    await connected();
    await wait('.rel-starBack');
    await wait('.rel-newContact');
    await wait('[data-inbox=toggle]');
    await shoot(0);

    await click('[data-inbox=toggle]');
    await wait('[data-inbox=remind-555]');
    await wait('.inboxDue');
    await shoot(1);
    await click('[data-inbox=missed]');
    await wait('[data-inbox=ignore-710]');
    await wait('[data-inbox=ignore-711]');
    await shoot(5);

    await click('[data-go=read]');
    await click('#readClean .cleanRules summary');
    const box = node('#readClean .cleanRules');
    await box.locator('form input').fill(enMode ? 'Book club roll call' : '找读书搭子');
    await box.locator('.cleanPreview').fill(enMode ? 'Book club roll call! 👋' : '早安！找读书搭子👋');
    assert.match(await box.locator('.cleanResult').innerText(), enMode ? /If added.*Matches/ : /添加后.*命中/);
    if (!enMode) await shoot(2);
    await click('#readClean .cleanRules summary');
    await click('#readClean .cleanReport summary');
    if (enMode) await shoot(2);
    const image = await node('#readClean canvas[width="1200"]').evaluate(c => c.toDataURL().split(',')[1]);
    writeFileSync(join(dir, '08-clean-report.png'), Buffer.from(image, 'base64'));

    await click('[data-target=ideas]');
    await wait('#ideaList .ideaEdit');
    assert.equal(await node('#ideaList .ideaSimilar').count(), 2);
    await shoot(6);
    await node('#ideaList .ideaSimilar').first().click();
    const other = await node('#ideaOther').evaluate(s => s.options[1].value);
    await node('#ideaOther').selectOption(other);
    await wait('#ideaCompare .solid');
    assert.equal(await node('#ideaCompare .ideaSide').count(), 2);
    await shoot(3);
    await panel.keyboard.press('Escape');
    await click('[data-target=trail]');
    await click('#trailMemory');
    await node('#trailSearch').fill(enMode ? 'lifetime pricing' : '定价 买断');
    await click('#trailFind');
    await wait('#trailList .trailReason[data-match=all]');
    assert.match(await node('#trailList .hot a').first().getAttribute('href'), /\/status\/501$/);
    await shoot(4);
    assert.deepEqual(failures, []);
  } catch (e) {
    const panel = browser.pages().find(p => p.url().includes('/src/panel.html'));
    console.error(lang, failures, await panel?.locator('body').innerText().then(s => s.slice(0, 800)).catch(() => ''));
    throw e;
  } finally {
    await browser.close();
  }
}
for (const lang of ['zh', 'en']) await render(lang);
