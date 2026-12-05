// 生成商店截图和宣传图：真实面板 + 示例数据，不连 X。node tools/store.mjs → store/*.png（中文）和 store/en/*.png（英文）
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname } from 'node:path';
import { promisify } from 'node:util';
const root = new URL('..', import.meta.url).pathname;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const run = promisify(execFile);

// 在面板里执行：固定时间，用示例数据顶替浏览器接口
function demo() {
  const en = location.search === '?en';
  const EN = { '老周聊产品': 'Leo on Product', '夜航船': 'Night Ferry', '数码阿强': 'Gadget Grant', '南方来客': 'Southbound', '张三的硬盘': 'Sam’s Hard Drive', '小岛来信': 'Island Letters', '独立开发日记': 'Indie Dev Diary', '周末木工': 'Weekend Woodwork', '茶水间观察': 'Break Room Notes', '一只程序猿': 'Code Monkey', '林小满': 'Lin Parker', '七号电台': 'Radio Seven', '河马写代码': 'Hippo Codes', '阿泽的相机': 'Zed’s Camera', '木木': 'Moomoo',
    '聊过 AI 写需求文档，约了年后再聊。': 'Talked about writing specs with AI. Catch up again in January.', '把三年的会议纪要喂给本地模型，它找出了我重复答应的 11 件事': 'I fed three years of meeting notes to a local model. It found 11 things I had promised twice', '做了一张表：独立开发者第一年的钱都花哪了': 'I made a spreadsheet of where an indie developer’s first-year money goes', '我用一个周末把书房改成了录音棚，总共 860 块': 'I turned my study into a recording booth in one weekend for $120', '别再收藏提示词了，说说我只留下的三条': 'Stop bookmarking prompts. These are the only three I kept', '同意，需求文档最怕写给自己看': 'Agreed. The worst specs are written for their own author' };
  const tr = (x) => (en ? EN[x] || x.replace('示例', 'Sample') : x);
  const NOW = new Date(2026, 11, 5, 21, 40).getTime();
  const Real = Date;
  const t0 = Real.now();
  window.Date = class extends Real {
    constructor(...a) { super(...(a.length ? a : [Date.now()])); }
    static now() { return NOW + Real.now() - t0; }
  };
  const day = 864e5;
  const users = {};
  const add = (name, handle, followers, blue = false) => {
    const id = String(Object.keys(users).length + 1);
    users[id] = { id, handle, name: tr(name), avatar: '', blue, followers, following: 300, bio: '', followsMe: false, iFollow: false, requested: false, locked: false, notice: '' };
    return id;
  };
  const fill = (n, tag) => Array.from({ length: n }, (_, i) => add(`示例 ${tag}${i + 1}`, `demo_${tag}_${i + 1}`, 500 + i));
  const s = { users, followingIds: [], followingAt: NOW, followingDone: true, followerIds: [], followersAt: NOW, followersDone: true, based: true, known: {}, lost: {}, keep: {}, notes: {}, met: {}, events: [], counts: { followers: 1842, following: 466 }, unseen: 0,
    history: [[41, 1706], [36, 1712], [31, 1709], [26, 1731], [21, 1748], [17, 1744], [13, 1779], [9, 1802], [6, 1825], [3, 1836], [2, 1839], [1, 1840], [0, 1842]].map(([d, n]) => ({ at: NOW - d * day, n })) };
  const ev = (id, ago, type) => s.events.push({ id, at: NOW - ago * day, type });

  const zhou = add('老周聊产品', 'laozhou_demo', 5480);
  const ye = add('夜航船', 'yehang_demo', 2230, true);
  const qiang = add('数码阿强', 'aqiang_demo', 9100);
  const noback = [zhou, add('南方来客', 'nanfang_demo', 12400, true), add('张三的硬盘', 'disk_demo', 3260), add('小岛来信', 'island_demo', 1260, true), add('独立开发日记', 'indie_demo', 8750), add('周末木工', 'wood_demo', 3400), add('茶水间观察', 'tea_demo', 640), add('一只程序猿', 'coder_demo', 2075), ...fill(38, 'a')];
  const lin = add('林小满', 'xiaoman_demo', 1490);
  const momo = add('Momo', 'momo_demo', 820);
  const seven = add('七号电台', 'seven_demo', 3050, true);
  const mutual = [lin, momo, seven, ...fill(121, 'b')];
  const hippo = add('河马写代码', 'hippo_demo', 2310);
  const aze = add('阿泽的相机', 'aze_demo', 980);
  const mumu = add('木木', 'mumu_demo', 415);
  const fan = [hippo, aze, mumu, ...fill(35, 'c')];
  s.followingIds = [...noback, ...mutual];
  s.followerIds = [...fan, ...mutual];
  for (const id of s.followerIds) { s.known[id] = true; users[id].followsMe = true; }
  for (const id of s.followingIds) users[id].iFollow = true;
  for (const id of Object.keys(users)) s.met[id] = NOW - 27 * day;
  s.gap = s.counts.followers - s.followerIds.length;
  s.lost = { [zhou]: { at: NOW, confirmed: true }, [ye]: { at: NOW, confirmed: false }, [qiang]: { at: NOW - day, confirmed: true } };
  ev(zhou, 27, 'follow'); ev(zhou, 26, 'in'); ev(momo, 41, 'out'); ev(seven, 38, 'out'); ev(mumu, 36, 'out'); ev(qiang, 34, 'out'); ev(qiang, 20, 'in');
  noback.slice(1, 5).forEach((id, i) => ev(id, 3 + i * 4, 'follow'));
  ev(seven, 1, 'in'); ev(mumu, 1, 'in'); ev(qiang, 1, 'out');
  for (const id of [momo, aze, hippo, lin]) ev(id, 0, 'in');
  ev(ye, 0, 'out'); ev(zhou, 0, 'out');
  // 每日数据：按 UTC 分天，NOW 是北京时间 21:40，同一天
  const utc = (n) => new Date(NOW - n * day).toISOString().slice(0, 10);
  [[12, 186, 18420, null, 41, 4], [9, 203, 24310, 6940, 36, 3], [14, 158, 15280, 4720, 22, 5], [7, 121, 9640, 3110, 15, 2], [11, 240, 31750, 8830, 58, 6], [8, 97, 8120, 2650, 9, 4], [10, 164, 12930, 4010, 19, 1]]
    .forEach(([posts, replies, views, blue, came, left], i) => { (s.daily ||= {})[utc(i)] = { posts, replies, views, blue, in: came, out: left }; });
  s.marks = [43100, 44200, 44900, 47300, 48200, 49600, 51800, 53600].map((n, i, all) => { const ago = all.length - 1 - i; return { at: NOW - ago * day, n, views: s.daily[utc(ago)]?.views ?? 0 }; });
  s.dailyAt = NOW;
  s.notes[zhou] = tr('聊过 AI 写需求文档，约了年后再聊。');

  const data = { state_999: s, caps: { follow: 15, unfollow: 15 }, capture: true, consent: NOW, hotListId: '1234567890' };
  const none = { addListener() {} };
  const tab = { id: 1, url: 'https://x.com/home', status: 'complete' };
  window.chrome = {
    runtime: {}, i18n: { getUILanguage: () => (en ? 'en-US' : 'zh-CN') },
    storage: { local: { get: async (k) => structuredClone(Object.fromEntries([k].flat().map((x) => [x, data[x]]).filter((x) => x[1] !== undefined))), set: async (o) => void Object.assign(data, o), remove: async (k) => void delete data[k], onChanged: none } },
    tabs: { query: async () => [tab], get: async () => tab, onActivated: none, onUpdated: none, onRemoved: none,
      connect: () => { let cb; return { onMessage: { addListener: (f) => (cb = f) }, onDisconnect: none, disconnect() {}, postMessage: () => setTimeout(() => cb({ type: 'done', result: { ok: true, viewerId: '999', handle: 'me_demo' } })) }; } },
  };
  window.seed = async () => {
    const db = await import('./lib/db.js');
    const h = 36e5;
    const post = (id, uid, text, age, bookmarks, snaps) => [{ id, text: tr(text), postedAt: NOW - age * h, likes: 0, reposts: 0, replies: 0, bookmarks, uid, handle: users[uid].handle, name: users[uid].name, avatar: '', blue: false, followers: users[uid].followers }, snaps];
    for (const [p, snaps] of [
      post('1', hippo, '把三年的会议纪要喂给本地模型，它找出了我重复答应的 11 件事', 5, 610, [[3, 14000], [0, 42000]]),
      post('2', noback[3], '做了一张表：独立开发者第一年的钱都花哪了', 13, 1904, [[7, 62000], [0.2, 78000]]),
      post('3', noback[5], '我用一个周末把书房改成了录音棚，总共 860 块', 22, 730, [[12, 86000], [0.5, 91000]]),
      post('4', aze, '别再收藏提示词了，说说我只留下的三条', 3, 288, [[1.5, 6000], [0.1, 16000]]),
    ]) for (const [ago, views] of snaps) await db.savePosts([{ ...p, views }], NOW - ago * h);
    // 作者往常的帖子：两天以前发的，不进 24 小时榜，只用来算「平时」
    for (const [uid, list] of [[hippo, [3000, 4200, 5100]], [aze, [900, 1200, 1500]], [noback[3], [20000, 26000, 31000]]])
      for (const [i, views] of list.entries()) await db.savePosts([{ ...post(`o${uid}-${i}`, uid, '', 50 + i * 30, 10)[0], views }], NOW - (40 + i * 30) * h);
    await db.savePosts([{ id: 'm1', uid: '999', handle: 'me_demo', name: 'me', avatar: '', blue: false, followers: 1842, text: '', postedAt: NOW - 10 * h, replyToPost: '2', views: 300, likes: 0, reposts: 0, replies: 0, bookmarks: 0 }], NOW);
    for (const [i, age] of [20, 50, 90].entries()) await db.savePosts([{ id: 'r' + i, uid: lin, toMe: '999', text: '', postedAt: NOW - age * h }], NOW);
    await db.savePosts([{ id: '9', uid: zhou, toMe: '999', text: tr('同意，需求文档最怕写给自己看'), postedAt: NOW - 15 * day }], NOW);
  };
}

const SHOTS = {
  '1-today': ['谁来了，<br>谁走了', '扫一次，记一页。<br>新关注和取关，左右分开写。', ''],
  '2-roster': ['没回关的，<br>都在这儿', '取关了我、没回关我、我没回关、互相关注，四份名单分开看。', `go('roster')`],
  '3-batch': ['批量处理，<br>上限你定', '单次数量和冷却时间自己设，<br>动手前先确认，随时能停。', `go('roster');await t(300);d.getElementById('pick').click();await t(100);d.getElementById('bulk').click()`],
  '4-person': ['每个人，<br>都有来往经过', '哪天关注，哪天走的，<br>再写句只有你看得到的备注。', `[...d.querySelectorAll('.ledger .left button')].find(b=>/老周|Leo/.test(b.textContent)).click()`],
  '5-hot': ['盯住的号，<br>谁比平时火', '把想盯的号建成 X 列表，翻一遍就知道。<br>只统计你刷到的，不是全站。', `go('hot');await t(300);const s=d.getElementById('hSort');s.value='breakout';s.dispatchEvent(new Event('input'));await t(500);d.getElementById('hListBox').scrollIntoView();await t(200)`],
  '6-stats': ['粉丝涨跌，<br>点开看是谁', '每次扫描记下总数，连成一条线。<br>点某一天，看谁来谁走。', `go('stats');await t(500);d.getElementById('curve').previousElementSibling.scrollIntoView();await t(200)`],
  '7-week': ['一周小结，<br>一张图发出去', '来了几个，走了几个，谁回你最多。<br>走了又回来的人也记着。', `go('stats');await t(500);d.getElementById('weekBox').previousElementSibling.previousElementSibling.scrollIntoView();await t(200)`],
  '8-daily': ['今天的转化率，<br>替你算好', '发帖、回复、曝光、有效曝光，<br>点一下更新，战报文字和图片都有。', `go('stats');await t(500);d.querySelector('.six').scrollIntoView();await t(200)`],
};
const EN = {
  '1-today': ['Who came,<br>who left', 'One scan, one page.<br>New on the left, gone on the right.'],
  '2-roster': ['Not following<br>you back', 'Unfollowed me, don’t follow me, I don’t follow, mutual. Four separate lists.'],
  '3-batch': ['Batches with<br>your limits', 'Set the batch size and cooldown. Confirm first, stop any time.'],
  '4-person': ['A history for<br>every person', 'When they followed, when they left, and a note only you can see.'],
  '5-hot': ['Who is beating<br>their usual?', 'Put the accounts you watch in an X list and read it in one click. Only posts you have seen.'],
  '6-stats': ['Your follower<br>count, by day', 'Each scan saves the total. Pick a day to see who came and who left.'],
  '7-week': ['Your week in<br>one image', 'New followers, unfollows, and who replied to you most. Ready to post.'],
  '8-daily': ['Your daily rate,<br>worked out', 'Posts, replies, views and qualified views.<br>Copy the summary as text or an image.'],
};
const FONT = `font-family:"PingFang SC","Noto Sans SC",sans-serif`;
const shotPage = ([title, sub, js], en) => `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:1280px;height:800px;overflow:hidden;background:#fff;color:#15171A;${FONT}}
main{position:absolute;left:72px;top:0;width:650px;height:800px;display:flex;flex-direction:column;justify-content:center}h1{margin:0;font-size:84px;line-height:1.2;font-weight:700}p{margin:32px 0 0;font-size:30px;line-height:1.6;color:#3B4048;max-width:610px}
header{position:absolute;left:72px;top:56px;display:flex;align-items:center;gap:16px;font-size:26px;font-weight:700}header img{width:48px;border:1px solid #E2E4E8;border-radius:8px}footer{position:absolute;left:72px;bottom:48px;font-size:18px;color:#646A73}
i{position:absolute;left:784px;top:0;width:12px;height:800px;border:solid #C0281B;border-width:0 4px}iframe{position:absolute;left:800px;top:0;width:400px;height:667px;border:0;transform:scale(1.2);transform-origin:0 0}</style>
<header><img src="/icons/128.png" alt="">${en ? 'Wanglaibu for X' : '往来簿 for X'}</header><main><h1${en ? ' style="font-size:76px"' : ''}>${title}</h1><p>${sub}</p></main><footer>${en ? 'Sample data shown. Not an official X product.' : '画面为示例数据。非 X 官方产品。'}</footer><i></i><iframe src="/src/panel.html${en ? '?en' : ''}"></iframe><img src="/hold" alt="" hidden>
<script type="module">const f=document.querySelector('iframe'),t=(ms)=>new Promise(r=>setTimeout(r,ms));if(f.contentDocument.readyState!=='complete'||f.contentWindow.location.href==='about:blank')await new Promise(r=>f.onload=r);const d=f.contentDocument;await f.contentWindow.seed();while(!/me_demo/.test(d.getElementById('account').textContent))await t(50);
const go=(v)=>d.querySelector('nav [data-go='+v+']').click();${js};await t(500);await fetch('/ready');</script>`;
const promo = (en) => `<!doctype html><meta charset="utf-8"><style>body{margin:0;width:440px;height:280px;overflow:hidden;background:#fff;color:#15171A;${FONT}}div{position:absolute;top:150px;width:210px;text-align:center;font-size:64px;line-height:1;font-weight:700}i{position:absolute;left:214px;top:104px;width:12px;height:176px;box-sizing:border-box;border:solid #C0281B;border-width:0 4px}h1{position:absolute;left:0;top:0;width:440px;height:104px;margin:0;background:#15171A;color:#fff;font-size:44px;line-height:104px;text-align:center}</style><h1>${en ? 'Wanglaibu for X' : '往来簿 for X'}</h1><i></i><div style="left:0;color:#1B55C4">${en ? 'New' : '来了'}</div><div style="left:230px;color:#C0281B">${en ? 'Left' : '走了'}</div>`;

const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.html': 'text/html; charset=utf-8' };
let held = null; // 压住一张图不返回，页面就不算加载完，等画面摆好再截
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://a').pathname;
  const html = (s) => res.writeHead(200, { 'content-type': TYPE['.html'] }).end(s);
  if (path === '/hold') return void (held = res);
  if (path === '/ready') { held?.writeHead(404).end(); return res.writeHead(204).end(); }
  const en = path.startsWith('/en/');
  const name = path.slice(en ? 4 : 1);
  if (name === 'promo') return html(promo(en));
  if (SHOTS[name]) return html(shotPage(en ? [...EN[name], SHOTS[name][2]] : SHOTS[name], en));
  if (!/^\/(src|icons)\/[\w./-]+$/.test(path) || path.includes('..')) return res.writeHead(404).end();
  const file = readFileSync(root + path.slice(1));
  if (path === '/src/panel.html') return html(String(file).replace('<head>', `<head><script>(${demo})()</script><style>:root{color-scheme:light!important}::-webkit-scrollbar{display:none}</style>`));
  res.writeHead(200, { 'content-type': TYPE[extname(path)] || 'application/octet-stream' }).end(file);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
try {
  mkdirSync(root + 'store/en', { recursive: true });
  for (const dir of ['', 'en/']) for (const [name, w, h] of [...Object.keys(SHOTS).map((k) => [k, 1280, 800]), ['promo', 440, 280]]) {
    const profile = mkdtempSync(tmpdir() + '/wanglaibu-store-');
    const out = `${root}store/${dir}${name === 'promo' ? 'promo-440x280' : name}.png`;
    await run(CHROME, ['--headless=new', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`, `--window-size=${w},${h}`, '--force-device-scale-factor=1', '--timeout=20000', `--screenshot=${out}`, `http://127.0.0.1:${server.address().port}/${dir}${name}`]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    console.log(out);
  }
} finally { server.close(); server.closeAllConnections(); }
