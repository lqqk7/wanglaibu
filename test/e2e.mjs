// 端到端：本机 Chrome + 临时资料夹 + 真扩展 + 模拟的 x.com。不碰真实 X，不碰你平时的 Chrome 资料。
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { user, userPage, post, feed } from './fixtures.mjs';

const noModels = process.env.NO_MODELS === '1';
const commentsOnly = noModels ? 'no-models' : process.env.COMMENTS_ONLY;
const mediaOnly = process.env.MEDIA_ONLY === '1';
const diagnosticsOnly = process.env.DIAGNOSTICS_ONLY === '1';
// 1：后台页有本人 Viewer 响应；carry：后台页只提供登录 ID 和人数；active：网页不发本人资料请求，扩展须主动查询 Viewer。
const identityOnly = ['1', 'carry', 'active'].includes(process.env.IDENTITY_ONLY) && process.env.IDENTITY_ONLY;
const handleOnly = process.env.HANDLE_ONLY === '1' || diagnosticsOnly || !!identityOnly;
const root = process.env.WLB_UNPACKED || new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const shots = process.env.SHOTS;
const restartOnly = process.env.RESTART_ONLY === '1';
// 与旧版只支持前台滚屏的测试区分。此处覆盖后台名单页没有用户名时的断点。
const resumeIdentity = identityOnly === 'carry' && (restartOnly || process.env.CHECKPOINT_ONLY === '1');
const staleCursor = restartOnly && process.env.STALE_CURSOR === '1';
const tmp = mkdtempSync(tmpdir() + '/wanglaibu-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 模拟 X ----------
const ME = handleOnly ? '1000000000000000001' : '999';
const people = new Map();
for (let i = 1; i <= 120; i++) people.set(i, { iFollow: i <= 70, followsMe: i > 20, blue: i % 3 === 0, bio: i === 1 ? '<img src=x onerror=alert(1)>' : '简介' });
people.get(3).name = '徐老师的AI工具铺｜Agent 实战与 AI 落地，名字特别特别长';
// 1-20 未回关我；21-70 互关；71-120 我未回关
const calls = { following: 0, destroy: [], create: [], direct404: 0, fans: 0, limited: 0, transient: 0, list: [], byIds: [] };
let scanProbe = null;
let failNext = null;
let noPremium = false;
const profileLink = handleOnly ? '' : '<a data-testid="AppTabBar_Profile_Link" href="/me_test">我</a>';
const page = `<!doctype html><title>X</title><body style="margin:0">${profileLink}
<div data-testid="primaryColumn"><section><div id="list"></div></section></div><script src="/client-web/main.js"></script>`;
// 真实的 X 把登录账号自己的资料写在网页里，粉丝页不再单独请求
let viewerHandle, viewerResponses = 0;
const otherId = '1000000000000000000';
const initial = () => {
  const entities = {};
  // 另一个账号排在前面，且两个 ID 转成 Number 会相等。
  if (handleOnly) entities[otherId] = { id_str: otherId, screen_name: 'someone_else' };
  entities[ME] = { id_str: ME, screen_name: identityOnly ? undefined : viewerHandle, followers_count: [...people.values()].filter((p) => p.followsMe).length, friends_count: [...people.values()].filter((p) => p.iFollow).length };
  return `<script>window.__INITIAL_STATE__=${JSON.stringify({ entities: { users: { entities } } })};</script>`;
};
const main = `/* ${identityOnly === 'active' ? 'queryId:"QV",operationName:"Viewer",operationType:"query",metadata:{featureSwitches:["f_viewer"]} ' : ''}queryId:"QF",operationName:"Following" queryId:"QR",operationName:"Followers" queryId:"QB",operationName:"TweetResultsByRestIds",operationType:"query",metadata:{featureSwitches:["f_one","f_two"],fieldToggles:[]} */
const get=(op,v)=>new Promise(r=>{const x=new XMLHttpRequest();x.open('GET','/i/api/graphql/Q/'+op+'?variables='+encodeURIComponent(JSON.stringify(v)));x.setRequestHeader('authorization','Bearer page');x.setRequestHeader('x-client-transaction-id','t');x.onload=()=>r(x.status===200?JSON.parse(x.responseText):null);x.send()});
if(${identityOnly === '1'} && location.pathname!=='/home') get('Viewer',{});
const tab=location.pathname.split('/')[2];
if((location.pathname==='/home'||location.pathname==='/i/lists/12345')&&location.search==='?tl') get(location.pathname==='/home'?'HomeTimeline':'ListLatestTweetsTimeline',{tl:1}).then(()=>{const media={401:'<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/DemoA.jpg"></div><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/DemoB.png"></div>',402:'<div data-testid="videoPlayer"><video></video></div>',403:'',404:''};document.getElementById('list').innerHTML=[401,402,403,404].map(i=>'<article data-testid="tweet"><div data-testid="User-Name"><a href="/user'+i+'">用户'+i+'</a></div><div class="r"><div><div><button data-testid="caret">…</button></div></div></div><div data-testid="tweetText">帖子'+i+'</div>'+media[i]+'<div role="group">操作栏</div><a href="/user'+i+'/status/'+(600+i)+'"><time>1</time></a></article>').join('');setTimeout(()=>{for(const r of document.querySelectorAll('.r')){const g=document.createElement('div');g.innerHTML='<button aria-label="Grok">G</button>';r.prepend(g)}},1500)});
else if(location.pathname==='/home') get('HomeTimeline',{});
if(location.pathname.includes('/status/')) get('TweetDetail',{}).then(()=>{document.getElementById('list').innerHTML=['user401','user403','me_test','user401'].map((h,i)=>'<article data-testid="tweet"><div data-testid="User-Name"><a href="/'+h+'">'+h+'</a></div><div class="r">'+(i?'':'<button data-testid="401-follow">关注</button>')+'<div><button aria-label="Grok">G</button></div><div><div><button data-testid="caret">…</button></div></div></div></article>').join('')});
if(location.pathname.startsWith('/notifications')) get('NotificationsTimeline',{}).then(()=>{document.getElementById('list').innerHTML=[['11','好呀'],['21','对的'],['31','早']].map(a=>'<article data-testid="tweet"><div>回复 @me_test</div><a href="/u/status/'+a[0]+'"><time>1</time></a><div data-testid="tweetText">'+a[1]+'</div></article>').join('')});
if(location.pathname.startsWith('/i/lists/')&&location.search!=='?tl'){let n=0,busy=false;const more=async()=>{if(busy)return;busy=true;await get('ListLatestTweetsTimeline',{listId:location.pathname.split('/')[3],n:n++});const d=document.createElement('div');d.style.height='3000px';document.getElementById('list').append(d);busy=false};more();addEventListener('scroll',()=>{if(innerHeight+scrollY>document.documentElement.scrollHeight-200)more()})}
if(location.pathname==='/i/account_analytics'){const D=864e5,to=(Math.floor(Date.now()/D)+1)*D;get('accountOverviewDailyQuery',{current_from:to-7*D,current_to:to})}
if(location.pathname==='/i/jf/creators/original_content_rewards') setTimeout(()=>{document.querySelector('section').innerHTML='<div><p>至少有 500 名已验证粉丝</p><div><p>120</p></div></div><div><p>过去 90 天内，累积至少 50 万次已验证首页时间线曝光</p><div><p>6.4K</p></div></div>'},300);
if(tab==='followers'){let cur,busy=false,end=false;
 // 模拟 X 的虚拟列表。折叠已读行后可见区未占满，网页发起下一页请求，不依靠滚动事件。
 if(${resumeIdentity}) {
   const list=document.getElementById('list');
   new MutationObserver(()=>{if(list.offsetHeight<600)more()}).observe(list,{subtree:true,attributes:true,childList:true});
 }
const more=async()=>{if(busy||end)return;busy=true;const j=await get('Followers',{userId:'${ME}',cursor:cur});
 if(!j){const b=document.createElement('button');b.textContent='重试';b.onclick=()=>{b.remove();busy=false;more()};const other=document.createElement('button');other.textContent='关注';other.onclick=()=>{throw Error('误点非重试按钮')};document.querySelector('section').append(b,other);return}
 const es=j.data.user.result.timeline.timeline.instructions[0].entries;for(const e of es){if(e.content.cursorType==='Bottom')cur=e.content.value;if(e.entryId){const d=document.createElement('div');d.dataset.testid='UserCell';d.style.height='80px';d.textContent=e.entryId;
 if(!${resumeIdentity}){document.getElementById('list').append(d);continue}
 const row=document.createElement('div');row.dataset.testid='cellInnerDiv';
 const link=document.createElement('a');link.href='/'+e.content.itemContent.user_results.result.core.screen_name;d.append(link);
 row.append(d);document.getElementById('list').append(row)}}
 end=cur.startsWith('0|');busy=false};more();addEventListener('scroll',()=>requestAnimationFrame(()=>{if(innerHeight+scrollY>document.documentElement.scrollHeight-200)more()}))}`;
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=x.com', '-keyout', tmp + '/k', '-out', tmp + '/c'], { stdio: 'ignore' });
const writeRequests = [], modelRequests = [];
// MEDIA_ONLY=1 npm run e2e，使用同一段红蓝视频验证 X 的视频和动图分流。
let clip;
if (mediaOnly) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=64x48:r=10:d=0.5',
    '-f', 'lavfi', '-i', 'color=blue:s=64x48:r=10:d=0.5', '-filter_complex', 'concat=n=2:v=1:a=0',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', tmp + '/clip.mp4']);
  clip = readFileSync(tmp + '/clip.mp4');
}
const server = createServer({ key: readFileSync(tmp + '/k'), cert: readFileSync(tmp + '/c') }, async (req, res) => {
  const u = new URL(req.url, 'https://x.com');
  if (mediaOnly && req.headers.host === 'video.twimg.com') {
    return res.writeHead(200, { 'content-type': 'video/mp4', 'access-control-allow-origin': '*' }).end(clip);
  }
  if (commentsOnly && req.headers.host === 'huggingface.co') {
    modelRequests.push(req.url);
    return res.writeHead(403).end();
  }
  if (commentsOnly && req.headers.host === 'x.com' && req.method !== 'GET') writeRequests.push(u.pathname);
  const json = (o, status = 200, h = {}) => res.writeHead(status, { 'content-type': 'application/json', ...h }).end(JSON.stringify(o));
  const vars = JSON.parse(u.searchParams.get('variables') || '{}');
  const op = u.pathname.split('/').at(-1);
  if (identityOnly && (op === 'UserByRestId' || op === 'Viewer')) {
    // 用户名和昵称相同，仅凭精确的字符串 ID 区分不同账号。
    const result = user(op === 'Viewer' ? ME : vars.userId, { name: 'private_name', handle: 'me_test', followers: 100, following: 70 });
    if (op === 'Viewer') viewerResponses++;
    return json({ data: op === 'Viewer' ? { viewer: { user_results: { result } } } : { user: { result } } });
  }
  const list = (keep, size) => {
    const ids = [...people.keys()].filter((i) => people.get(i)[keep]).sort((a, b) => (people.get(b).at || 0) - (people.get(a).at || 0)); // 新的在前
    const at = Number((vars.cursor || '').split('|')[1] || 0);
    const next = at + size;
    return json(userPage(ids.slice(at, next).map((i) => user(i, people.get(i))), next >= ids.length ? `0|${next}` : `c|${next}`));
  };
  if (u.pathname === '/client-web/main.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(main);
  if (handleOnly && (op === 'Following' || op === 'Followers') && vars.userId !== ME) return json({}, 400);
  if (op === 'Following') calls.following++;
  if (scanProbe && (op === 'Following' || op === 'Followers')) {
    scanProbe[op].push(vars.cursor || 'first');
    const limited = scanProbe.quick ? op === 'Following' && vars.cursor === 'c|50' : op === 'Followers' && vars.cursor === 'c|40';
    if (limited && !scanProbe.retryAt) {
      scanProbe.retryAt = Date.now() + scanProbe.wait * 1000;
      return json({}, 429, { 'retry-after': String(scanProbe.wait) });
    }
    if (scanProbe.retryAt && Date.now() < scanProbe.retryAt) scanProbe.early = true;
  }
  if (op === 'Following') return req.headers['x-csrf-token'] === 'csrf' ? list('iFollow', 50) : json({}, 403);
  if (op === 'Followers') {
    calls.fans++;
    if (!req.headers['x-client-transaction-id']) { calls.direct404++; return json({}, 404); }
    if (staleCursor && scanProbe?.retryAt && !scanProbe.rechecking && vars.cursor === 'c|40') return json({ errors: [{ message: 'Invalid cursor' }] }, 400);
    if (resumeIdentity) return list('followsMe', 20);
    if (vars.cursor && !calls.limited++) return json({}, 429, { 'x-rate-limit-reset': String(Math.ceil(Date.now() / 1000) + 2) });
    if (vars.cursor === 'c|40' && !calls.transient++) return json({}, 503, { 'retry-after': '1' });
    return list('followsMe', process.env.FULL_ONLY || handleOnly ? 100 : 20);
  }
  if (op === 'accountOverviewDailyQuery') {
    if (noPremium) return json({ errors: [{ message: 'no' }] });
    const e = (t, engagement_type, count, v) => ({ timestamp: t, engagement_type, count, ...(v != null && { is_engaging_user_verified: String(v) }) });
    const days = Array.from({ length: 7 }, (_, i) => vars.current_from + i * 864e5);
    return json({ data: { viewer_v2: { user_results: { result: {
      current_time_series: days.slice(0, 6).flatMap((t) => [e(t, 'Displayed', 3000, true), e(t, 'Displayed', 7000, false), e(t, 'TweetCreate', 8, true), e(t, 'ReplyCreate', 164, true)]),
      hourly_backfill: [e(days[6], 'Displayed', 12932), e(days[6], 'TweetCreate', 7), e(days[6], 'QuoteCreate', 2), e(days[6], 'ReplyCreate', 30), e(days[6], 'Follow', 27), e(days[6], 'Unfollow', 12)],
      legacy_current_metrics: [],
    } } } } });
  }
  if (op === 'ListLatestTweetsTimeline' && !vars.tl) {
    calls.list.push([vars.listId, vars.n]);
    const a = user(4, { followers: 500 });
    const pages = [[post(600, a, { views: 100 }), post(601, a, { views: 200, text: '我回过的帖' })], [post(602, a, { views: 300 }), post(603, a, { views: 9000, text: '列表爆款' })],
      [post(604, a, { views: 250 }), post(700, user(ME), { views: 30, text: '我的回复', legacy: { in_reply_to_status_id_str: '601', in_reply_to_user_id_str: '4' } })],
      [post(605, a, { views: 80, at: Date.now() - 10 * 864e5 })], [post(606, a, { views: 80, at: Date.now() - 11 * 864e5 })]]; // 一周前的那页读完就该停
    return json(feed(pages[vars.n] || []));
  }
  // 通知页的回复上下文：11 回我的 10，10 回 user4 的 9；21 回的 20 删了；31 不是回复
  const ctxPost = (id) => ({
    9: post(9, user(4), { text: 'Kimi K3 上线了，长文实测' }),
    10: post(10, user(ME), { text: '@user4 有空一起测一下新版？', legacy: { in_reply_to_status_id_str: '9', in_reply_to_user_id_str: '4' } }),
    11: post(11, user(7), { text: '@user999 好呀', legacy: { in_reply_to_status_id_str: '10', in_reply_to_user_id_str: ME } }),
    21: post(21, user(8), { text: '@user999 对的', legacy: { in_reply_to_status_id_str: '20', in_reply_to_user_id_str: ME } }),
    31: post(31, user(9), { text: '@user999 早' }),
  })[id];
  if (op === 'NotificationsTimeline') return json(feed([ctxPost(11), ctxPost(31)]));
  if (op === 'TweetResultsByRestIds') {
    calls.byIds.push([...vars.tweetIds].sort().join() + '|' + Object.keys(JSON.parse(u.searchParams.get('features') || '{}')).join());
    return json({ data: { tweetResult: vars.tweetIds.map((i) => (ctxPost(i) ? { result: ctxPost(i) } : {})) } });
  }
  if (op === 'TweetDetail') return json(feed([post(601, user(401, people.get(401))), post(603, user(403, people.get(403))), post(609, user(+ME, { handle: 'me_test' }))]));
  if ((op === 'HomeTimeline' || op === 'ListLatestTweetsTimeline') && vars.tl) {
    const extra = {
      401: { extended_entities: { media: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/DemoA.jpg' }, { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/DemoB.png' }] } },
      402: { extended_entities: { media: [{ type: 'video', video_info: { variants: [{ content_type: 'video/mp4', bitrate: 600000, url: 'https://video.twimg.com/ext_tw_video/1/low.mp4' }, { content_type: 'video/mp4', bitrate: 2000000, url: 'https://video.twimg.com/ext_tw_video/1/hd.mp4' }] } }] } },
      403: { entities: { urls: [{ expanded_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, { expanded_url: 'https://www.bilibili.com/video/BV1xx411c7mD' }] } },
    };
    if (mediaOnly) extra[402].extended_entities.media.push({
      type: 'animated_gif', video_info: { variants: [{ content_type: 'video/mp4', url: 'https://video.twimg.com/tweet_video/demo.mp4' }] },
    });
    return json(feed([401, 402, 403, 404].map((i) => post(600 + i, user(i, people.get(i)), { legacy: extra[i] }))));
  }
  if (op === 'HomeTimeline') return json(feed([post(501, user(1, { followers: 800 }), { views: 12000, text: '小号爆款' }), post(502, user(2, { followers: 900000 }), { views: 90000, text: '大号帖子' })], [post(503, user(3))]));
  if (u.pathname.endsWith('/friendships/show.json')) {
    const id = u.searchParams.get('target_id'), person = people.get(+id);
    if (!person) return json({}, 404);
    return json({ relationship: { source: { id_str: ME, following: !!person.iFollow, followed_by: !!person.followsMe }, target: { id_str: id } } });
  }
  if (/friendships/.test(u.pathname)) {
    let body = '';
    for await (const c of req) body += c;
    const id = new URLSearchParams(body).get('user_id');
    if (failNext) { const f = failNext; failNext = null; return json({ errors: [f] }, 403); }
    calls[op.replace('.json', '')].push(id);
    people.get(+id).iFollow = op === 'create.json';
    return json({ id_str: id });
  }
  if (u.pathname === '/settings/notifications/filters') {
    const controls = '<main><input type="checkbox" aria-label="质量过滤"></main>';
    const clear = handleOnly ? '<script>delete window.__INITIAL_STATE__</script>' : '';
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page.replace('</section>', controls + '</section>').replace('<body', () => initial() + clear + '<body'));
  }
  if (/^\/user\d+$/.test(u.pathname)) await sleep(1500); // 别人的主页故意慢一点
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': [`twid=u%3D${ME}; Path=/; Secure`, 'ct0=csrf; Path=/; Secure'] }).end(page.replace('<body', () => initial() + '<body'));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

// ---------- Chrome（CDP 管道） ----------
let seq = 0;
const waiting = new Map();
const errors = [];
function startChrome() {
  const chrome = spawn(CHROME, ['--headless=new', '--no-proxy-server', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${tmp}/profile`, '--no-first-run', '--ignore-certificate-errors', '--lang=zh-CN',
    `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`, '--disable-background-networking', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let buf = '';
  chrome.stdio[4].on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\0')) >= 0; buf = buf.slice(i + 1)) {
      const m = JSON.parse(buf.slice(0, i));
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
        console.log('Console', m.params.type, m.params.args.map(a => a.value ?? a.description).join(' '));
      }
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (!m.id) continue;
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      m.error ? w.fail(new Error(JSON.stringify(m.error))) : w.ok(m.result);
    }
  });
  return chrome;
}
let chrome = startChrome();
const cdp = (method, params = {}, sessionId) => new Promise((ok, fail) => { waiting.set(++seq, { ok, fail }); chrome.stdio[3].write(JSON.stringify({ id: seq, method, params, sessionId }) + '\0'); });
async function newPage(url, w, h) {
  const { targetId } = await cdp('Target.createTarget', { url, newWindow: true, width: w, height: h });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await cdp('Runtime.enable', {}, sessionId);
  const run = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const until = async (expr, what, ms = 40000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await run(expr).catch(() => false)) return;
    throw new Error(`等不到：${what}；提示：${await run("document.getElementById('message')?.textContent + ' | ' + document.getElementById('progressText')?.textContent + ' | ' + document.getElementById('account')?.textContent")}`);
  };
  const shot = async (name) => { if (shots) { mkdirSync(shots, { recursive: true }); writeFileSync(`${shots}/${name}.png`, Buffer.from((await cdp('Page.captureScreenshot', {}, sessionId)).data, 'base64')); } };
  return { run, until, shot, sessionId };
}
const step = (t) => console.log('✓ ' + t);
let failed = false;
suite: try {
  const { id } = await cdp('Extensions.loadUnpacked', { path: root });
  if (mediaOnly) {
    const panel = await newPage(`chrome-extension://${id}/src/panel.html`, 400, 780);
    await panel.until("document.readyState === 'complete' && !!chrome.runtime?.id", '扩展加载');
    await panel.run(`(async()=>{
      await chrome.storage.local.set({consent:true,mediaBtn:true,lang:'zh'});
      window.dir=await navigator.storage.getDirectory();
      await (await import('./lib/db.js')).setKV('mediaDirHandle',dir);
    })()`);
    const timeline = await newPage('https://x.com/home?tl', 1100, 800);
    await timeline.until('document.querySelector("[data-testid=videoPlayer]")', '视频容器');
    await timeline.run(`document.querySelector('[data-testid=videoPlayer]').insertAdjacentHTML('afterend','<div data-testid="videoPlayer"><video></video></div>')`);
    const buttons = "document.querySelectorAll('[data-testid=videoPlayer] [data-wlb-media-pin] button')";
    await timeline.until(buttons + '.length === 3', '视频、打包、GIF 保存按钮', 8000);
    assert.deepEqual(await timeline.run(`[...${buttons}].map(b=>b.textContent)`), ['保存视频', '打包 (2)', '保存 GIF']);
    const save = async (index, name) => {
      await timeline.run(`window.btn=${buttons}[${index}];btn.click()`);
      await timeline.until('!btn.dataset.busy', name);
      assert.equal(await timeline.run('btn.textContent'), index === 1 ? '已打包 2' : '已保存', name);
      return Buffer.from(await panel.run(`(async()=>{
        const handle = await dir.getFileHandle('${name}');
        const file = await handle.getFile();
        return Array.from(new Uint8Array(await file.arrayBuffer()));
      })()`));
    };
    const gifName = 'user402_1002_2.gif', videoName = 'user402_1002_1.mp4';
    const checkGif = (data) => {
      assert.equal(data.toString('ascii', 0, 6), 'GIF89a');
      assert.ok(data.includes('NETSCAPE2.0'), '循环播放');
      const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { input: data });
      assert.ok(rgb.length >= 6 && rgb[0] > 200 && rgb[2] < 50 && rgb.at(-3) < 50 && rgb.at(-1) > 200, '动画应从红色变为蓝色');
    };
    assert.deepEqual(await save(0, videoName), clip);
    checkGif(await save(2, gifName));
    step('指定目录保存原始 MP4 和可解码的循环 GIF');
    const zip = tmp + '/mixed.zip';
    writeFileSync(zip, await save(1, 'user402_1002.zip'));
    assert.deepEqual(execFileSync('unzip', ['-p', zip, videoName]), clip);
    checkGif(execFileSync('unzip', ['-p', zip, gifName]));
    assert.deepEqual(errors, []);
    step('混合 ZIP 内 MP4 字节不变，GIF 实际播放红蓝两段');
    break suite;
  }
  // 从 0.2.5 升级时，旧库没有浏览账号。搬迁后同一帖子可以分账号保留不同快照。
  const legacy = await newPage(`chrome-extension://${id}/src/offscreen.html`, 400, 780);
  await legacy.until("document.readyState === 'complete' && !!chrome.runtime?.id", '旧库准备');
  await legacy.run(`new Promise((resolve,reject)=>{
    const q=indexedDB.open('wanglaibu',2);
    q.onupgradeneeded=()=>{
      const posts=q.result.createObjectStore('posts',{keyPath:'id'});
      posts.createIndex('postedAt','postedAt');
      posts.put({id:'7',postedAt:Date.now(),text:'old'});
    };
    q.onsuccess=()=>{q.result.close();resolve(true)};
    q.onerror=()=>reject(q.error);
  })`);
  assert.deepEqual(await legacy.run(`(async()=>{
    const db=await import('./lib/db.js');
    const old=(await db.allPosts('999'))[0].text;
    for(const viewerId of ['999','888']) await db.savePosts([{id:'7',uid:'42',viewerId,postedAt:Date.now(),text:viewerId}]);
    const rows=await Promise.all(['999','888'].map(async id=>(await db.allPosts(id)).map(p=>p.text)));
    await db.clear();
    return [old,...rows];
  })()`), ['old', ['999'], ['888']]);
  await cdp('Page.close', {}, legacy.sessionId);
  step('旧版帖子库迁移和多账号快照隔离');
  let x = await newPage('https://x.com/home', 1100, 800);
  await sleep(800);
  const openPanel = () => newPage(`chrome-extension://${id}/src/panel.html`, 400, 780);
  let p = await openPanel();
  await cdp('Emulation.setDeviceMetricsOverride', { width: 400, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
  const click = (sel) => p.run(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const sel = (id, value) => p.run(`(()=>{const input=document.getElementById(${JSON.stringify(id)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const applyTag = async name => {
    await p.until("document.getElementById('tagName')?.checkVisibility()", '分组名称输入框');
    await sel('tagName', name);
    await click('#tagApply');
    await p.until(`[...document.querySelectorAll('#tagList .tag-row')].some(r=>r.textContent.includes(${JSON.stringify(name)}))`, '分组列表出现 ' + name);
  };
  const addTag = async name => { await click('#tagNew'); await applyTag(name); };
  const doneTags = async () => {
    await click('#tagDone');
    await p.until("!document.getElementById('tagList').checkVisibility()", '完成分组编辑后下拉收起');
  };
  // 获取扫描锁和读取断点是异步的。只有进度条出现才算本轮开始，不能沿用上轮的完成提示。
  const scan = async (quick) => {
    await click(quick || (await p.run("document.getElementById('scanFull').hidden")) ? '#scan' : '#scanFull');
    await p.until("!document.getElementById('progress').hidden", '扫描开始');
    await p.until("document.getElementById('progress').hidden && !document.getElementById('scan').hidden", '扫描结束', 90000);
    return p.run("document.getElementById('scanNoticeText').textContent");
  };
  const confirm = async (yes = true) => { await p.until("document.getElementById('confirm').open", '确认框'); await click(yes ? '#confirmYes' : '#confirm button'); };

  const text = (sel) => p.run(`document.querySelector(${JSON.stringify(sel)}).textContent`);
  const tab = async (t) => {
    await click(`nav [data-go=${t === 'hot' ? 'read' : t}]`);
    if (t === 'hot') {
      assert.ok(await p.run("document.querySelector('#view-read').checkVisibility() && document.querySelector('[data-go=read]').ariaCurrent === 'page'"));
      await click('[data-target=hot]');
    }
  };
  const options = async (key) => {
    const sel = '#options-' + key;
    if (!await p.run(`document.querySelector('${sel}').open`)) await click(sel + ' > summary');
    assert.ok(await p.run(`document.querySelector('${sel} .card').checkVisibility()`), key + ' settings');
  };
  const groups = () => p.run("[...document.querySelectorAll('#groups b')].map(b => b.textContent).join()");
  const pickGroup = (i) => click(`#groups button:nth-child(${i})`);
  const setCap = (v) => p.run(`(()=>{const c=document.getElementById('cap');c.value=${JSON.stringify(String(v))};c.dispatchEvent(new Event('change'))})()`);
  const said = (re, what, ms) => p.until(`${re}.test(document.getElementById('message').textContent)`, what, ms);
  const checked = () => p.run("document.querySelectorAll('#people input:checked').length");

  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, p.sessionId);
  // 没同意之前：只有说明页，不连 X，X 页面里的脚本也不应答、不记帖子
  await p.until("!document.getElementById('view-consent').hidden", '数据说明页');
  await p.shot('0-数据说明');
  const posts = "new Promise(r=>{const q=indexedDB.open('wanglaibu');q.onsuccess=()=>{const c=q.result.transaction('posts').objectStore('posts').count();c.onsuccess=()=>r(c.result)}})";
  await p.run('chrome.storage.local.set({capture: true})');
  await x.run("location.href='/home'");
  await sleep(1500);
  assert.equal(await p.run(posts), 0, '没同意就记了帖子');
  const hello = `(async()=>{const [t]=await chrome.tabs.query({url:'https://x.com/*'});return new Promise(r=>{const c=chrome.tabs.connect(t.id,{name:'panel',frameId:0});c.onMessage.addListener(m=>r(m.type));c.postMessage({type:'hello'});setTimeout(()=>r('没应答'),1500)})})()`;
  assert.equal(await p.run(hello), '没应答');
  assert.equal(await p.run("document.getElementById('nav').hidden"), true);
  assert.equal(await text('#account'), '正在连接 X…');
  await p.run("chrome.storage.local.remove('capture')");
  if (diagnosticsOnly) {
    await p.run(`(async()=>{
      const state=(await import('./lib/relations.js')).emptyState();
      state.users['1']={id:'1',handle:'private_user',name:'测试用户'};
      state.notes['1']='private_note';
      await chrome.storage.local.set({state_${ME}:state});
    })()`);
  }
  await click('#agree');
  if (identityOnly === 'active') {
    // 网页未提供任何本人资料来源，侧栏应在页面加载完后由扩展主动查询识别，且只查一次。
    await p.until("document.getElementById('account')?.textContent.includes('@me_test')", '主动查询 Viewer 识别本人', 15000);
    assert.equal(viewerResponses, 1);
    assert.equal(calls.following + calls.fans, 0);
    step('网页无本人资料来源时，扩展主动查询一次 Viewer 识别本人');
  } else if (handleOnly) {
    await p.until("!document.getElementById('scanFull').hidden && !document.getElementById('nav').hidden", '未识别账号时等待面板连接');
    assert.match(await text('#account'), /未识别用户名/);
    assert.doesNotMatch(await text('#account'), /@/);
    if (identityOnly) {
      const neighbor = await x.run(`get('UserByRestId', { userId: '${otherId}' })`);
      assert.equal(neighbor.data.user.result.rest_id, otherId);
    }
    await click('#scanFull');
    await said(/用户名/, '缺少本人用户名时提示重试', 5000);
    assert.equal(calls.following + calls.fans, 0);
    assert.deepEqual(await p.run(`chrome.storage.local.get('scanJob_${ME}')`), {});
    step('缺少本人用户名，不显示数字 ID、不借用其他账号、不启动扫描');
    if (diagnosticsOnly) {
      const log = "chrome.storage.local.get('wlbDiagnostics').then(o=>JSON.stringify(o.wlbDiagnostics ?? null))";
      const roster = `chrome.storage.local.get('state_${ME}').then(o=>o.state_${ME})`;
      const consent = "chrome.storage.local.get('consent').then(o=>o.consent)";
      const redacted = /100000000000000000[01]|someone_else|me_test|private_user|private_note|ct0=csrf/;
      const displayed = "document.getElementById('diagPreview').value";
      const openLog = async selector => {
        await p.until(`document.querySelector('${selector}')?.checkVisibility()`, selector + ' 诊断入口可见', 6000);
        await click(selector);
        await p.until(`document.getElementById('diagDialog').open && ${displayed}.includes('AUTH_HANDLE_MISSING')`, '预览包含用户名识别错误', 6000);
        assert.ok(await p.run("document.querySelector('textarea#diagPreview[readonly]')?.checkVisibility()"));
        assert.doesNotMatch(await p.run(displayed), redacted);
      };
      await openLog('#diagMessage');
      assert.match(await text('#diagPrivacy'), /脱敏/);
      const preview = await p.run(displayed);
      assert.match(preview, /个人资料入口=否/);
      assert.match(preview, /登录 ID 可读=是/);
      assert.match(preview, /初始资料=否/);
      await p.shot('诊断日志-中文');
      assert.ok(preview.includes(await p.run('chrome.runtime.getManifest().version')));
      assert.match(await p.run(log), /AUTH_HANDLE_MISSING/);
      assert.doesNotMatch(await p.run(log), redacted);
      // 不改动系统剪贴板。用临时 Chrome 的专用下载目录读取真实落盘的 TXT。
      await p.run("navigator.clipboard.writeText=async t=>{window.copied=t}");
      const folder = tmp + '/diagnostics';
      mkdirSync(folder);
      await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
      await click('#diagCopy');
      await p.until("typeof window.copied==='string'", '复制诊断');
      assert.equal(await p.run('window.copied'), preview);
      await click('#diagSave');
      const file = () => readdirSync(folder).find(n => /^wanglaibu-diagnostics-\d{4}-\d{2}-\d{2}\.txt$/.test(n));
      for (const end = Date.now() + 6000; !file() && Date.now() < end;) await sleep(80);
      assert.ok(file(), '下载诊断 TXT');
      assert.equal(readFileSync(folder + '/' + file(), 'utf8'), preview);
      step('错误旁可查看脱敏诊断，复制和保存的文本与预览逐字一致');
      await click('#diagClose');
      await p.until("!document.getElementById('diagDialog').open", '关闭诊断');
      await tab('settings');
      await p.run("const langSelect=document.getElementById('lang');langSelect.value='en';langSelect.dispatchEvent(new Event('change'))");
      await p.until("document.documentElement.lang==='en-US'", '切换英文');
      await options('about');
      await openLog('#options-about #diagOpen');
      assert.match(await text('#diagPrivacy'), /redacted/i);
      assert.match(await text('#diagCopy'), /copy/i);
      await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 650, deviceScaleFactor: 1, mobile: false }, p.sessionId);
      assert.ok(await p.run("document.querySelector('#diagDialog').scrollWidth <= document.querySelector('#diagDialog').clientWidth"));
      await p.shot('诊断日志-英文窄屏');
      const before = await p.run(roster);
      const granted = await p.run(consent);
      assert.ok(granted);
      assert.equal(before.notes['1'], 'private_note');
      await click('#diagClear');
      await p.until("document.getElementById('diagClearDialog').open", '清空诊断需要二次确认');
      assert.match(await p.run(log), /AUTH_HANDLE_MISSING/);
      await click('#diagClearCancel');
      assert.match(await p.run(displayed), /AUTH_HANDLE_MISSING/);
      assert.match(await p.run(log), /AUTH_HANDLE_MISSING/);
      await click('#diagClear');
      await click('#diagClearConfirm');
      await p.until("!document.getElementById('diagClearDialog').open && !document.getElementById('diagClear').disabled", '清空后刷新预览');
      assert.equal(await p.run("document.getElementById('diagStatus').classList.contains('bad')"), false);
      assert.doesNotMatch(await p.run(displayed), /AUTH_HANDLE_MISSING/);
      assert.doesNotMatch(await p.run(log), /AUTH_HANDLE_MISSING/);
      assert.deepEqual(await p.run(roster), before);
      assert.equal(await p.run(consent), granted);
      assert.deepEqual(errors, []);
      step('英文设置页可导出诊断，取消保留记录，确认只清空日志，名册和授权不变');
      break suite;
    }
    if (identityOnly === 'active') {
      // 已在上方主动识别。
    } else if (identityOnly) {
      // 页面加载完成后才返回本人资料，侧栏应自动重新识别。
      const self = await x.run(`get('UserByRestId', { userId: '${ME}' })`);
      assert.equal(self.data.user.result.rest_id, ME);
      await p.until("document.getElementById('account')?.textContent.includes('@me_test')", '仅凭 UserByRestId 识别本人', 6500);
    } else {
      viewerHandle = 'me_test';
      await x.run('location.reload()');
    }
  }
  await p.until("/@me_test/.test(document.getElementById('account').textContent)", '连接 X');
  assert.equal(await p.run(hello), 'done');
  assert.equal(await p.run("document.getElementById('nav').hidden"), false);
  step('数据说明：同意之前不连 X、不读数据，同意后才开始');
  assert.ok(await p.run("location.pathname==='/src/panel.html' && document.title==='往来簿' && document.body.innerText.trim().length>10"));
  assert.deepEqual(await p.run("Array.from(document.querySelectorAll('nav button'), b=>b.textContent)"), ['今日','名册','发现','统计','设置']);
  await p.shot('0-首次打开');
  assert.equal(await p.run('getComputedStyle(document.body).fontSize'), '14px');
  await p.run('chrome.storage.local.set({scanCool: 0})'); // 下面连着扫，先关掉扫描冷却
  step('面板连上 X，识别当前账号');

  async function resumeWithSameAccount() {
    scanProbe = { Following: [], Followers: [], retryAt: 0, early: false, wait: 7 };
    const readSaved = () => p.run("(async()=>{const cp=await (await import('./lib/scan-checkpoint.js')).loadCheckpoint('" + ME + "',{withUsers:true});return cp && [cp.runId,cp.op,cp.got,cp.cursor,cp.users.map(u=>u.id)]})()");
    await click('#scanFull');
    await p.until("progressText.textContent.includes('X 限流') && bar.value===40 && pauseScan.checkVisibility()", '后台分页限流时保留 40 人', 18000);
    await click('#pauseScan');
    const paused = "scanCheckpoint.checkVisibility() && checkpointText.textContent.includes('40')";
    await p.until(paused, '显示后台断点', 5000);
    const saved = await readSaved();
    assert.deepEqual(saved.slice(1, 4), ['Followers', 40, 'c|40']);
    assert.equal(saved[4].length, 40);
    assert.equal(await x.run('location.pathname'), '/home');
    if (restartOnly) {
      const exited = once(chrome, 'exit');
      await cdp('Browser.close');
      assert.deepEqual(await exited, [0, null]);
      chrome = startChrome();
      assert.equal((await cdp('Extensions.loadUnpacked', { path: root })).id, id);
      x = await newPage('https://x.com/home', 1100, 800);
      await x.until("document.readyState==='complete'", '重新打开 X 首页');
    } else await cdp('Page.close', {}, p.sessionId);
    p = await openPanel();
    if (restartOnly) {
      await p.until("account.textContent.includes('未识别用户名')", '重启后不凭旧断点猜测本人', 5000);
      await x.run("get('UserByRestId',{userId:'" + ME + "'})");
    }
    await p.until(paused + " && account.textContent.includes('@me_test')", '核对本人和原断点', 6000);
    assert.deepEqual(await readSaved(), saved);
    await p.until("!resumeScan.disabled", '限流到期可续扫', 13000);
    assert.ok(Date.now() >= scanProbe.retryAt);
    assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40']);
    await click('#resumeScan');
    await p.until("scanNoticeText.textContent.includes('完整扫描已完成') && !scanCheckpoint.checkVisibility()", '从断点继续到末页', 26000);
    assert.equal(scanProbe.early, false);
    assert.deepEqual(scanProbe.Following, ['first', 'c|50']);
    assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40', 'first', 'c|40', 'c|60', 'c|80']);
    assert.equal(await readSaved(), null);
    step((restartOnly ? '重启 Chrome 后' : '重开侧栏后') + '核实本人，恢复 40 人断点，后台页没有用户名仍可接续，未重读第二页');
  }

  if (handleOnly) {
    assert.equal(await text('#account .handle'), '@me_test');
    assert.doesNotMatch(await text('#message'), /未识别到当前账号的用户名/);
    assert.match(await scan(true), /^快速扫描完成。只核对/);
    assert.equal(await p.run(`chrome.storage.local.get('scanJob_${ME}').then(o=>o.scanJob_${ME}.quality)`), 'off');
    assert.equal(calls.following, 2);
    assert.equal(calls.fans, 0);
    step('无个人主页入口时按本人 ID 识别用户名并完成后台快速扫描');
  }
  if (process.env.FULL_ONLY === '1' || handleOnly) {
    if (resumeIdentity) await resumeWithSameAccount();
    else {
      await click('#scanFull');
      await p.until("!document.getElementById('progress').hidden", '开始完整扫描', 6000);
      await p.until("document.getElementById('progress').hidden", '完成完整扫描', 20000);
      assert.match(await text('#scanNoticeText'), /完整扫描已完成/);
    }
    await tab('roster');
    assert.equal(await groups(), '0,20,50,50');
    assert.equal(await x.run("location.pathname"), '/home');
    assert.deepEqual([...calls.create, ...calls.destroy], []);
    if (handleOnly) {
      const events = "chrome.storage.local.get('wlbDiagnostics').then(o => o.wlbDiagnostics || [])";
      await p.until(events + ".then(list=>list.some(e=>e.code==='SCAN_COMPLETE' && e.mode==='full'))", '后台完整扫描写入脱敏诊断');
      const logs = await p.run(events);
      assert.ok(logs.some(e => e.code === 'SCAN_COMPLETE' && e.mode === 'quick'));
      assert.ok(logs.some(e => e.code === 'SCAN_PROGRESS' && e.quality === 'off'));
      const sensitive = /100000000000000000[01]|someone_else|me_test|private_name|private_user|private_note|ct0=csrf|x\.com|cursor|userIds/;
      assert.doesNotMatch(JSON.stringify(logs), sensitive);
      if (identityOnly) {
        assert.equal(viewerResponses > 0, identityOnly !== 'carry');
        const panelSource = identityOnly === 'active' ? 'viewer' : 'byId';
        assert.ok(logs.some(e => e.code === 'AUTH_READY' && e.scope === 'panel' && e.source === panelSource &&
          e.nav === false && e.initial === false && e.profile === true), '记录侧栏识别本人的来源：' + panelSource);
        const sources = identityOnly === '1' ? ['viewer'] : identityOnly === 'active' ? ['viewer', 'task'] : ['task'];
        for (const scope of ['filters', 'followers']) {
          assert.ok(logs.some(e => e.code === 'AUTH_READY' && e.scope === scope && sources.includes(e.source)),
            '后台页识别来源不符：' + scope + ' / ' + sources);
        }
        const report = await p.run("import('./lib/diagnostics.js').then(m=>m.diagnosticReport())");
        assert.doesNotMatch(report, sensitive);
        step(identityOnly === 'active' ? '主动查询 Viewer 识别本人，后台页识别通过，诊断已脱敏' : viewerResponses ? '首页 UserByRestId 与后台 Viewer 识别本人，诊断已脱敏' : '仅首页返回本人资料，后台同账号续用已核实用户名，诊断已脱敏');
      }
    }
    assert.deepEqual(errors, []);
    step('后台完整扫描更新名册，原标签页未跳转');
    break suite;
  }
  if (process.env.LABELS_ONLY === '1') {
    await p.run(`(async()=>{
      const state=(await import('./lib/relations.js')).emptyState();
      for(const id of ['401','402','403','404']) state.users[id]={id,handle:'user'+id,name:'用户'+id};
      state.tags={'401':['同时有分组'],'402':['只有分组']};
      state.notes={'401':'同时有备注','403':'只有备注'};
      await chrome.storage.local.set({state_${ME}:state,showTags:true,followBtn:false});
    })()`);
    const labels = `Array.from(document.querySelectorAll('article[data-testid="tweet"]'), art =>
      art.querySelector('[data-wlb-tag]')?.textContent || '')`;
    for (const [path, shot] of [['/home', '主页-作者标签'], ['/i/lists/12345', '列表-作者标签']]) {
      await x.run(`location.href=${JSON.stringify(path + '?tl')}`);
      await x.until(`location.pathname===${JSON.stringify(path)} &&
        (${labels}).length===4 && Boolean((${labels})[2])`, '加载' + shot);
      const [both, group, note, empty] = await x.run(labels);
      assert.match(both, /同时有分组/);
      assert.match(both, /同时有备注/);
      assert.match(group, /只有分组/);
      assert.doesNotMatch(group, /备注/);
      assert.match(note, /只有备注/);
      assert.doesNotMatch(note, /分组/);
      assert.equal(empty, '');
      assert.equal(await x.run("document.querySelectorAll('[data-wlb-tag]').length"), 3);
      assert.equal(await x.run("document.querySelectorAll('[data-wlb-follow]').length"), 0);
      assert.ok(await x.run("[...document.querySelectorAll('[data-wlb-tag]')].every(bar=>bar.previousElementSibling?.dataset.testid==='User-Name')"));
      await x.shot(shot);
      // 等模拟 X 的菜单加载完再测，排除菜单自身改变行高造成的偏移。
      await x.until("document.querySelectorAll('[aria-label=Grok]').length===4", '菜单加载完成', 5000);
      const positions = await x.run(`(async () => {
        const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        document.body.insertAdjacentHTML('afterbegin','<style>article{padding:150px 0}body{padding-bottom:150vh}</style>');
        const post = document.querySelectorAll('article')[2];
        const tags = [...document.querySelectorAll('[data-wlb-tag]')];
        const measure = () => [scrollY, post.getBoundingClientRect().top,
          post.querySelector('[data-testid=tweetText]').getBoundingClientRect().top,
          tags.every(tag => tag.isConnected)];
        scrollTo(0, post.offsetTop - 60);
        await settle();
        const before = measure(), url = location.href;
        history.pushState({}, '', '/compose/post');
        const modal = document.createElement('div');
        modal.role = 'dialog';
        modal.style.cssText = 'position:fixed;inset:0';
        document.body.append(modal);
        await settle();
        const during = measure();
        history.replaceState({}, '', url);
        modal.remove();
        await settle();
        return [before, during, measure()];
      })()`);
      assert.ok(positions[0][0] > 0 && positions[0][3]);
      assert.deepEqual(positions[1], positions[0], path + ' 打开评论框保留标签和阅读位置');
      assert.deepEqual(positions[2], positions[0], path + ' 关闭评论框保留标签和阅读位置');
      const redraw = await x.run(`(async () => {
        const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const url = location.href;
        const post = () => document.querySelectorAll('article')[2];
        const measure = () => [Math.round(post().getBoundingClientRect().top), document.querySelectorAll('[data-wlb-tag]').length];
        const reply = post().querySelector('[role=group]');
        reply.dataset.testid = 'reply';
        const before = measure();
        const open = async () => {
          post().querySelector('[data-testid=reply]').click();
          if (location.pathname === '/home') history.pushState({}, '', '/compose/post');
          document.body.insertAdjacentHTML('beforeend','<div role="dialog" id="reply-modal" style="position:fixed;inset:0"><div data-testid="tweetTextarea_0"></div></div>');
          await settle();
        };
        const close = () => {
          history.replaceState({}, '', url);
          document.querySelector('#reply-modal').remove();
        };
        await open();
        for (const art of document.querySelectorAll('article')) {
          const fresh = art.cloneNode(true);
          fresh.querySelectorAll('[data-wlb-tag]').forEach(node => node.remove());
          art.replaceWith(fresh);
        }
        await settle();
        const during = measure();
        close();
        scrollBy(0, 28);
        await settle();
        const after = measure();
        await open();
        close();
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 28 }));
        scrollBy(0, 28);
        await settle();
        return [before, during, after, measure()];
      })()`);
      assert.deepEqual(redraw[1], redraw[0], path + ' 回复期间重建帖子后标签和位置稳定');
      assert.deepEqual(redraw[2], redraw[0], path + ' 关闭后纠正小幅偏移');
      assert.equal(redraw[3][0], redraw[0][0] - 28, path + ' 尊重手动滚动');
    }
    await p.run(`(async()=>{
      const key='state_${ME}';
      const state=(await chrome.storage.local.get(key))[key];
      state.tags['401']=['新分组'];
      delete state.notes['403'];
      await chrome.storage.local.set({[key]:state});
    })()`);
    await x.until(`(${labels})[0]?.includes('新分组') && !(${labels})[2]`, '页面同步分组和备注更新');
    await x.run(`history.pushState({},'', '/user401');document.body.innerHTML='<div data-testid="UserName">用户401 @user401</div><div>简介</div>'`);
    const profile = "document.querySelector('[data-testid=UserName] + [data-wlb-profile-tag]')";
    await x.until(`${profile}?.textContent.includes('新分组') && ${profile}.textContent.includes('同时有备注')`, '个人主页独立显示分组与备注', 3000);
    await p.run("chrome.storage.local.set({profileBond:true})");
    await x.until(`${profile}?.nextElementSibling?.hasAttribute('data-wlb-bond')`, '分组备注在缘分卡片上方');
    await x.shot('个人主页-分组备注');
    await x.run(`history.pushState({},'', '/user402/media');document.querySelector('[data-testid=UserName]').textContent='用户402 @user402'`);
    await x.until(`${profile}?.textContent==='只有分组'`, '切换个人主页清理旧备注');
    await p.run("chrome.storage.local.set({showTags:false})");
    await x.until(`!${profile} && !!document.querySelector('[data-wlb-bond]')`, '隐藏分组后保留缘分记录');
    await x.until("!document.querySelector('[data-wlb-tag]')", '关闭作者标签');
    await p.run("chrome.storage.local.set({showTags:true})");
    await x.run("location.href='/home?tl'");
    await x.until(`(${labels})[0]?.includes('新分组')`, '重新开启分组显示');
    await x.run("document.cookie='twid=u%3D888; Path=/; Secure'; document.body.append(document.createElement('div'))");
    await x.until("!document.querySelector('[data-wlb-tag]')", '切换账号移除原账号标签');
    assert.deepEqual(errors, []);
    step('主页和列表显示作者分组与备注，并同步本地修改和显示设置');
    break suite;
  }

  if (process.env.TAGS_ONLY === '1') {
    // 只给隔离的扩展测试账号写入本地名册，不触发扫描或关注操作。
    const members = ['31', '32'];
    const longTag = '这是一个很长的分组名称用来验证窄侧栏不会横向溢出';
    await p.run(`(async()=>{
      const state=(await import('./lib/relations.js')).emptyState();
      for(const id of ${JSON.stringify(members)}) {
        state.users[id]={id,handle:'user'+id,name:'用户'+id,iFollow:true,followsMe:true};
        state.followingIds.push(id);state.followerIds.push(id);state.known[id]=true;
      }
      state.tags={'31':['共用'],'32':['共用','已有',${JSON.stringify(longTag)}]};
      state.followingAt=state.followersAt=Date.now();
      state.followingDone=state.followersDone=state.based=true;
      await chrome.storage.local.set({state_${ME}:state});
    })()`);
    const reloadRoster = async () => {
      await p.run('window.beforeReload=true');
      await cdp('Page.reload', {}, p.sessionId);
      await p.until("!window.beforeReload && document.getElementById('account')?.textContent.includes('@me_test')", '重载名册');
      await tab('roster');
      await pickGroup(4);
      assert.equal(await p.run("document.querySelectorAll('#people .detail').length"), 2);
    };
    const row = name => `[...document.querySelectorAll('#tagList .tag-row')].find(r=>r.textContent.includes(${JSON.stringify(name)}))`;
    const press = (name, selector) => p.run(`${row(name)}.querySelector('${selector}').click()`);
    const selected = name => p.run(`${row(name)}.querySelector('input[type=checkbox]').checked`);
    const savedTags = async () => {
      const saved = await p.run(`chrome.storage.local.get('state_${ME}').then(d=>d.state_${ME}.tags)`);
      return members.map(id => [...(saved[id] || [])].sort());
    };
    const initial = await savedTags();
    await reloadRoster();
    await click('#people .detail');
    assert.equal(await text('#pMeta a'), '@user31');
    await click('#pTags');
    assert.ok(await selected('共用'));
    assert.equal(await selected('已有'), false);
    await press('已有', 'input[type=checkbox]');
    await addTag('新朋友');
    assert.ok(await selected('新朋友'));
    assert.deepEqual(await savedTags(), initial, '点完成前不应写入名册');
    for (const width of [320, 400]) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false }, p.sessionId);
      await p.run("document.querySelector('.tag-editor').scrollIntoView({block:'center'})");
      assert.deepEqual(await p.run(`[...document.querySelectorAll('.tag-editor, #tagList, .tag-row, .tag-editor button')].filter(e=>e.checkVisibility() && (e.getBoundingClientRect().left<0 || e.getBoundingClientRect().right>innerWidth+1 || e.scrollWidth>e.clientWidth+1)).map(e=>e.id||e.className)`), [], width + ' 像素宽度下分组列表不能溢出');
      assert.ok(await p.run("document.getElementById('tagNew').getBoundingClientRect().top >= document.getElementById('tagList').getBoundingClientRect().bottom - 1"));
      await p.shot('个人页-分组-' + width);
    }
    await click('#tagCancel');
    await click('#pTags');
    assert.equal(await selected('已有'), false);
    assert.equal(await p.run(`!!${row('新朋友')}`), false);
    await press('已有', 'input[type=checkbox]');
    await addTag('新朋友');
    await press('共用', '.tag-rename');
    await applyTag('同事');
    await doneTags();
    const renamed = [['同事','已有','新朋友'].sort(), ['同事','已有',longTag].sort()];
    assert.deepEqual(await savedTags(), renamed, '改名同步组内所有人，勾选只影响当前账号');
    await click('#back');
    await sel('tagFilter', '#新朋友');
    assert.equal(await p.run("document.querySelectorAll('#people .detail').length"), 1);
    await sel('tagFilter', '#同事');
    assert.equal(await p.run("document.querySelectorAll('#people .detail').length"), 2);
    await reloadRoster();
    await click('#people .detail');
    await click('#pTags');
    for (const name of renamed[0]) assert.ok(await selected(name), name + ' 刷新后应保持选中');
    await press('同事', '.tag-delete');
    await p.until("document.getElementById('confirm').open", '删除分组二次确认');
    assert.match(await text('#confirmText'), /2/);
    await confirm(false);
    await p.until(`!document.getElementById('confirm').open && !${row('同事')}.querySelector('.tag-delete').disabled`, '取消删除');
    assert.ok(await selected('同事'));
    await press('同事', '.tag-delete');
    await confirm();
    await p.until(`!(${row('同事')})`, '确认删除后分组消失');
    await press('已有', 'input[type=checkbox]');
    await doneTags();
    assert.deepEqual(await savedTags(), [['新朋友'], ['已有',longTag].sort()], '删除影响整组，取消勾选只移除当前成员');
    await reloadRoster();
    assert.equal(await p.run("[...document.getElementById('tagFilter').options].some(o=>o.value==='#同事'||o.value==='#共用')"), false);
    await sel('tagFilter', '#已有');
    assert.equal(await p.run("document.querySelectorAll('#people .detail').length"), 1);
    assert.match(await text('#people'), /用户32/);
    const checkUnfollow = async selector => {
      await p.until(`document.querySelector('${selector}')?.checkVisibility()`, '取关按钮加载完成', 5000);
      assert.ok(await p.run(`(()=>{const btn=document.querySelector('${selector}');return btn===btn.parentElement.lastElementChild && Math.abs(btn.getBoundingClientRect().right-btn.parentElement.getBoundingClientRect().right+parseFloat(getComputedStyle(btn.parentElement).paddingRight))<2})()`), '取关按钮在最右侧');
      await click(selector);
      await p.until("document.getElementById('confirm').open", '单人取关确认', 3000);
      assert.equal(await text('#confirmText'), '用户32\n@user32');
      assert.equal(await text('#confirmYes'), '确认取关');
      assert.ok(await p.run("document.activeElement.matches('#confirm button[autofocus]')"));
      assert.deepEqual(calls.destroy, []);
    };
    await p.shot('名册-取关靠右');
    await checkUnfollow('#people .act.danger');
    await p.shot('单人取关确认');
    await confirm(false);
    await click('#people .detail');
    await checkUnfollow('#pActs .danger');
    await confirm();
    await p.until("document.getElementById('pActs').querySelector('.danger')===null", '模拟取关成功', 6000);
    assert.deepEqual(calls.destroy, ['32']);
    step('名册和详情单人取关靠右，取消无请求，确认只执行一次');
    assert.deepEqual(errors, []);
    step('分组下拉：已有组多选、新建、取消编辑、整组改名和删除确认、窄屏、名册筛选及刷新保留');
    break suite;
  }

  if (commentsOnly) {
    if (noModels) {
      assert.equal(await p.run('chrome.runtime.getManifest().version'), JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
      await tab('settings');
      assert.equal(await p.run("document.querySelector('#options-models, #modelSlot, #modelDialog, [data-model]') !== null"), false);
      assert.doesNotMatch(await text('#view-settings'), /本地模型|Local models/i);
      await tab('today');
    }
    await p.run("chrome.storage.local.set({capture:true})");
    await p.run(`(async()=>{
      const d=await import('./lib/db.js');
      const make=(id,name,text)=>({id,uid:id,viewerId:'999',handle:'user'+id,name,text,postedAt:Date.now()-90000,sources:['home']});
      await d.savePosts([
        make('8001','阿远聊写作','互关 30 天后，我统计了 100 个账号，发现只有 7 个还在真正交流。'),
        make('8002','小林的创作笔记','我复盘了一个月的互关记录，发现后来常聊天的几个人，都是从讨论一个具体问题开始的。'),
        make('8003','小波','把相机的白平衡改成手动，整场照片的颜色就一致了。'),
        make('8004','Jamie','I tracked 100 mutual follows for a month. Only six people replied again after our first conversation.'),
        make('8005','Taylor','I measured how long it takes to export large photos from a camera.'),
        make('8006','引流','Want mutual follows and real conversations? Follow and DM me for a course.'),
      ]);
      window.copies=[];
      Clipboard.prototype.writeText=async value=>{window.copies.push(value)};
    })()`);
    await click('#todayRead');
    const openReply = '#readList [data-id="8001"] .readReply';
    await p.until(`document.querySelector('${openReply}')`, '写评论入口');
    await x.run("document.body.insertAdjacentHTML('beforeend','<textarea id=reply>已有内容</textarea>')");
    const before = writeRequests.length;
    await p.shot('发现-值得读');
    await click(openReply);
    if (noModels) {
      assert.doesNotMatch(await text('#commentEditor'), /管理模型|下载模型|Manage models|Download a model|BGE|E5/i);
      assert.equal(await p.run("document.querySelector('.manageModels, .commentBge, .commentE5, .commentResults') !== null"), false);
    }
    assert.equal(await p.run("document.querySelector('.commentCopy').disabled"), true);
    await click('.commentQuote');
    assert.match(await p.run('commentDraft.value'), /^「互关 30 天后.*」/);
    await p.run("commentDraft.value='';commentDraft.dispatchEvent(new Event('input'))");
    await click('.commentAngle');
    await p.run("commentDraft.value += ' 我会把这两种分开看。';commentDraft.dispatchEvent(new Event('input'))");
    const draft = await p.run('commentDraft.value');
    assert.match(draft, /互关当天.*分开看/);
    assert.equal(await p.run('commentDraft.value'), draft);
    assert.deepEqual(await p.run('window.copies'), []);
    for (const [theme,width] of [['dark',400], ['light',320]]) {
      await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]},p.sessionId);
      await cdp('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false},p.sessionId);
      await sleep(150);
      assert.equal(await p.run("commentEditor.scrollWidth<=commentEditor.clientWidth && document.documentElement.scrollWidth<=innerWidth"), true);
      await p.shot('评论辅助-'+theme+'-'+width);
    }
    await click('.commentCopy');
    assert.deepEqual(await p.run('window.copies'), [draft]);
    await click('.commentClose');
    await click(openReply);
    assert.equal(await p.run('commentDraft.value'), '');
    await p.run("commentDraft.value='手动复制';commentDraft.dispatchEvent(new Event('input'));Clipboard.prototype.writeText=async()=>{throw Error('denied')}");
    await click('.commentCopy');
    await p.until("commentEditor.textContent.includes('手动复制') && commentDraft.selectionEnd===4", '复制失败可手动选择');
    await cdp('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27}, p.sessionId);
    await p.until("!document.querySelector('#commentEditor')", '关闭清空');
    assert.equal(await x.run("document.querySelector('#reply').value"), '已有内容');
    if (noModels) {
      assert.deepEqual(modelRequests, []);
      step('免模型包：无模型设置和检索入口，无模型下载请求，保留原句引用、规则追问和手动评论草稿');
    }
    assert.deepEqual(writeRequests.slice(before), []);
    assert.deepEqual(errors, []);
    step('评论辅助：手工编辑、复制与拒绝权限、关闭清空、未写入模拟 X、无写请求');
    break suite;
  }
  if (process.env.QUICK_ONLY === '1') {
    const roster = () => p.run("chrome.storage.local.get('state_999').then(o=>o.state_999)");
    assert.equal(await text('#scan'), '快速扫描');
    assert.match(await scan(true), /^快速扫描完成。只核对/);
    const first = await roster();
    assert.equal(await text('#account'), '@me_test');
    assert.equal(first.based, false);
    assert.equal(first.followersAt, 0);
    assert.equal(first.followingIds.length, 70);
    assert.equal(Object.keys(first.known).length, 50);
    assert.deepEqual(first.events, []);
    people.get(30).followsMe = false;
    people.get(5).followsMe = true;
    scanProbe = { Following: [], Followers: [], quick: true, retryAt: 0, early: false, wait: 5 };
    await click('#scan');
    await p.until("document.getElementById('progressText').textContent.includes('X 限流') && document.getElementById('pauseScan').checkVisibility()", '快扫第二页限流');
    await click('#pauseScan');
    await p.until("document.getElementById('scanCheckpoint').checkVisibility()", '快扫断点');
    assert.match(await text('#checkpointNote'), /进度已保存在本机.*重开 Chrome 后仍会暂停/);
    assert.match(await text('#checkpointText'), /快速扫描.*正在关注.*50/);
    await p.shot('快扫-限流暂停');
    assert.deepEqual(await roster(), first, '暂停时不提前提交互关变化');
    await p.run('chrome.storage.local.set({scanCool: 15})');
    await p.until("!document.getElementById('resumeScan').disabled", '快扫限流到期');
    await click('#resumeScan');
    await p.until("document.getElementById('scanNoticeText').textContent.startsWith('快速扫描完成。') && !document.getElementById('scan').hidden", '快扫恢复');
    assert.deepEqual(scanProbe.Following, ['first','c|50','c|50']);
    assert.equal(scanProbe.early, false);
    const next = await roster();
    assert.equal(next.lost['30'].confirmed, true);
    assert.equal(next.known['5'], true);
    assert.deepEqual(next.events.map(e=>[e.type,e.id]), [['in','5'],['out','30']]);
    assert.equal(calls.following, 5);
    assert.equal(calls.fans, 0);
    assert.equal(await x.run('location.pathname'), '/home');
    assert.deepEqual(await p.run("[document.getElementById('scan').disabled,document.getElementById('scanFull').hidden]"), [true,false]);
    assert.deepEqual(errors, []);
    await p.shot('快扫-续扫完成');
    step('无基线直接快扫两轮，互关增减准确，粉丝请求为零，未跳转，完整扫描可用');
    break suite;
  }
  const originalTab = await p.run("chrome.tabs.query({url:'https://x.com/*'}).then(([t])=>t.id)");
  const initialScan = scan();
  await p.until("document.getElementById('progressText').textContent.includes('X 限流') && document.getElementById('bar').value===20", '限流时保留已读进度');
  await p.shot('0-扫描等待');
  await p.until("document.getElementById('progressText').textContent.includes('加载失败') && document.getElementById('bar').value===40", '临时错误在原页等待重试');
  await p.until("document.getElementById('bar').max===100 && document.getElementById('bar').value>0 && !document.getElementById('stop').hidden", '前台扫描显示进度和停止按钮', 30000);
  assert.deepEqual(await p.run("chrome.tabs.query({url:'https://x.com/*'}).then(ts=>ts.map(t=>[t.id,t.active,t.url]))"), [[originalTab,true,'https://x.com/me_test/followers']]);
  assert.equal(await p.run("document.getElementById('hold').checkVisibility()"), true);
  await p.shot('0-前台扫描');
  assert.match(await initialScan, /^扫描完成。现状已记下/);
  step('扫描在原 X 标签页打开粉丝名单，显示进度和停止按钮，不创建临时页');
  assert.equal(await p.run("document.querySelectorAll('.ledger').length"), 0);
  assert.equal(calls.direct404, 0);
  assert.ok(calls.limited > 1 && calls.transient > 1);
  await tab('roster');
  assert.equal(await groups(), '0,20,50,50');
  assert.equal(await p.run("document.querySelectorAll('#people img').length"), 0);
  step('首次扫描只记现状：没回关我 20，我没回关 50，互关 50；中途 429 和 503 分别等待、原页续扫');

  // 保留原名单页，切换到同一个窗口的其他标签，再重开侧栏。核对游标，避免从头重扫也被算作续扫。
  await tab('today');
  if (restartOnly) {
    // 第二页和末页各换一名粉丝，确保只有合并了断点和新页才能得到正确名册。
    for (let i = 21; i <= 40; i++) people.get(i).at = 2;
    people.get(110).followsMe = people.get(111).followsMe = false;
    people.set(121, { followsMe: true, at: 1 });
    people.set(122, { followsMe: true });
  }
  scanProbe = { Following: [], Followers: [], retryAt: 0, early: false, wait: restartOnly ? 10 : 6 };
  const snapshot = () => p.run(`chrome.storage.local.get('state_${ME}').then(({state_${ME}:s})=>[s.based,s.followerIds,Object.keys(s.known),Object.keys(s.lost),s.events])`);
  const baseline = await snapshot();
  await click('#scanFull');
  await p.until("document.getElementById('progressText').textContent.includes('X 限流') && document.getElementById('bar').value===40 && document.getElementById('pauseScan').checkVisibility()", '读到 40 人后限流，允许暂停');
  const otherTab = await p.run(`chrome.tabs.get(${originalTab}).then(t=>chrome.tabs.create({windowId:t.windowId,url:'about:blank',active:true})).then(t=>t.id)`);
  await x.until('document.hidden', '原名单标签隐藏');
  await sleep(1100);
  assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40'], '切走时不再翻页');
  await click('#pauseScan');
  const paused = "document.getElementById('progress').hidden && document.getElementById('scanCheckpoint').checkVisibility() && document.getElementById('checkpointText').textContent.includes('40')";
  await p.until(paused, '暂停后显示断点人数');
  assert.match(await text('#checkpointNote'), /请保持浏览器和原名单页打开.*可能需要重新扫描/);
  assert.doesNotMatch(await text('#checkpointNote'), /可以关闭浏览器/);
  if (restartOnly) {
    const checkpointRows = () => p.run(`(async()=>{
      const cp=await (await import('./lib/scan-checkpoint.js')).loadCheckpoint('${ME}',{withUsers:true});
      return cp && [cp.runId,cp.op,cp.got,cp.cursor,cp.users.map(u=>u.id)];
    })()`);
    const saved = await checkpointRows();
    assert.deepEqual(saved.slice(1, 4), ['Followers', 40, 'c|40']);
    assert.equal(saved[4][20], '121', '第二页的新粉已存入断点');
    const exited = once(chrome, 'exit');
    await cdp('Browser.close');
    assert.deepEqual(await exited, [0, null], '原浏览器完整退出');
    chrome = startChrome();
    assert.equal((await cdp('Extensions.loadUnpacked', { path: root })).id, id, '相同扩展和资料夹');
    assert.ok(!(await cdp('Target.getTargets')).targetInfos.some((t) => t.url.startsWith('https://x.com/')), '没有恢复原名单页');
    const home = await newPage('https://x.com/home', 1100, 800);
    await home.until("document.readyState==='complete'", '重开 X 首页');
    p = await openPanel();
    await p.until(paused, '重启浏览器后识别同一账号的断点');
    assert.equal(await text('#account .handle'), '@me_test');
    assert.equal(await p.run("document.getElementById('resumeScan').disabled"), true, '重启后仍遵守限流时间');
    assert.deepEqual(await checkpointRows(), saved, '重启后原断点游标和记录不变');
    assert.deepEqual(await snapshot(), baseline, '断点不覆盖正式名单');
    await p.shot('0-重启恢复断点');
    await p.until("!document.getElementById('resumeScan').disabled", '到期后允许手动续扫', 15000);
    assert.ok(Date.now() >= scanProbe.retryAt);
    assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40'], '重启后不自动翻页');
    await click('#resumeScan');
    await p.until("document.getElementById('confirm').open || (document.getElementById('progress').hidden && document.getElementById('scanCheckpoint').hidden && document.getElementById('message').textContent.includes('扫描完成'))", '跨进程续扫到末尾');
    assert.equal(scanProbe.early, false);
    assert.equal(calls.direct404, 0);
    assert.deepEqual(scanProbe.Following, ['first', 'c|50'], '重启后不重读正在关注');
    if (staleCursor) {
      assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40', 'first', 'c|40'], '过期游标被拒后不自动重扫');
      // 测试用普通标签模拟侧栏。隐藏标签的 dialog close 事件要到重新可见时才触发。
      await cdp('Page.bringToFront', {}, p.sessionId);
      await confirm(false);
      await p.until("navigator.locks.query().then(({held})=>!held.some(l=>l.name.startsWith('scan_')))", '取消确认后释放扫描锁');
      await p.until(paused, '取消重新核对后保留续扫入口');
      assert.deepEqual(await checkpointRows(), saved, '过期游标被拒后原断点仍在');
      assert.deepEqual(await snapshot(), baseline, '未完成的扫描不更新名册和事件');
      assert.deepEqual(errors, []);
      step('过期游标被拒后取消重新核对，原断点与最近一次完整名单均保留');
      await click('#resumeScan');
      await p.until("document.getElementById('confirm').open", '再次尝试旧位置');
      assert.deepEqual(scanProbe.Followers.slice(5), ['first', 'c|40']);
      await cdp('Page.bringToFront', {}, p.sessionId);
      scanProbe.rechecking = true;
      await confirm(true);
      await p.until("document.getElementById('progress').hidden && document.getElementById('scanCheckpoint').hidden && document.getElementById('message').textContent.includes('扫描完成')", '确认重新核对后扫完粉丝');
      assert.deepEqual(scanProbe.Followers.slice(7), ['first', 'c|20', 'c|40', 'c|60', 'c|80']);
      assert.deepEqual(scanProbe.Following, ['first', 'c|50']);
    } else {
      assert.equal(await p.run("document.getElementById('confirm').open"), false, '有效断点不应要求从头核对');
      assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40', 'first', 'c|40', 'c|60', 'c|80'], '新名单页只核对首页，然后从断点开始，不重复读取第二页');
    }
    assert.equal(await checkpointRows(), null, '完成后删除断点');
    const [based, ids, known, lost, events] = await snapshot();
    const expected = [...baseline[1].slice(0, 20), '121', ...baseline[1].slice(20).filter((id) => !['110', '111'].includes(id)), '122'];
    assert.equal(based, true);
    assert.deepEqual(ids, expected, '完整 100 人，含断点第二页和重启后的末页');
    assert.deepEqual(known.sort(), [...expected].sort());
    assert.deepEqual(lost, ['110', '111']);
    assert.deepEqual(events.map((e) => e.type + e.id).sort(), ['in121', 'in122', 'out110', 'out111']);
    assert.deepEqual(errors, []);
    step(staleCursor ? '确认后只重新核对粉丝，100 人名单与事件准确' : '退出 Chrome 后用新进程、新 X 标签重开，保留限流期限，核对首页后从 c|40 继续，100 人名单与事件准确');
    break suite;
  }
  await p.run('window.beforeCheckpointReload=true');
  await cdp('Page.reload', {}, p.sessionId);
  await p.until('!window.beforeCheckpointReload && ' + paused, '重开侧栏后断点仍在');
  assert.equal(await p.run("document.getElementById('resumeScan').disabled"), true, '限流期间禁止提前续扫');
  assert.deepEqual(await snapshot(), baseline, '尚未完成的粉丝扫描不改写基准');
  await p.shot('0-断点等待');
  await p.until("!document.getElementById('resumeScan').disabled", '限流结束后允许续扫', 15000);
  assert.ok(Date.now() >= scanProbe.retryAt);
  assert.equal(await p.run(`chrome.tabs.get(${otherTab}).then(t=>t.active)`), true, '等待期间不抢回前台');
  assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40']);
  await p.shot('0-继续扫描');
  await click('#resumeScan');
  await x.until('!document.hidden', '点击继续后回到原名单页');
  await p.until("document.getElementById('progress').hidden && document.getElementById('scanCheckpoint').hidden && document.getElementById('message').textContent.includes('扫描完成')", '续扫至名单末尾，清除断点');
  assert.equal(scanProbe.early, false);
  assert.deepEqual(scanProbe.Following, ['first', 'c|50'], '不重复读取正在关注');
  assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40', 'c|40', 'c|60', 'c|80'], '从失败的游标恢复，成功页不重读');
  assert.deepEqual(await snapshot(), baseline, '续扫后名单与事件完整无重复');
  await p.run(`chrome.tabs.remove(${otherTab})`);
  scanProbe = null;
  assert.deepEqual(errors, []);
  step('扫描断点：切走不翻页，限流可暂停，重开侧栏后到期再回原名单续扫，已成功的页不重读');
  if (process.env.CHECKPOINT_ONLY === '1') {
    // 独立入口额外验证长限流，不把尚未解除的限流带到其他场景里。
    scanProbe = { Following: [], Followers: [], retryAt: 0, early: false, wait: 70 };
    await click('#scanFull');
    await p.until(paused, '长限流自动保存并暂停', 16000);
    assert.equal(await p.run("document.getElementById('resumeScan').disabled"), true);
    await p.shot('0-长限流自动保存');
    await click('#discardScan');
    await confirm();
    await p.until("document.getElementById('scanCheckpoint').hidden", '放弃断点后移除续扫入口');
    assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40']);
    assert.deepEqual(await snapshot(), baseline, '放弃断点保留最近的完整名单和事件');
    assert.deepEqual(errors, []);
    step('长限流自动保存断点，主动放弃后不重试、不改写名单');
    break suite;
  }

  people.get(30).name = '用户30，名字特别特别特别特别特别长';
  people.get(30).followsMe = false; // 互关的人取关我
  people.get(100).followsMe = false; // 单向粉丝取关我
  people.set(121, { iFollow: false, followsMe: true, blue: false }); // 新粉丝
  people.get(5).followsMe = true; // 原来没回关的回关了
  await tab('today');
  assert.equal(await scan(), '扫描完成。');
  assert.deepEqual(await p.run("[...document.querySelectorAll('.ledger .sum b')].map(b => b.textContent)"), ['2', '2']);
  assert.match(await text('.came'), /用户5你也关注了 TA/);
  assert.match(await text('.came'), /用户121你没关注 TA/);
  assert.ok(await p.run("(()=>{const b=[...document.querySelectorAll('.left button')].find(x=>/用户30/.test(x.textContent));const n=b.querySelector('.name'),v=b.querySelector('.v').getBoundingClientRect();return n.scrollWidth>n.clientWidth&&v.left>=n.getBoundingClientRect().right&&v.right<=b.getBoundingClientRect().right&&v.width>10})()"), '今日：长名字省略，蓝 V 图标完整');
  assert.equal(await p.run("document.querySelectorAll('.came .v').length"), 0);
  assert.match(await text('.left'), /用户30，名字特别特别特别特别特别长你还关注着 TA/);
  assert.match(await text('.left'), /用户100待下次扫描确认/);
  assert.match(await text('.todo'), /1 个新粉丝/);
  await p.shot('1-今日');
  step('第二次扫描：来了 2 个，走了 2 个，拿不准的标待确认');

  await p.run("[...document.querySelectorAll('.left button')].find(b => /用户30/.test(b.textContent)).click()");
  await p.until("/你还关注着 TA/.test(document.getElementById('pSay').textContent)", '个人页');
  await p.run("(()=>{const n=document.getElementById('pNote');n.value='约了年后聊';n.dispatchEvent(new Event('input'))})()");
  await p.run("[...document.querySelectorAll('#pActs button')].find(b => /跳过/.test(b.textContent)).click()");
  await p.until("/不再跳过/.test(document.getElementById('pActs').textContent)", '加入跳过名单');
  assert.equal(await p.run(`chrome.storage.local.get('state_${ME}').then(r => r.state_${ME}.notes['30'])`), '约了年后聊');
  await p.shot('2-个人页');
  step('个人页：来往经过、备注保存、批量取关时跳过');

  await tab('roster');
  await pickGroup(1);
  assert.equal(await p.run("[...document.querySelectorAll('#people .row')].every(r => r.querySelector('input').disabled)"), true);
  step('取关了我：跳过名单里的和没关注的，都不能选');
  const beforeFollowing = await groups();
  assert.equal(await p.run("document.getElementById('stillFollowing').hidden"), false);
  await p.run("(()=>{const s=document.getElementById('kind');s.value='following';s.dispatchEvent(new Event('input'))})()");
  assert.equal(await groups(), beforeFollowing.replace(/^\d+/, '1'));
  assert.equal(await p.run("document.querySelectorAll('#people .row').length"), 1);
  assert.match(await text('#people'), /用户30/);
  assert.equal(await p.run("document.querySelector('#people input').disabled"), true);

  await pickGroup(2);
  assert.equal(await p.run("document.getElementById('stillFollowing').hidden && document.getElementById('kind').value === ''"), true);
  assert.equal(await groups(), beforeFollowing);
  assert.equal(await text('#pick'), '选前 15 个');
  await click('#pick');
  assert.equal(await checked(), 15);
  await p.run("document.querySelectorAll('#people input:not(:checked):not(:disabled)')[0].click()");
  assert.equal(await checked(), 15);
  await said(/单次上限是 15 个/, '超上限提示');
  await setCap('abc');
  await said(/1 到 200/, '乱填提示');
  await setCap(3);
  await p.until("document.getElementById('pick').textContent === '选前 3 个'", '改上限');
  assert.equal(await checked(), 3);
  await pickGroup(3);
  assert.equal(await text('#pick'), '选前 15 个');
  await pickGroup(2);
  await click('#pick');
  await p.shot('3-名册批量取关');
  step('单次上限可改，超了选不上；回关和取关分开记');

  const groupSize = "Number(document.querySelector('#groups [aria-pressed=true] b').textContent)";
  const before = await p.run(groupSize);
  const pickBlue = (v) => p.run(`(()=>{const b=document.getElementById('blue');b.value='${v}';b.dispatchEvent(new Event('input'));b.dispatchEvent(new Event('change'))})()`);
  await pickBlue('yes');
  assert.equal(await checked(), 0, '切换筛选要清掉已选的');
  const blues = await p.run(groupSize);
  assert.ok(blues > 0 && blues < before);
  const rows = await p.run("[...document.querySelectorAll('#people li')].map(e=>e.querySelector('.who').textContent)");
  assert.equal(rows.length, blues);
  // 名字再长也不压到右边的粉丝数，蓝 V 图标完整露出来
  const fits = `[...document.querySelectorAll('#people li')].every(li=>{const r=(s)=>li.querySelector(s).getBoundingClientRect();return r('strong svg').width>10&&r('strong svg').right<=r('.who > span + span').left&&r('.name').right<=r('strong svg').left})`;
  assert.ok(await p.run("(()=>{const n=[...document.querySelectorAll('.name')].find(e=>e.textContent.startsWith('徐老师'));return n.scrollWidth>n.clientWidth&&n.title===n.textContent})()"), '长名字要省略，悬停看全名');
  for (const w of [320, 400]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
    assert.ok(await p.run(fits), `${w} 宽时名字和粉丝数重叠`);
  }
  assert.equal(await p.run("document.querySelectorAll('#people li strong svg.v[aria-label=\"蓝 V\"]').length"), blues);
  assert.ok(rows.every((t) => /\d+日前关注$/.test(t)), '第一次扫描就有的，写某日前关注');
  await click('#pick');
  assert.equal(await checked(), Math.min(3, blues));
  await p.shot('3-仅蓝V');
  await p.run('setTimeout(() => location.reload(), 50), 1');
  await sleep(1000);
  await p.until("document.getElementById('blue')?.value === '' && !document.getElementById('scan').disabled", '重开后是全部');
  await tab('roster');
  await pickGroup(2);
  assert.equal(await p.run(groupSize), before);
  await pickBlue('yes');
  // 名册行：点名字直达 X 主页，行内可直接点「保护」「取关」「详情」
  assert.match(await p.run("document.querySelector('#people .profile-link').getAttribute('href')"), /^https:\/\/x\.com\/\w+$/);
  assert.equal(await p.run("document.querySelector('#people .profile-link').getAttribute('target')"), '_blank');
  assert.equal(await p.run("document.querySelector('#people .act.keep').textContent"), '保护');
  await click('#people .act.keep');
  await p.until("document.querySelector('#people .act.keep').textContent === '已保护' && document.querySelector('#people .row input').disabled", '行内一键保护生效');
  await click('#people .act.keep');
  await p.until("document.querySelector('#people .act.keep').textContent === '保护' && !document.querySelector('#people .row input').disabled", '行内取消保护恢复');
  await click('#people .act.danger');
  await p.until("document.getElementById('confirm').open && /确定取消关注吗/.test(document.getElementById('confirmTitle').textContent)", '行内取关弹出确认框');
  await confirm(false);
  await click('#people .detail');
  await click('#back');
  assert.equal(await p.run(groupSize), blues, '看完一个人返回，筛选还在');
  await tab('today');
  await tab('roster');
  assert.equal(await p.run(groupSize), before, '从别的页进名册，回到全部');
  await pickBlue('no');
  assert.equal(await checked(), 0);
  assert.equal(await p.run(groupSize), before - blues);
  assert.ok(await p.run("[...document.querySelectorAll('#people li')].every(e=>!e.textContent.includes('蓝 V') && !e.querySelector('.v'))"));
  await click('#pick');
  assert.equal(await checked(), 3);
  await p.shot('3-仅非蓝V');
  await pickBlue('');
  assert.equal(await p.run(groupSize), before);
  await click('#pick');
  const names = () => p.run("[...document.querySelectorAll('#people strong')].map(e=>e.textContent)");
  const setSort = (v) => p.run(`(()=>{const b=document.getElementById('sort');b.value='${v}';b.dispatchEvent(new Event('input'))})()`);
  const order = await names();
  await setSort('oldest');
  assert.deepEqual(await names(), order.toReversed());
  await setSort('default');
  await click('#pick');
  step('名册：蓝 V 显示图标、非蓝 V 不标，长名字省略，有关注时间，最近的可以排在后面');
  step('蓝 V 下拉：名单、人数和批量选择都跟着变，重开后还记着');

  await click('#bulk');
  await confirm(false);
  await sleep(300);
  assert.equal(calls.destroy.length, 0);
  assert.match(await text('#confirmText'), /风险由你自己承担，与开发者无关/);
  step('确认框写明风险自担；点取消，不发请求');

  const setCool = (v) => p.run(`(()=>{const c=document.getElementById('cool');c.value=${JSON.stringify(String(v))};c.dispatchEvent(new Event('change'))})()`);
  assert.equal(await p.run("document.getElementById('cool').max"), '1440');
  await setCool(0); // 下面几批连着做，先关掉冷却

  await setCap(2);
  await p.until("document.querySelectorAll('#people input:checked').length === 2", '上限 2');
  await click('#bulk');
  const t0 = Date.now();
  await confirm();
  await said(/取关成功 2 个/, '批量取关');
  assert.equal(calls.destroy.length, 2);
  assert.ok(Date.now() - t0 >= 4000);
  step('批量取关 2 个，间隔不少于 4 秒');

  await pickGroup(3);
  await setCap(2);
  await p.until("document.getElementById('pick').textContent === '选前 2 个'", '回关上限');
  await click('#pick');
  // 15 分钟里已经用掉 15 次，其中 14 次还有几秒就过期：应当等一会儿再接着做
  await p.run(`chrome.storage.local.set({['actions_${ME}']:[...Array(14).fill(Date.now()-15*60e3+6000), Date.now()]})`);
  await click('#bulk');
  await confirm();
  await p.until("/满 15 次/.test(document.getElementById('progressText').textContent)", '等待限速');
  assert.equal(calls.create.length, 0);
  await p.shot('4-等待限速');
  await said(/回关成功 2 个/, '批量回关');
  assert.equal(calls.create.length, 2);
  await pickGroup(4);
  assert.ok(await p.run("[...document.querySelectorAll('#people li')].slice(0,2).every(e=>/日关注$/.test(e.querySelector('.who').textContent))"), '刚回关的排最前，有确切日期');
  await p.shot('3-互相关注');
  await pickGroup(3);
  step('批量回关 2 个；满 15 次时自动等待，再接着做');

  await click('#pick');
  failNext = { code: 326, message: 'locked' };
  await click('#bulk');
  await confirm();
  await said(/已停下/, '报错停止');
  assert.equal(calls.create.length, 2);
  step('X 报错后整批立即停下');

  await click('#pick');
  await click('#bulk');
  await confirm();
  await p.until("!document.getElementById('progress').hidden", '开始');
  await sleep(1500);
  await click('#stop');
  await said(/已停止。回关成功 1 个/, '手动停止');
  assert.equal(calls.create.length, 3);
  step('中途点停止，剩下的不做');

  await setCool(1);
  await setCap(1);
  await click('#pick');
  await click('#bulk');
  await confirm();
  await said(/回关成功 1 个/, '冷却前一批');
  const sentBefore = calls.create.length;
  const cooling = "/^冷却中 0[01]:\\d\\d$/.test(document.getElementById('bulk').textContent) && document.getElementById('bulk').disabled";
  await p.until(cooling, '开始冷却');
  const t1 = await text('#bulk');
  await click('#pick');
  await sleep(2200);
  assert.notEqual(await text('#bulk'), t1, '倒计时在走');
  await p.shot('4-冷却中');
  await setCool(0);
  assert.ok(await p.run(cooling), '改设置不能跳过这次冷却');
  await pickGroup(2);
  assert.ok(await p.run(cooling), '取关也在冷却');
  await p.run('setTimeout(() => location.reload(), 50), 1');
  await sleep(1000);
  await p.until("/@me_test/.test(document.getElementById('account')?.textContent)", '重开');
  await tab('roster');
  await pickGroup(3);
  await click('#pick');
  assert.ok(await p.run(cooling), '重开侧边栏还在冷却');
  await click('#bulk');
  assert.equal(await p.run("document.getElementById('confirm').open"), false);
  assert.equal(calls.create.length, sentBefore);
  await p.run('scrollTo(0, 300)');
  await click('#people .detail');
  assert.equal(await text('#back'), '← 返回名册');
  await p.shot('2-名册进个人页');
  assert.ok(await p.run("[...document.querySelectorAll('#pActs button')].some(b => b.textContent === '回关' && !b.disabled)"), '单个操作不受冷却限制');
  const opened = await p.run("document.getElementById('pName').textContent");
  await click('#pMeta a');
  for (let i = 0; i < 25; i++) {
    await sleep(200);
    assert.equal(await p.run("document.getElementById('view-person').hidden"), false, '点主页链接后个人页被关掉了');
  }
  const { targetInfos } = await cdp('Target.getTargets');
  const other = targetInfos.find((t) => /^https:\/\/x\.com\/user\d+$/.test(t.url));
  assert.ok(other, '主页在新标签打开');
  assert.equal(await p.run("document.getElementById('pName').textContent"), opened);
  await cdp('Target.closeTarget', { targetId: other.targetId });
  await sleep(600);
  assert.equal(await p.run("document.getElementById('view-person').hidden"), false, '关掉主页标签后个人页还在');
  await click('#back');
  assert.equal(await p.run("document.getElementById('view-roster').hidden"), false);
  assert.equal(await p.run('scrollY'), 300, '返回名册时停在原来的位置');
  step('个人页：点开对方主页、再关掉，个人页都不动，返回名册停在原处');
  await tab('roster');
  await p.run(`chrome.storage.local.set({cool_${ME}: Date.now() + 1500})`);
  await p.until("!document.getElementById('bulk').disabled && document.getElementById('bulk').textContent === '回关选中 1 个'", '冷却结束');
  step('冷却：倒计时结束前不能批量，改设置和重开都绕不过，到点恢复');

  const count = posts;
  await tab('hot');
  await x.run("location.href='/home'");
  await sleep(1500);
  assert.equal(await p.run(count), 0);
  step('没打开记录开关时，不记录任何帖子');
  await click('#capture');
  await sleep(500);
  await x.run("location.href='/home'");
  await p.until("(document.getElementById('hSort').dispatchEvent(new Event('input')), document.querySelectorAll('.hot').length === 2)", '在火出数据');
  assert.deepEqual(await p.run("[...document.querySelectorAll('.hot .text')].map(e=>e.textContent)"), ['大号帖子', '小号爆款']);
  assert.match(await text('.hot'), /再刷到一次才能判断/);
  // 把第一次快照拨早，模拟一小时前刷到过
  await p.run("new Promise(r=>{const q=indexedDB.open('wanglaibu');q.onsuccess=()=>{const s=q.result.transaction('posts','readwrite').objectStore('posts');s.getAll().onsuccess=e=>{for(const p of e.target.result){p.postedAt-=36e5;p.snaps=[{t:Date.now()-36e5,v:p.id==='501'?2000:89000}];s.put(p)}s.transaction.oncomplete=()=>r(1)}}})");
  await x.run("location.href='/home'");
  await p.until("(document.getElementById('hSort').dispatchEvent(new Event('input')), /还在涨/.test(document.getElementById('hotList').textContent))", '热度判断');
  await p.run("document.getElementById('hSize').value='like'; document.getElementById('hSize').dispatchEvent(new Event('input'))");
  await p.until("document.querySelectorAll('.hot').length === 1", '小号筛选');
  await p.run("document.getElementById('hSize').value='0'; document.getElementById('hSize').dispatchEvent(new Event('input'))");
  await p.until("document.querySelectorAll('.hot').length === 2", '取消筛选');
  await p.shot('5-在火');
  step('在火：收录、热度判断、小号筛选正常，广告不收录');

  assert.equal(await p.run("document.getElementById('hListUrl').checkVisibility()"), false);
  await click('#hListLabel');
  assert.ok(await p.run("document.getElementById('hListUrl').checkVisibility()"));
  await p.run("document.getElementById('hListUrl').value='随便写的'");
  await click('#hListGo');
  await p.until("/贴一个 X 列表的链接/.test(document.getElementById('message').textContent)", '链接不对先提示');
  await p.run("document.getElementById('hListUrl').value='https://x.com/i/lists/1234567'");
  await click('#hListGo');
  await p.until("/列表翻完了，读到 7 条帖子/.test(document.getElementById('message').textContent)", '翻完列表', 60000);
  assert.deepEqual(calls.list, [0, 1, 2, 3].map((n) => ['1234567', n]), '翻到一周前那页就停');
  await p.until("chrome.tabs.query({url:'https://x.com/home'}).then(t=>t[0]?.status==='complete')", '翻完回到原来的页面');
  assert.equal(await p.run("chrome.storage.local.get('hotListId').then(r=>r.hotListId)"), '1234567');
  await sel('hSort', 'breakout');
  await p.until("document.querySelector('.hot .text')?.textContent === '列表爆款'", '比平时火排第一');
  assert.match(await text('.hot small'), /是平时的 40 倍/);
  await sel('hSort', 'views');
  await p.until("[...document.querySelectorAll('.hot')].some(e=>/我回过的帖/.test(e.textContent) && /你回复过/.test(e.textContent))", '标出回复过');
  await sel('hReply', 'no');
  await p.until("![...document.querySelectorAll('.hot .text')].some(e=>/我回过的帖|我的回复/.test(e.textContent)) && document.querySelectorAll('.hot').length > 0", '只看没回复的');
  await p.shot('5-在火-列表');
  await sel('hReply', '');
  step('盯列表：链接不对先提示；翻到一周前就停，回到原页面；比作者平时火、标出和筛掉回复过的帖子');

  await tab('today');
  await tab('settings');
  await options('about');
  await p.until("document.getElementById('rewardImg').complete", '赞赏码读取');
  assert.equal(await p.run("document.getElementById('reward').hidden"), !existsSync(root + '/src/reward.png'));
  await p.run("document.getElementById('reward').scrollIntoView()");
  await p.shot('6-赞赏');
  await p.run("document.getElementById('rewardImg').src = 'none.png'");
  await p.until("document.getElementById('reward').hidden", '没图时隐藏赞赏');
  await p.run("document.getElementById('rewardImg').src = 'reward.png'");
  await p.until("!document.getElementById('reward').hidden", '有图时显示赞赏');
  step('赞赏：有图才显示，没图整块隐藏');

  // 手动快速扫描不读取单向粉丝，完整扫描再核对一进一出。
  for (let i = 201; i <= 260; i++) people.set(i, { iFollow: false, followsMe: true, blue: false });
  await tab('today');
  assert.equal(await scan(), '扫描完成。');
  const beforeQuick = await snapshot();
  people.set(301, { iFollow: false, followsMe: true, blue: true, at: 9, name: '用户301' });
  people.get(250).followsMe = false; // 没关注的人走了，快速扫描认不出来
  await sleep(300);
  calls.fans = 0;
  assert.equal(await text('#scan'), '快速扫描');
  assert.match(await scan(true), /^快速扫描完成。只核对/);
  assert.equal(calls.fans, 0, '手动快扫不请求粉丝页');
  assert.deepEqual(await snapshot(), beforeQuick, '未扫粉丝不更改原粉丝记录');
  await p.shot('7-快速扫描');
  assert.equal(await scan(), '扫描完成。');
  assert.match(await text('.came'), /用户301/);
  assert.match(await text('.left'), /用户250/);
  assert.doesNotMatch(await text('#days'), /认不出/);
  step('快速扫描不读粉丝名单，完整扫描识别单向粉丝变化');

  const setScanCool = (v) => p.run(`(()=>{const c=document.getElementById('scanCool');c.value='${v}';c.dispatchEvent(new Event('change'))})()`);
  const buttons = () => p.run("[document.getElementById('scan').textContent.replace(/\\d\\d:\\d\\d/,'mm:ss'),document.getElementById('scan').disabled,document.getElementById('scanFull').hidden].join()");
  const last = (secondsAgo, quick) => p.run(`chrome.storage.local.set({scan_${ME}:{at:Date.now()-${secondsAgo}*1000,quick:${quick}}})`);
  assert.equal(await buttons(), '快速扫描,false,false');
  await tab('settings');
  await options('relations');
  await setScanCool('');
  await said(/已改成 15/, '乱填回到默认');
  await p.run("document.getElementById('scanCool').closest('.card').scrollIntoView()");
  await p.shot('7-扫描冷却设置');
  await tab('today');
  assert.equal(await buttons(), '冷却 mm:ss,true,true', '刚完整扫描过，两个都要等');
  await p.run("setTimeout(()=>location.reload(),50),1");
  await sleep(1000);
  await p.until("/^冷却 /.test(document.getElementById('scan').textContent)", '重开侧边栏还在冷却');
  await last(5, true);
  await sleep(300);
  assert.equal(await buttons(), '冷却 mm:ss,true,true', '旧版同时读粉丝的扫描保留原冷却');
  const unseen = async (n) => { await p.run(`(async()=>{const k='state_${ME}',s=(await chrome.storage.local.get(k))[k];s.unseen=${n};await chrome.storage.local.set({[k]:s});setTimeout(()=>location.reload(),50)})()`); await sleep(1000); await p.until("/^冷却 /.test(document.getElementById('scan').textContent)", '重新连上'); };
  await unseen(-1);
  assert.equal(await buttons(), '冷却 mm:ss,true,false', '人数对不上，放开完整扫描');
  assert.equal(await p.run("[...document.querySelectorAll('.todo')].find(b=>/认不出/.test(b.textContent)).disabled"), false);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
  await p.shot('7-扫描冷却');
  const headFits = () => p.run(`(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const title = r('#view-today h1'), account = r('#account'), full = r('#scanFull'), quick = r('#scan');
    return (title.right <= account.left || title.bottom <= account.top) &&
      Math.max(title.bottom, account.bottom, r('#lastScan').bottom) < full.top &&
      full.top === quick.top && full.right < quick.left && full.left >= 14 && quick.right <= innerWidth - 14 &&
      [...document.querySelectorAll('#view-today header button')].every(b => b.scrollWidth <= b.clientWidth);
  })()`);
  assert.ok(await headFits(), '冷却时 320 宽标题和按钮挤在一起');
  await p.run("chrome.storage.local.set({lang:'en'})");
  await p.until("/^Wait/.test(document.getElementById('scan').textContent)", '英文冷却');
  await p.shot('7-扫描冷却-英文');
  assert.ok(await headFits(), '英文冷却时 320 宽标题和按钮挤在一起');
  await p.run("chrome.storage.local.remove('lang')");
  await p.until("/^冷却/.test(document.getElementById('scan').textContent)", '恢复中文');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 400, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
  await unseen(0);
  await last(15 * 60 - 2, false);
  await sleep(300);
  assert.equal(await buttons(), '冷却 mm:ss,true,true');
  await p.until("document.getElementById('scan').textContent==='快速扫描'&&!document.getElementById('scan').disabled&&!document.getElementById('scanFull').hidden", '到点恢复');
  assert.match(await scan(true), /^快速扫描完成。只核对/);
  assert.equal(await buttons(), '冷却 mm:ss,true,false', '只核对互关后可以接完整扫描');
  await tab('settings');
  await options('relations');
  await setScanCool(0);
  await tab('today');
  assert.equal(await buttons(), '快速扫描,false,false', '改成 0 马上生效');
  step('扫描冷却：扫完倒计时，重开还在；手动快扫后仍可完整扫描；到点恢复，改设置马上生效');

  // 把记录拨早，造出几天的历史
  await p.run(`(async()=>{const k='state_${ME}';const s=(await chrome.storage.local.get(k))[k];const D=864e5,n=Date.now();s.history=[[40,90],[30,96],[21,93],[12,110],[5,131],[1,158],[0,s.counts.followers]].map(([d,v])=>({at:n-d*D,n:v}));
    for(const id in s.met)s.met[id]-=8*D;const m=s.followingIds.filter(i=>s.known[i]);s.events.unshift({id:m[5],at:n-100*D,type:'in'},{id:m[1],at:n-20*D,type:'in'},{id:m[1],at:n-18*D,type:'out'},{id:m[1],at:n-5*D,type:'in'},{id:'301',at:n-D,type:'in'});s.events.sort((a,b)=>a.at-b.at);await chrome.storage.local.set({[k]:s});setTimeout(()=>location.reload(),50)})()`);
  await sleep(1000);
  await p.until("/个人关注满 7 天还没回关/.test(document.getElementById('days').textContent)", '回关期限提醒');
  assert.match(await text('#days'), /关注你满 100 天/);
  await p.shot('7-提醒');
  await p.run("[...document.querySelectorAll('.todo')].find(b=>/满 7 天/.test(b.textContent)).click()");
  const lateN = await p.run("document.querySelectorAll('#people li.row').length");
  assert.ok(lateN > 0);
  assert.equal(await p.run("document.getElementById('age').value"), '7');
  await p.shot('7-回关期限');
  await pickGroup(3);
  assert.equal(await p.run("document.getElementById('age').hidden"), true);
  await pickGroup(2);
  await p.run("(()=>{const b=document.getElementById('age');b.value='30';b.dispatchEvent(new Event('input'))})()");
  assert.equal(await p.run("document.querySelectorAll('#people li.row').length"), 0);
  await p.run("(()=>{const b=document.getElementById('age');b.value='';b.dispatchEvent(new Event('input'))})()");
  step('回关期限：今日提醒，点进去只剩满 7 天没回关的；互关满 100 天有提醒');

  await tab('stats');
  await p.until("document.querySelector('#curve .trend') && document.getElementById('week').ariaLabel", '统计页');
  assert.match(await text('#bounce'), /走了 1 次，回来 1 次/);
  const nowRead = await text('.read');
  await p.run("document.querySelector('#curve svg').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}))");
  assert.notEqual(await text('.read'), nowRead);
  assert.match(await text('.read'), /^158/);
  assert.match(await text('#curveDay'), /用户301/);
  await p.run("(()=>{const s=document.querySelector('#curve svg'),r=s.getBoundingClientRect();s.dispatchEvent(new MouseEvent('click',{clientX:r.left+60,clientY:r.top+50}))})()");
  assert.match(await text('.read'), /^90/);
  await p.run("document.querySelector('#curve svg').dispatchEvent(new KeyboardEvent('keydown',{key:'End'}))");
  // 每日数据：读分析页和创作者页，读完回到原来的页面
  await x.run("location.href='/home'");
  await p.until("chrome.tabs.query({url:'https://x.com/home'}).then(t=>t[0]?.status==='complete')", 'X 回到首页');
  await p.until("!document.getElementById('scan').dataset.go", '连上');
  assert.match(await text('#daily'), /更新一次就知道/);
  noPremium = true;
  await click('#dailyGet');
  await said(/X Premium/, '没开 Premium');
  noPremium = false;
  await p.until("!document.getElementById('dailyGet').disabled && chrome.tabs.query({url:'https://x.com/home'}).then(t=>t[0]?.status==='complete')", '可以再更新');
  await click('#dailyGet');
  await said(/有效曝光从今天开始记/, '第一次更新');
  await p.until("chrome.tabs.query({url:'https://x.com/home'}).then(t=>t[0]?.status==='complete')", '读完回首页');
  const today = () => p.run("[...document.querySelectorAll('#daily dd')].map(d=>d.textContent).join('|')");
  assert.equal(await today(), '9|30|+15|1.3 万|—|—');
  // 把这次的记录挪到昨天，再更新一次
  await p.run("(async()=>{const s=(await chrome.storage.local.get('state_999')).state_999;s.marks=[{at:Date.now()-864e5,n:6100,views:9000}];await chrome.storage.local.set({state_999:s});location.reload()})()");
  await sleep(1000);
  await p.until("/@me_test/.test(document.getElementById('account').textContent)", '重新连上');
  await tab('stats');
  await click('#dailyGet');
  await said(/^已更新$/, '第二次更新');
  assert.equal(await today(), '9|30|+15|1.3 万|约 300|约 2.2%'); // 300 ÷ (昨天剩下的 1000 + 今天 12932)
  assert.equal(await p.run("document.querySelectorAll('#daily tbody tr').length"), 7);
  assert.match(await p.run("document.querySelector('#daily tbody tr:nth-child(2)').textContent"), /8\/1641 万30%0—$/);
  await p.run("navigator.clipboard.writeText=async(t)=>{window.copied=t}");
  await click('#dailyCopy');
  await said(/战报已复制/, '复制战报');
  const copied = await p.run('window.copied');
  if (shots) writeFileSync(shots + '/7-战报.txt', copied);
  assert.match(copied, /X 战报\n\n发帖 9，回复 30\n曝光 12,932\n有效曝光约 300，转化率约 2.2%\n涨粉 \+15（新关注 \d+，取关 \d+），现在 \d+ 粉丝\n\n近 7 天：.+\n90 天有效曝光 6,400，50 万完成 1.3%$/);
  assert.ok([...copied].reduce((n, c) => n + (c.charCodeAt(0) > 0x10ff ? 2 : 1), 0) <= 280, '战报超过一条帖子的长度');
  await p.run("navigator.clipboard.write=async([i])=>{window.image=await i.getType('image/png')}");
  await click('#dailyImgCopy');
  await said(/图片已复制/, '复制战报图片');
  assert.deepEqual(await p.run("createImageBitmap(window.image).then(b=>[b.width,b.height])"), [1200, 675]);
  assert.match(await p.run("document.getElementById('dailyImg').ariaLabel"), /发帖 9，回复 30/);
  if (shots) writeFileSync(shots + '/7-战报图.png', Buffer.from((await p.run("document.getElementById('dailyImg').toDataURL()")).split(',')[1], 'base64'));
  for (const w of [320, 360, 400]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
    await p.shot('7-每日数据-' + w);
    assert.deepEqual(await p.run("[...document.querySelectorAll('#daily, #daily table, #daily dd, #dailyBox, #dailyBox button')].filter(n=>n.scrollWidth>n.clientWidth+1||n.getBoundingClientRect().right>innerWidth).map(n=>n.id+n.tagName+n.textContent.slice(0,9))"), [], w + ' 宽时每日数据撑破页面');
  }
  await p.run("document.querySelector('details').open=true");
  await p.shot('7-每日数据说明');
  step('每日数据：没开 Premium 有提示；读完回到原来的页面；算得出转化率；战报能复制文字和图片');
  await p.until("document.querySelector('#curve .trend') && document.getElementById('week').ariaLabel", '统计页');
  await p.run("document.getElementById('curve').previousElementSibling.scrollIntoView()");
  await p.shot('7-统计');
  await p.run("document.getElementById('week').scrollIntoView()");
  await p.shot('7-统计下');
  if (shots) writeFileSync(shots + '/7-小结图.png', Buffer.from((await p.run("document.getElementById('week').toDataURL()")).split(',')[1], 'base64'));
  step('统计：粉丝曲线能点能按方向键，看得到当天谁来谁走；走了又回来；周小结图');

  // 扫描中途 X 页面被切走：停下来等，切回来接着扫完
  await cdp('Page.enable', {}, x.sessionId);
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document,'hidden',{get:()=>true,configurable:true})" }, x.sessionId);
  await click('#scanFull');
  await p.until("!document.getElementById('progress').hidden", '等待断点检查后开始完整扫描');
  assert.equal(await p.run("document.getElementById('hold').checkVisibility()"), true, '扫描时要提示别切走');
  await p.until("/已暂停，切回 X 页面就继续/.test(document.getElementById('progressText').textContent)", '暂停提示');
  await p.shot('7-扫描暂停');
  await sleep(3000);
  assert.equal(await p.run("document.getElementById('progress').hidden"), false, '切走后扫描不该自己结束');
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier }, x.sessionId);
  await x.run('delete document.hidden');
  await p.until("document.getElementById('progress').hidden", '切回来扫完', 90000);
  assert.equal(await text('#message'), '扫描完成。');
  assert.equal(await p.run("document.getElementById('hold').checkVisibility()"), false);
  step('扫描时提示别切走；切走就暂停，切回来接着扫完');

  // 备份：导出，清掉备注，再恢复
  await tab('settings');
  await options('backup');
  await p.run("window.files=[];URL.createObjectURL=(b)=>(files.push(b),'blob:x');HTMLAnchorElement.prototype.click=function(){window.lastName=this.download}");
  await click('#backup');
  await said(/备份已下载/, '导出备份');
  assert.match(await p.run('lastName'), /^往来簿-备份-.*\.json$/);
  const putFile = (js) => p.run(`(async()=>{const t=new DataTransfer();t.items.add(new File([${js}],'b.json'));const f=document.getElementById('file');f.files=t.files;f.dispatchEvent(new Event('change'))})()`);
  await putFile("'乱写的'");
  await said(/不是往来簿的备份/, '坏文件');
  const key = 'state_' + ME;
  const stateOf = () => p.run(`chrome.storage.local.get('${key}').then(r=>JSON.stringify(Object.entries(r['${key}']).sort()))`);
  const backed = await stateOf();
  await p.run(`(async()=>{const s=(await chrome.storage.local.get('${key}'))['${key}'];s.notes={};s.events=[];await chrome.storage.local.set({'${key}':s})})()`);
  await putFile('files[0]');
  await p.until("document.getElementById('confirm').open", '恢复确认');
  await p.shot('7-恢复确认');
  await confirm();
  await said(/恢复好了/, '恢复');
  assert.deepEqual(JSON.parse(await stateOf()).map(([k, v]) => [k, JSON.stringify(v).length]), JSON.parse(backed).map(([k, v]) => [k, JSON.stringify(v).length]));
  assert.match(await stateOf(), /约了年后聊/);
  step('备份：导出后能恢复，坏文件拒收');

  await tab('settings');
  assert.match(await text('#kept'), /用户30/);
  for (const group of ['pages','relations','backup','about']) {
    await options(group);
    await click('#options-' + group + ' > summary');
    assert.ok(await p.run(`!document.querySelector('#options-${group} .card').checkVisibility()`));
  }
  await options('pages');
  await p.run('scrollTo(0,0)');
  await p.shot('8-设置');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, p.sessionId);
  await tab('today');
  await p.shot('9-深色');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 2, mobile: false }, p.sessionId);
  for (const v of ['today', 'roster', 'stats', 'hot', 'settings']) {
    await tab(v);
    await sleep(200);
    assert.ok(await p.run('document.documentElement.scrollWidth <= innerWidth'), v + ' 在 320 宽时横向溢出');
  }
  await tab('today');
  for (const w of [320, 360, 375, 400]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 400, deviceScaleFactor: 2, mobile: false }, p.sessionId);
    await p.run("(()=>{const h=document.querySelector('#account .handle');h.textContent=" + (w === 360 ? "'@abcdefghijklmno'" : "'@litutu0208'") + ";document.querySelector('#account .fans').textContent='1,845 粉丝'})()");
    await sleep(150);
    await p.shot('今日-' + w);
    assert.deepEqual(await p.run("(()=>{const r=(s)=>document.querySelector(s).getBoundingClientRect(),a=r('#scanFull'),b=r('#scan');return [a.top===b.top,Math.round(document.documentElement.clientWidth-b.right),r('#account').bottom<=a.top && a.right<=b.left && Math.abs(a.width-b.width)<1,document.querySelector('#account .fans').getClientRects().length]})()"), [true, 14, true, 1], w + ' 宽时账号和两个等宽扫描按钮布局异常');
  }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 2, mobile: false }, p.sessionId);
  step('320 宽不横向溢出');

  // X 分析页汉化：开了才换，只换分析页，用户写的内容不动，关掉还原
  await x.run("document.body.insertAdjacentHTML('beforeend','<main id=an><b>Impressions</b><button aria-label=\"Download CSV\">7D</button><div dir=auto>Likes</div></main>');history.pushState({},'','/home')");
  const an = "document.getElementById('an').innerHTML";
  const raw = await x.run(an);
  await tab('settings');
  await options('pages');
  await click('#analyticsZh');
  await sleep(300);
  assert.equal(await x.run(an), raw, '别的页面不该动');
  await x.run("history.pushState({},'','/i/account_analytics/overview');document.getElementById('an').append('')");
  await x.until(`${an} === '<b>曝光</b><button aria-label="下载 CSV">7 天</button><div dir="auto">Likes</div>'`, '汉化', 5000);
  await x.run("document.querySelector('#an b').firstChild.data='12 views'");
  await x.until("document.querySelector('#an b').textContent === '12 次观看'", '后来变的字也换', 5000);
  await x.run("document.querySelector('#an b').firstChild.data='Impressions'");
  await sleep(200);
  await click('#analyticsZh');
  await x.until(`${an} === ${JSON.stringify(raw)}`, '关掉还原', 5000);
  await click('#analyticsZh');
  await options('about');
  assert.equal(await p.run("document.querySelector('#view-settings a[href^=mailto]').href"), 'mailto:mail@liqq.me');
  assert.equal(await p.run("document.querySelector('#options-about > :last-child a').href"), 'https://github.com/lqqk7/wanglaibu');
  await p.run("document.querySelector('#options-about > :last-child a').scrollIntoView()");
  await p.shot('8-设置底');
  step('X 分析页汉化：只换分析页，开关当场生效，关掉还原；反馈邮箱');

  // 通知页回复上下文：默认关；打开后往上找两层，删了的说看不到，不是回复的不加；关掉就撤
  await x.run("location.href='/notifications/mentions'");
  await x.until("document.querySelectorAll('article').length === 3", '通知页', 10000);
  await sleep(800);
  assert.equal(await x.run("document.querySelectorAll('[data-wlb-ctx]').length"), 0, '默认不该显示');
  assert.equal(calls.byIds.length, 0, '默认不该取帖');
  assert.equal(await p.run("document.getElementById('replyCtx').checked"), false);
  await click('#replyCtx');
  const box = (i) => `document.querySelector('a[href="/u/status/${i}"]').closest('article').querySelector('[data-wlb-ctx]')`;
  await x.until(`${box(11)} && ${box(21)}`, '补上下文', 10000);
  assert.match(await x.run(`${box(11)}.textContent`), /^↪ 回的是你说的：「有空一起测一下新版？」 · .+你当时回的是 @user4：「Kimi K3 上线了，长文实测」 · /);
  assert.equal(await x.run(`${box(11)}.querySelector('a').getAttribute('href')`), '/user999/status/10');
  assert.equal(await x.run(`${box(21)}.textContent`), '↪ 回的那条看不到了，可能删了或者设了保护');
  assert.equal(await x.run(`${box(31)}`), null, '不是回复的不加');
  assert.ok(await x.run(`${box(11)}.nextElementSibling.dataset.testid === 'tweetText'`));
  assert.deepEqual(calls.byIds, ['11,21,31|f_one,f_two', '10,20|f_one,f_two', '9|f_one,f_two'], '页面打开后才开：回复本身也要取');
  calls.byIds = [];
  await x.run("window.__old = 1; location.reload()");
  await x.until(`!window.__old && document.querySelectorAll('article').length === 3 && ${box(11)} && ${box(21)}`, '重开后补上下文', 10000);
  assert.deepEqual(calls.byIds, ['10,21|f_one,f_two', '20,9|f_one,f_two'], '通知接口里有的回复不再取');
  assert.equal(await x.run("document.querySelectorAll('[data-wlb-ctx]').length"), 2);
  await click('#replyCtx');
  await x.until("!document.querySelector('[data-wlb-ctx]')", '关掉就撤', 5000);
  step('通知页回复上下文：默认关，打开后补两层、删了的说看不到，关掉就撤');

  // 睡眠挂机：只留两个没回关的蓝 V，第一轮扫描后只回关这两个；取关门槛 3 天，刚扫到的人不取关
  const blueFans = [...people].filter(([i, v]) => v.followsMe && !v.iFollow && v.blue && !calls.destroy.includes(String(i))).map(([i]) => i);
  for (const i of blueFans.slice(2)) people.get(i).blue = false;
  const want = blueFans.slice(0, 2).map(String);
  await p.run(`chrome.storage.local.set({scanCool: 0, cool: 0, idleDays: 3}).then(()=>chrome.storage.local.remove(['cool_${ME}','actions_${ME}','scan_${ME}','full_${ME}']))`);
  await tab('settings');
  await options('relations');
  await p.until("document.getElementById('idleDays').value === '3'", '门槛同步');
  const made = calls.create.length, gone = calls.destroy.length;
  await click('#idleGo');
  await p.until("document.getElementById('confirm').open", '挂机确认框');
  assert.match(await text('#confirmText'), /电脑保持唤醒.*浏览器别关.*X 页面别动/s);
  assert.match(await text('#confirmText'), /风险由你自己承担/);
  await confirm();
  await p.until("/这一轮正在进行/.test(document.getElementById('idleText').textContent)", '第一轮开始');
  assert.equal(await p.run("document.getElementById('idleGo').disabled"), true);
  await p.until("/后开始下一轮/.test(document.getElementById('idleText').textContent)", '第一轮结束', 150000);
  assert.deepEqual(calls.create.slice(made).sort(), want.sort(), '只回关没回关的蓝 V');
  const dropped = calls.destroy.slice(gone);
  assert.equal(dropped.length, 13, '一轮共 15 个名额：回关 2 个，剩下 13 个用来取关');
  assert.ok(dropped.every((i) => !people.get(+i).followsMe), '只取关没回关我的');
  const nextIn = await p.run("(()=>{const m=document.getElementById('idleText').textContent.match(/(\\d+):(\\d+):(\\d+)|(\\d+):(\\d+) 后/);return m[1]?(+m[1])*60+ +m[2]:+m[4]})()");
  assert.ok(nextIn >= 29 && nextIn <= 60, '下一轮隔 30 到 60 分钟：' + nextIn);
  assert.match(await text('#idleText'), /上一轮回关 2 个、取关 13 个；没回关的蓝 V 还剩 0 个/);
  assert.ok(await p.run('chrome.storage.local.get().then(o=>!!o.full_' + ME + ')'), '记下完整扫描时间');
  await click('#idleStop');
  await p.until("document.getElementById('idle').hidden && !document.getElementById('idleGo').disabled", '停止挂机');
  await said(/挂机已停止/, '停止提示');
  await p.until("document.getElementById('idleSum').open", '挂机总结');
  const sumText = await text('#idleSumList');
  assert.match(sumText, /跑了 1 轮/);
  assert.match(sumText, /扫描 1 次：快速 0 次，完整 1 次/);
  assert.match(sumText, /回关 2 个/);
  assert.match(sumText, /取关 13 个/);
  assert.doesNotMatch(sumText, /失败/);
  assert.equal(await text('#idleSumWhy'), '挂机已停止。');
  const whoText = await text('#idleSumWho');
  assert.match(whoText, /回关的 2 个人/);
  for (const i of want) assert.ok(whoText.includes('@user' + i), '回关名单有 @user' + i);
  await p.shot('9-挂机总结');
  await click('#idleSum button');
  await p.until("!document.getElementById('idleSum').open", '关掉总结');
  assert.equal(await p.run("chrome.storage.local.get('idleSum').then(o=>!!o.idleSum)"), false, '结过账就删掉');
  // 侧边栏关掉时来不及弹，下次打开补上
  await p.run(`chrome.storage.local.set({idleSum:{handle:'me_test',at:Date.now()-2*36e5-5*6e4,end:Date.now(),rounds:3,quick:2,full:1,follow:['@a'],unfollow:['@b','@c'],failed:1,fans0:100,fans1:98}}).then(()=>setTimeout(()=>location.reload(),50))`);
  await sleep(1000);
  await p.until("document.getElementById('idleSum')?.open", '重开补总结');
  assert.match(await text('#idleSumWhy'), /上次挂机在侧边栏关掉/);
  assert.match(await text('#idleSumList'), /挂了 2 小时 5 分钟，跑了 3 轮.*回关 1 个.*取关 2 个.*失败 1 个.*粉丝 100 → 98（-2）/s);
  await click('#idleSum button');
  assert.equal(await p.run("chrome.storage.local.get('idleSum').then(o=>!!o.idleSum)"), false);
  step('睡眠挂机：开始前提示保持唤醒、别关浏览器、别动 X 页面；一轮先扫描，回关完蓝 V 后剩下的名额取关没回关的，共 15 个；下一轮隔 30 到 60 分钟；停了弹总结，侧边栏关掉的下次打开补上');

  // 主页时间线关注按钮：四种关系各一个；默认关，打开后才有
  people.set(401, { iFollow: false, followsMe: false });
  people.set(402, { iFollow: false, followsMe: true, blue: true });
  people.set(403, { iFollow: true, followsMe: false });
  people.set(404, { iFollow: true, followsMe: true });
  const btns = "[401,402,403,404].map(i=>{const b=document.querySelector('a[href=\"/user'+i+'\"]').closest('article').querySelector('[data-wlb-follow]');return b?b.textContent+(b.disabled?'×':''):''}).join()";
  await x.run("location.href='/home?tl'");
  await x.until("document.querySelectorAll('article').length === 4", '时间线', 10000);
  await sleep(800);
  assert.equal(await x.run("document.querySelectorAll('[data-wlb-follow]').length"), 0, '默认关');
  await tab('settings');
  await options('pages');
  assert.equal(await p.run("document.getElementById('followBtn').checked"), false);
  await click('#followBtn');
  await sleep(300);
  await x.run("location.reload()");
  await sleep(500);
  await x.until("document.querySelectorAll('[data-wlb-follow]').length === 4", '四个按钮', 10000);
  assert.equal(await x.run(btns), '关注,回关,已关注×,已互关×');
  await x.until("document.querySelectorAll('[aria-label=Grok]').length === 4", 'Grok 晚画出来', 5000);
  await sleep(300);
  assert.ok(await x.run("[...document.querySelectorAll('[data-wlb-follow]')].every(b=>b.parentElement.classList.contains('r') && !b.previousElementSibling && b.nextElementSibling.querySelector('[aria-label=Grok]') && !b.closest('[data-testid=User-Name]'))"), '按钮在名字右边那一组的最左、Grok 前面，不挤名字');
  // 点回关：发出关注，按钮变已互关，帖子不被打开，名册里记上
  await p.run(`chrome.storage.local.remove('actions_${ME}')`); // 前面挂机刚用满 15 次
  const used = 0;
  const tlMade = calls.create.length;
  await x.run("document.querySelector('a[href=\"/user402\"]').closest('article').querySelector('[data-wlb-follow]').click()");
  await x.until(`(${btns}) === '关注,已互关×,已关注×,已互关×'`, '回关后变已互关', 10000);
  assert.deepEqual(calls.create.slice(tlMade), ['402']);
  assert.equal(await x.run('location.pathname + location.search'), '/home?tl', '点按钮不打开帖子');
  assert.equal(await p.run(`chrome.storage.local.get('actions_${ME}').then(o=>(o['actions_${ME}']||[]).length)`), used + 1, '计入限速');
  await p.until(`chrome.storage.local.get(['outside_${ME}','state_${ME}']).then(o=>!o['outside_${ME}'] && o['state_${ME}'].users['402']?.iFollow && o['state_${ME}'].followingIds[0]==='402')`, '名册收进回关', 10000);
  // 15 分钟满 15 次：不发请求，提示还要等多久
  await p.run(`chrome.storage.local.set({['actions_${ME}']:Array(15).fill(Date.now())})`);
  await x.run("document.querySelector('a[href=\"/user401\"]').closest('article').querySelector('[data-wlb-follow]').click()");
  await x.until("/15 分钟内满 15 次/.test(document.querySelector('a[href=\"/user401\"]').closest('article').querySelector('[data-wlb-follow]').title)", '限速提示', 5000);
  assert.equal(calls.create.length, tlMade + 1);
  assert.equal(await x.run(btns), '关注,已互关×,已关注×,已互关×');
  await p.run(`chrome.storage.local.remove('actions_${ME}')`);
  // 帖子页：评论都有按钮，自己的评论没有；主帖 X 自带「关注」时不重复显示
  await x.run("location.href='/user401/status/601'");
  await x.until("document.querySelectorAll('article').length === 4 && document.querySelectorAll('[data-wlb-follow]').length === 2", '帖子页按钮', 10000);
  assert.equal(await x.run("[...document.querySelectorAll('article')].map(a=>{const b=a.querySelector('[data-wlb-follow]');return b?b.textContent+(b.disabled?'×':''):''}).join()"), ',已关注×,,关注', 'X 自带关注的主帖不显示');
  assert.ok(await x.run("[...document.querySelectorAll('[data-wlb-follow]')].every(b=>!b.previousElementSibling && b.nextElementSibling.querySelector('[aria-label=Grok]'))"), '帖子页按钮也在 Grok 前面');
  await p.shot('10-时间线设置');
  // 0.2.4：时间线备注 / 曾取关 / 曾用名标签与行内改备注；名册状态筛选；50 万倒计时；热力图；本月往来账与打码；互关纪念卡
  await p.run(`chrome.storage.local.get('state_${ME}').then(async o=>{
    const s=o['state_${ME}'];
    s.notes['403']='好朋友备注';
    s.events.push({id:'401',at:Date.now()-864e5,type:'out'});
    s.users['404']={id:'404',handle:'user404',name:'用户404',avatar:'',blue:false,followers:4040,following:100,posts:10,bio:'',followsMe:true,iFollow:true,requested:false,locked:false,notice:''};
    s.renames={...(s.renames||{}),'404':[{at:Date.now()-36e5,fromHandle:'old404',toHandle:'user404',fromName:'旧四零四',toName:'用户404'}]};
    const firstId=s.followingIds[0];
    if(s.users[firstId]) s.users[firstId].posts=0;
    s.marks=[{at:Date.now()-5*864e5,n:100000,views:1000},{at:Date.now(),n:200000,views:2000}];
    await chrome.storage.local.set({['state_${ME}']:s});
  })`);
  await x.run("location.href='/home?tl'");
  await x.until("document.querySelectorAll('[data-wlb-tag]').length === 3", '时间线三条轻标签', 10000);
  const tagSummary = await x.run("[401,403,404].map(i=>document.querySelector('a[href=\"/user'+i+'\"]').closest('article').querySelector('[data-wlb-tag]')?.textContent||'').join('|')");
  assert.match(tagSummary, /曾取关过你/);
  assert.match(tagSummary, /备注：好朋友备注/);
  assert.match(tagSummary, /曾用名：@old404/);
  await x.run("document.querySelector('a[href=\"/user403\"]').closest('article').querySelector('[data-wlb-tag] button').click()");
  await x.until("!!document.querySelector('[data-wlb-note-input]')", '出现行内备注输入框', 5000);
  await x.run("(()=>{const i=document.querySelector('[data-wlb-note-input]');i.value='新备注已改';i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()");
  await p.until(`chrome.storage.local.get('state_${ME}').then(o=>o['state_${ME}'].notes['403']==='新备注已改')`, '时间线改备注回写名册', 10000);
  await click('#followBtn');
  await x.until("!document.querySelector('[data-wlb-follow]') && !document.querySelector('[data-wlb-tag]')", '关掉就撤', 5000);
  step('关注按钮与时间线提示：默认关；关注、回关、已关注、已互关；点回关发请求、不打开帖子、计入限速、收进名册；满 15 次不发；帖子页评论都有、自己的没有、X 自带关注时不重复；时间线展示备注/曾取关/曾用名并支持行内改备注；关掉就撤');

  // 0.2.5 帖子媒体保存：默认关闭，开启后在每个媒体右上角浮出独立保存按钮（多图支持单张保存 + 全部保存），外链在正文下显示 yt-dlp 复制，不占底部操作栏空间
  assert.equal(await p.run("document.getElementById('mediaBtn').checked"), false, '媒体保存默认关闭');
  assert.equal(await x.run("document.querySelectorAll('[data-wlb-media-pin],[data-wlb-media-links]').length"), 0, '未开启不显示媒体按钮');
  await p.run("chrome.storage.local.set({mediaBtn: true})");
  await p.until("document.getElementById('mediaBtn').checked === true", '媒体开关同步');
  await x.run("location.href='/home?tl'");
  await x.until("document.querySelectorAll('[data-wlb-media-pin]').length === 3 && document.querySelectorAll('[data-wlb-media-links]').length === 1", '2 张图各自右上角 + 1 个视频右上角 + 1 个外链条', 10000);
  const pinSummary = await x.run("[401,402].map(i=>[...document.querySelector('a[href=\"/user'+i+'\"]').closest('article').querySelectorAll('[data-wlb-media-pin]')].map(p=>[...p.querySelectorAll('button')].map(b=>b.textContent).join('+')).join('/')).join('|')");
  assert.equal(pinSummary, '保存+打包 (2)/保存|保存视频');
  assert.ok(await x.run("[...document.querySelectorAll('[data-wlb-media-pin]')].every(p=>p.style.position==='absolute' && p.style.top==='8px' && p.style.right==='8px' && (p.parentElement.dataset.testid==='tweetPhoto' || p.parentElement.dataset.testid==='videoPlayer'))"), '保存按钮浮在每个媒体容器右上角，不挤占操作栏');
  const linkBtns = await x.run("[...document.querySelector('a[href=\"/user403\"]').closest('article').querySelectorAll('[data-wlb-media-links] button')].map(b=>b.textContent).join(',')");
  assert.equal(linkBtns, '复制 yt-dlp（YouTube）,复制链接,复制 yt-dlp（Bilibili）,复制链接');
  await x.run("document.querySelector('a[href=\"/user403\"]').closest('article').querySelector('[data-wlb-media-links] button').click()");
  await x.until("/已复制命令/.test(document.querySelector('a[href=\"/user403\"]').closest('article').querySelector('[data-wlb-media-links] button').textContent)", '点击复制 yt-dlp 反馈已复制命令', 5000);
  // 个人主页免刷新 DOM 原图兜底 + 超过 10 张长图文帖子识别全部 20 张
  await x.run("document.getElementById('list').insertAdjacentHTML('beforeend','<article data-testid=\"tweet\"><div data-testid=\"User-Name\"><a href=\"/user404\">用户404</a></div><a href=\"/user404/status/9901\"><time>1</time></a><div data-testid=\"tweetPhoto\"><img src=\"https://pbs.twimg.com/media/ProfilePic?format=jpg&name=medium\"></div></article>')");
  await x.until("document.querySelectorAll('[data-wlb-media-pin]').length === 4 && document.querySelector('a[href=\"/user404/status/9901\"]').closest('article').querySelector('[data-wlb-media-pin] button').textContent === '保存'", '个人主页 DOM 原图免刷新兜底出右上角保存按钮', 5000);
  await x.run("document.getElementById('list').insertAdjacentHTML('beforeend','<article data-testid=\"tweet\"><div data-testid=\"User-Name\"><a href=\"/user405\">用户405</a></div><a href=\"/user405/status/9902\"><time>1</time></a>'+Array.from({length:20},(_,i)=>'<div data-testid=\"tweetPhoto\"><img src=\"https://pbs.twimg.com/media/LongPic'+(i+1)+'?format=jpg&name=medium\"></div>').join('')+'</article>')");
  await x.until("[...document.querySelector('a[href=\"/user405/status/9902\"]').closest('article').querySelectorAll('[data-wlb-media-pin]')].length === 20 && [...document.querySelector('a[href=\"/user405/status/9902\"]').closest('article').querySelector('[data-wlb-media-pin]').querySelectorAll('button')].map(b=>b.textContent).join('+') === '保存+打包 (20)'", '20 张图长帖全部挂出独立保存与打包 (20) 按钮', 5000);
  await p.run("chrome.storage.local.set({mediaBtn: false})");
  await x.until("!document.querySelector('[data-wlb-media-pin]') && !document.querySelector('[data-wlb-media-links]')", '关闭媒体保存开关立即撤掉按钮', 5000);
  // 保存方式设置：默认路径模式显示「选择文件夹」且不建子文件夹；切「每次保存时询问位置」时彻底隐藏默认路径区
  await p.until("!document.getElementById('mediaDirRow').hidden && /浏览器默认下载目录/.test(document.getElementById('mediaDirText').textContent) && document.getElementById('mediaDirPick').textContent === '选择文件夹'", '默认模式显示文件夹选择器');
  await p.run("(()=>{const s=document.getElementById('mediaSaveAs');s.value='1';s.dispatchEvent(new Event('change'))})()");
  await p.until("document.getElementById('mediaDirRow').hidden === true", '每次询问模式不显示默认路径');
  assert.deepEqual(await p.run("chrome.storage.local.get('mediaSaveAs')"), { mediaSaveAs: true });
  await p.run("(()=>{const s=document.getElementById('mediaSaveAs');s.value='0';s.dispatchEvent(new Event('change'))})()");
  await p.until("document.getElementById('mediaDirRow').hidden === false", '切回默认模式恢复文件夹选择器');
  step('帖子媒体保存：默认关；每个媒体右上角浮出独立保存按钮（多图单张与全部保存兼顾，不占操作栏空间），外链视频复制 yt-dlp 命令，个人主页 DOM 原图兜底，支持原生选择指定路径与每次询问模式；关掉就撤');

  // 0.2.4 面板交互：重开面板加载上面写入的状态，核对今日改名提醒、名册僵尸号筛选、统计页倒计时/热力图/月账打码、个人页互关纪念卡
  await p.run('setTimeout(() => location.reload(), 50), 1');
  await sleep(1000);
  await p.until("/@old404 改名为/.test(document.getElementById('days').textContent)", '今日改名提醒', 10000);
  await tab('roster');
  await pickGroup(2);
  await p.run("(()=>{const s=document.getElementById('kind');s.value='ghost';s.dispatchEvent(new Event('input'))})()");
  await p.until("/0 帖空号/.test(document.getElementById('people').textContent)", '僵尸号筛选');
  await p.run("(()=>{const s=document.getElementById('kind');s.value='';s.dispatchEvent(new Event('input'))})()");
  await pickGroup(4);
  await click('#people .detail');
  await p.until("!document.getElementById('view-person').hidden && /纪念卡/.test(document.getElementById('pActs').textContent)", '互关个人页有纪念卡按钮');
  await p.run("[...document.querySelectorAll('#pActs button')].find(b=>b.textContent==='纪念卡').click()");
  await p.until("document.getElementById('cardDlg').open && /第 \\d+ 天|互关/.test(document.getElementById('cardImg').ariaLabel)", '打开互关纪念卡弹窗');
  await click('#cardDlg form button');
  await p.until("!document.getElementById('cardDlg').open", '关闭纪念卡弹窗');
  await tab('stats');
  await p.until("/预计还需 \\d+ 天/.test(document.getElementById('dailyEta')?.textContent||'')", '50 万达标倒计时');
  await p.until("document.querySelectorAll('#heat .heat-cell').length === 112 && !!document.getElementById('heatCopy') && !!document.getElementById('heatSave')", '16 周往来热力图 112 格与分享按钮');
  await click('#heatCopy');
  await sleep(200);
  assert.ok(await p.run("document.getElementById('heatImg').getContext('2d').getImageData(200, 220, 1, 1).data[3] > 0"), '热力图分享 Canvas 已绘制');
  await p.until("!document.getElementById('monthBox').hidden && /月往来账/.test(document.getElementById('month').ariaLabel)", '本月往来账渲染');
  await click('#monthMask');
  await sleep(200);
  assert.equal(await p.run("document.getElementById('monthMask').checked"), true);
  // 拼张分享图：默认拼入所有可用模块，取消勾选会动态缩短高度，隐私打码实时生效
  await p.until("!document.getElementById('shareBox').hidden && /包含 4 项内容/.test(document.getElementById('shareImg').ariaLabel)", '整合分享图默认拼入 4 项');
  const h4 = await p.run("document.getElementById('shareImg').height");
  await click('#shWeek');
  await click('#shMaskMe');
  await click('#shMaskOther');
  await click('#shMaskFans');
  await p.until("/包含 3 项内容/.test(document.getElementById('shareImg').ariaLabel)", '取消一周后变为 3 项');
  const h3 = await p.run("document.getElementById('shareImg').height");
  assert.ok(h3 < h4 && h3 > 800, `拼图高度应随勾选项自适应：${h4} -> ${h3}`);
  step('0.2.4 新功能：改名提醒、僵尸号筛选、50 万曝光倒计时、16 周往来热力图及分享、本月往来账与打码、自定义拼张分享图、互关纪念卡弹窗全部验收通过');

  // 0.2.6：将当前互关账号加入分组，核对保护、筛选、互动与星球跳转。
  await tab('roster');
  await pickGroup(4);
  await click('#people .detail');
  await p.until("!!document.querySelector('.social-bond')", '个人往来摘要');
  const friend = await p.run("document.querySelector('#pMeta a').textContent.slice(1)");
  await click('#pTags');
  await addTag('Peers');
  await addTag('Friends');
  await doneTags();
  await click('#pStar');
  await click('#back');
  await sel('tagFilter', '#Peers');
  assert.equal(await p.run("document.querySelectorAll('#people .detail').length"), 1);
  await click('#protectTag');
  await said(/已保护组内 1 人/, '组保护');
  await click('#readTag');
  assert.equal(await p.run("document.querySelector('#hTag').value"), '#Peers');
  await p.run(`(async()=>{
    const db=await import('./lib/db.js');
    const s=(await chrome.storage.local.get('state_${ME}')).state_${ME};
    const id=Object.values(s.users).find(u=>u.handle==='${friend}').id;
    const post={handle:'me_test',uid:'${ME}',viewerId:'${ME}',postedAt:Date.now(),text:'my reply',views:4321};
    const earlier=Object.keys(s.users).filter(uid=>uid!==id && uid!=='${ME}').slice(0,65).map((uid,i)=>
      ({...post,id:String(880000+i),replyTo:uid,postedAt:Date.now()-2*864e5,views:25,text:'earlier reply'}));
    await db.savePosts([...earlier,{...post,id:'999991',replyTo:id,replyToPost:'999990'},
      {...post,id:'999990',uid:id,handle:'${friend}',toMe:'${ME}',replyTo:'${ME}'}]);
  })()`);
  await tab('settings');
  await options('relations');
  await p.run(`(()=>{
    const joined=document.querySelector('#joined'), now=new Date();
    now.setFullYear(now.getFullYear()-4);
    joined.value=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
    joined.dispatchEvent(new Event('change'));
  })()`);
  await tab('today');
  assert.match(await text('#days'), /第 4 周年/);
  await p.run("chrome.storage.local.set({showTags:true,showReplies:true,showDays:true,profileBond:true})");
  await x.run("location.href='/home?tl'");
  await x.until("document.querySelectorAll('article').length===4", '加载标签测试帖子');
  await x.run(`(async()=>{
    const friend='${friend}';
    const id=friend.slice(4);
    document.querySelector('article a').href='/'+friend;
    window.postMessage({from:'wanglaibu-page',type:'rels',users:[{id,handle:friend,iFollow:true,followsMe:true}]},location.origin);
  })()`);
  await x.until("document.querySelector('[data-wlb-tag]')?.textContent.includes('Peers') && document.querySelector('[data-wlb-tag]')?.textContent.includes('回复你 1 次')", '分组和回复次数');
  await x.run(`history.pushState({},'', '/${friend}');document.body.insertAdjacentHTML('afterbegin','<div data-testid="UserName">${friend}</div>')`);
  await x.until("document.querySelector('[data-wlb-bond]')?.textContent.includes('我回复 1 次')", '主页缘分');
  await p.run("chrome.storage.local.set({showTags:false,showReplies:false,showDays:false,profileBond:false})");
  await x.until("!document.querySelector('[data-wlb-bond],[data-wlb-tag]')", '移除关系提示');
  step('账号生日、独立时间线分组和回复次数、个人主页缘分');
  await tab('stats');
  await click('[data-target=social]');
  await p.until("!!document.querySelector('.social-planet')", '关系星球');
  assert.equal(await p.run("document.getElementById('orbitLimit').value"), '');
  assert.equal(await p.run("document.getElementById('orbitLimit').hasAttribute('max')"), false);
  const radarCount = () => p.run("document.querySelectorAll('.social-planet').length");
  const allContacts = await radarCount();
  assert.ok(allContacts >= 66);
  for (const [value, count] of [['61', 61], ['', allContacts]]) {
    await p.run(`(()=>{
      const field = document.getElementById('orbitLimit');
      field.value = '${value}';
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    assert.equal(await radarCount(), count);
  }
  await p.run(`(()=>{
    for (const [id, value] of Object.entries({orbitLimit:'1', orbitPeriod:'custom', orbitDays:'1'})) {
      const field = document.getElementById(id);
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  assert.equal(await p.run("document.querySelectorAll('.social-planet').length"), 1);
  await click('#orbitShare summary');
  await p.until("!!document.getElementById('orbitSave')", '雷达分享图生成');
  assert.equal(await p.run("document.getElementById('orbitImage').width"), 1440);
  await p.run("navigator.clipboard.write=async([i])=>{window.copiedPng=await i.getType('image/png')}");
  await click('#orbitCopy');
  await p.until("window.copiedPng?.size > 1000", '雷达 PNG 复制');
  await click('#orbitShare summary');
  const checkSocialImage = async (title) => {
    await click('.social-share:has(#socialImage) summary');
    await p.until("document.querySelector('#socialImage').getContext('2d').getImageData(1,1,1,1).data[3] > 0", title + '分享图绘制');
    assert.ok(await p.run("document.querySelector('#socialImage').ariaLabel").then((label) => label.includes(title)));
    await p.run('window.copiedPng=null');
    await click('.social-share:has(#socialImage) .btns button');
    await p.until('window.copiedPng?.size > 1000', title + '分享图复制');
    assert.deepEqual(await p.run('createImageBitmap(window.copiedPng).then(b=>[b.width,b.height])'), [1200, 675]);
  };
  await checkSocialImage('我的推友亲密榜');
  await p.shot('推友');
  await click('.social-planet');
  await p.until("!document.querySelector('#view-person').hidden", '从星球进入个人页');
  await click('#back');
  await p.until("!!document.querySelector('[data-social=audience]')", '推友返回');
  assert.equal(await p.run("document.getElementById('orbitDays').value"), '1');
  assert.equal(await p.run("document.getElementById('orbitLimit').value"), '1');
  step('往来雷达自定义人数和时间、分享图复制、返回后保留设置');
  await click('[data-social=audience]');
  assert.match(await text('#social'), /粉丝留存/);
  await click('[data-social=comments]');
  assert.match(await text('#social'), /my reply/);
  await checkSocialImage('本月最佳评论员');
  await click('[data-social=year]');
  assert.match(await text('#social'), /年度往来报告/);
  await checkSocialImage('年度往来报告');
  await p.shot('年度');
  step('多标签、特别关注、整组保护、分组帖子、关系星球、推友分享、留存、回复价值和年度报告');

  await tab('hot');
  await click('[data-target=trail]');
  assert.equal(await p.run("document.querySelector('#trailEnabled').checked"), false);
  await click('#trailEnabled');
  await p.until("chrome.storage.local.get('wlbTrail:999').then(r=>r['wlbTrail:999']?.enabled)", '足迹授权');
  await p.run("chrome.storage.local.set({postcardBtn:true})");
  await x.run("location.href='/home?tl'");
  await cdp('Page.bringToFront', {}, x.sessionId);
  await x.until("document.querySelectorAll('[data-wlb-postcard]').length===4 && !!document.querySelector('[data-wlb-later]')", '截图及稍后再回');
  await p.until("document.querySelector('#trailList').textContent.includes('帖子403')", '可见足迹');
  await sel('trailSearch', '@user403');
  assert.equal(await p.run("document.querySelectorAll('#trailList .hot').length"), 1);
  await p.shot('足迹');
  await x.run("document.querySelectorAll('[data-wlb-postcard]')[2].click()");
  const editor = "document.querySelector('[data-wlb-editor]').shadowRoot";
  await x.until(editor + ".querySelector('canvas').width===1440", '帖子截图');
  await x.run(`(()=>{const ratio=${editor}.querySelector('[name=ratio]');ratio.value='portrait';ratio.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await x.until(editor + ".querySelector('canvas').height===1920", '3:4 截图');
  await p.run("chrome.storage.local.set({postcardBtn:false})");
  await click('#trailEnabled');
  await x.until("!document.querySelector('[data-wlb-postcard],[data-wlb-later],[data-wlb-editor]')", '关闭后移除');
  await cdp('Page.bringToFront', {}, p.sessionId);
  step('足迹独立授权和检索、稍后再回、3:4 截图、关闭清理');

  // 切到英文：当场生效，各页不剩中文，窄屏也放得下
  const setLang = (v) => p.run(`(()=>{const b=document.getElementById('lang');b.value='${v}';b.dispatchEvent(new Event('change'))})()`);
  const leftover = `(()=>{const out=[];for(const w=document.createTreeWalker(document.body,5);w.nextNode();){const n=w.currentNode;if((n.nodeType===3?n.parentElement:n).closest('[hidden],dialog:not([open]),.hot .text'))continue;const all=n.nodeType===3?[n.nodeValue]:[...n.attributes].map(a=>a.value);for(const v of all)if(/[\\u4e00-\\u9fff]/.test(v)&&!/用户\\d|徐老师|大号帖子|小号爆款|简体中文|语言|旧四零四|新备注已改/.test(v))out.push(v)}return out})()`;
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, p.sessionId);
  await tab('settings');
  await setLang('en');
  await p.until("document.documentElement.lang === 'en-US' && document.querySelector('#view-settings h1').textContent === 'Settings'", '切到英文');
  for (const w of [320, 400]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
    for (const v of ['settings', 'today', 'roster', 'person', 'stats', 'hot']) {
      if (v === 'person') await click('#people .detail');
      else await tab(v);
      await sleep(300);
      assert.deepEqual(await p.run(leftover), [], v + ' 还有中文');
      assert.ok(await p.run('document.documentElement.scrollWidth <= innerWidth'), `英文 ${v} 在 ${w} 宽时横向溢出`);
      if (v === 'roster') for (const g of [1, 3, 4, 2]) { await pickGroup(g); assert.ok(await p.run("[...document.querySelectorAll('#people li.row')].every(li=>li.querySelector('.who > span').getBoundingClientRect().right<=li.querySelector('.who > span + span').getBoundingClientRect().left)"), '英文名册重叠'); }
      if (v === 'settings') { await p.run('scrollTo(0, 1e5)'); await p.shot(`en-${w}-设置底`); await p.run('scrollTo(0, 0)'); }
      await p.shot(`en-${w}-${v}`);
    }
  }
  await tab('roster');
  await click('#pick');
  await click('#bulk');
  await p.until("document.getElementById('confirm').open", '英文确认框');
  assert.deepEqual(await p.run(leftover), []);
  await p.shot('en-确认框');
  await confirm(false);
  await p.run('setTimeout(() => location.reload(), 50), 1');
  await sleep(1000);
  await p.until("document.querySelector('nav [data-go=settings]')?.textContent === 'Settings'", '重开后还是英文');
  await setLang('auto');
  await p.until("document.querySelector('nav [data-go=settings]').textContent === '设置' && document.documentElement.lang === 'zh-CN'", '跟随浏览器');
  step('英文：设置里切换当场生效，各页没有漏翻，重开后还记着；改回跟随浏览器恢复中文');
  // 「值得读」使用当前账号真实入库的模拟帖子。测试来源合并、话题及笔记，隔离旧版无账号数据。
  await tab('today');
  await p.run("chrome.storage.local.set({capture:false})");
  await click('#todayRead');
  await p.until("document.querySelector('#readEnable').checkVisibility()", '记录需手动开启');
  await click('#readEnable');
  await p.until("document.getElementById('readConsent').hidden && chrome.storage.local.get('capture').then(o=>o.capture)", '阅读记录已开启');
  await p.run(`(async()=>{
    const d=await import('./lib/db.js');
    const make=(id,viewerId,text)=>({id,uid:id,viewerId,handle:'person'+id,name:'用户'+id,text,postedAt:Date.now()-100000,bookmarks:3,views:300,sources:['home']});
    await d.savePosts([make('8001','999','互关 30 天后，我统计了 100 个账号，发现只有 7 个还在真正交流。'),make('8002','999','中文区互关互赞，有关必回！'),make('8003','999','我做了 3 轮测试，把插件导入时间从 8 秒缩短到 2 秒。'),make('8004','888','其他账号的实测结果，速度提升了 30%'),make('8005','','无归属的实测结果，速度提升了 80%')]);
    await d.savePosts([{...make('8001','999','互关 30 天后，我统计了 100 个账号，发现只有 7 个还在真正交流。'),sources:['search']}]);
  })()`);
  await click('#readRefresh');
  await p.until("document.querySelector('#readList [data-id=\"8001\"] .readIdea')", '互关复盘未误杀');
  assert.doesNotMatch(await text('#readList'), /其他账号的实测|无归属的实测|有关必回/);
  assert.deepEqual(await p.run("import('./lib/db.js').then(d=>d.allPosts('999',{includeLegacy:false})).then(a=>a.find(p=>p.id==='8001').sources)"), ['home','search']);
  const readPref = (k,v) => p.run(`(()=>{const c=document.getElementById('${k}');c.value=${JSON.stringify(v)};c.dispatchEvent(new Event('change'))})()`);
  await readPref('readTopic','自媒体运营');
  await p.until("chrome.storage.local.get('reading_999').then(o=>o.reading_999?.topic==='自媒体运营')", '主题保存');
  await p.until("!document.querySelector('#readList [data-id=\"8003\"]')", '主题筛选');
  await click('#readSourcesTitle');
  await p.run("document.getElementById('readListUrl').value='https://x.com/i/lists/12345678'");
  await click('#readListSave');
  await p.until("document.querySelector('#readLists .readScan')", '保存列表');
  await click('#readSourcesTitle');
  await click('#readHiddenToggle');
  await p.until("document.querySelector('#readHiddenList [data-id=\"8002\"] .readRestore')", '纯互关收起');
  await click('#readHiddenList [data-id="8002"] .readRestore');
  await p.until("document.querySelector('#readList [data-id=\"8002\"]')", '手动恢复');
  await click('#readList [data-id="8002"] .readOptions');
  assert.ok(await p.run(`document.querySelector('#readList [data-id="8002"] .readLess').checkVisibility()`));
  await click('#readList [data-id="8002"] .readLess');
  await p.until("!document.querySelector('#readList [data-id=\"8002\"]')", '少看');
  await click('#readList [data-id="8001"] .readOptions');
  assert.ok(await p.run(`document.querySelector('#readList [data-id="8001"] .readUseful').checkVisibility()`));
  await click('#readList [data-id="8001"] .readUseful');
  await p.until("document.querySelector('#readList [data-id=\"8001\"] .readUseful').ariaPressed==='true'", '偏好反馈');
  step('值得读：主动开启、合并来源、按账号隔离，主题、列表与可撤销收起');
  const narrow = async (name) => {
    const issues=await p.run(`[...document.querySelectorAll('#subviews button,.reading button,.reading select,.reading input,.reading textarea')].filter(n=>n.checkVisibility()&&(n.getBoundingClientRect().right>innerWidth+1||n.getBoundingClientRect().left<0||(n.tagName==='BUTTON'&&n.scrollWidth>n.clientWidth+2))).map(n=>n.id+':'+n.textContent.slice(0,15))`);
    assert.deepEqual(issues,[],name);
    assert.ok(await p.run('document.documentElement.scrollWidth<=innerWidth'), name);
    await p.shot(name);
  };
  for(const lang of ['zh','en']){
    await p.run(`chrome.storage.local.set({lang:'${lang}'})`);
    await p.until(`document.getElementById('readHeading').textContent.match(${lang==='zh'?'/值得读/':'/Worth reading|Picks/i'})`, '值得读语言');
    for(const width of [320,400]){
      await cdp('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false},p.sessionId);
      await p.run('scrollTo(0,0)');
      await narrow(lang+'-'+width+'-read');
      await click('#readList [data-id="8001"] .readIdea');
      await p.until('document.getElementById("ideaEditor").open','灵感编辑器');
      await narrow(lang+'-'+width+'-editor');
      await click('#ideaCancel');
    }
  }
  await p.run("chrome.storage.local.set({lang:'zh'})");
  await p.until("document.getElementById('readHeading').textContent==='值得读'", '恢复中文');
  await click('#readList [data-id="8001"] .readIdea');
  // 快速重开编辑器，等上一次关闭事件送达后再保存。
  assert.equal(await p.run(`new Promise(resolve=>{
    const dialog=document.getElementById('ideaEditor');
    dialog.addEventListener('close',()=>resolve(dialog.open),{once:true});
    document.getElementById('ideaCancel').click();
    document.querySelector('#readList [data-id="8001"] .readIdea').click();
  })`), true);
  assert.equal(await p.run("document.querySelectorAll('#ideaAngles button').length"),3);
  const originalTitle=await p.run("document.getElementById('ideaTitle').value");
  await click('#ideaAngles button:nth-child(2)');
  assert.notEqual(await p.run("document.getElementById('ideaTitle').value"),originalTitle);
  await p.run("document.getElementById('ideaTitle').value='互关一个月，谁还在聊天？';document.getElementById('ideaNote').value='按互动天数复查';document.getElementById('ideaLink').value='https://x.com/me_test/status/111222'");
  await click('#ideaSave');
  await p.until("!document.getElementById('ideaEditor').open",'保存灵感');
  await click('[data-target=ideas]');
  await p.until("document.querySelector('#ideaList .ideaEdit')",'灵感夹记录');
  await click('#ideaList .readOptions');
  assert.ok(await p.run(`document.querySelector('#ideaList .ideaWritten').checkVisibility()`));
  await click('.ideaWritten');
  await p.until("document.querySelector('#ideaList .ideaWritten').textContent==='改回待写'",'标记已写');
  for(const lang of ['zh','en']){
    await p.run(`chrome.storage.local.set({lang:'${lang}'})`);
    await p.until(`document.getElementById('ideaHeading').textContent.match(${lang==='zh'?'/灵感夹/':'/Ideas/i'})`, '灵感夹语言');
    for(const width of [320,400]){
      await cdp('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false},p.sessionId);
      await narrow(lang+'-'+width+'-ideas');
    }
  }
  await p.run("chrome.storage.local.set({lang:'zh'})");
  await p.until("document.documentElement.lang==='zh-CN' && document.querySelector('.ideaWritten')?.textContent==='改回待写'",'灵感列表恢复中文');
  await click('.ideaEdit');
  assert.equal(await p.run("document.getElementById('ideaNote').value"),'按互动天数复查');
  await p.run(`new Promise(resolve=>{
    document.getElementById('ideaEditor').addEventListener('close',()=>resolve(true),{once:true});
    document.getElementById('ideaCancel').click();
  })`);
  await click('#ideaList .readOptions');
  assert.ok(await p.run(`document.querySelector('#ideaList .ideaDelete').checkVisibility()`));
  await click('.ideaDelete');
  assert.equal(await text('.ideaDelete'), '确认删除');
  await click('.ideaDelete');
  await p.until("!document.querySelector('.ideaEdit')",'灵感删除');
  step('灵感夹：切换角度、编辑保存、标记已写与删除，中英文 320/400 宽度无溢出');
  await tab('settings');
  await options('backup');
  await click('#wipe');
  await confirm();
  await said(/已清空/, '清空');
  assert.deepEqual(await p.run('chrome.storage.local.get().then(Object.keys)'), []);
  assert.equal(await p.run(count), 0);
  assert.equal(await p.run("document.getElementById('view-consent').hidden"), false);
  assert.equal(await p.run(hello), '没应答');
  step('清空本机数据，同时撤回同意');

  // 扩展更新或重新加载后，没刷新的 X 标签页里还留着旧脚本，不能报错
  await click('#agree');
  await p.run('chrome.storage.local.set({capture: true})');
  await sleep(500);
  await p.run('setTimeout(() => chrome.runtime.reload(), 50), 1');
  await sleep(1500);
  await x.run("get('HomeTimeline',{}).then(()=>1)");
  await x.run("get('HomeTimeline',{}).then(()=>1)");
  await sleep(500);
  assert.deepEqual(errors, []);
  step('扩展重新加载后，旧的 X 标签页不报错');
  step('全程没有脚本报错');
} catch (e) {
  failed = true;
  console.error('✗ ' + e.stack, errors);
} finally {
  chrome.kill();
  server.close();
  await sleep(800);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  process.exit(failed ? 1 : 0);
}
