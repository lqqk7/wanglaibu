// 生成设计稿的画板文件。node build.mjs → project/*.dc.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('project', { recursive: true });
const C = { bg: '#F5F6F7', sheet: '#FFFFFF', ink: '#15171A', body: '#3B4048', dim: '#646A73', rule: '#E2E4E8', edge: '#858B94', red: '#C0281B', blue: '#1B55C4', fans: '#8F4E00', name: '#6A35B0', hi: '#ECEEF0' };
const fans = (t) => `<span style="margin-left: 8px; font-weight: 600; color: ${C.fans}">${t} 粉丝</span>`;
const badge = (d) => `<svg viewBox="0 0 24 24" role="img" aria-label="蓝 V" style="display: ${d}; width: 17px; height: 17px; margin-left: 4px; vertical-align: -3px; fill: #1D9BF0"><path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z"></path></svg>`;
const back = (f, t) => `<a href="${f}.dc.html" style="display: inline-flex; align-items: center; height: 44px; box-sizing: border-box; padding: 0 16px; margin-bottom: 16px; border: 1px solid ${C.blue}; border-radius: 4px; background: ${C.sheet}; color: ${C.blue}; font-weight: 700; text-decoration: none">← ${t}</a>`;
const font = "font-family: 'Noto Sans SC', sans-serif";
const num = 'font-variant-numeric: tabular-nums';
const page = (title, w, h, body, logic = 'return {};', state = '') => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700;900&display=swap">
<style>
body{margin:0;background:${C.bg}}
a{color:${C.ink}}a:hover{color:${C.blue}}
button,select,textarea,input{font:inherit;color:inherit}
:focus-visible{outline:3px solid ${C.blue};outline-offset:2px}
</style>
</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
${state}
renderVals() {
${logic}
}
}
</script>
</body>
</html>
`;
const panel = (inner, active, h = 860) => `<div style="width: 400px; height: ${h}px; box-sizing: border-box; display: flex; flex-direction: column; background: ${C.bg}; color: ${C.body}; ${font}; font-size: 14px; line-height: 1.5">
${inner}
<nav aria-label="主导航" style="margin-top: auto; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); border-top: 1px solid ${C.rule}; background: ${C.sheet}">
${[['Main', '今日'], ['Roster', '名册'], ['Stats', '统计'], ['Hot', '在火'], ['Settings', '设置']].map(([f, t]) => `<a href="${f}.dc.html"${f === active ? ' aria-current="page"' : ''} style="display: flex; align-items: center; justify-content: center; height: 52px; box-sizing: border-box; text-decoration: none; font-size: 15px; ${f === active ? `font-weight: 700; border-top: 3px solid ${C.blue}; color: ${C.blue}` : `font-weight: 500; border-top: 3px solid transparent; color: ${C.dim}`}">${t}</a>`).join('\n')}
</nav>
</div>`;
const btn = (t, solid) => `<button type="button" style="height: 44px; padding: 0 16px; border: 1px solid ${C.edge}; border-radius: 4px; cursor: pointer; font-weight: 700; ${solid ? `background: ${C.blue}; border-color: ${C.blue}; color: ${C.sheet}` : `background: ${C.sheet}; color: ${C.ink}`}">${t}</button>`;

// 今日：一天一页，左来右去，中间双红线
const cell = (p, side) => p ? `<a href="Person.dc.html" style="display: block; padding: 8px ${side === 'in' ? '12px 8px 20px' : '20px 8px 12px'}; height: 56px; box-sizing: border-box; text-decoration: none; border-bottom: 1px solid ${C.rule}"><span style="display: block; font-weight: 700; color: ${side === 'in' ? C.blue : C.red}">${p[0]}${badge(p[2] ? 'inline' : 'none')}</span><span style="display: block; font-size: 12px; color: ${C.dim}">${p[1]}</span></a>` : `<div style="height: 56px; box-sizing: border-box; border-bottom: 1px solid ${C.rule}"></div>`;
const day = (date, ins, outs) => {
  const n = Math.max(ins.length, outs.length);
  const col = (list, side, label) => `<div style="${side === 'out' ? `border-left: 4px double ${C.red}` : ''}"><div style="display: flex; align-items: baseline; gap: 8px; padding: 8px ${side === 'in' ? '12px 8px 20px' : '20px 8px 12px'}; border-bottom: 1px solid ${C.rule}"><span style="font-size: 14px; font-weight: 700">${label}</span><span style="font-size: 28px; line-height: 1; font-weight: 700; ${num}; color: ${side === 'in' ? C.blue : C.red}">${list.length}</span></div>${Array.from({ length: n }, (_, i) => cell(list[i], side)).join('')}</div>`;
  return `<section style="background: ${C.sheet}; border-top: 1px solid ${C.rule}"><h2 style="margin: 0; padding: 8px 20px; font-size: 13px; font-weight: 500; color: ${C.dim}; background: ${C.hi}">${date}</h2><div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr))">${col(ins, 'in', '来了')}${col(outs, 'out', '走了')}</div></section>`;
};
writeFileSync('project/Main.dc.html', page('今日', 400, 860, panel(`
<header style="display: flex; align-items: center; justify-content: space-between; padding: 20px">
<div><h1 style="color: ${C.ink}; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 700">往来簿</h1><p style="margin: 4px 0 0; font-size: 13px; color: ${C.dim}"><span style="color: ${C.ink}">@me_demo</span>${fans('1,842')}<br>12/4 21:40 扫过</p></div>
<div style="display: flex; gap: 8px">${btn('完整扫描')}${btn('快速扫描', true)}</div>
</header>
${['这 7 天有 3 个新粉丝你没关注', '41 个人你关注满 7 天，还没回关', '林小满关注你满 100 天了'].map((t, i) => `<a href="${i === 2 ? 'Person' : 'Roster'}.dc.html" style="display: flex; justify-content: space-between; align-items: center; min-height: 44px; padding: 0 20px; border-top: 1px solid ${C.rule}; text-decoration: none; font-weight: 700"><span>${t}</span><span style="text-decoration: underline">去看看</span></a>`).join('\n')}
${day('12 月 4 日，今天', [['南山有鹿', '你也关注了 TA'], ['河马写代码', '你没关注 TA'], ['阿泽的相机', '你没关注 TA'], ['Momo', '隔了 41 天又回来']], [['老周聊产品', '你还关注着 TA'], ['夜航船', '待下次扫描确认', 1]])}
${day('12 月 3 日', [['七号电台', '你也关注了 TA', 1], ['木木', '你没关注 TA']], [['数码阿强', '你没关注 TA']])}`, 'Main')));

// 名册：四种关系，底部批量条，上限自己填
writeFileSync('project/Roster.dc.html', page('名册', 400, 860, panel(`
<header style="display: flex; align-items: center; justify-content: space-between; padding: 20px"><h1 style="color: ${C.ink}; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 700">名册</h1>${btn('导出 CSV')}</header>
<div role="group" aria-label="按关系筛选" style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid ${C.rule}; border-bottom: 1px solid ${C.rule}; background: ${C.sheet}">
<sc-for list="{{groups}}" as="g" hint-placeholder-count="4"><button type="button" onClick="{{g.pick}}" aria-pressed="{{g.on}}" style="padding: 10px 4px 10px 12px; border: 0; border-bottom: 3px solid {{g.line}}; text-align: left; cursor: pointer; background: ${C.sheet}; color: {{g.fg}}"><span style="display: block; font-size: 22px; line-height: 1.2; font-weight: 700; color: {{g.big}}; ${num}">{{g.count}}</span><span style="display: block; font-size: 13px; white-space: nowrap">{{g.label}}</span></button></sc-for>
</div>
<div style="display: flex; gap: 12px; padding: 12px 20px"><select aria-label="蓝 V 筛选" value="{{blue}}" onChange="{{setBlue}}" style="flex: 1; min-width: 0; height: 44px; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}; color: ${C.ink}"><option value="">全部</option><option value="yes">蓝 V</option><option value="no">非蓝 V</option></select><select aria-label="排序" style="flex: 1; min-width: 0; height: 44px; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}"><option>最近的在前</option><option>最近的在后</option><option>粉丝多的在前</option></select></div>
<ul style="margin: 0; padding: 0; list-style: none; background: ${C.sheet}; border-top: 1px solid ${C.rule}">
<sc-for list="{{rows}}" as="p" hint-placeholder-count="7"><li style="display: flex; align-items: center; gap: 12px; padding: 0 20px; border-bottom: 1px solid ${C.rule}"><input type="checkbox" aria-label="{{p.name}}" checked="{{p.on}}" onChange="{{p.toggle}}" style="flex: none; width: 18px; height: 18px; margin: 0; accent-color: ${C.blue}"><a href="Person.dc.html" style="flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; padding: 9px 0; text-decoration: none"><span><span style="display: block; font-size: 15px; font-weight: 700; color: ${C.name}">{{p.name}}${badge('{{p.v}}')}</span><span style="display: block; font-size: 12px; color: ${C.dim}">{{p.fact}}</span></span><span style="text-align: right; ${num}"><span style="display: block; font-weight: 600; color: ${C.fans}">{{p.fans}} 粉丝</span><span style="display: block; font-size: 12px; color: ${C.dim}">{{p.since}}</span></span></a></li></sc-for>
</ul>
<div style="margin-top: auto; display: flex; align-items: center; gap: 8px; padding: 10px 20px; background: ${C.hi}; border-top: 1px solid ${C.rule}"><label style="flex: 1; white-space: nowrap">单次上限 <input type="number" min="1" max="200" value="{{cap}}" onChange="{{setCap}}" style="width: 56px; height: 44px; box-sizing: border-box; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}"></label><button type="button" onClick="{{pickTop}}" style="height: 44px; padding: 0 12px; border: 1px solid ${C.edge}; border-radius: 4px; cursor: pointer; font-weight: 700; white-space: nowrap; background: ${C.sheet}">选前 {{cap}} 个</button><button type="button" style="height: 44px; padding: 0 12px; border: 1px solid ${C.edge}; border-radius: 4px; cursor: pointer; font-weight: 700; white-space: nowrap; background: ${C.blue}; border-color: ${C.blue}; color: ${C.sheet}">{{verb}} {{n}} 个</button></div>`, 'Roster').replace('margin-top: auto; display: grid', 'display: grid'), `const D = {
lost: ['取关了我', '46', [['老周聊产品','12月4日走的，你还关注着 TA','5,480'],['夜航船','12月4日走的，待确认','1,020'],['数码阿强','12月3日走的，你没关注 TA','48,200'],['电波少年','11月28日走的，你还关注着 TA','2,960']]],
noback: ['没回关我', '312', [['设计周报','@design_demo，蓝 V','91,000'],['老周聊产品','@laozhou_demo','5,480'],['电波少年','@radio_demo','2,960'],['阿北','@abei_demo','1,130'],['果壳外','@guoke_demo','770'],['慢慢','@manman_demo','1,900']]],
fan: ['我没回关', '638', [['河马写代码','@hippo_demo','2,310'],['阿泽的相机','@aze_demo','980'],['木木','@mumu_demo','415'],['小岛来信','@island_demo，蓝 V','1,260'],['Echo','@echo_demo','690'],['周末木工','@wood_demo','3,400']]],
mutual: ['互相关注', '1,204', [['林小满','@xiaoman_demo','1,490'],['七号电台','@seven_demo','3,050'],['Momo','@momo_demo','820'],['山药蛋','@potato_demo','3,120'],['老K读书','@kbook_demo，蓝 V','12,400'],['一只海獭','@otter_demo','860']]] };
const { g, cap, sel, blue } = this.state;
const list = D[g][2].filter((r) => !blue || r[1].includes('蓝 V') === (blue === 'yes'));
return { cap, blue, setBlue: (e) => this.setState({ blue: e.target.value, sel: [] }), n: sel.length, verb: g === 'fan' ? '回关' : '取关',
setCap: (e) => { const v = Math.min(200, Math.max(1, Math.floor(+e.target.value) || 15)); this.setState({ cap: v, sel: sel.slice(0, v) }); },
pickTop: () => this.setState({ sel: list.slice(0, cap).map((r) => r[0]) }),
rows: list.map(([name, fact, fans]) => ({ name, fact: fact.includes('蓝 V') ? fact.replace('，蓝 V', '') : fact, v: fact.includes('蓝 V') ? 'inline' : 'none', since: g === 'lost' ? '' : (['河马写代码', '阿泽的相机', '林小满'].includes(name) ? '12月4日关注' : '11月8日前关注') + (g === 'fan' ? '你' : ''), fans, on: sel.includes(name), toggle: () => this.setState({ sel: sel.includes(name) ? sel.filter((x) => x !== name) : sel.length < cap ? [...sel, name] : sel }) })),
groups: Object.keys(D).map((k) => ({ label: D[k][0], count: D[k][1], on: k === g, line: k === g ? '${C.blue}' : 'transparent', fg: k === g ? '${C.blue}' : '${C.dim}', big: k === g ? '${C.blue}' : '${C.ink}', pick: () => this.setState({ g: k, sel: [] }) })) };`, "state = { g: 'fan', blue: '', cap: 15, sel: ['河马写代码', '阿泽的相机', '木木'] };"));

// 一个人：来往经过 + 备注 + 单个决定
const ev = (d, t, c = C.ink) => `<li style="display: grid; grid-template-columns: 92px minmax(0, 1fr); border-bottom: 1px solid ${C.rule}"><span style="padding: 10px 0 10px 20px; font-size: 13px; color: ${C.dim}; ${num}">${d}</span><span style="padding: 10px 20px 10px 16px; border-left: 4px double ${C.red}; color: ${c}; font-weight: ${c === C.ink ? 400 : 700}">${t}</span></li>`;
writeFileSync('project/Person.dc.html', page('一个人', 400, 860, panel(`
<header style="padding: 12px 20px 20px">${back('Main', '返回今日')}
<h1 style="color: ${C.name}; margin: 0; font-size: 28px; line-height: 1.2; font-weight: 700">老周聊产品</h1><p style="margin: 4px 0 0; font-size: 13px; color: ${C.dim}"><a href="https://x.com" style="color: ${C.blue}">@laozhou_demo</a>${fans('5,480')}</p>
<p style="margin: 16px 0 0; font-size: 16px; line-height: 1.5; font-weight: 700; color: ${C.ink}">12月4日发现 TA 走了，你还关注着 TA。<br>你刷到过 TA 回复你 1 次。</p></header>
<section style="background: ${C.sheet}; border-top: 1px solid ${C.rule}"><h2 style="margin: 0; padding: 8px 20px; font-size: 13px; font-weight: 500; color: ${C.dim}; background: ${C.hi}">来往经过</h2>
<ol style="margin: 0; padding: 0; list-style: none">${ev('12 月 4 日', 'TA 取关了你', C.red)}${ev('11 月 20 日', 'TA 回复了你')}${ev('11 月 9 日', 'TA 关注了你', C.blue)}${ev('11 月 8 日', '你关注了 TA', C.blue)}${ev('11 月 8 日', '往来簿第一次扫到 TA')}</ol></section>
<div style="padding: 16px 20px; display: flex; flex-direction: column; gap: 8px"><label for="note" style="font-weight: 700">备注，只有你看得到</label><textarea id="note" rows="3" style="box-sizing: border-box; width: 100%; padding: 12px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}; resize: none; line-height: 1.5">聊过 AI 写需求文档，约了年后再聊。</textarea></div>
<div style="display: flex; gap: 8px; padding: 0 20px">${btn('取关')}${btn('批量取关时跳过')}</div>`, 'Main')));

// 在火：本机记录的帖子，重点是还来不来得及跟
const hot = (title, who, state, c, facts) => `<li style="padding: 14px 20px; border-bottom: 1px solid ${C.rule}"><div style="display: flex; justify-content: space-between; gap: 12px; align-items: baseline"><span style="font-size: 13px"><strong style="color: ${C.name}">${who.split('，')[0]}</strong>${fans(who.split('，')[1].replace(' 粉丝', ''))}</span><span style="flex: none; font-weight: 700; color: ${c}">${state}</span></div><p style="margin: 4px 0 10px; font-size: 15px; color: ${C.ink}">${title}</p><p style="margin: 6px 0 0; font-size: 12px; color: ${C.dim}; ${num}">${facts}</p></li>`;
writeFileSync('project/Hot.dc.html', page('在火', 400, 860, panel(`
<header style="padding: 20px"><h1 style="color: ${C.ink}; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 700">在火</h1><p style="margin: 4px 0 0; font-size: 13px; color: ${C.dim}">来自你刷到的 386 条帖子，不是全站</p></header>
<label style="display: flex; align-items: center; gap: 8px; padding: 0 20px 12px"><input type="checkbox" checked="{{ true }}" style="width: 18px; height: 18px; margin: 0; accent-color: ${C.blue}">刷 X 时记下看到的帖子，只存本机</label>
<div style="display: flex; gap: 8px; padding: 0 20px 16px"><select aria-label="作者粉丝数" style="flex: 1; min-width: 0; height: 44px; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}"><option>跟我差不多大的号</option><option>所有账号</option></select><select aria-label="时间" style="flex: 1; min-width: 0; height: 44px; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}"><option>最近 24 小时</option><option>最近 3 天</option></select></div>
<ul style="margin: 0; padding: 0; list-style: none; background: ${C.sheet}; border-top: 1px solid ${C.rule}">
${hot('把三年的会议纪要喂给本地模型，它找出了我重复答应的 11 件事', '河马写代码，2,310 粉丝', '还在涨', C.blue, '5 小时，4.2 万曝光，收藏 610')}
${hot('做了一张表：独立开发者第一年的钱都花哪了', '小岛来信，1,260 粉丝', '快到头了', C.ink, '13 小时，7.8 万曝光，收藏 1,904')}
${hot('我用一个周末把书房改成了录音棚，总共 860 块', '周末木工，3,400 粉丝', '已经过了', C.dim, '22 小时，9.1 万曝光，收藏 730')}
${hot('别再收藏提示词了，说说我只留下的三条', 'Echo，690 粉丝', '还在涨', C.blue, '3 小时，1.6 万曝光，收藏 288')}
</ul>`, 'Hot')));

// 设置：赞赏码放在最底下
const band = (t) => `<h2 style="margin: 0; padding: 8px 20px; font-size: 13px; font-weight: 500; color: ${C.dim}; background: ${C.hi}; border-top: 1px solid ${C.rule}">${t}</h2>`;
const para = (t) => `<p style="margin: 0 0 8px">${t}</p>`;
writeFileSync('project/Settings.dc.html', page('设置', 400, 1560, panel(`
<header style="padding: 20px"><h1 style="color: ${C.ink}; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 700">设置</h1></header>
${band('语言（Language）')}<div style="padding: 16px 20px"><select aria-label="界面语言" style="height: 44px; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}"><option>跟随浏览器</option><option>简体中文</option><option>English</option></select></div>
${band('X 分析页')}<div style="padding: 16px 20px 8px"><label style="display: flex; align-items: center; gap: 8px; margin: 0 0 8px"><input type="checkbox" checked="{{ true }}" style="width: 18px; height: 18px; margin: 0; accent-color: ${C.blue}">把 X 自带的分析页显示成中文</label>${para('只换页面上的文字，不改数字。X 改版后可能有漏翻。')}</div>
${band('批量操作')}<div style="padding: 12px 20px 8px"><label style="display: block; margin: 0 0 8px">冷却时间 <input type="number" min="0" max="1440" value="30" style="width: 64px; height: 44px; box-sizing: border-box; padding: 0 8px; border: 1px solid ${C.edge}; border-radius: 4px; background: ${C.sheet}"> 分钟</label>${para('每批做完开始倒计时，结束前不能再批量回关或取关。填 0 就不冷却。')}${para('单次上限在名册底部改，回关和取关分开记，最多 200 个。')}${para('每个间隔 5 到 8 秒，每 15 分钟最多 15 个，满了自动等。X 一报错就停。')}${para('X 的规则不允许批量或自动关注、取关，做多了账号可能被限制。这些限速只能降低风险。')}${para('<strong>使用风险由你自己承担。账号被限制或封禁，与开发者无关。</strong>')}</div>
${band('数据')}<div style="padding: 12px 20px 16px">${para('名单、记录和备注只存在你的本地浏览器。删除扩展会一起删掉。清空后要重新同意使用条款才能用。')}${para('换电脑或重装前，先导出一份备份。备份文件没有加密，里面有你的名单和备注，自己收好。')}<div style="display: flex; gap: 8px; margin-bottom: 12px">${btn('导出备份')}${btn('从备份恢复')}</div>${btn('清空本机数据')}</div>
${band('赞赏（工具永久免费使用，赞赏随缘）')}<div style="padding: 12px 20px">${para('赏口猫粮，随缘就好')}<img src="data:image/png;base64,${readFileSync('../src/reward.png', 'base64')}" alt="作者的赞赏码，用手机扫码" style="display: block; width: 240px; height: 240px"></div>
${band('反馈与建议')}<div style="padding: 16px 20px 8px">${para('用着有问题，或者想要什么功能，发邮件给我：<br><a href="mailto:mail@liqq.me">mail@liqq.me</a>')}</div>
${band('开源')}<div style="padding: 16px 20px 8px">${para('代码全部公开，怎么读数据、存了什么，都能自己查。用着顺手，欢迎点个 Star。<br><a href="https://github.com/lqqk7/wanglaibu">github.com/lqqk7/wanglaibu</a>')}</div>`, 'Settings', 1560)));

// 统计：粉丝曲线、点开那天、一周小结图、走了又回来
const pts = [1706, 1712, 1709, 1731, 1748, 1744, 1779, 1802, 1825, 1836, 1839, 1840, 1842];
const xy = pts.map((n, i) => [56 + i * 27, Math.round(142 - ((n - 1700) / 150) * 130)]);
const bounce = (n, f, t, now) => `<li style="display: flex; justify-content: space-between; gap: 12px; padding: 9px 20px; border-bottom: 1px solid ${C.rule}"><span><a href="Person.dc.html" style="display: block; font-size: 15px; font-weight: 700; color: ${C.name}; text-decoration: none">${n}</a><span style="font-size: 12px; color: ${C.dim}">${t}</span></span><span style="text-align: right"><span style="display: block; font-weight: 600; color: ${C.fans}">${f} 粉丝</span><span style="font-size: 12px; color: ${C.dim}">${now}</span></span></li>`;
writeFileSync('project/Stats.dc.html', page('统计', 400, 1200, panel(`
<header style="padding: 20px"><h1 style="color: ${C.ink}; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 700">统计</h1></header>
${band('粉丝总数')}<div style="padding: 12px 0 0; background: ${C.sheet}"><p style="margin: 0; padding: 0 20px 8px; color: ${C.dim}"><strong style="font-size: 24px; color: ${C.fans}; ${num}">1,842</strong> 12月4日，比 12月3日多 2</p>
<svg viewBox="0 0 400 168" role="img" aria-label="粉丝总数从 1,706 涨到 1,842" style="display: block; width: 400px; height: 168px; font-size: 12px; fill: ${C.dim}">${[1700, 1750, 1800, 1850].map((n, i) => `<line x1="56" x2="380" y1="${142 - i * 43.3}" y2="${142 - i * 43.3}" stroke="${C.rule}"></line><text x="48" y="${146 - i * 43.3}" text-anchor="end">${n.toLocaleString('en')}</text>`).join('')}<text x="56" y="162">10月24日</text><text x="380" y="162" text-anchor="end">12月4日</text><line x1="380" x2="380" y1="12" y2="142" stroke="${C.edge}"></line><path d="M${xy.map((p) => p.join(' ')).join('L')}" fill="none" stroke="${C.blue}" stroke-width="2"></path><circle cx="380" cy="${xy.at(-1)[1]}" r="5" fill="${C.blue}"></circle></svg></div>
${day('12 月 4 日', [['南山有鹿', '你也关注了 TA'], ['河马写代码', '你没关注 TA'], ['阿泽的相机', '你没关注 TA'], ['Momo', '隔了 41 天又回来']], [['老周聊产品', '你还关注着 TA'], ['夜航船', '待下次扫描确认', 1]])}
${band('最近 7 天小结')}<div style="padding: 16px 20px"><div style="box-sizing: border-box; width: 360px; height: 202px; border: 1px solid ${C.rule}; background: ${C.sheet}; color: ${C.ink}"><div style="display: flex; justify-content: space-between; align-items: center; height: 36px; padding: 0 18px; background: ${C.ink}; color: ${C.sheet}"><strong>这一周，谁来谁走</strong><span style="font-size: 11px">11月28日 — 12月4日</span></div><div style="display: grid; grid-template-columns: 1fr 1fr; height: 112px; border-bottom: 1px solid ${C.rule}"><div style="padding: 10px 18px"><strong>来了</strong><div style="font-size: 56px; line-height: 1.2; font-weight: 700; color: ${C.blue}">6</div></div><div style="padding: 10px 18px; border-left: 4px double ${C.red}"><strong>走了</strong><div style="font-size: 56px; line-height: 1.2; font-weight: 700; color: ${C.red}">3</div></div></div><div style="display: flex; justify-content: space-between; padding: 6px 18px; font-size: 12px"><strong>现在 1,842 粉丝<br>林小满回我最多，3 次</strong><span style="align-self: end; color: ${C.dim}">往来簿 for X</span></div></div>
<div style="display: flex; gap: 8px; margin-top: 12px">${btn('复制图片')}${btn('下载图片')}</div></div>
${band('走了又回来')}<ul style="margin: 0; padding: 0; list-style: none; background: ${C.sheet}">${bounce('数码阿强', '48,200', '走了 2 次，回来 1 次', '现在没关注你')}${bounce('Momo', '820', '走了 1 次，回来 1 次', '现在关注着你')}</ul>`, 'Stats', 1200)));

// 首次打开：数据说明，同意后才有底部导航
const say = (t, d) => para(`<strong style="color: ${C.ink}">${t}：</strong>${d}`);
writeFileSync('project/Consent.dc.html', page('首次打开', 400, 960, panel(`
<header style="padding: 16px 20px 20px"><h1 style="color: ${C.ink}; margin: 0; font-size: 28px; line-height: 1.2; font-weight: 700">使用条款与数据说明</h1></header>
${band('数据范围')}<div style="padding: 16px 20px 8px">${say('你的 X 账号', '账号编号、用户名、关注数和粉丝数。')}${say('关注和粉丝名单', '对方的用户名、昵称、头像地址、简介、粉丝数等公开资料，还有你们谁关注了谁。')}${say('来往记录', '谁来了、谁走了，你在这里点的关注和取关，还有你写的备注。')}${say('刷到的帖子和收到的回复', '默认不记，在「在火」里打开才记。')}</div>
${band('数据用途')}<div style="padding: 16px 20px 8px">${para('只用来显示名单、关注变化、来往经过和帖子热度。扫描、关注和取关时，会用你当前的 X 登录状态向 X 发请求。不读密码和私信。')}</div>
${band('数据存放')}<div style="padding: 16px 20px 8px">${para('数据只存在你的本地浏览器，不传给开发者，也不给第三方。在设置里点「清空本机数据」，会全部删除并撤回同意。')}</div>
${band('使用风险')}<div style="padding: 16px 20px 8px">${para('X 的规则不允许批量或自动关注、取关，做多了账号可能被限制或封禁。')}${para('使用风险由你自己承担。账号被限制或封禁，与开发者无关。')}</div>
<div style="padding: 16px 20px"><a href="Main.dc.html" style="display: inline-flex; align-items: center; height: 44px; box-sizing: border-box; padding: 0 16px; border-radius: 4px; background: ${C.blue}; color: ${C.sheet}; font-weight: 700; text-decoration: none">同意并开始使用</a><p style="margin: 8px 0 0; font-size: 13px; color: ${C.dim}">不同意就关掉侧边栏，往来簿不会读取你的 X 数据。</p></div>`, 'none', 960).replace(/<nav[\s\S]*<\/nav>/, '')));

const names = { Main: '今日', Roster: '名册', Person: '一个人', Stats: '统计', Hot: '在火', Settings: '设置', Consent: '首次打开' };
const boards = {};
Object.keys(names).forEach((k, i) => { boards[k + '.dc.html'] = { x: i * 480, y: 0, w: 400, h: k === 'Settings' ? 1560 : k === 'Stats' ? 1200 : k === 'Consent' ? 960 : 860, title: names[k], is_interactive: true }; });
writeFileSync('project/canvas.json', JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: '2026-12-04T14:04:16.047Z' }, title: '往来簿 for X · UI 设计', launch: { view: 'canvas' }, pages: [], boards, order: Object.keys(boards),
  notes: { t1: { x: 0, y: -300, text: '往来簿：浏览器侧边栏', kind: 'title1', maxW: 2800 }, n1: { x: 0, y: 940, w: 320, text: '画面里的账号、帖子和数字都是示例，不是真实数据。' } }, designSystems: [] }, null, 1));
