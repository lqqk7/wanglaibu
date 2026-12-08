// 界面语言。代码里写中文原文，英文从这张表里查；缺一条，单元测试就不过。
const s = (n, one, many = one + 's') => `${n} ${Number(n) === 1 ? one : many}`;
const done = { follow: 'Followed', unfollow: 'Unfollowed' };

export const EN = {
  // 通用
  '往来簿': 'Wanglaibu', '，': ', ', '；': '; ', '、': ', ', '。': '.', '停止': 'Stop', '取消': 'Cancel', '进度': 'Progress', '主导航': 'Main navigation', '设置': 'Settings', '今日': 'Today', '名册': 'People', '在火': 'Hot', '← 返回': '← Back', '← 返回今日': '← Back to Today', '← 返回名册': '← Back to People', '← 返回设置': '← Back to Settings',
  '{n} 粉丝': ({ n }) => `${n} ${n === '1' ? 'follower' : 'followers'}`, '蓝 V': 'Verified', '非蓝 V': 'Not verified',
  '{n} 分钟': '{n} min', '{n} 秒': '{n} sec', '{n} 小时': ({ n }) => s(n, 'hour'), '{n} 天': ({ n }) => s(n, 'day'),

  // 数据说明
  '使用条款与数据说明': 'Terms and data use',
  '数据范围': 'Data covered',
  '你的 X 账号：': 'Your X account: ', '账号编号、用户名、关注数和粉丝数。': 'account ID, username, and following and follower counts.',
  '关注和粉丝名单：': 'Following and follower lists: ', '对方的用户名、昵称、头像地址、简介、粉丝数等公开资料，还有你们谁关注了谁。': 'public profile details such as username, display name, avatar address, bio and follower count, plus who follows whom.',
  '来往记录：': 'History: ', '谁来了、谁走了，你在这里点的关注和取关，还有你写的备注。': 'who followed or unfollowed you, follows and unfollows you make here, and your notes.',
  '刷到的帖子和收到的回复：': 'Posts you see and replies you get: ', '默认不记，在「在火」里打开才记。': 'off by default. Saved only after you turn it on in Hot.',
  '数据用途': 'How data is used', '只用来显示名单、关注变化、来往经过、每日数据、帖子热度、回复上下文和帖子上的关注关系。扫描、更新数据、翻列表、关注和取关（包括你开启的睡眠挂机），以及在通知页补回复上下文时，会用你当前的 X 登录状态向 X 发请求。不读密码和私信。': 'Only to show your lists, follower changes, history, how posts are trending, what replies are answering and your relationship with post authors. Scans, data updates, list reads, follows and unfollows (including Sleep mode when you turn it on) and reply context on the Notifications page send requests to X using your current X session. Passwords and direct messages are never read.',
  '数据存放': 'Data storage', '数据只存在你的本地浏览器，不传给开发者，也不给第三方。在设置里点「清空本机数据」，会全部删除并撤回同意。': 'Data stays in your local browser. Nothing goes to the developer or third parties. “Clear local data” in Settings deletes everything and withdraws your consent.',
  '使用风险': 'Risk', 'X 的规则不允许批量或自动关注、取关，做多了账号可能被限制或封禁。': 'X’s rules do not allow bulk or automated follows and unfollows. Overuse may get your account limited or suspended.',
  '同意并开始使用': 'Agree and start', '不同意就关掉侧边栏，往来簿不会读取你的 X 数据。': 'If you do not agree, close the side panel. Wanglaibu will not read your X data.',

  // 连接和扫描
  '正在连接 X…': 'Connecting to X…', '还没打开 X': 'X is not open', 'X 还没登录': 'Not signed in to X', 'X 页面需要刷新一次': 'The X page needs a refresh', '打开 X': 'Open X', '去登录': 'Sign in', '刷新 X 页面': 'Refresh X',
  '开始扫描': 'Start scan', '再扫一次': 'Scan again', '{t} 扫过': 'Scanned {t}',
  '扫描正在关注': 'Scanning following', '扫描粉丝': 'Scanning followers', '扫描新粉丝': 'Scanning new followers', '快速扫描': 'Quick scan', '完整扫描': 'Full scan', '快速扫描完成。': 'Quick scan complete. ', '粉丝列表没翻够，新粉丝可能漏了': 'Not enough of the follower list was read, so new followers may be missing', '正在关注': 'Following', '粉丝': 'Followers', '，X 限流，约 {t}后继续': ', limited by X, resuming in about {t}', '正在停止…': 'Stopping…',
  'X 页面没有响应': 'The X page did not respond', 'X 页面刷新或关闭了': 'The X page was refreshed or closed', '没读到你的用户名，等 X 页面加载完再试': 'Could not read your username. Wait for X to finish loading and try again',
  '读取「正在关注」失败：{e}': 'Could not read Following: {e}', '读取粉丝失败：{e}': 'Could not read followers: {e}', '「正在关注」没扫全': 'Following was not fully scanned', '打不开粉丝页，「正在关注」的结果已保存': 'Could not open your followers page. Following results are saved',
  '没读到粉丝总数，没法核对扫没扫全，这次只更新能确定的': 'Could not read your follower total to check the scan, so only confirmed changes were updated',
  '粉丝没扫全（{n}），这次只更新能确定的': 'Followers were not fully scanned ({n}), so only confirmed changes were updated',
  '已停止。': 'Stopped. ', '扫描完成。': 'Scan complete. ', '现状已记下，下次扫描起能看到谁来了、谁走了。': 'Your starting point is saved. The next scan will show who came and went. ',
  '找不到接口编号': 'X endpoint not found', 'X 返回 {n}': 'X returned {n}', '网络请求失败': 'network request failed', 'X 重复返回同一页': 'X returned the same page twice', '已经有一个扫描在跑': 'a scan is already running', 'X 登录账号变了，请重新扫描': 'the signed-in X account changed, scan again',

  '扫描时让这个 X 页面一直露在屏幕上：别切标签页，别最小化窗口，也别关侧边栏。': 'Keep this X page on screen while scanning. Don’t switch tabs, minimize the window or close the side panel.',
  '，已暂停，切回 X 页面就继续': ', paused. Go back to the X page to continue',

  // 每日数据
  '每日数据': 'Daily numbers', '更新数据': 'Update', '复制文字': 'Copy text', '战报': 'daily', '这些数怎么算的': 'How these are calculated',
  '点「更新数据」，会依次打开 X 的分析页和创作者页，读完回到原来的页面。只读你自己的数据，只存本机。分析页要开通 X Premium 才有。': '“Update” opens X’s Analytics and creator pages in turn, then returns to where you were. It reads only your own numbers and keeps them on this device. Analytics requires X Premium.',
  '发帖含引用，回复是你回别人的。涨粉是新关注减取关。前几项和 X 分析页一样，按 UTC 日期算，北京时间早上 8 点换天。': 'Posts include quotes. Replies are the ones you sent. Net follows are new follows minus unfollows. Like X Analytics, days follow UTC.',
  '有效曝光是蓝 V 用户在首页看到你帖子的次数，回复不算，也就是创作者收益要满 50 万的那个数。X 只给 90 天累计，往来簿拿两次更新相减，得出新增。': 'Qualified views are times verified users saw your posts in their Home timeline, not counting replies. This is the number that must reach 500K for creator payouts. X only gives a 90-day total, so Wanglaibu subtracts one update from the next.',
  '转化率 = 新增有效曝光 ÷ 同期总曝光。X 给的累计数只精确到百位左右，所以是约数。每天换天前更新一次最准。': 'Qualified rate = new qualified views ÷ all views in the same period. X rounds the total to about the nearest hundred, so this is approximate. It is most accurate if you update shortly before the day ends.',
  '蓝 V 占比 = 蓝 V 用户带来的曝光 ÷ 总曝光，X 要晚一两天才给。': 'Verified share = views from verified users ÷ all views. X provides it a day or two late.',
  '每日数据：': 'Daily numbers: ', '你每天的发帖、回复、曝光、涨粉和有效曝光。在「统计」里点「更新数据」才读。': 'your daily posts, replies, views, net follows and qualified views. Read only when you select “Update” in Stats.',
  '正在读 X 分析页': 'Reading X Analytics', '正在读创作者页': 'Reading the creator page',
  '没读到 X 分析页的数据。分析页要开通 X Premium 才有；已经开通的话，等一会儿再试': 'Could not read X Analytics. It requires X Premium. If you have it, try again in a moment',
  '已更新': 'Updated', '已更新。没读到有效曝光，这次算不了转化率': 'Updated. Qualified views were not found, so there is no rate this time', '已更新。有效曝光从今天开始记，明天再更新就有转化率': 'Updated. Qualified views are tracked from today. Update again tomorrow to see the rate',
  '今天发了多少、回了多少、转化率多少，更新一次就知道。': 'Update to see today’s posts, replies and qualified rate.',
  '约 {n}': '~{n}', '{t} 更新': 'Updated {t}', '有效曝光从 {t} 算起': 'Qualified views since {t}',
  '发帖': 'Posts', '回复': 'Replies', '涨粉': 'Net follows', '曝光': 'Views', '有效曝光': 'Qualified', '转化率': 'Rate', '日期': 'Date', '发帖/回复': 'Posts / replies', '蓝 V 占比': 'Verified share',
  '{d} X 战报': 'My X numbers, {d}', '发帖 {a}，回复 {b}': 'Posts {a}, replies {b}', '曝光 {n}': 'Views {n}', '涨粉 {n}（新关注 {a}，取关 {b}）': 'Net follows {n} ({a} new, {b} left)', '，现在 {n} 粉丝': ', {n} followers now', '近 {d} 天：发帖 {a}，回复 {b}，曝光 {c}，涨粉 {e}': 'Past {d} days: posts {a}, replies {b}, views {c}, net follows {e}', '，蓝 V 占比 {n}': ', verified share {n}', '近 {d} 天共 {n}': '{n} in the past {d} days', '90 天有效曝光 {n}，50 万完成 {p}': '90-day qualified views {n}, {p} of 500K', '有效曝光约 {n}': 'Qualified views ~{n}', '，转化率约 {n}': ', rate ~{n}',
  '战报已复制，去 X 发帖框里粘贴': 'Copied. Paste it into a post on X', '复制失败，再点一次试试': 'Copy failed. Try again',

  // 关注和取关
  '回关': 'Follow back', '取关': 'Unfollow', '关注': 'Follow',
  '连不上 X 页面，先打开或刷新一下 X': 'Cannot reach X. Open or refresh the X page first', '先打开 X': 'Open X first',
  '还在冷却，{t} 后才能批量操作': 'Cooling down. Batch actions are available in {t}', '，15 分钟内满 {n} 次了，约 {t}后继续': ', reached {n} actions in 15 min, resuming in about {t}',
  '遇到错误，已停下。': 'Stopped after an error. ', '{verb}成功 {n} 个': ({ action, n }) => `${done[action]} ${s(n, 'account')}`, '，失败 {n} 个（{list}）': ', {n} failed ({list})', '{who}：{e}': '{who}: {e}',
  '{verb} {n} 个账号？': ({ verb, n }) => `${verb} ${s(n, 'account')}?`, ' 等': ' and more',
  '大约要 {n} 分钟，期间别关侧边栏和 X 页面，中途可以停。': 'Takes about {n} min. Keep the side panel and X page open. You can stop at any time.', '做完冷却 {n} 分钟。': ' A {n} min cooldown follows.',
  'X 不允许批量操作，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。': 'X does not allow bulk actions. Overuse may get your account limited or suspended. You use this at your own risk, and the developer is not liable.',

  // 今日
  '隔了 {n} 天又回来': ({ n }) => `Back after ${s(n, 'day')}`, '你也关注了 TA': 'You follow them', '你没关注 TA': 'You don’t follow them', '待下次扫描确认': 'Next scan will confirm', '账号被 X 限制了': 'Limited by X', '你还关注着 TA': 'You still follow them',
  '这 7 天有 {n} 个新粉丝你没关注': ({ n }) => `${s(n, 'new follower')} in 7 days to follow back`, '去看看': 'View',
  '有 {n} 人走了，快速扫描认不出是谁': ({ n }) => `${n} left, but a quick scan can’t tell who`, '粉丝总数多了 {n} 人，快速扫描没找到': ({ n }) => `${s(n, 'new follower')} not found by the quick scan`,
  '{n} 个人关注满 7 天还没回关': ({ n }) => `${s(n, 'person', 'people')} you followed 7+ days ago ${Number(n) === 1 ? 'hasn’t' : 'haven’t'} followed back`,
  '{name} 关注你满 {n} 天': '{name} has followed you for {n} days', '{name} 关注你满 {n} 年': ({ name, n }) => `${name} has followed you for ${s(n, 'year')}`,
  '连上 X 后开始扫描。': 'Connect to X, then start a scan.', '第一次扫描先记下现状。下次扫描起，这里会写谁来了、谁走了。': 'The first scan saves your starting point. After the next one, this page shows who came and who left.', '扫过了，还没有人来，也没有人走。': 'Scanned. Nobody has come or left yet.',
  '来了': 'New', '走了': 'Left', '{d}，今天': '{d}, today', '看更早的': 'Show earlier',

  // 名册
  '取关了我': 'Unfollowed me', '没回关我': 'Don’t follow me', '我没回关': 'I don’t follow', '互相关注': 'Mutual',
  '导出 CSV': 'Export CSV', '按关系筛选': 'Filter by relationship', '搜昵称或用户名': 'Search name or username', '蓝 V 筛选': 'Verification filter', '全部': 'All', '关注多久': 'Followed for', '不限时长': 'Any length', '满 3 天': '3+ days', '满 7 天': '7+ days', '满 14 天': '14+ days', '满 30 天': '30+ days', '排序': 'Sort', '最近的在前': 'Newest first', '最近的在后': 'Oldest first', '粉丝多的在前': 'Most followers', '粉丝少的在前': 'Fewest followers',
  '{d}走的': 'Left {d}', '待确认': 'unconfirmed', '批量跳过': 'skipped in batches',
  '{d}关注': 'Followed {d}', '{d}前关注': 'Followed before {d}', '{d}关注你': 'Followed you {d}', '{d}前关注你': 'Followed you before {d}',
  '选中 {name}': 'Select {name}', '单次上限是 {n} 个，要多选先在底部改大': 'The batch limit is {n}. Raise it below to select more', '单次上限': 'Batch limit', '选前 {n} 个': 'Select {n}', '冷却中 {t}': 'Cooldown {t}', '{verb}选中': '{verb}', '{verb}选中 {n} 个': '{verb} {n}',
  '粉丝列表没扫全，这里可能少人。': 'Followers were not fully scanned, so some people may be missing.', '「正在关注」没扫全，这里可能少人。': 'Following was not fully scanned, so some people may be missing.', '先回「今日」扫描一次。': 'Run a scan from Today first.', '没有符合筛选的账号。': 'No accounts match these filters.', '没有人。': 'Nobody here.', '再显示 100 个': 'Show 100 more',
  '单次上限填 1 到 {max} 的整数，已改成 {n}': 'The batch limit must be a whole number from 1 to {max}. Changed to {n}', '这个名单里没有能操作的账号': 'No accounts in this list can be selected',
  '用户名': 'Username', '昵称': 'Name', '蓝V': 'Verified', '简介': 'Bio', '备注': 'Note', '主页': 'Profile', '是': 'Yes', '否': 'No',

  // 个人页
  '{d}发现 TA 走了': 'Found to have left on {d}', '，待下次扫描确认': ', to be confirmed by the next scan', '，你还关注着 TA。': '. You still follow them.',
  '你们互相关注。': 'You follow each other.', 'TA 关注了你，你的关注申请等对方通过。': 'They follow you. Your follow request is pending.', 'TA 关注了你，你没关注 TA。': 'They follow you. You don’t follow them.', '你关注了 TA，TA 没关注你。': 'You follow them. They don’t follow you.', '你们没有互相关注。': 'You don’t follow each other.',
  'TA 关注了你': 'Followed you', 'TA 从粉丝列表里不见了': 'Missing from your followers', 'TA 取关了你': 'Unfollowed you', '你关注了 TA': 'You followed them', '你取关了 TA': 'You unfollowed them', 'TA 回复了你': 'Replied to you', '往来簿第一次扫到 TA': 'First seen by Wanglaibu',
  '你刷到过 TA 回复你 {n} 次。': ({ n }) => `You have seen ${s(n, 'reply', 'replies')} from them.`,
  '来往经过': 'History', '备注，只有你看得到': 'Note, visible only to you', '批量取关不再跳过': 'Stop skipping in batches', '批量取关时跳过': 'Skip in batch unfollows',

  // 统计
  '统计': 'Stats', '← 返回统计': '← Back to Stats', '粉丝总数': 'Total followers', '最近 7 天小结': 'Past 7 days', '走了又回来': 'Left and came back',
  '已经记下第一天：{n} 粉丝。换一天再扫一次，就能画出曲线。': 'First day saved: {n} followers. Scan again on another day to draw the chart.', '扫描后开始记粉丝总数，一天记一次。': 'Your follower total is saved once a day, starting with your first scan.',
  '粉丝总数，左右方向键选日子': 'Total followers. Use the left and right arrow keys to pick a day', '第一次记录': 'first record', '比 {d}多 {n}': 'up {n} from {d}', '比 {d}少 {n}': 'down {n} from {d}', '和 {d}一样': 'same as {d}', '展开这天全部': 'Show everyone that day', '这天没有记到谁来谁走。': 'No one was recorded coming or leaving that day.',
  '完整扫描一次后才有小结。': 'Available after one full scan.', '这一周，谁来谁走': 'My week on X', '现在 {n} 粉丝': '{n} followers now', '回我最多：{who}，{n} 次': ({ who, n }) => `Most replies: ${who}, ${s(n, 'reply', 'replies')}`, '往来簿 for X': 'Wanglaibu for X', '最近 7 天：来了 {a} 人，走了 {b} 人': 'Past 7 days: {a} new, {b} left',
  '复制图片': 'Copy image', '下载图片': 'Download image', '图片已复制，去 X 发帖框里粘贴': 'Image copied. Paste it into a post on X', '复制失败，用「下载图片」吧': 'Could not copy. Use “Download image” instead',
  '走了 {n} 次，回来 {m} 次': 'Left {n}×, came back {m}×', '现在关注着你': 'Follows you now', '现在没关注你': 'Not following now', '还没有走了又回来的人。': 'Nobody has left and come back yet.',

  // 在火
  '还在涨': 'Rising', '快到头了': 'Peaking', '已经过了': 'Faded', '再刷到一次才能判断': 'Needs another view', '{t}前{trend}': '{trend} {t} ago',
  '刷 X 时记下看到的帖子，只存本机，保留 30 天': 'Save posts I see on X, on this device only, for 30 days', '作者粉丝数': 'Author’s followers', '所有账号': 'All accounts', '和我差不多大的号': 'About my size', '时间': 'Time', '24 小时内': '24 hours', '3 天内': '3 days', '7 天内': '7 days', '曝光最高': 'Most views', '收藏最多': 'Most bookmarks', '涨得最快': 'Fastest', '比平时火': 'Above usual', '回复': 'Replies', '回没回过都看': 'Replied or not', '我还没回复的': 'Not replied yet',
  '盯一个列表': 'Watch a list', '翻一遍': 'Read list', '在 X 上建一个列表，放进你想盯的号，把链接贴在这里。点「翻一遍」会打开这个列表往下翻，最多十几屏，翻到一周前就停，读完回到原来的页面。': 'Make a list on X with the accounts you want to watch and paste its link here. “Read list” opens the list and scrolls up to about 15 screens, stopping at posts a week old, then returns to your page.',
  '贴一个 X 列表的链接，像 x.com/i/lists/123456': 'Paste an X list link, like x.com/i/lists/123456', '先勾选上面的记录开关，再翻列表': 'Tick the box above before reading a list', '先勾选记录开关': 'Turn on saving posts first',
  '正在翻列表': 'Reading list', '打不开这个列表': 'Could not open this list', '翻列表失败：{e}': 'Could not read the list: {e}', '列表翻完了，读到 {n} 条帖子': ({ n }) => `Done. Read ${s(n, 'post')} from the list`,
  '。只排刷到过 3 条以上的作者': '. Only authors with 3+ saved posts', '，是平时的 {n} 倍': ', {n}× their usual', '，你回复过': ', you replied', '同一个作者刷到 3 条以上才能比，再多刷一会儿。': 'Needs 3+ posts from the same author. Browse a bit more.',
  '来自你刷到的 {n} 条帖子，不是全站': ({ n }) => `From ${s(n, 'post')} you have seen, not all of X`, '。只看 {n} 粉以下': '. Authors under {n} followers',
  '发了 {t}，{views} 曝光，{saves} 收藏': '{t} old, {views} views, {saves} bookmarks', '看原帖': 'Open post', '去 X 上刷一会儿再回来看。': 'Browse X for a while, then come back.', '先勾选上面的记录开关，再去刷 X。': 'Tick the box above, then browse X.',
  // 设置
  '语言（Language）': 'Language（语言）', '界面语言': 'Display language', '跟随浏览器': 'Same as browser', '简体中文': '简体中文',
  '移出': 'Remove', '移出 {name}': 'Remove {name}', '还没有。在个人页点「批量取关时跳过」，就会加到这里。': 'Nobody yet. Use “Skip in batch unfollows” on a person’s page to add them.',
  '扫描': 'Scan', '扫描冷却时间': 'Scan cooldown', 
  '冷却 {t}': 'Wait {t}', '还在冷却，{t} 后才能扫描': 'Cooling down. You can scan again in {t}',
  '批量操作': 'Batch actions', '冷却时间': 'Cooldown', '分钟': 'minutes', 
  '单次上限在名册底部改，回关和取关分开记，最多 200 个。': 'Change the batch limit at the bottom of People. Follow back and unfollow have separate limits, up to 200.', '每个间隔 5 到 8 秒，每 15 分钟最多 15 个，满了自动等。X 一报错就停。': 'Actions run 5 to 8 seconds apart, up to 15 every 15 minutes, then wait. Any error from X stops the batch.',
  '使用风险由你自己承担。账号被限制或封禁，与开发者无关。': 'You use this at your own risk. The developer is not liable if your account is limited or suspended.',
  '数据': 'Data', '清空本机数据': 'Clear local data',
  '冷却时间填 0 到 {max} 的整数，已改成 {n}': 'The cooldown must be a whole number from 0 to {max}. Changed to {n}',
  '导出备份': 'Export backup', '从备份恢复': 'Restore backup', '备份': 'backup',
  '还没有数据可以备份，先扫描一次': 'Nothing to back up yet. Run a scan first', '备份已下载': 'Backup downloaded', '这不是往来簿的备份文件，或者文件坏了': 'This is not a Wanglaibu backup, or the file is damaged',
  '从备份恢复？': 'Restore from backup?', '备份时间 {t}，有 {n} 个账号的记录。这些账号现在的名单、来往记录和备注会被备份替换，刷到的帖子会合并。': ({ t, n }) => `Backed up ${t}, with records for ${s(n, 'account')}. Current lists, history and notes for ${Number(n) === 1 ? 'that account' : 'those accounts'} will be replaced. Saved posts will be merged.`, '恢复': 'Restore', '恢复好了': 'Restored',
  '清空本机数据？': 'Clear local data?', '名单、来往记录、备注、设置和刷到的帖子都会删除，不能恢复。': 'Lists, history, notes, settings and saved posts will be deleted. This cannot be undone.', '清空': 'Clear', '已清空': 'Cleared',
  "开始后每隔 30 到 60 分钟自动扫描一次，先回关没回关的蓝 V，回关完再取关没回关你的人（{d}），每轮最多 {n} 个。": "Every 30 to 60 minutes it scans, follows back blue-check followers first, then unfollows people who don’t follow you back ({d}). At most {n} per round.", "关注满 {n} 天的": "followed {n}+ days ago", "不限关注时长": "any follow age", "挂机期间：电脑保持唤醒，别合盖、别休眠；浏览器别关；X 页面别动，别切标签页、别最小化窗口，侧边栏也别关。": "While it runs: keep the computer awake (don’t close the lid or let it sleep), keep the browser open, and leave the X page alone. Don’t switch tabs, minimize the window or close the side panel.", "X 不允许自动关注、取关，做多了账号可能被限制或封禁。风险由你自己承担，与开发者无关。": "X doesn’t allow automated follows or unfollows. Doing too many can get your account limited or suspended. You use this at your own risk; the developer is not responsible.", "开始睡眠挂机？": "Start Sleep mode?", "开始挂机": "Start", "睡眠挂机已开始。": "Sleep mode started.", "连续两轮连不上 X 页面，挂机已停止。": "Couldn’t reach the X page two rounds in a row. Sleep mode stopped.", "X 账号换了，挂机已停止。": "The X account changed. Sleep mode stopped.", "已停止，挂机也停了。": "Stopped. Sleep mode stopped too.", "连续两轮扫描失败，挂机已停止。": "Scans failed two rounds in a row. Sleep mode stopped.", "这一轮没有要回关或取关的人": "Nobody to follow back or unfollow this round", "批量冷却还没结束，下一轮再做": "Bulk cooldown isn’t over. Will act next round", "X 报错，挂机已停止：": "X returned an error. Sleep mode stopped: ", "上一轮回关 {a} 个、取关 {b} 个；没回关的蓝 V 还剩 {c} 个，待取关还剩 {d} 个": "Last round: followed back {a}, unfollowed {b}. Blue checks left: {c}, to unfollow: {d}", "连续两轮出错，挂机已停止。": "Errors two rounds in a row. Sleep mode stopped.", "睡眠挂机中": "Sleep mode on", "这一轮正在进行": "this round is running", "{t} 后开始下一轮": "next round in {t}", "挂机已停止。": "Sleep mode stopped.", "停止挂机": "Stop", "睡眠挂机": "Sleep mode", "取关门槛": "Unfollow after", "关注满 3 天还没回关": "3 days without a follow-back", "关注满 5 天还没回关": "5 days without a follow-back", "关注满 7 天还没回关": "7 days without a follow-back", "只要没回关就取关": "Any time without a follow-back", 
  "别人隔了很久回你一句、看不出在接哪句话时打开。": "Turn this on when someone replies long after and you can’t tell what they’re answering.", "会向 X 读取被回复的帖子，往上找两层，只在当前页面临时记着，不保存。": "It reads the replied-to posts from X, up to two levels, and keeps them only while the page is open. Nothing is saved.", "这里的人，批量取关和睡眠挂机都不会取关。": "People here are never unfollowed by batch unfollows or Sleep mode.", "💡 默认 15 分钟，改得太低容易触发 X 限速。": "💡 Default is 15 minutes. Going too low can trigger X’s rate limits.", "扫完开始倒计时，结束前不能再扫。": "The countdown starts after a scan. You can’t scan again until it ends.", "快速扫描后人数对不上，可以马上接一次完整扫描。": "If a quick scan doesn’t add up, you can run a full scan right away.", "填 0 就不冷却，改了马上生效。": "Enter 0 for no cooldown. Changes apply right away.", "X 每 15 分钟只让读一定页数，扫得太勤会中途停下来等，往来簿会自动接着扫。": "X only allows so many pages every 15 minutes. Scan too often and it pauses midway, then Wanglaibu picks up again on its own.", "💡 默认 30 分钟，改得太低容易触发 X 限速。": "💡 Default is 30 minutes. Going too low can trigger X’s rate limits.", "每批做完开始倒计时，结束前不能再批量回关或取关。填 0 就不冷却，改动从下一批起算。": "The countdown starts after each batch. No batch follow backs or unfollows until it ends. Enter 0 for no cooldown. Changes apply from the next batch.", "⚠️ X 的规则不允许批量或自动关注、取关，做多了账号可能被限制或封禁。限速只能降低风险，使用风险由你自己承担，与开发者无关。": "⚠️ X’s rules don’t allow bulk or automated follows and unfollows. Doing too many can get your account limited or suspended. The limits only reduce the risk. You use this at your own risk; the developer is not responsible.", "侧边栏开着时，每隔 30 到 60 分钟（随机）自动跑一轮：": "While the side panel is open, it runs one round every 30 to 60 minutes (random):", "平时快速扫描；人数对不上，或距上次完整扫描超过 4 小时，才完整扫描。": "Quick scans normally. A full scan only when the numbers don’t match or the last full scan was over 4 hours ago.", "先回关「我没回关」里的蓝 V。": "First follow back blue-check accounts in “I don’t follow”.", "蓝 V 这一轮能回关完，剩下的名额取关「没回关我」的人，不分是不是蓝 V，最早关注的先取关。": "If all blue checks can be followed back this round, the rest of the round unfollows people in “Don’t follow me”, blue check or not, oldest follows first.", "🔢 一轮共 15 个。限速和批量冷却照旧，X 一报错就停。": "🔢 15 actions per round. Rate limits and batch cooldown still apply, and any X error stops it.", "你取关过的人不会被关回来。": "People you unfollowed won’t be followed again.", "跳过名单里的人不会被取关。": "People on the skip list won’t be unfollowed.", "💻 挂机期间：电脑保持唤醒，浏览器别关，X 页面别动，侧边栏也别关。关掉侧边栏挂机就停。": "💻 While it runs: keep the computer awake, the browser open, the X page untouched and the side panel open. Closing the side panel stops it.", "⚠️ X 的规则不允许自动关注、取关，做多了账号可能被限制或封禁。使用风险由你自己承担，与开发者无关。": "⚠️ X’s rules don’t allow automated follows or unfollows. Doing too many can get your account limited or suspended. You use this at your own risk; the developer is not responsible.", "名单、记录和备注只存在你的本地浏览器，删除扩展会一起删掉。": "Lists, history and notes are stored only in your local browser and are deleted with the extension.", "换电脑或重装前，先导出一份备份。备份没有加密，里面有你的名单和备注，自己收好。": "Before switching computers or reinstalling, export a backup. It isn’t encrypted and contains your lists and notes, so keep it safe.", "清空后要重新同意使用条款才能用。": "After clearing, you need to agree to the terms again to continue.",
  "{h} 小时 {m} 分钟": "{h} h {m} min", "挂了 {t}，跑了 {n} 轮": "Ran for {t}, {n} rounds", "扫描 {n} 次：快速 {q} 次，完整 {f} 次": "{n} scans: {q} quick, {f} full", "回关 {n} 个": "Followed back {n}", "取关 {n} 个": "Unfollowed {n}", "失败 {n} 个": "Failed {n}", "粉丝 {a} → {b}（{d}）": "Followers {a} → {b} ({d})", "回关的 {n} 个人": "{n} followed back", "取关的 {n} 个人": "{n} unfollowed", "上次挂机在侧边栏关掉或浏览器退出时停了，下面算到最后一轮做完。": "Last Sleep mode run stopped when the side panel or browser closed. Totals below are up to the last finished round.", "本次挂机总结": "Sleep mode summary", "知道了": "OK",
  "主页和帖子页": "Home and post pages", "在主页时间线、帖子页和评论右上角显示关注按钮": "Show a follow button at the top right of posts on the home timeline, post pages and replies", "没关注显示「关注」，对方关注了你显示「回关」，点一下就关注。": "Shows “Follow” if you don’t follow them, or “Follow back” if they follow you. Click to follow.", "你关注了对方：没回关显示「已关注」，互相关注显示「已互关」，只显示不能点。": "If you already follow them, it shows “Following”, or “Mutual” if they follow you too. These are labels only.", "关系来自 X 页面自己加载的数据，不额外请求。关注计入每 15 分钟 15 次的限速，会记进名册。": "Relationships come from data the X page already loads, with no extra requests. Follows count toward the 15-per-15-minutes limit and are added to your lists.", "打开后新加载的帖子才有按钮，往下刷一刷就出来。": "Only posts loaded after you turn this on get a button. Scroll a little and they appear.",
  '通知页': 'Notifications', '在通知页显示每条回复回的是哪条帖子': 'On Notifications, show which post each reply is answering', 
  'X 分析页': 'X Analytics', '把 X 自带的分析页显示成中文': 'Show X’s Analytics page in Chinese', '只换页面上的文字，不改数字。X 改版后可能有漏翻。': 'Only the text changes, not the numbers. Some text may be missed after X updates the page.',
  '开源': 'Open source', '代码全部公开，怎么读数据、存了什么，都能自己查。用着顺手，欢迎点个 Star。': 'All the code is public, so you can check how data is read and what is saved. If you find it useful, a star is welcome.',
  '反馈与建议': 'Feedback', '用着有问题，或者想要什么功能，发邮件给我：': 'For problems or feature ideas, email me:',
  '赞赏（工具永久免费使用，赞赏随缘）': 'Tips (free forever, tips are optional)', '赏口猫粮，随缘就好': 'Treat the cat, only if you feel like it', '作者的赞赏码，用手机扫码': 'The author’s WeChat tip code, scan with your phone',
};

let lang = 'zh';
export const pickLang = (setting, browser) => (['zh', 'en'].includes(setting) ? setting : /^zh\b/i.test(browser || '') ? 'zh' : 'en');
export const setLang = (l) => { lang = l; };
export const locale = () => (lang === 'en' ? 'en-US' : 'zh-CN');
export function t(zh, p = {}) {
  const v = lang === 'en' && Object.hasOwn(EN, zh) ? EN[zh] : zh;
  return typeof v === 'function' ? v(p) : v.replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));
}
