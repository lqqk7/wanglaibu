// 端到端：本机 Chrome + 临时资料夹 + 真扩展 + 模拟的 x.com。不碰真实 X，不碰你平时的 Chrome 资料。
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { user, userPage, post, feed } from './fixtures.mjs';

const commentsOnly = process.env.COMMENTS_ONLY;
const mediaOnly = process.env.MEDIA_ONLY === '1';
const diagnosticsOnly = process.env.DIAGNOSTICS_ONLY === '1';
// 1：后台页有本人 Viewer 响应；carry：后台页只提供登录 ID 和人数；active：网页不发本人资料请求，扩展须主动查询 Viewer。
const identityOnly = ['1', 'carry', 'active'].includes(process.env.IDENTITY_ONLY) && process.env.IDENTITY_ONLY;
const handleOnly = process.env.HANDLE_ONLY === '1' || diagnosticsOnly || !!identityOnly;
const churn = process.env.IDLE_CHURN_ONLY === '1';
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
const relationChecks = [];
let qualityFilter = 'off';
const qualityChecks = [];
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
 if(${resumeIdentity || !handleOnly}) {
   const list=document.getElementById('list');
   new MutationObserver(()=>{if(list.offsetHeight<600)more()}).observe(list,{subtree:true,attributes:true,childList:true});
 }
const more=async()=>{if(busy||end)return;busy=true;const j=await get('Followers',{userId:'${ME}',cursor:cur});
 if(!j){const b=document.createElement('button');b.textContent='重试';b.onclick=()=>{b.remove();busy=false;more()};const other=document.createElement('button');other.textContent='关注';other.onclick=()=>{throw Error('误点非重试按钮')};document.querySelector('section').append(b,other);return}
 const es=j.data.user.result.timeline.timeline.instructions[0].entries;for(const e of es){if(e.content.cursorType==='Bottom')cur=e.content.value;if(e.entryId){const d=document.createElement('div');d.dataset.testid='UserCell';d.style.height='80px';d.textContent=e.entryId;
 if(!${resumeIdentity || !handleOnly}){document.getElementById('list').append(d);continue}
 const row=document.createElement('div');row.dataset.testid='cellInnerDiv';
 const link=document.createElement('a');link.href='/'+e.content.itemContent.user_results.result.core.screen_name;d.append(link);
 row.append(d);document.getElementById('list').append(row)}}
 end=cur.startsWith('0|');busy=false};setTimeout(more,${handleOnly ? 0 : 1000});addEventListener('scroll',()=>requestAnimationFrame(()=>{if(innerHeight+scrollY>document.documentElement.scrollHeight-200)more()}))}`;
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
const modelFiles = new Map();
if (commentsOnly === 'models') {
  const { MODELS } = await import('../src/lib/model-files.js');
  const { evalData } = await import('../tools/model-eval/paths.mjs');
  for (const [name, model] of Object.entries(MODELS)) {
    if (name !== 'bge') continue;
    for (const file of Object.keys(model.files)) {
      const path = process.env.MODEL_CACHE ? resolve(process.env.MODEL_CACHE, name, file) : new URL('models/' + name + '/' + file, evalData);
      assert.ok(existsSync(path), '缺少本机模型文件 ' + file);
      modelFiles.set('/' + model.repo + '/resolve/' + model.revision + '/' + file, path);
    }
  }
}
const server = createServer({ key: readFileSync(tmp + '/k'), cert: readFileSync(tmp + '/c') }, async (req, res) => {
  const u = new URL(req.url, 'https://x.com');
  if (mediaOnly && req.headers.host === 'video.twimg.com') {
    return res.writeHead(200, { 'content-type': 'video/mp4', 'access-control-allow-origin': '*' }).end(clip);
  }
  if (commentsOnly && req.headers.host === 'huggingface.co') {
    modelRequests.push(req.url);
    const path = modelFiles.get(req.url);
    if (!path || req.method !== 'GET' || req.headers.cookie) return res.writeHead(400).end();
    await sleep(150);
    if (!res.destroyed) res.writeHead(200, { 'access-control-allow-origin': '*' }).end(readFileSync(path));
    return;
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
  if (vars.viewsCase) {
    const id = vars.viewsCase;
    const item = result => ({ itemContent: { itemType: 'TimelineTweet', tweet_results: { result } } });
    const tweet = post(id, user(ME, { handle: 'me_test' }), { views: 18 });
    tweet.quoted_status_result = { result: post(888, user(8), { views: 9000 }) };
    const hidden = post(id + 2, user(3));
    delete hidden.views;
    const entries = [
      { content: item(tweet) },
      { content: { items: [{ item: item({ __typename: 'TweetWithVisibilityResults', tweet: post(id + 1, user(2), { views: 72 }) }) }] } },
      { content: item(hidden) },
    ];
    const timeline = { instructions: [{ type: 'TimelineAddEntries', entries }] };
    if (op === 'TweetDetail') return json({ data: { threaded_conversation_with_injections_v2: timeline } });
    if (op === 'Bookmarks') return json({ data: { bookmark_timeline_v2: { timeline } } });
    if (op === 'SearchTimeline') return json({ data: { search_by_raw_query: { search_timeline: { timeline } } } });
    return json({ data: { user: { result: { timeline_v2: { timeline } } } } });
  }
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
    if (churn) {
      // 列表里始终少一人。补扫时出现新粉丝，另一人等到逐人核验时已取关。
      const rows = [...people].filter(([i, p]) => i !== 21 && p.followsMe).map(([i, p]) => user(i, p));
      if (calls.fans === 1) people.set(121, { iFollow: false, followsMe: true, blue: true });
      return json(userPage(rows, '0|end'));
    }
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
    if (churn) {
      relationChecks.push(id);
      if (id === '72') person.followsMe = false;
    }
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
  if (diagnosticsOnly && u.pathname === '/me_test/followers' && u.search === '?font-test') {
    // 在 X 首次排版前启动免滚屏扫描，随后实际滚动，检查偏移保护仍然生效。
    return res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "font-src 'self'" }).end(`<!doctype html>
      <style>@font-face{font-family:Probe;src:url(data:font/woff2;base64,AAE0)}body{font-family:Probe;height:3000px}</style>
      <body><a data-testid="AppTabBar_Profile_Link" href="/me_test">Test</a><script>
        addEventListener('securitypolicyviolation', e => {
          if (e.effectiveDirective === 'font-src') window.blockedFont = e.blockedURI;
        });
        addEventListener('message', ({data}) => {
          if (data?.from === 'wanglaibu-page' && data.reqId === 'fold' && data.type === 'done') window.foldResult = data.result;
        });
        for (const type of ['allow', 'scroll']) dispatchEvent(new MessageEvent('message', {source:window,
          data:{from:'wanglaibu-content', type, agreed:true, reqId:'fold', op:'Followers', viewerId:'${ME}',
            handle:'me_test', compact:true, checkpoint:true, background:true}}));
        window.afterScanStart = document.fonts.status;
      </script>`);
  }
  if (u.pathname === '/settings/notifications/filters') {
    // 首次排版前调用真实 hello。若握手强制排版，网页被 CSP 拦截的字体会立刻进入 loading。
    if (diagnosticsOnly && u.search === '?font-test') {
      return res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "font-src 'self'" }).end(`<!doctype html>
        <style>@font-face{font-family:Probe;src:url(data:font/woff;base64,AAE0)}body{font-family:Probe}</style>
        <body>Test<script>
          addEventListener('message', ({data}) => {
            if (data?.from === 'wanglaibu-page' && data.reqId === 'font') window.probe = data.result.diagnostic;
          });
          for (const type of ['allow', 'hello']) dispatchEvent(new MessageEvent('message', {source:window,
            data:{from:'wanglaibu-content', type, agreed:true, reqId:'font'}}));
          window.afterHello = document.fonts.status;
        </script>`);
    }
    qualityChecks.push(qualityFilter);
    const control = '<input type="checkbox" aria-label="质量过滤"' + (qualityFilter === 'on' ? ' checked' : '') + '>';
    const controls = '<main>' + control.repeat(qualityFilter === 'unknown' ? 2 : 1) + '</main>';
    const clear = handleOnly ? '<script>delete window.__INITIAL_STATE__</script>' : '';
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page.replace('</section>', controls + '</section>').replace('<body', () => initial() + clear + '<body'));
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
  const nightVisible = "document.getElementById('nightStop').checkVisibility() && document.getElementById('idle').hidden && document.getElementById('nav').hidden";
  const minimizeNight = async () => {
    await click('#nightMinimize');
    await p.until("document.getElementById('idleOpen').checkVisibility() && document.getElementById('view-settings').checkVisibility()", '收起后仍可在设置页查看进度');
  };
  const closeNightSummary = async () => {
    await click('#idleSum form button');
    await p.until("!document.getElementById('idleSum').open && document.getElementById('view-settings').checkVisibility() && document.getElementById('nav').checkVisibility() && document.getElementById('view-idle').hidden", '关闭总结后返回设置页');
  };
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
      await x.run("location.href='/settings/notifications/filters?font-test'");
      await x.until('!!window.probe', '质量过滤页首次绘制前的账号握手');
      assert.deepEqual(await x.run('[probe.loaded, probe.layout, afterHello]'), [false, 'wide', 'loaded']);
      assert.deepEqual(errors, []);
      step('页面字体受 CSP 限制时，账号诊断仍能识别布局，且不提前加载字体');
      await x.run("location.href='/me_test/followers?font-test#wlb-00000000-0000-0000-0000-000000000001'");
      await x.until('!!window.afterScanStart', '粉丝页首次绘制前的扫描', 5000);
      assert.equal(await x.run('afterScanStart'), 'loaded', '启动扫描不能强制排版');
      await x.until("window.blockedFont === 'data'", '页面自行绘制时仍按 CSP 拦截内嵌字体', 5000);
      assert.equal(await x.run('!!window.foldResult'), false);
      await x.run('window.scrollTo(0, 120)');
      await x.until('!!window.foldResult', '粉丝页滚离顶部后停止折叠', 3000);
      assert.deepEqual(await x.run('foldResult'), { ok: false, error: 'X 返回的名单不完整' });
      assert.deepEqual(errors, []);
      step('免滚屏扫描不提前加载受限字体，实际滚动后仍拒绝把不完整名单当作完成');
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
  if (process.env.MILESTONES_ONLY === '1') {
    await p.run(`(async () => {
      const R = await import('./lib/relations.js');
      const at = ago => { const d = new Date(); d.setDate(d.getDate() - ago); return +d; };
      const state = R.emptyState();
      for (const [id, name, incoming, outgoing] of [['1', '小橘', 150, 100], ['2', '小黑', 100, 1], ['3', '小白', 1, 100]]) {
        state.users[id] = { id, name, handle: 'cat' + id, iFollow: true, followsMe: true };
        state.known[id] = true;
        state.followingIds.push(id);
        state.followerIds.push(id);
        state.met[id] = at(Math.max(incoming, outgoing));
        state.events.push({id, type:'in', at:at(incoming)}, {id, type:'follow', at:at(outgoing)});
      }
      state.events.sort((a,b) => a.at - b.at);
      state.based = true;
      await chrome.storage.local.set({state_${ME}: state});
    })()`);
    await cdp('Page.reload', {}, p.sessionId);
    for (const [lang, label, head, big] of [
      ['zh', '和 小橘 互关满 100 天', '互关满 100 天', '100 天'],
      ['en', 'You and 小橘 have followed each other for 100 days', '100 days mutual', '100 days'],
    ]) {
      if (lang === 'en') await p.run("chrome.storage.local.set({lang:'en'})");
      await p.until(`document.getElementById('days')?.textContent.includes(${JSON.stringify(label)})`, label, 10000);
      assert.equal(await p.run("document.querySelectorAll('#days .todo-row .mini').length"), 1);
      await click('#days .todo-row .mini');
      await p.until("document.getElementById('cardDlg').open", '打开纪念卡');
      const card = await p.run("document.getElementById('cardImg').ariaLabel");
      assert.ok(card.startsWith(head) && card.includes('@cat1') && card.endsWith(big), card);
      await p.shot('互关百日-' + lang);
      await click('#cardDlg form button');
    }
    assert.deepEqual(errors, []);
    step('互关百日：两种昨日回关都不误报，真正满百天的提醒和卡片中英文一致');
    break suite;
  }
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
    if (staleCursor) {
      // 后台续扫时 X 拒绝旧游标：保留断点和最近一次完整名单，等用户确认后才从头核对粉丝。
      const roster = () => p.run(`chrome.storage.local.get('state_${ME}').then(({state_${ME}:s})=>JSON.stringify([s?.followerIds,s?.events]))`);
      const before = await roster();
      await p.until("scanNoticeText.textContent.includes('新旧名单无法衔接') && scanCheckpoint.checkVisibility() && resumeScan.textContent==='重新核对'", '过期游标被拒后提示从头核对', 15000);
      assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40', 'first', 'c|40'], '过期游标被拒后不自动重扫');
      assert.deepEqual(await readSaved(), saved, '过期游标被拒后原断点仍在');
      assert.equal(await roster(), before, '未完成的扫描不更新名册和事件');
      await click('#resumeScan');
      await p.until("document.getElementById('confirm').open", '确认框');
      assert.match(await p.run("document.getElementById('confirm').textContent"), /从头重新扫描一整轮/, '确认框说明会整轮重扫');
      await confirm(false);
      await p.until("navigator.locks.query().then(({held})=>!held.some(l=>l.name.startsWith('scan_')))", '取消确认后释放扫描锁');
      await p.until(paused, '取消重新核对后保留续扫入口');
      assert.deepEqual(await readSaved(), saved);
      assert.deepEqual(scanProbe.Followers.length, 5, '取消后不请求');
      step('后台续扫遇到过期游标：不自动重扫，取消重新核对后断点与最近一次完整名单均保留');
      scanProbe.rechecking = true;
      await click('#resumeScan');
      await confirm(true);
      await p.until("scanNoticeText.textContent.includes('完整扫描已完成') && !scanCheckpoint.checkVisibility()", '确认重新核对后扫完粉丝', 30000);
      assert.deepEqual(scanProbe.Followers.slice(5), ['first', 'c|20', 'c|40', 'c|60', 'c|80']);
      // 后台重新核对会清掉断点、整轮重扫（background-scan.js：request.restart 时 clearCheckpoint），正在关注也重新读一遍。
      assert.deepEqual(scanProbe.Following, ['first', 'c|50', 'first', 'c|50'], '重新核对是完整的一轮');
      assert.equal(await readSaved(), null);
      step('确认后清掉断点从头完整核对，完成后删除断点');
      return;
    }
    await p.until("scanNoticeText.textContent.includes('完整扫描已完成') && !scanCheckpoint.checkVisibility()", '从断点继续到末页', 26000);
    assert.equal(scanProbe.early, false);
    assert.deepEqual(scanProbe.Following, ['first', 'c|50']);
    assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40', 'first', 'c|40', 'c|60', 'c|80']);
    assert.equal(await readSaved(), null);
    step((restartOnly ? '重启 Chrome 后' : '重开侧栏后') + '核实本人，恢复 40 人断点，后台页没有用户名仍可接续，未重读第二页');
  }

  if (process.env.FULL_ONLY === '1' || handleOnly) {
    assert.equal(await text('#account .handle'), '@me_test');
    assert.doesNotMatch(await text('#message'), /未识别到当前账号的用户名/);
    assert.match(await scan(true), /^快速扫描完成。只核对/);
    assert.equal(await p.run(`chrome.storage.local.get('scanJob_${ME}').then(o=>o.scanJob_${ME}.quality)`), 'off');
    assert.equal(calls.following, 2);
    assert.equal(calls.fans, 0);
    step(handleOnly ? '无个人主页入口时按本人 ID 识别用户名并完成后台快速扫描' : '完成后台快速扫描');
    if (resumeIdentity) await resumeWithSameAccount();
    else assert.match(await scan(false), /完整扫描已完成/);
    // 每次启动后台扫描都检测一次质量过滤；过期游标多一次确认后的重新核对。
    assert.deepEqual(qualityChecks, Array(resumeIdentity ? (staleCursor ? 5 : 4) : 3).fill('off'));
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
  if (process.env.POST_TOOLS_ONLY === '1') {
    // 把右上角、被引用的帖子、底部操作栏放在不同容器中。缩窄后仅名字允许省略。
    const quote = '<div role="link" class="quote"><div data-testid="User-Name"><a href="/user8/status/888"><time>昨天</time></a></div>引用帖只保留原文<div role="group"></div></div>';
    const card = (n, name, body) => `<article data-testid="tweet" id="t${n}"><div class="avatar">${name[0]}</div><div class="main">
      <div class="head"><div data-testid="User-Name"><a href="/demo${n}">${name}</a> <a href="/demo${n}/status/${n}"><time>@demo${n} · 2 小时</time></a></div>
        <div class="actions"><span class="mutual">已互关</span><div><div><button data-testid="caret">•••</button></div></div></div></div>
      <div data-testid="tweetText">${body}</div>${n === 1001 ? quote : ''}
      <div role="group" class="bottom"><button data-testid="reply">回复 7</button><button data-testid="retweet">转帖</button><button data-testid="like">喜欢 15</button>
        <a href="/demo${n}/status/${n}/analytics">1,258</a><button aria-label="Grok">Grok</button><button data-testid="bookmark">书签</button><button>分享</button></div>
    </div></article>`;
    const html = `<style>body{background:#000;color:#e7e9ea;font:15px/1.45 system-ui;color-scheme:dark}
      [data-testid=AppTabBar_Profile_Link]{display:none}article{padding:12px 14px 5px;display:flex;gap:10px;border-bottom:1px solid #2f3336}
      a{color:inherit;text-decoration:none}.avatar{background:#174354;flex:none;width:38px;height:38px;border-radius:50%;text-align:center;line-height:38px}
      .main{flex:1;min-width:0}.head,.actions,.bottom{display:flex;align-items:center;justify-content:space-between;color:#8c969f}
      .head{height:28px}.actions{flex:none;gap:6px}.actions>div{display:flex;align-items:center}
      [data-testid=User-Name]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      [data-testid=User-Name] a:first-child{font-weight:bold;color:#e7e9ea}
      .mutual{padding:1px 9px;color:#00ba8b;border:1px solid #536471;border-radius:20px;font-size:12px}
      .bottom{margin-top:8px;font-size:12px;height:32px}.bottom button,[data-testid=caret]{padding:0;background:none;border:0;color:inherit;font:inherit}
      .quote{border:1px solid #2f3336;border-radius:14px;margin:10px 0;padding:12px}</style>` +
      card(1001, '远山的旅行笔记', '下班绕道去河边走了走，刚好赶上今天的落日。') +
      card(1002, '小桥', '今天出门竟然没下雨。') + card(1003, '南风', '周末准备去哪里？');
    await cdp('Page.bringToFront', {}, x.sessionId);
    const resize = (width, height = 530) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }, x.sessionId);
    await resize(360);
    await x.run(`document.getElementById('list').innerHTML=${JSON.stringify(html)};
      window.postClicks=0;document.querySelectorAll('article').forEach(a=>a.addEventListener('click',()=>window.postClicks++));`);
    const geometry = () => x.run(`[scrollY,document.documentElement.scrollWidth,...[...document.querySelectorAll('article,.bottom>*,[data-testid=caret]')].map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]})]`);
    const before = await geometry();
    assert.equal(before[1], 360);
    const config = patch => p.run(`chrome.storage.local.set(${JSON.stringify(patch)})`);
    const toggle = '#t1001 [data-wlb-tools-toggle]', later = '#t1001 [data-wlb-later]', image = '#t1001 [data-wlb-postcard]';
    const visible = sel => `document.querySelector(${JSON.stringify(sel)})?.checkVisibility({visibilityProperty:true})`;
    const wait = (expr, what) => x.until(expr, what, 4000);
    const press = async sel => {
      await wait(visible(sel), sel + ' 可见');
      const pos = await x.run(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}), r=el.getBoundingClientRect(),
        x=r.x+r.width/2,y=r.y+r.height/2;return el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
      assert.ok(pos, sel + ' 不被菜单、原帖或其他按钮遮挡');
      for (const type of ['mousePressed','mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...pos, button: 'left', clickCount: 1 }, x.sessionId);
    };
    const opened = "document.querySelector('[data-wlb-tools-actions]:popover-open')";
    await config({ postcardBtn: true, lang: 'zh' });
    await wait(visible(image), '单开截图时可直接点击');
    assert.ok(!await x.run(visible(toggle)));
    assert.deepEqual(await geometry(), before, '单开不改变底栏、更多按钮及帖子位置');
    await config({ capture: true, 'wlbTrail:999': { enabled: true, items: [] } });
    await wait(visible(toggle), '双开显示统一入口');
    assert.equal(await x.run("document.querySelectorAll('.head [data-wlb-tools]').length"), 3);
    assert.equal(await x.run("document.querySelectorAll('.quote [data-wlb-tools],[role=group] :is([data-wlb-tools],[data-wlb-postcard],[data-wlb-later])').length"), 0);
    assert.deepEqual(await geometry(), before, '合并工具不挤压原生操作栏');
    await x.shot('帖子工具-收起-360');
    await press(toggle);
    await wait(opened + ' && ' + visible(later), '打开截图和稍后再回菜单');
    assert.deepEqual(await geometry(), before, '浮层不改变帖子位置和滚动位置');
    await x.shot('帖子工具-展开-360');
    await press(toggle);
    await wait('!' + opened + ' && !' + visible(image), '再次点入口收起');
    await press(toggle);
    await wait(visible(image), '键盘关闭前菜单可见');
    for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, x.sessionId);
    await wait('!' + opened + ' && !' + visible(later), 'Escape 收起菜单');
    await press(toggle);
    await press(later);
    const marked = "chrome.storage.local.get('wlbTrail:999').then(r=>r['wlbTrail:999'].items.filter(i=>i.later).map(i=>i.id).join())";
    await p.until(marked + ".then(s=>s==='1001')", '仅外层帖子标记稍后再回', 4000);
    await wait('!' + opened + " && !!document.querySelector('#t1001 [data-wlb-later][aria-pressed=true]')", '标记后自动收起');
    await press(toggle);
    await press(later);
    await p.until(marked + ".then(s=>s==='')", '再次点击取消稍后再回', 4000);
    await wait('!' + opened, '取消标记后收起');
    await press(toggle);
    await press(image);
    const dialog = "document.querySelector('[data-wlb-editor]')?.shadowRoot";
    await wait(dialog + ".querySelector('canvas').width===1440", '截图编辑器出现预览');
    await x.run(dialog + ".querySelector('header button').click()");
    await wait("!document.querySelector('[data-wlb-editor]') && !" + opened, '退出截图后无残留菜单');
    assert.equal(await x.run('window.postClicks'), 0, '点击工具不打开帖子');
    await resize(590);
    await press(toggle);
    await wait(opened + ' && ' + visible(image), '桌面宽度打开菜单');
    await x.shot('帖子工具-展开-590');
    await press(toggle);
    await wait('!' + opened, '切换语言前关闭菜单');
    await config({ lang: 'en' });
    await wait("document.querySelector('#t1001 [data-wlb-later]')?.getAttribute('aria-label')==='Reply later'", '切换为英文');
    await resize(590, 388);
    await x.run(`document.body.insertAdjacentHTML('beforeend','<style>body{background:white;color:#0f1419;color-scheme:light}article,.quote{border-color:#cfd9de}.avatar{color:#fff}.head,.actions,.bottom{color:#536471}[data-testid=User-Name] a:first-child{color:#0f1419}</style>')`);
    const bottomToggle = '#t1003 [data-wlb-tools-toggle]';
    await press(bottomToggle);
    await wait(opened + ' && ' + visible('#t1003 [data-wlb-postcard]'), '浅色英文菜单打开');
    await x.shot('帖子工具-英文-590');
    assert.ok(await x.run(`(()=>{const menu=${opened}, r=menu.getBoundingClientRect();
      return !menu.hasAttribute('data-dark') && r.top>=0 && r.bottom<=document.querySelector('${bottomToggle}').getBoundingClientRect().top})()`), '底部菜单向上展开');
    await config({ postcardBtn: false });
    await wait('!' + opened + " && !document.querySelector('[data-wlb-postcard]') && " + visible(later), '关闭截图仅保留稍后再回图标');
    assert.ok(!await x.run(visible(toggle)));
    await x.run("document.querySelector('#t1001 time').parentNode.href='/demo1001/status/7777'");
    await wait("document.querySelector('#t1001 [data-wlb-later]')?.dataset.wlbLater==='7777'", '卡片复用更新绑定');
    await press(later);
    await p.until(marked + ".then(s=>s==='7777')", '单开直接标记复用后新帖子', 4000);
    await x.run("const originalCard = document.querySelector('#t1001'); originalCard.replaceWith(originalCard.cloneNode(true))");
    await wait("document.querySelectorAll('#t1001 [data-wlb-tools]').length===1 && document.querySelector('#t1001 [data-wlb-later]')?.ariaPressed==='true'", '重建帖子后仅一个入口');
    await press(later);
    await p.until(marked + ".then(s=>s==='')", '重建后的新按钮仍能取消标记', 4000);
    await resize(360);
    await x.run("document.querySelector('#t1001 .actions').remove()");
    await wait("document.querySelector('#t1001 .head [data-wlb-later]')", '无更多按钮时保留标题行入口');
    await press(later);
    await p.until(marked + ".then(s=>s==='7777')", '窄屏无更多按钮时仍能点击', 4000);
    await x.run("document.querySelector('#t1001 .head').insertAdjacentHTML('beforeend','<div class=actions><button data-testid=caret>•••</button></div>')");
    await wait("document.querySelector('#t1001 .actions [data-wlb-later]') && document.querySelectorAll('#t1001 [data-wlb-tools]').length===1", '菜单晚到时移动同一入口');
    await config({ capture: false });
    await wait("!document.querySelector('[data-wlb-tools],[data-wlb-postcard],[data-wlb-later]')", '全部关闭移除入口及浮层');
    assert.deepEqual(errors, []);
    step('帖子右上角快捷工具，底栏位置不变，真实点击、窄屏、双语、复用和引用隔离');
    break suite;
  }

  if (process.env.VIEWS_ONLY === '1') {
    await p.run("chrome.storage.local.set({postcardBtn:true,capture:false})");
    await x.run("location.href='/home?tl'");
    await cdp('Page.bringToFront', {}, x.sessionId);
    await x.until("document.querySelectorAll('[data-wlb-postcard]').length===4", '帖子截图入口');
    assert.equal(await x.run("document.querySelectorAll('[role=group] [data-wlb-postcard]').length"), 0, '首页底栏没有截图按钮');
    await x.run(`document.querySelectorAll('[role=group]').forEach((g,i)=>{
      g.style.cssText='display:flex;width:430px;color:#71767b;align-items:stretch';
      g.firstChild.remove();
      g.insertAdjacentHTML('afterbegin','<div style="flex:1;height:30px;display:flex;align-items:center"><button style="height:20px">喜欢</button></div><div style="display:flex;flex-direction:column"><button aria-label="Grok 操作" style="height:20px">Grok</button></div>');
    })`);
    await x.until("document.querySelectorAll('[data-wlb-views]').length===4", '补回查看次数');
    assert.equal(await x.run("document.querySelector('[data-wlb-views]').title.split(' ')[0]"), '1000');
    assert.equal(await x.run("(()=>{const [a,b]=document.querySelectorAll('[role=group] button');return b.getBoundingClientRect().y-a.getBoundingClientRect().y})()"), 0);
    assert.equal(await p.run(posts), 0);
    await x.run(`document.querySelector('[role=group]').insertAdjacentHTML('afterbegin','<a href="/user401/status/1001/analytics">1000</a>')`);
    await x.until("document.querySelectorAll('[data-wlb-views]').length===3", '原生查看次数优先');
    await x.run("document.querySelectorAll('article')[1].querySelector('time').parentElement.href='/other/status/9988'");
    await x.until("document.querySelectorAll('[data-wlb-views]').length===2", '卡片复用后不串数');
    // 直接打开个人主页，再模拟站内导航。各页使用不同帖号，避免上一页的缓存掩盖漏读。
    await x.run("location.href='/me_test'");
    await x.until("location.pathname==='/me_test' && typeof get==='function'", '打开个人主页');
    const routes = [
      ['/me_test', 'UserTweetsV2'],
      ['/user2', 'UserTweets'],
      ['/me_test/with_replies', 'UserTweetsAndRepliesV2'],
      ['/user2/with_replies', 'UserTweetsAndReplies'],
      ['/search?q=test', 'SearchTimeline'],
      ['/me_test/status/2050', 'TweetDetail'],
      ['/i/bookmarks', 'Bookmarks'],
      ['/me_test/reposts', 'UserRepostsTimeline'],
      ['/user2/likes', 'Likes'],
    ];
    for (const [index, [path, op]] of routes.entries()) {
      const id = 2000 + 10 * index;
      const detail = op === 'TweetDetail';
      const quote = '<div role="link"><a role="link" href="/user8/status/888"><time>引用</time></a><a role="link" href="/user8/status/888/analytics">9000</a></div>';
      const article = (handle, tid, body, grok) => `<article data-testid="tweet"><div data-testid="User-Name"><a role="link" href="/${handle}/status/${tid}"><time>1h</time></a></div><div><button data-testid="caret">…</button></div>${body}
        <div role="group"><div><button data-testid="like">喜欢</button></div>${grok ? '<div><button aria-label="Grok 操作">Grok</button></div>' : ''}
        <div><button data-testid="bookmark">书签</button></div></div></article>`;
      const html = article('me_test', id, detail ? `<a role="link" href="/me_test/status/${id}/analytics">18 查看</a>` : quote, true) +
        article('user2', id + 1, '', false) + article('user3', id + 2, '', true);
      await x.run(`history.pushState({},'',${JSON.stringify(path)});document.getElementById('list').innerHTML=${JSON.stringify(html)};
        get('${op}', {viewsCase:${id}}).then(()=>true)`);
      await x.until(`document.querySelectorAll('[data-wlb-views]').length===${detail ? 1 : 2}`, op + ' 查看次数', 3000);
      await x.until("document.querySelectorAll('article [data-wlb-tools] [data-wlb-postcard]').length===3", op + ' 截图入口', 3000);
      assert.equal(await x.run("document.querySelectorAll('[role=group] [data-wlb-tools],div[role=link] [data-wlb-tools]').length"), 0, op + ' 入口不进入底栏和引用');
      assert.deepEqual(await x.run("[...document.querySelectorAll('article')].map(a=>a.querySelector('[data-wlb-views]')?.textContent ?? null)"),
        [detail ? null : '18', '72', null], op + ' 主帖、回复和无数字帖各自匹配');
    }
    assert.equal(await p.run(posts), 0, '关闭记录时跨页展示不入库');
    await p.run("chrome.storage.local.set({capture:true})");
    await x.run("location.href='/i/lists/12345?tl'");
    await x.until("document.querySelectorAll('[data-wlb-postcard]').length===4", '列表页');
    assert.equal(await x.run("document.querySelectorAll('[role=group] [data-wlb-tools]').length"), 0, '列表页底栏无快捷工具');
    await x.run(`document.querySelector('[role=group]').insertAdjacentHTML('afterbegin','<div><button aria-label="Grok actions">Grok</button></div>')`);
    await x.until("document.querySelectorAll('[data-wlb-views]').length===1", '开启帖子记录时也能补回查看次数');
    await p.until(`${posts}.then(n=>n===4)`, '只记录列表中的四条帖子', 3000);
    await x.run(`history.pushState({}, '', '/i/bookmarks');
      document.querySelector('article time').parentElement.href='/me_test/status/3000';
      get('Bookmarks', {viewsCase:3000}).then(()=>true)`);
    await x.until("document.querySelector('[data-wlb-views]')?.textContent==='18'", '开启记录时书签页也显示查看次数', 3000);
    assert.equal(await p.run(posts), 4, '补充查看次数不能扩大记录范围');
    assert.deepEqual(errors, []);
    step('Grok 对齐、查看数补位、原生优先、卡片复用和记录开关');
    break suite;
  }

  if (churn) {
    for (const [i, u] of people) u.blue = i === 72;
    await p.run("chrome.storage.local.set({cool:0})");
    await tab('settings');
    await options('idle');
    await click('#idleGo');
    await confirm();
    await p.until(nightVisible, '确认后自动进入独立挂机页');
    const round = n => p.until(`chrome.storage.local.get('taskJob_999').then(({taskJob_999:j})=>j?.reason==='idle'&&j.sum.rounds===${n})`, '人数不符仍完成第 ' + n + ' 轮', 45000);
    await round(1);
    assert.deepEqual(relationChecks, ['72', '121']);
    assert.deepEqual(calls.create, ['121']);
    assert.equal(calls.fans, 2);
    await p.until("document.getElementById('nightLog').textContent.includes('user121')", '显示本轮已回关账号');
    assert.match(await text('#nightLog'), /user72/);
    assert.match(await text('#nightAudit'), /不符|差异|未核准/);
    await minimizeNight();
    await p.until("document.getElementById('idleText').textContent.includes('完整名册待核准后更新')", '显示完整名册待核准');
    assert.match(await text('#idleText'), /人数不符，仅处理核验通过的账号/);
    await click('#idleOpen');
    await p.until(nightVisible, '从状态栏返回挂机页');
    people.set(122, { iFollow: false, followsMe: true, blue: true });
    // 只在临时浏览器中把下一轮闹钟提前，使用扩展原有的调度和核验路径。
    await p.run(`(async()=>{
      const {taskJob_999:j}=await chrome.storage.local.get('taskJob_999');
      const delay=j.waitUntil-j.events.at(-1).at;
      if(delay<30*60000-1000 || delay>45*60000)throw Error('轮次间隔超出 30 到 45 分钟');
      await chrome.storage.local.set({taskJob_999:{...j,waitUntil:Date.now()}});
      await chrome.alarms.create('taskJob_999',{when:Date.now()+200});
    })()`);
    // 关闭面板，不再让任何侧栏代码参与第二轮日志记录。
    await cdp('Page.close', {}, p.sessionId);
    for (const end = Date.now() + 45000; Date.now() < end && !calls.create.includes('122');) await sleep(150);
    assert.ok(calls.create.includes('122'), '关闭面板后后台仍执行第二轮');
    p = await openPanel();
    await p.until(nightVisible, '重新打开面板直接进入运行中的挂机页');
    await round(2);
    const { taskJob_999: j, state_999: roster } = await p.run("chrome.storage.local.get(['taskJob_999','state_999'])");
    assert.deepEqual([j.sum.full, j.sum.quick, j.sum.limited], [1, 1, 2]);
    assert.deepEqual(relationChecks, ['72', '121', '122']);
    assert.deepEqual(calls.create, ['121', '122']);
    assert.deepEqual(calls.destroy, []);
    assert.equal(calls.fans, 3);
    assert.deepEqual(roster.followerIds, []);
    assert.deepEqual(roster.lost, {});
    assert.equal(roster.followersAt, 0);
    assert.deepEqual(j.events.filter(e => e.type === 'round').map(e => e.round), [1, 2]);
    assert.deepEqual(j.events.filter(e => e.type === 'action').map(e => [e.round, e.result]), [[1, 'skipped'], [1, 'ok'], [2, 'ok']]);
    assert.equal(j.sum.skipped, 1);
    assert.match(await text('#nightRound'), /2/);
    const history = await text('#nightLog');
    for (const account of ['user72', 'user121', 'user122']) assert.ok(history.includes(account), '重开后日志保留 ' + account);
    await p.shot('挂机-两轮恢复');
    await click('#nightStop');
    await p.until("document.getElementById('idleSum').open", '停止后展示两轮总结');
    assert.match(await text('#idleSumList'), /扫描 2 次，完整 1 次，增量 1 次.*回关 2 个/s);
    assert.match(await text('#idleSumList'), /跳过\D*1/);
    assert.match(await text('#idleSumList'), /挂了 \d\d:\d\d:\d\d，跑了 2 轮/);
    assert.equal(await text('#idleSum form button'), '返回设置');
    await p.shot('挂机-两轮总结');
    await click('#nightSummary > summary');
    await p.until("document.querySelector('#nightSummary ol').checkVisibility() && document.querySelector('#nightSummary ol').textContent.includes('user122')", '总结可回看过程记录');
    assert.equal(await p.run("document.querySelectorAll('#nightSummary ol li').length"), j.events.length + 1, '总结包含完整日志和停止事件');
    await closeNightSummary();
    await p.until("chrome.storage.local.get('taskJob_999').then(r=>!r.taskJob_999)", '当前任务及过程记录随总结关闭清除');
    await p.shot('挂机-结束返回设置');
    assert.deepEqual(errors, []);
    step('名单持续变化时逐人核验，关闭侧栏后仍执行第二轮，重开恢复两轮记录，停止弹总结后回设置');
    break suite;
  }

  if (process.env.IDLE_PROGRESS_ONLY === '1') {
    await tab('settings');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false }, p.sessionId);
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, p.sessionId);
    const startedAt = Date.now() - 4356000;
    const audit = { following: 2879, followingTotal: 2879, followers: 3043, followersTotal: 3042,
      quality: 'off', followingOK: true, followersOK: false, partial: true, mismatch: true, headCount: 50, rateCount: 1,
      startedAt: startedAt + 3000, endedAt: startedAt + 1055000 };
    const event = (s, type, props) => ({ at: startedAt + s * 1000, round: 1, type, ...props });
    const events = [event(0, 'start'), event(3, 'scan', { incremental: false }), event(5, 'quality'),
      event(101, 'followers', { following: 2879, followingTotal: 2879 }),
      event(320, 'wait', { reason: 'scanRate', until: startedAt + 1005000, op: 'Followers', got: 2500, total: 3042 }),
      event(1006, 'continue', { reason: 'scanRate' }), event(1050, 'head'), event(1055, 'result', { audit }),
      event(1056, 'plan', { follow: 7, unfollow: 8 }), event(1062, 'action', { handle: 'demo_6', action: 'follow', result: 'ok' })];
    const job = { kind: 'idle', viewerId: ME, handle: 'me_test', taskId: 'progress', phase: 'running',
      startedAt, roundNo: 1, audit, events, partial: true, mismatch: true, followingOK: true,
      sum: { at: startedAt, rounds: 1, quick: 0, full: 1, limited: 1, rateCount: 1, skipped: 0, failed: 0,
        follow: Array.from({ length: 6 }, (_, i) => '@demo_' + (i + 1)), unfollow: [] },
      got: 6, total: 15, round: { follow: 6, unfollow: 0 }, followIds: ['7'], pending: '7',
      remaining: ['8','9','10','11','12','13','14','15'], skipped: [], action: 'follow' };
    const nightShot = async (label) => {
      assert.ok(await p.run(nightVisible), label + ' 应显示独立挂机页');
      assert.ok(await p.run("document.documentElement.scrollWidth <= innerWidth && document.getElementById('nightStop').getBoundingClientRect().bottom <= innerHeight + 1"), label + ' 屏内可停止且不横向溢出');
      assert.doesNotMatch(await text('#view-idle'), /undefined|NaN|Invalid Date|\[object Object\]/);
      await p.shot(label);
    };
    const show = async (patch, expected) => {
      Object.assign(job, patch);
      await p.run(`chrome.storage.local.set({taskJob_${ME}:${JSON.stringify(job)}})`);
      await p.until(`document.getElementById('idleText').textContent.includes('${expected}')`, expected, 3000);
      assert.equal(await p.run("document.getElementById('idleBar').value"), job.got);
    };
    await p.run(`chrome.storage.local.set({state_${ME}:{users:{7:{id:'7',handle:'demo_7'},8:{id:'8',handle:'demo_8'}}}})`);
    await p.run('location.reload()').catch(()=>{});
    await p.until("document.readyState === 'complete' && !!document.getElementById('account')?.textContent.includes('me_test')", '加载示例账号');
    await tab('settings');
    await show({}, '正在回关 @demo_7');
    await p.until(nightVisible, '进入挂机页');
    assert.match(await text('#nightStatus'), /@demo_7/);
    assert.match(await text('#nightElapsed'), /01:1[23]:\d\d/);
    assert.match(await text('#nightRound'), /1/);
    assert.match(await text('#nightStats'), /6/);
    assert.match((await text('#nightAudit')).replaceAll(',', ''), /3043.*3042/s);
    assert.match(await text('#nightLog'), /\d\d:\d\d:\d\d/);
    await nightShot('挂机-深色-360');
    await minimizeNight();
    assert.match(await text('#idleText'), /6 \/ 15/);
    job.sum.follow.push('@demo_7');
    await show({ pending: null, got: 7, round: { follow: 7, unfollow: 0 } }, '下一位 · 取关 @demo_8');
    await show({ pending: '8', remaining: job.remaining.slice(1), action: 'unfollow' }, '正在取关 @demo_8');
    await p.shot('挂机-实时进度');
    await click('#idleOpen');
    await p.until(nightVisible, '展开查看正在取关的账号');
    assert.match(await text('#nightStatus'), /@demo_8/);
    job.sum.unfollow.push('@demo_8');
    await show({ pending: null, got: 8, round: { follow: 7, unfollow: 1 } }, '已回关 7 · 已取关 1');
    await show({ phase: 'waiting', reason: 'quota', waitUntil: Date.now()+60000 }, '15 分钟');
    assert.doesNotMatch(await text('#nightStatus'), /X 限流/);
    job.sum.rateCount++;
    events.push(event(4356, 'wait', { reason: 'rate', until: job.waitUntil }));
    await show({ reason: 'rate', partial: true, mismatch: true, followingOK: true }, '后重新核验');
    assert.match(await text('#idleText'), /人数不符，仅处理核验通过的账号.*X 限流.*已回关 7 · 已取关 1/s);
    assert.ok(await p.run("!document.getElementById('idleBar').hidden"));
    assert.match(await text('#nightStatus'), /限流|限速/);
    const timer = await text('#nightElapsed'), status = await text('#nightStatus'), log = await text('#nightLog');
    await p.until(`document.getElementById('nightElapsed').textContent!==${JSON.stringify(timer)} && document.getElementById('nightStatus').textContent!==${JSON.stringify(status)}`, '用时与等待倒计时逐秒刷新', 3500);
    assert.equal(await text('#nightLog'), log, '计时刷新不重复生成日志');
    await nightShot('挂机-逐人核验限流');
    await show({ phase: 'running', reason: '', followingOK: false, followIds: ['9'], candidates: { '9': { handle: 'latest_9' } } }, '下一位 · 回关 @latest_9');
    assert.match(await text('#idleText'), /关注名单未核准，只回关/);
    await show({ phase: 'waiting', reason: 'idle', last: { ...job.round, partial: true, limited: true, followingOK: false } }, '上一轮回关 7 个');
    assert.doesNotMatch(await text('#idleText'), /还剩|undefined|已跳过本轮/);
    assert.match(await text('#idleText'), /关注名单未核准，只回关/);
    events.push(event(4357, 'continue', { reason: 'rate' }), event(4357, 'round', job.round), event(4357, 'wait', { reason: 'idle', until: job.waitUntil }));
    await show({ followingOK: true, last: { ...job.round, partial: true, limited: true, followingOK: true } }, '仅处理核验通过的账号');
    assert.doesNotMatch(await text('#nightStatus'), /只回关/);
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, p.sessionId);
    await nightShot('挂机-浅色-360');
    await show({ reason: 'idle', last: { ...job.round, blueLeft: 2, outLeft: 4 } }, '上一轮回关 7 个');
    assert.ok(await p.run("document.getElementById('idleBar').hidden"));
    assert.deepEqual(errors, []);
    await show({ audit: { ...audit, followers: 3034, followersTotal: 3033 }, last: { op: 'Followers', got: 3034, total: 3033, mismatch: 1 }, waitUntil: Date.now()+2400000 }, '后自动重扫');
    assert.match(await text('#idleText'), /粉丝 3034 \/ 3033.*人数不符，已跳过本轮/s);
    assert.equal(await p.run("document.getElementById('idleSum').open"), false);
    await p.shot('挂机-人数不符自动重扫');
    await show({ audit: undefined, last: { op: 'Followers', got: 3036, total: 3035, mismatch: 2 } }, '连续跳过 2 轮');
    assert.equal((await text('#nightFollowers')).replaceAll(',', ''), '3036 / 3035');
    assert.equal(await text('#nightFollowersState'), '不符');
    assert.match(await text('#nightStatus'), /自动开始完整扫描/);
    const scan = { taskId: job.taskId, viewerId: ME, roundNo: 2, phase: 'running', incremental: true, op: 'Following', got: 42, total: 3000,
      quality: 'off', startedAt: Date.now(), audit: { incremental: true, rateCount: 0 }, events: [{ round: 2, type: 'quality', at: Date.now() }] };
    const stage = async (patch, expected) => {
      Object.assign(scan, patch);
      await p.run(`chrome.storage.local.set({scanJob_${ME}:${JSON.stringify(scan)}})`);
      await p.until(`document.getElementById('idleText').textContent.includes('${expected}')`, expected, 3000);
      assert.ok(await p.run("document.getElementById('idleBar').hidden && document.documentElement.scrollWidth <= innerWidth"));
    };
    const scanning = { ...job, roundNo: 2, phase: 'scanning', incremental: true, reason: '', waitUntil: 0 };
    const stale = { ...scan, roundNo: 1, events: [event(3, 'action', { handle: 'stale_record', result: 'ok' })] };
    await p.run(`chrome.storage.local.set({taskJob_${ME}:${JSON.stringify(scanning)},scanJob_${ME}:${JSON.stringify(stale)}})`);
    await p.until("document.getElementById('nightRound').textContent.includes('2')", '下一轮等待新扫描进度');
    assert.doesNotMatch(await text('#nightLog'), /stale_record/, '不重复展示上一轮扫描日志');
    await stage({}, '快速扫描 · 正在关注 42 / 3000');
    assert.match(await text('#nightRound'), /2/);
    assert.doesNotMatch((await text('#nightAudit')).replaceAll(',', ''), /3034/, '不把上一轮人数当作本轮核对结果');
    scan.audit.following = scan.audit.followingTotal = 3000;
    scan.audit.followingOK = true;
    await stage({ op: 'Followers', got: 0 }, '增量扫描 · 正在读取最新粉丝');
    await stage({ got: 42 }, '增量扫描 · 已读取最近 42 位粉丝');
    assert.doesNotMatch(await text('#idleText'), /3000/);
    assert.doesNotMatch((await text('#nightAudit')).replaceAll(',', ''), /42\s*\/\s*3000/, '增量头部数量不与全部粉丝比较');
    Object.assign(scan.audit, { incremental: false, fallback: true });
    scan.events.push({ round: 2, type: 'fallback', at: Date.now() });
    await stage({ fallback: true, incremental: false }, '名单未衔接，已转完整扫描');
    assert.match(await text('#nightLog'), /完整扫描|全扫/);
    await stage({ rechecking: true, got: 3000 }, '正在补扫最新粉丝');
    await nightShot('挂机-补扫');
    scan.audit.rateCount = 1;
    scan.events.push({ round: 2, type: 'wait', reason: 'scanRate', at: Date.now(), until: Date.now()+300000 });
    await stage({ phase: 'waiting', waitUntil: Date.now()+300000 }, 'X 限流');
    assert.match(await text('#idleText'), /补扫.*后继续/s);
    await nightShot('挂机-补扫限流');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 750, deviceScaleFactor: 1, mobile: false }, p.sessionId);
    await p.run("chrome.storage.local.set({lang:'en'})");
    await p.until("document.getElementById('idleText').textContent.includes('Rechecking recent followers')", '英文补扫状态');
    assert.match(await text('#idleText'), /X rate limit/);
    assert.doesNotMatch(await p.run("document.getElementById('view-idle').innerText"), /[\u4e00-\u9fff]/, '英文页面不混入固定中文文案');
    await nightShot('挂机-英文-320');
    await stage({ phase: 'running', incremental: true, rechecking: false, fallback: false }, 'Incremental scan');
    await p.run("chrome.storage.local.set({lang:'zh'})");
    await p.until("document.getElementById('idleText').textContent.includes('增量扫描')", '切回中文');
    await stage({ phase: 'waiting', retryAt: Date.now()+60000, waitUntil: 0 }, '后台加载中断');
    assert.doesNotMatch(await text('#nightStatus'), /X 限流/, '页面重试和限流分开显示');
    await stage({ retryAt: 0, verifyAt: Date.now()+60000, verifying: true }, '待复核');
    assert.match(await text('#nightStatus'), /复核|核对|重试/);
    const older = Array.from({ length: 40 }, (_, i) => event(1100 + i * 7, 'action', { action: 'follow', result: 'ok', handle: 'history_' + i }));
    const history = { ...scanning, events: [...events, ...older].sort((a, b) => a.at - b.at) };
    await p.run(`chrome.storage.local.set({taskJob_${ME}:${JSON.stringify(history)}})`);
    await p.until("document.getElementById('nightMore').checkVisibility()", '整晚记录可分页回看');
    assert.doesNotMatch(await text('#nightLog'), /@history_0\b/);
    await click('#nightMore');
    await p.until("document.getElementById('nightLog').textContent.includes('@history_0')", '可展开更早记录');
    assert.equal((await text('#nightLog')).match(/@history_\d+/g)?.length, 40, '展开时不丢失或重复记录');
    const summary = { ...job, phase: 'complete', reason: 'cancelled', audit: { followers: 2500, followersTotal: 3042 },
      sum: { at: startedAt, end: startedAt + 16500, rounds: 3, quick: 2, full: 1, limited: 1, follow: [], unfollow: [] } };
    await p.run(`chrome.storage.local.remove('scanJob_${ME}').then(()=>chrome.storage.local.set({taskJob_${ME}:${JSON.stringify(summary)}}))`);
    await p.until("document.getElementById('idleSum').open", '展示含部分核准的总结');
    assert.match(await text('#idleSumList'), /扫描 3 次，完整 1 次，增量 2 次.*其中 1 轮人数不符，仅处理核验通过的账号/s);
    assert.match((await text('#idleSumList')).replaceAll(',', ''), /00:00:16.*本轮未扫完.*粉丝 2500 \/ 3042/s);
    await closeNightSummary();
    await p.run(`chrome.storage.local.set({taskJob_${ME}:${JSON.stringify({ ...job, kind: 'batch', taskId: 'manual', phase: 'paused', reason: 'restart' })}})`);
    await p.until("document.getElementById('taskResume').checkVisibility()", '普通批量暂停仍展示原继续入口');
    assert.ok(await p.run("document.getElementById('view-idle').hidden && !document.getElementById('idleOpen').checkVisibility()"));
    assert.deepEqual(errors, []);
    step('挂机逐人进度、限流、人数差异、增量与补扫、转全扫、双语提示和轮次总结');
    break suite;
  }

  if (process.env.IDLE_CHECK_ONLY === '1') {
    await tab('settings');
    await options('idle');
    const check = "document.getElementById('idleCheck')";
    const dialog = "document.getElementById('confirm').open";
    await p.run("document.getElementById('idleGo').scrollIntoView({block:'center'})");
    await click('#idleGo + .setting-help');
    await p.until("document.querySelector('#options-idle .setting-tip:popover-open')", '显示挂机帮助');
    assert.match(await text('#options-idle .setting-tip:popover-open'), /首轮完整扫描.*随机等待 30 到 45 分钟.*约每 3 小时.*自动改为完整扫描.*逐人核验.*遇到 X 限流会自动等待/s);
    await p.shot('挂机-扫描说明');
    await click('#idleGo + .setting-help');
    for (const state of ['on', 'unknown', 'off']) {
      qualityFilter = state;
      await click('#idleGo');
      await p.until(`${check}.checkVisibility() && ${check}.textContent.trim() && !${dialog}`, '挂机前显示质量过滤检查状态', 3000);
      if (state === 'off') {
        await p.until(dialog, '已关闭质量过滤才弹出挂机确认框', 15000);
        assert.match(await text('#confirmText'), /质量过滤已关闭/);
        assert.match(await text('#confirmText'), /首轮完整扫描.*30 到 45 分钟.*约每 3 小时.*逐人核验.*关注名单未核准时只回关/s);
        await p.shot('挂机-已关闭过滤-待确认');
        await confirm(false);
        await p.until('!' + dialog, '取消挂机确认');
      } else {
        const expected = state === 'on' ? '质量过滤已开启' : '无法确认';
        await p.until(`${check}.textContent.includes('${expected}') && !document.getElementById('idleGo').disabled`, expected + '，允许重试', 15000);
        assert.equal(await p.run(dialog), false, expected + '时不进入挂机确认');
        if (state === 'on') assert.ok(await p.run("document.getElementById('idleFilters').checkVisibility()"), '提供打开质量过滤设置的入口');
        await p.shot('挂机-' + expected);
      }
      assert.equal(qualityChecks.at(-1), state, '每次点击都重新读取质量过滤');
      assert.ok(await p.run("document.getElementById('view-idle').hidden && document.getElementById('view-settings').checkVisibility()"), '预检未通过或取消确认时留在设置页');
      assert.deepEqual(await p.run(`chrome.storage.local.get(['taskJob_${ME}', 'scanJob_${ME}'])`), {}, '未确认不创建任务');
      assert.deepEqual([calls.following, calls.fans, calls.create, calls.destroy], [0, 0, [], []], '未确认不读取名单或操作关注关系');
    }
    const paused = { taskId: 'idle-test', viewerId: ME, handle: 'me_test', phase: 'paused', reason: 'restart', kind: 'idle', days: 7 };
    await p.run(`chrome.storage.local.set({taskJob_${ME}:${JSON.stringify(paused)}})`);
    await p.until(nightVisible + " && document.getElementById('nightResume').checkVisibility()", '独立挂机页显示暂停任务和继续入口');
    assert.doesNotMatch(await text('#view-idle'), /undefined|NaN|Invalid Date/);
    for (const state of ['on', 'off']) {
      qualityFilter = state;
      await click('#nightResume');
      await p.until(dialog, '继续挂机前重新检测', 15000);
      assert.match(await text('#confirmText'), state === 'on' ? /质量过滤已开启/ : /质量过滤已关闭/);
      assert.equal(await text('#confirmYes'), state === 'on' ? '打开 X 过滤设置' : '确认继续');
      await confirm(false);
      assert.deepEqual(await p.run(`chrome.storage.local.get(['taskJob_${ME}', 'scanJob_${ME}'])`), { ['taskJob_' + ME]: paused });
    }
    assert.deepEqual(qualityChecks, ['on', 'unknown', 'off', 'on', 'off']);
    const interrupted = { op: 'Followers', got: 1200, total: 3027, phase: 'foreground', runId: 'test', saved: true };
    const stopped = { ...paused, phase: 'error', reason: 'scan', scanFailure: interrupted,
      sum: { at: Date.now() - 180000, rounds: 0, full: 0, quick: 0, follow: [], unfollow: [] } };
    await p.run(`chrome.storage.local.set({taskJob_${ME}:${JSON.stringify(stopped)},scanJob_${ME}:${JSON.stringify(interrupted)}})`);
    await p.until("document.getElementById('idleSum').open", '展示中断总结');
    assert.match(await text('#idleSumWhy'), /翻页中断.*1200 \/ 3027.*进度已保留/s);
    assert.doesNotMatch(await text('#idleSumWhy'), /质量过滤/);
    await p.shot('挂机-翻页中断');
    await closeNightSummary();
    assert.deepEqual([calls.following, calls.fans, calls.create, calls.destroy], [0, 0, [], []]);
    assert.deepEqual(errors, []);
    step('睡眠挂机启动前检测质量过滤，开启或未知阻止启动，关闭后可取消确认');
    break suite;
  }

  if (process.env.SETTINGS_ONLY === '1') {
    await tab('settings');
    const sections = ['pages', 'relations', 'idle', 'birthday', 'backup', 'about', 'models'];
    for (const name of sections) {
      assert.equal(await p.run(`document.querySelector('#options-${name}')?.open`), false, name + ' 默认折叠');
    }
    assert.ok(await p.run("!!document.querySelector('#options-idle #idleGo') && !!document.querySelector('#options-birthday #joined')"), '睡眠挂机、账号生日独立分区');
    await p.until("document.querySelector('#rewardImg').naturalWidth > 0 && document.querySelector('#rewardImg').checkVisibility()", '直接显示赞赏码', 5000);
    assert.ok(await p.run("document.querySelector('#view-settings').lastElementChild === document.querySelector('#reward')"), '赞赏码置底');
    const tip = "[...document.querySelectorAll('[role=tooltip]')].find(el=>el.checkVisibility() && el.textContent.trim())";
    const checks = "[...document.querySelectorAll('#options-pages input[type=checkbox]')].map(el=>el.checked)";
    const fits = () => p.run("document.documentElement.scrollWidth <= innerWidth && document.querySelector('#view-settings').scrollWidth <= innerWidth");
    const settle = () => p.run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    for (const lang of ['zh', 'en']) {
      await p.run(`chrome.storage.local.set({lang:'${lang}'})`);
      await p.until(`document.documentElement.lang.startsWith('${lang}')`, '切换设置语言');
      for (const theme of ['light', 'dark']) for (const width of [320, 400]) {
        const label = '设置-' + lang + '-' + theme + '-' + width;
        await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] }, p.sessionId);
        await cdp('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false }, p.sessionId);
        await p.run('scrollTo(0,0)');
        await settle();
        assert.ok(await fits(), label + ' 首页横向溢出');
        await p.shot(label + '-首页');
        for (const name of sections) {
          await options(name);
          await settle();
          assert.ok(await fits(), label + ' ' + name + ' 展开横向溢出');
          if (name === 'pages') {
            const help = '#options-pages button.setting-help';
            const before = await p.run(checks);
            await p.run(`document.querySelector('${help}').scrollIntoView({block:'nearest'})`);
            await p.shot(label + '-展开');
            const point = await p.run(`(()=>{const r=document.querySelector('${help}').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
            await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point }, p.sessionId);
            await p.until(`!!(${tip})`, '悬停显示帮助', 3000);
            await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }, p.sessionId);
            await p.until(`!(${tip})`, '移开收起帮助', 3000);
            await click(help);
            await p.until(`!!(${tip})`, '点击问号显示帮助', 3000);
            await settle();
            assert.ok(await p.run(`(()=>{const r=(${tip}).getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight})()`), label + ' 帮助浮层越界');
            assert.deepEqual(await p.run(checks), before, '查看帮助不改变开关');
            await p.shot(label + '-提示');
            await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, p.sessionId);
            await p.until(`!(${tip})`, 'Escape 关闭帮助', 3000);
          }
          await click('#options-' + name + ' > summary');
        }
      }
    }
    assert.deepEqual(errors, []);
    step('设置分区、底部赞赏码、问号帮助、双语明暗主题及 320/400 像素布局');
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
    assert.equal(await p.run('chrome.runtime.getManifest().version'), JSON.parse(readFileSync(root + '/manifest.json', 'utf8')).version);
    const modelAction = (name, action) => click(`[data-model="${name}"] [data-action="${action}"]`);
    async function status(name, expected) {
      const sel = `[data-model="${name}"]`;
      await p.until(`document.querySelector('${sel}').dataset.status === '${expected}' || !!document.querySelector('${sel} .modelError')`, name + ' ' + expected, 60000);
      assert.equal(await p.run(`document.querySelector('${sel}').dataset.status`), expected, await text(sel));
    }
    await tab('settings');
    await options('models');
    await status('bge', 'empty');
    assert.equal(await p.run("!!document.querySelector('[data-model=e5], [data-action=select]')"), false);
    assert.equal(modelRequests.length, 0);
    await p.shot('模型设置-初始');
    if (commentsOnly === 'models') {
      await modelAction('bge','download');
      await status('bge','downloading');
      await modelAction('bge','cancel');
      await status('bge','empty');
      await modelAction('bge','download');
      await status('bge','saved');
      await modelAction('bge','load');
      await status('bge','ready');
      await modelAction('bge','unload');
      await status('bge','saved');
      await modelAction('bge','load');
      await status('bge','ready');
      const beforeRestart = modelRequests.length;
      const exited = once(chrome, 'exit');
      await cdp('Browser.close');
      assert.deepEqual(await exited, [0, null]);
      chrome = startChrome();
      assert.equal((await cdp('Extensions.loadUnpacked', { path: root })).id, id);
      x = await newPage('https://x.com/home', 1100, 800);
      await x.until("document.readyState==='complete'", '重开模拟首页');
      p = await openPanel();
      await p.until("document.querySelector('#account')?.textContent.includes('@me_test') && document.querySelector('#view-today').checkVisibility()", '重开侧栏');
      await tab('settings');
      await options('models');
      await status('bge','saved');
      assert.equal(modelRequests.length, beforeRestart);
      await p.shot('模型设置-重开');
      step('模型管理：下载取消、持久化、加载、卸载、Chrome 重启后保留文件且未自动加载');
    }
    await tab('today');
    await p.run("chrome.storage.local.set({capture:true})");
    await p.run(`(async()=>{
      const d=await import('./lib/db.js');
      const make=(id,name,text)=>({id,uid:id,viewerId:'999',handle:'user'+id,name,text,postedAt:Date.now()-90000,sources:['home']});
      await d.savePosts([
        make('8001','阿远聊写作','互关 30 天后，我统计了 100 个账号，发现只有 7 个还在真正交流。'),
        make('8002','小林的创作笔记','我复盘了一个月的互关记录，发现后来常聊天的几个人，都是从讨论一个具体问题开始的。'),
        make('8003','小波','把相机的白平衡改成手动，整场照片的颜色就一致了。'),
        make('8004','Jamie','In this experiment, I tracked 100 mutual follows for a month. Only six people replied again after our first conversation.'),
        make('8005','Taylor','I measured how long it takes to export large photos from a camera.'),
        make('8006','引流','Want mutual follows and real conversations? Follow and DM me for a course.'),
      ]);
      window.copies=[];
      Clipboard.prototype.writeText=async value=>{window.copies.push(value)};
    })()`);
    await click('#todayRead');
    const openReply = '#readList [data-id="8001"] .readReply';
    const englishReply = '#readList [data-id="8004"] .readReply';
    await p.until(`document.querySelector('${openReply}')`, '写评论入口');
    await x.run("document.body.insertAdjacentHTML('beforeend','<textarea id=reply>已有内容</textarea>')");
    const before = writeRequests.length;
    await p.shot('发现-值得读');
    const downloads = modelRequests.length;
    for (const button of [englishReply, openReply]) {
      await click(button);
      assert.doesNotMatch(await text('#commentEditor'), /管理模型|下载模型|Manage models|Download a model|BGE|E5|可以这样追问/i);
      assert.equal(await p.run("!!document.querySelector('.manageModels,.commentAngle,.commentResults,.commentZh,.commentEn,.commentBoth')"), false);
      if (button === englishReply) await click('.commentClose');
    }
    assert.equal(await p.run("document.querySelector('.commentCopy').disabled"), true);
    await click('.commentQuote');
    assert.match(await p.run('commentDraft.value'), /^「互关 30 天后.*」/);
    await p.run("commentDraft.value += '我会把这两种分开看。';commentDraft.dispatchEvent(new Event('input'))");
    const draft = await p.run('commentDraft.value');
    assert.match(draft, /互关 30 天后[^]*分开看/);
    assert.equal(modelRequests.length, downloads);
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
    // 目标是最早的跨月收藏，早于旧版评论参考的 7 天 / 48 条上限。
    const volume = process.env.HISTORY_STRESS === '1' ? 2500 : 65;
    await p.run(`(()=>{
      const make=(id,handle,text,age=1,saved=false)=>({id:String(id),handle,text,seenAt:Date.now()-age*864e5-id,types:saved?['photo']:[],saved});
      const topics=['早餐记录，牛奶燕麦加蓝莓。','周末去深圳湾跑步，边跑边听技术博客。','编程入门课先练习排查网页加载慢的问题。','给小店做订阅定价时，按月付费的用户多了一些。'];
      const items=Array.from({length:${volume - 1}},(_,i)=>make(20000+i,'writer'+i,'第 '+i+' 条，'+topics[i%topics.length],1+i%29,i>=2000));
      items.push(make(8888,'lin','小猫把水碗打翻了，洒得满地都是，又跑去舔爪子。',70,true));
      return chrome.storage.local.set({'wlbTrail:999':{enabled:false,items},'wlbTrail:888':{items:[make(9999,'other','猫咪在家把装水的容器弄倒了')]}});
    })()`);
    await click('[data-target=trail]');
    await p.until("document.querySelectorAll('#trailList .hot').length===40", '足迹首页');
    await sel('trailSearch','@lin');
    const firstHit = "document.querySelector('#trailList .hot a')?.href";
    assert.match(await p.run(firstHit), /\/lin\/status\/8888$/);
    await sel('trailSearch','舔爪子 水碗');
    assert.equal(await p.run("document.querySelectorAll('#trailList .hot').length"), 1);
    await click('#trailMemory');
    await sel('trailSearch', '@lin 水碗 小猫');
    await click('#trailFind');
    await p.until("trailCancel.hidden", '指定账号的检索');
    assert.match(await p.run(firstHit), /\/lin\/status\/8888$/);
    assert.equal(await p.run("document.querySelector('.trailReason').dataset.match"), 'all');
    assert.match(await text('#trailList'), /全部线索命中 · 水碗、小猫/);
    assert.doesNotMatch(await text('#trailList'), /可能相关/);
    await sel('trailSearch', '@lin 猫 鱼缸');
    await click('#trailFind');
    await p.until("trailCancel.hidden", '单字和部分线索');
    assert.match(await p.run(firstHit), /\/lin\/status\/8888$/);
    assert.match(await text('#trailList'), /可能相关/);
    await sel('trailKind','video');
    await click('#trailFind');
    assert.doesNotMatch(await text('#trailList'), /水碗/);
    await sel('trailKind','');
    await sel('trailPeriod','week');
    await sel('trailSearch','@lin');
    await click('#trailFind');
    assert.doesNotMatch(await text('#trailList'), /水碗/);
    await sel('trailPeriod','');
    await sel('trailTab','saved');
    await click('#trailFind');
    assert.match(await text('#trailList'), /水碗/);
    await sel('trailTab','');
    assert.equal(await p.run("trailEnabled.checked"), false);
    assert.equal(await p.run("document.documentElement.scrollWidth<=innerWidth"), true);
    step('足迹检索：账号隔离、跨月收藏、关键词、记忆线索和筛选，未自动开启记录');
    assert.ok(await p.run("document.querySelector('#trailManage').checkVisibility()"));
    await click('#trailManage');
    await p.until('modelDialog.open', '足迹内管理');
    await status('bge', commentsOnly === 'models' ? 'ready' : 'empty');
    if (commentsOnly !== 'models') {
      assert.ok(await p.run("modelDialog.querySelector('[data-model=bge] [data-action=download]').checkVisibility()"));
      await p.shot('足迹-可选下载');
    }
    await click('#modelClose');
    if (commentsOnly === 'models') {
      if (volume > 100) {
        await sel('trailSearch','周末去深圳湾跑步，边跑边听技术播客');
        const start = Date.now();
        await click('#trailFind');
        await p.until("!trailCancel.hidden && document.querySelector('.trailReason[data-match=similar]')", '首批语义结果先显示', 15000);
        const progress = await p.run("document.querySelector('.trailSearchBox progress').value");
        assert.ok(progress >= 8 && progress < volume);
        console.log('首批语义候选已显示（含 CDP 与轮询）', Date.now() - start, 'ms，已比对', progress, '条');
        await p.shot('足迹-比对中');
        await click('#trailCancel');
        assert.match(await text('.trailMessage'), /停止/);
        assert.match(await text('#trailList'), /深圳湾/);
      }
      await sel('trailSearch','猫咪在家把装水的容器弄倒了');
      await click('#trailFind');
      await p.until("!trailCancel.hidden", '可取消');
      await click('#trailCancel');
      await status('bge','ready');
      assert.match(await text('.trailMessage'), /停止/);
      const cold = Date.now();
      await click('#trailFind');
      const compared = "trailCancel.hidden && document.querySelector('.trailMessage').textContent.includes('比对 " + volume + " 条')";
      await p.until(compared, '比对 ' + volume + ' 条', volume > 100 ? 300000 : 60000);
      assert.match(await p.run(firstHit), /\/lin\/status\/8888$/);
      assert.match(await text('#trailList'), /可能相关/);
      assert.doesNotMatch(await text('#trailList'), /other/);
      const warm = Date.now();
      await sel('trailSearch','宠物把水泼到了地板上');
      await p.run("trailSearch.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))");
      await p.until(compared, '换说法复用索引', 60000);
      assert.match(await p.run(firstHit), /\/lin\/status\/8888$/);
      assert.equal(await p.run("document.querySelector('.trailReason').dataset.match"), 'similar');
      console.log(volume + ' 条搜索（含 CDP 与轮询），取消后重新查找 / 换词', warm-cold, Date.now()-warm, 'ms');
      await p.run('scrollTo(0,0)');
      await p.shot('足迹-凭记忆找-320');
      await sel('trailSearch','@lin 水碗');
      await click('#trailFind');
      await p.until("trailCancel.hidden", '原文匹配');
      assert.equal(await p.run("document.querySelector('.trailReason').dataset.match"), 'literal');
      await click('#trailList .hot .btns button:last-of-type');
      await p.until("!document.querySelector('#trailList .hot')", '删除后移除结果');
      await status('bge','saved');
      await tab('settings');
      await options('models');
      assert.equal(await p.run("document.querySelector('#trail').textContent"), '');
      const other = await openPanel();
      await other.until("document.querySelector('[data-model=bge]')?.dataset.status==='saved'", '重开侧栏只共享文件，不自动加载');
      await modelAction('bge','load');
      await status('bge','ready');
      assert.equal(modelRequests.length, downloads);
      for (const [theme,width] of [['dark',400], ['light',320]]) {
        await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]},p.sessionId);
        await cdp('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false},p.sessionId);
        await sleep(150);
        assert.equal(await p.run("document.documentElement.scrollWidth<=innerWidth"), true);
        await p.shot('模型设置-'+theme+'-'+width);
      }
      await p.run("chrome.storage.local.set({lang:'en'})");
      await p.until("modelCard.textContent.includes('Semantic history search') && modelCard.textContent.includes('Unload')", '模型管理英文');
      assert.equal(await p.run("document.documentElement.scrollWidth<=innerWidth"), true);
      await p.shot('模型设置-英文');
      await p.run("chrome.storage.local.set({lang:'zh'})");
      await p.until("modelCard.textContent.includes('足迹语义搜索')", '模型管理中文');
      await other.until("document.querySelector('[data-model=bge]')?.dataset.status==='saved'", '另一窗口只共享文件');
      await other.run("document.querySelector('[data-go=settings]').click();document.querySelector('#options-models > summary').click();document.querySelector('[data-model=bge] [data-action=load]').click()");
      await other.until("document.querySelector('[data-model=bge]').dataset.status==='ready'", '另一窗口加载同一个文件');
      await modelAction('bge','delete');
      await confirm(false);
      await status('bge','ready');
      await modelAction('bge','delete');
      await confirm();
      await status('bge','empty');
      await other.until("document.querySelector('[data-model=bge]').dataset.status==='empty'", '删除时其他窗口也释放实例');
      await cdp('Page.close', {}, other.sessionId);
      await tab('read');
      await click('[data-target=trail]');
      await p.until("document.querySelector('#trailList .hot')", '删除模型后保留足迹');
      await click('#trailMemory');
      await sel('trailSearch','@writer3 定价 订阅');
      await click('#trailFind');
      await p.until("trailCancel.hidden && document.querySelector('#trailList .hot a')?.href.endsWith('/writer3/status/20003')", '删除模型后按文字线索找回帖子');
      assert.match(await text('#trailManage'), /添加语义搜索/);
      await status('bge','empty');
      assert.equal(modelRequests.length, downloads);
      step('删除 BGE 后保留足迹，文字线索可以继续检索，不自动重新下载');
      await click('#trailManage');
      await p.until('modelDialog.open', '从足迹选装 BGE');
      assert.equal(modelRequests.length, downloads);
      await modelAction('bge','download');
      await status('bge','saved');
      assert.deepEqual(modelRequests.slice(downloads).sort(), [...modelFiles.keys()].sort());
      await click('#modelClose');
      await status('bge','saved');
      await click('#trailFind');
      await p.until("trailCancel.hidden && document.querySelector('.trailMessage').textContent.includes('比对 1 条')", '选装后按需加载');
      await status('bge','ready');
      step('从足迹主动选装 BGE，仅下载指定的三个文件，回到足迹点查找才加载');
      await p.run(`chrome.storage.local.set({'wlbTrail:999':{items:[
        {id:'501',handle:'home',text:'宠物把水泼到了地板上'},
        {id:'502',handle:'lin',text:'小猫把水碗打翻了，洒得满地都是，又跑去舔爪子。'},
        {id:'503',handle:'indie',text:'给小店做订阅定价时，按月付费的用户多了一些。'}
      ].map(p=>({...p,seenAt:Date.now(),saved:true}))}})`);
      await click('[data-target=ideas]');
      await p.until("document.querySelector('#ideaList [data-id=\"501\"] .ideaSimilar')", '灵感夹读取收藏');
      await click('#ideaList [data-id="501"] .ideaSimilar');
      await p.until("document.querySelector('#ideaCandidates .ideaCandidate')?.textContent.includes('语义相近')", '本机 BGE 找相似收藏', 30000);
      assert.match(await text('#ideaCandidates .ideaCandidate'), /水碗/);
      await click('#ideaCandidates .ideaCandidate');
      await p.until("document.querySelectorAll('#ideaCompare .ideaSide').length===2", '对照两条原文');
      assert.match(await text('#ideaCompare .ideaPair'), /地板上.*小猫把水碗/);
      assert.equal(modelRequests.length, downloads + modelFiles.size);
      await p.run("document.querySelector('#ideaCompare').close()");
      step('灵感夹复用已安装 BGE，换个说法找回收藏，对照两位作者，无新下载');
      await tab('settings');
      await options('models');
      // 残留的旧版 E5 仅能清理。无需下载或读取 135 MB 的权重。
      const seedOld = () => p.run("new Promise((ok,fail)=>{const q=indexedDB.open('wanglaibu-models');q.onsuccess=()=>{const tx=q.result.transaction('models','readwrite');tx.objectStore('models').put({revision:'legacy'},'e5');tx.oncomplete=()=>{q.result.close();const ch=new BroadcastChannel('wlb-model-files');ch.postMessage('e5');ch.close();ok(1)};tx.onerror=fail}})");
      await seedOld();
      await p.until("document.querySelector('[data-model=e5]')?.dataset.status==='saved'", '旧 E5 可清理');
      assert.equal(await p.run("document.querySelectorAll('[data-model=e5] button').length"), 1);
      await modelAction('e5','delete');
      await confirm();
      await p.until("!document.querySelector('[data-model=e5]')", 'E5 清理后隐藏');
      await seedOld();
      await p.until("!!document.querySelector('[data-model=e5]')", '再次模拟旧记录');
      assert.equal(modelRequests.length, downloads + modelFiles.size);
      await click('#wipe');
      await confirm();
      await p.until("!document.querySelector('#view-consent').hidden && import('./lib/model-files.js').then(async m=>!await m.installed('bge')&&!await m.installed('e5'))", '清空本机数据移除所有模型');
      step('BGE 本地语义召回、取消与换词、删除足迹卸载、跨窗口清理、旧 E5 只能删除');
    } else {
      assert.deepEqual(modelRequests, []);
      step('BGE 未下载：设置与足迹可管理，文字线索检索、手写草稿和打开管理窗口均未发起下载');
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
  // 0.3.0 起扫描在后台专用页进行：429 按 X 给出的重置时间等待，503 后由专用页重试，原 X 标签不跳转。
  assert.match(await scan(false), /^完整扫描已完成/);
  assert.equal(await x.run('location.pathname'), '/home');
  assert.equal(await p.run("document.querySelectorAll('.ledger').length"), 0);
  assert.equal(calls.direct404, 0);
  assert.ok(calls.limited > 1 && calls.transient > 1);
  await tab('roster');
  assert.equal(await groups(), '0,20,50,50');
  assert.equal(await p.run("document.querySelectorAll('#people img').length"), 0);
  step('首次扫描只记现状：没回关我 20，我没回关 50，互关 50；后台页遇到 429 和 503 分别等待、续扫，原标签页未跳转');

  // 后台扫描断点：限流时可暂停，放弃后不再请求、名册不变。
  // 断点续扫、重开侧栏与重启 Chrome 续扫见 IDENTITY_ONLY=carry CHECKPOINT_ONLY=1 / RESTART_ONLY=1，过期游标见 background-scan 单测。
  await tab('today');
  scanProbe = { Following: [], Followers: [], retryAt: 0, early: false, wait: 8 };
  const snapshot = () => p.run(`chrome.storage.local.get('state_${ME}').then(({state_${ME}:s})=>[s.based,s.followerIds,Object.keys(s.known),Object.keys(s.lost),s.events])`);
  const baseline = await snapshot();
  await click('#scanFull');
  await p.until("document.getElementById('progressText').textContent.includes('X 限流') && document.getElementById('bar').value===40 && document.getElementById('pauseScan').checkVisibility()", '后台分页限流时保留 40 人，允许暂停', 18000);
  await click('#pauseScan');
  await p.until("document.getElementById('progress').hidden && document.getElementById('scanCheckpoint').checkVisibility() && document.getElementById('checkpointText').textContent.includes('40')", '暂停后显示断点人数', 5000);
  assert.equal(await p.run("document.getElementById('resumeScan').disabled"), true, '限流期间禁止提前续扫');
  assert.equal(await x.run('location.pathname'), '/home');
  assert.deepEqual(await snapshot(), baseline, '暂停时不改写名册');
  await p.shot('0-后台断点');
  await click('#discardScan');
  await confirm();
  await p.until("document.getElementById('scanCheckpoint').hidden", '放弃断点后移除续扫入口');
  await sleep(Math.max(0, scanProbe.retryAt - Date.now()) + 1500);
  assert.deepEqual(scanProbe.Followers, ['first', 'c|20', 'c|40'], '放弃后不再翻页');
  assert.equal(scanProbe.early, false);
  assert.deepEqual(await snapshot(), baseline, '放弃断点保留最近的完整名单和事件');
  scanProbe = null;
  assert.deepEqual(errors, []);
  step('后台扫描限流可暂停，限流期间不能提前续扫，放弃断点后不再请求、名册不变');
  await p.until("!document.getElementById('scanFull').hidden && !document.getElementById('scan').disabled", '限流和冷却结束后可再次扫描', 20000);

  people.get(30).name = '用户30，名字特别特别特别特别特别长';
  people.get(30).followsMe = false; // 互关的人取关我
  people.get(100).followsMe = false; // 单向粉丝取关我
  people.set(121, { iFollow: false, followsMe: true, blue: false }); // 新粉丝
  people.get(5).followsMe = true; // 原来没回关的回关了
  await tab('today');
  assert.equal(await scan(), '完整扫描已完成，打开名册查看结果。');
  assert.deepEqual(await p.run("[...document.querySelectorAll('.ledger .sum b')].map(b => b.textContent)"), ['2', '2']);
  assert.match(await text('.came'), /用户5你也关注了 TA/);
  assert.match(await text('.came'), /用户121你没关注 TA/);
  assert.ok(await p.run("(()=>{const b=[...document.querySelectorAll('.left button')].find(x=>/用户30/.test(x.textContent));const n=b.querySelector('.name'),v=b.querySelector('.v').getBoundingClientRect();return n.scrollWidth>n.clientWidth&&v.left>=n.getBoundingClientRect().right&&v.right<=b.getBoundingClientRect().right&&v.width>10})()"), '今日：长名字省略，蓝 V 图标完整');
  assert.equal(await p.run("document.querySelectorAll('.came .v').length"), 0);
  assert.match(await text('.left'), /用户30，名字特别特别特别特别特别长你还关注着 TA/);
  assert.match(await text('.left'), /用户100待下次扫描确认/);
  assert.match(await text('.todo'), /近 7 天有 1 位粉丝你还没回关/);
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
  assert.equal(await scan(), '完整扫描已完成，打开名册查看结果。');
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
  assert.equal(await scan(), '完整扫描已完成，打开名册查看结果。');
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
    for(const id in s.met)s.met[id]-=8*D;
    // 只把首次扫描认识的关注拨早，保留本轮刚回关的时间和动作，供恢复备份时逐条核对。
    for(const id of s.followingIds)if(s.followHistory[id]?.type==='seen'&&!s.events.some(e=>e.id===id&&['follow','unfollow'].includes(e.type)))s.followHistory[id].at-=8*D;
    const m=s.followingIds.filter(i=>s.known[i]);s.events.unshift({id:m[5],at:n-150*D,type:'in'},{id:m[5],at:n-100*D,type:'follow'},{id:m[1],at:n-20*D,type:'in'},{id:m[1],at:n-18*D,type:'out'},{id:m[1],at:n-5*D,type:'in'},{id:'301',at:n-D,type:'in'});s.events.sort((a,b)=>a.at-b.at);await chrome.storage.local.set({[k]:s});setTimeout(()=>location.reload(),50)})()`);
  await sleep(1000);
  await p.until("/个人关注满 7 天还没回关/.test(document.getElementById('days').textContent)", '回关期限提醒');
  assert.match(await text('#days'), /互关满 100 天/);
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
  assert.deepEqual(Object.fromEntries(JSON.parse(await stateOf())).followHistory, Object.fromEntries(JSON.parse(backed)).followHistory);
  assert.deepEqual(JSON.parse(await stateOf()).map(([k, v]) => [k, JSON.stringify(v).length]), JSON.parse(backed).map(([k, v]) => [k, JSON.stringify(v).length]));
  assert.match(await stateOf(), /约了年后聊/);
  step('备份：导出后能恢复，坏文件拒收');

  await tab('settings');
  assert.match(await text('#kept'), /用户30/);
  for (const group of ['pages','relations','idle','birthday','backup','about']) {
    await options(group);
    await click('#options-' + group + ' > summary');
    assert.ok(await p.run(`!document.querySelector('#options-${group} .card').checkVisibility()`));
  }
  await options('models');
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
  assert.equal(await p.run("document.querySelector('#options-about a[href^=\"https://github.com/\"]').href"), 'https://github.com/lqqk7/wanglaibu');
  await p.run("document.querySelector('#options-about a[href^=\"https://github.com/\"]').scrollIntoView()");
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
  await options('idle');
  await p.until("document.getElementById('idleDays').value === '3'", '门槛同步');
  const made = calls.create.length, gone = calls.destroy.length;
  await click('#idleGo');
  await p.until("document.getElementById('confirm').open", '挂机确认框');
  assert.match(await text('#confirmText'), /电脑唤醒.*Chrome 运行.*当前 X 账号登录/s);
  assert.match(await text('#confirmText'), /风险由你自己承担/);
  await confirm();
  await p.until(nightVisible, '进入独立挂机页');
  await p.until("/这一轮正在进行|正在检测 X 质量过滤|完整扫描/.test(document.getElementById('idleText').textContent)", '第一轮开始');
  assert.equal(await p.run("document.getElementById('idleGo').disabled"), true);
  await p.until("/后开始下一轮/.test(document.getElementById('idleText').textContent)", '第一轮结束', 150000);
  assert.deepEqual(calls.create.slice(made).sort(), want.sort(), '只回关没回关的蓝 V');
  const dropped = calls.destroy.slice(gone);
  assert.equal(dropped.length, 13, '一轮共 15 个名额：回关 2 个，剩下 13 个用来取关');
  assert.ok(dropped.every((i) => !people.get(+i).followsMe), '只取关没回关我的');
  const nextIn = await p.run("(()=>{const m=document.getElementById('idleText').textContent.match(/(\\d+):(\\d+):(\\d+)|(\\d+):(\\d+) 后/);return m[1]?(+m[1])*60+ +m[2]:+m[4]})()");
  assert.ok(nextIn >= 29 && nextIn <= 45, '下一轮隔 30 到 45 分钟：' + nextIn);
  assert.match(await text('#idleText'), /上一轮回关 2 个、取关 13 个；没回关的蓝 V 还剩 0 个/);
  assert.ok(await p.run('chrome.storage.local.get("taskJob_' + ME + '").then(o=>!!o.taskJob_' + ME + '?.fullAt)'), '记下完整扫描时间');
  await click('#nightStop');
  await p.until("document.getElementById('idle').hidden && !document.getElementById('idleGo').disabled", '停止挂机');
  await p.until("document.getElementById('idleSum').open", '挂机总结');
  const sumText = await text('#idleSumList');
  assert.match(sumText, /跑了 1 轮/);
  assert.match(sumText, /扫描 1 次，完整 1 次，增量 0 次/);
  assert.match(sumText, /回关 2 个/);
  assert.match(sumText, /取关 13 个/);
  assert.doesNotMatch(sumText, /失败/);
  assert.equal(await text('#idleSumWhy'), '挂机已停止。');
  const whoText = await text('#idleSumWho');
  assert.match(whoText, /回关的 2 个人/);
  for (const i of want) assert.ok(whoText.includes('@user' + i), '回关名单有 @user' + i);
  await p.shot('9-挂机总结');
  await closeNightSummary();
  assert.equal(await p.run("chrome.storage.local.get('idleSum').then(o=>!!o.idleSum)"), false, '结过账就删掉');
  await p.until(`chrome.storage.local.get('taskJob_${ME}').then(o=>!o.taskJob_${ME})`, '关闭总结后删除挂机任务');
  // 侧边栏关掉时来不及弹，下次打开补上
  // 0.3.3 每次连接都会消费旧版总结。先关掉侧栏，再由后台写入旧数据并重开，避免旧侧栏抢先读走。
  await cdp('Page.close', {}, p.sessionId);
  const swTarget = (await cdp('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url === `chrome-extension://${id}/src/sw.js`);
  const { sessionId: swSession } = await cdp('Target.attachToTarget', { targetId: swTarget.targetId, flatten: true });
  await cdp('Runtime.evaluate', { expression: `chrome.storage.local.set({idleSum:{handle:'me_test',at:Date.now()-2*36e5-5*6e4,end:Date.now(),rounds:3,quick:2,full:1,follow:['@a'],unfollow:['@b','@c'],failed:1,fans0:100,fans1:98}})`, awaitPromise: true }, swSession);
  await cdp('Target.detachFromTarget', { sessionId: swSession });
  p = await openPanel();
  await cdp('Emulation.setDeviceMetricsOverride', { width: 400, height: 760, deviceScaleFactor: 2, mobile: false }, p.sessionId);
  await p.until("document.getElementById('idleSum')?.open", '重开补总结');
  assert.match(await text('#idleSumWhy'), /上次挂机在侧边栏关掉/);
  assert.match(await text('#idleSumList'), /挂了 2 小时 5 分钟，跑了 3 轮.*回关 1 个.*取关 2 个.*失败 1 个.*粉丝 100 → 98（-2）/s);
  await click('#idleSum button');
  assert.equal(await p.run("chrome.storage.local.get('idleSum').then(o=>!!o.idleSum)"), false);
  step('睡眠挂机：开始前提示保持唤醒、Chrome 运行和 X 登录；一轮先扫描，回关完蓝 V 后剩下的名额取关没回关的，共 15 个；下一轮隔 30 到 45 分钟；停了弹总结，侧边栏关掉的下次打开补上');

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
  await options('birthday');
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
