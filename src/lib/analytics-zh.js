// X 分析页的中文词典。X 没翻的英文在这里查，查不到就保持原样。
(() => {
  const WORDS = {
    // 标签、时间范围
    'Account overview': '账号概览', 'Overview': '概览', 'Audience': '受众', 'Verified': '已认证', 'Verified only': '只看已认证账号的互动', '48H': '48 小时', '7D': '7 天', '2W': '2 周', '4W': '4 周', '28D': '28 天', '3M': '3 个月', '1Y': '1 年', 'All time': '全部时间',
    '24h': '24 小时', '6h': '6 小时', '3h': '3 小时', '1h': '1 小时', 'Last 24 hours': '最近 24 小时', 'Last 6 hours': '最近 6 小时', 'Last 3 hours': '最近 3 小时', 'Last hour': '最近 1 小时', 'Last Hour': '最近 1 小时', 'Last 48 Hours': '最近 48 小时', 'First 48 Hours': '前 48 小时', 'Last 28 days': '最近 28 天',
    'Select date range': '选择日期范围', 'Select date': '选择日期', 'Start date': '开始日期', 'End date': '结束日期', 'Add date': '添加日期', 'Previous month': '上个月', 'Next month': '下个月', 'Calendar': '日历',
    'Hourly': '按小时', 'Daily': '按天', 'Weekly': '按周', 'Monthly': '按月', 'Pay period': '按结算周期', 'Bar': '柱状图', 'Line': '折线图', 'None': '无', 'Select': '选择', 'Select secondary metric': '选择对比指标', 'Download CSV': '下载 CSV', 'Close': '关闭', 'Previous': '上一个', 'Next': '下一个', 'Scroll to top': '回到顶部', 'Notifications alt+T': '通知 alt+T',
    'Filter metrics to only include engagements from verified accounts. The most recent day may still be processing.': '只统计已认证账号的互动。最近一天的数据可能还在处理。',
    'Detailed engagement metrics become available once you reach 50 followers.': '粉丝达到 50 个后，才能查看详细的互动数据。',

    // 指标
    'Impressions': '曝光', 'Times your posts were seen on X': '你的帖子在 X 上被看到的次数',
    'Engagement rate': '互动率', 'Posts engagements divided by impressions.': '帖子互动次数除以曝光次数。',
    'Engagements': '互动', 'The number of times your content was engaged with.': '你的内容获得互动的次数。',
    'Profile visits': '主页访问', 'Profile Visits': '主页访问', 'Number of profile views from your posts': '从你的帖子进入主页的次数',
    'Replies': '回复', 'Number of replies you got for your posts': '你的帖子收到的回复数',
    'Likes': '喜欢', 'Number of likes you got for your posts': '你的帖子收到的喜欢数',
    'Reposts': '转帖', 'The number of times this content was reposted.': '内容被转帖的次数。',
    'Bookmarks': '书签', 'Bookmark': '书签', 'Number of bookmarks you got for your posts': '你的帖子被加入书签的次数',
    'Shares': '分享', 'Share': '分享', 'Number of shares you got for your posts': '你的帖子被分享的次数',
    'Video views': '视频观看', 'Number of video views in your posts': '你帖子里的视频被观看的次数',
    'Media views': '媒体查看', 'Number of views your media (GIFs, Images, Videos) got': '你的媒体（GIF、图片、视频）被查看的次数',
    'Posts': '帖子', 'The number of times your content was posted.': '你发布内容的次数。', 'Create Post': '发帖', 'The number of times you posted.': '你发帖的次数。',
    'Create Quote': '引用', 'The number of times your content was quoted.': '你的内容被引用的次数。',
    'New follows': '新增关注', 'Follows': '关注', 'Number of new follows you gained (not including the unfollows)': '新增的关注数（不扣除取关）',
    'Unfollows': '取关', 'The number of times you were unfollowed.': '你被取关的次数。',
    'Link clicks': '链接点击', 'Number of clicks on any URL in your posts': '你帖子里的链接被点击的次数',
    'Detail Expands': '展开详情', 'URL Clicks': '网址点击', 'Hashtag Clicks': '话题标签点击', 'Permalink Clicks': '固定链接点击',
    'Posts over time': '发帖走势', 'Posts over time info': '发帖走势说明', 'Type': '类型', 'Total': '总数', 'Avg': '平均',
    'Follows over time': '关注走势', 'Follows over time info': '关注走势说明', 'The number of follows and unfollows over time. This does not necessarily reflect your follower count.': '各时段的关注数和取关数，不一定等于粉丝总数的变化。',
    'Media activity': '媒体数据', 'Percentage': '百分比', 'Time': '时间', 'Date': '日期',

    // 粉丝
    'Followers': '粉丝', 'Verified followers': '已认证粉丝', 'Checkmark followers': '带认证标记的粉丝', 'The number of followers who have a checkmark on their account.': '账号带有认证标记的粉丝数。', 'The number of followers who have verified their account.': '已完成认证的粉丝数。',
    'Active followers': '活跃粉丝', 'About active followers': '活跃粉丝说明', 'This is an estimate. For large accounts the count is approximated.': '这是估算值，大账号的数字是近似值。', 'Updated daily': '每天更新',
    'Verified followers who were active on X in the last day, out of all your followers. The verified breakdown updates daily.': '全部粉丝中，最近一天在 X 上活跃过的已认证粉丝。已认证的数据每天更新。',
    'Followers who were active on X in the last 24 hours, out of all your followers.': '全部粉丝中，最近 24 小时在 X 上活跃过的人。', 'Followers who were active on X in the last 6 hours, out of all your followers.': '全部粉丝中，最近 6 小时在 X 上活跃过的人。', 'Followers who were active on X in the last 3 hours, out of all your followers.': '全部粉丝中，最近 3 小时在 X 上活跃过的人。', 'Followers who were active on X in the last hour, out of all your followers.': '全部粉丝中，最近 1 小时在 X 上活跃过的人。',
    "Active followers couldn't be loaded. Try another window or reload the page.": '活跃粉丝加载失败。换个时段，或者刷新页面再试。', 'Loading active followers.': '正在加载活跃粉丝。',

    // 受众
    'Age': '年龄', 'Active times': '活跃时段', 'Following': '关注情况', 'Non-followers': '非粉丝', 'Gender': '性别', 'Gender data may be inferred': '性别数据可能是推测的', 'Male': '男', 'Female': '女', 'Not specified': '未说明', 'Unknown': '未知', 'Country': '国家/地区', 'Hong Kong SAR China': '香港', 'Macau SAR China': '澳门', 'Device': '设备', 'Web': '网页', 'Other': '其他',
    'Mo': '周一', 'Tu': '周二', 'We': '周三', 'Th': '周四', 'Fr': '周五', 'Sa': '周六', 'Su': '周日', 'Least engaged': '互动最少', 'Most engaged': '互动最多', 'Expand chart': '展开图表', 'Heatmap': '热力图', 'Distribution chart': '分布图', 'Distribution chart items': '分布图各项', 'Chart details': '图表详情', 'Not enough data yet': '数据还不够', 'Not enough data available yet': '数据还不够', 'Audience Insights': '受众分析',

    // 内容
    'Posts and replies': '帖子和回复', 'Community posts': '社群帖子', 'All posts': '全部帖子', 'Your posts': '你的帖子', 'View post': '查看帖子', 'Sort ascending': '升序排列', 'Sort descending': '降序排列', 'Sort by': '排序方式', 'All': '全部', 'No posts found for the selected time range.': '这个时间范围内没有帖子。', 'Updating...': '正在更新…', 'Error loading content analytics': '内容数据加载失败', 'Error loading post details': '帖子详情加载失败', 'Verified account': '已认证账号',
    'Post Analytics': '帖子分析', 'Back to content': '返回内容', 'Realtime': '实时', 'Live data': '实时数据', 'Activity Breakdown': '互动明细', 'Media': '媒体', 'Image': '图片', 'Now': '现在', 'Please check back again later': '请稍后再来查看', 'Not available': '暂无', 'N/A': '暂无', 'No Data': '没有数据',

    // 视频
    'Video overview': '视频概览', 'Views': '观看次数', 'The number of times your video was viewed.': '你的视频被观看的次数。', 'Watch Time': '观看时长', 'The total watch time of your videos.': '你的视频的总观看时长。', 'Completion Rate': '完播率', 'The percentage of video views that were completed.': '看完视频的观看次数占比。', 'Average Watch Time': '平均观看时长', 'The average watch time of your videos.': '你的视频的平均观看时长。', 'Estimated Revenue': '预估收入', 'Estimated revenue for this video': '这个视频的预估收入',
    'Organic Views': '自然观看次数', 'Organic Watch Time': '自然观看时长', 'Promoted Views': '推广观看次数', 'Promoted Watch Time': '推广观看时长', 'Video Completion': '视频播放进度', 'Start': '开始', 'Complete': '播完', 'Your videos': '你的视频', 'Video': '视频', 'Untitled': '无标题', 'Published date': '发布日期', 'Video thumbnail': '视频缩略图', 'Thumbnail': '缩略图', 'Uploaded on:': '上传于：', 'Monetized': '已开启收益', 'Yes': '是', 'No': '否',
    'Only showing the videos from the last 100 days.': '只显示最近 100 天的视频。', 'Your videos couldn’t be loaded.': '视频加载失败。', 'Couldn’t load more videos.': '没能加载更多视频。', 'Impression to Views': '曝光到观看的转化率', 'Watch Time Funnel': '观看时长漏斗', 'Back to videos': '返回视频', 'Past video performance': '以往视频表现', 'Ranking by views': '观看次数排名', 'Impressions ctr': '曝光点击率', 'Average view duration': '平均观看时长', 'Previous video': '上一个视频', 'Next video': '下一个视频',

    // 直播
    'Livestream Analytics': '直播分析', 'Back to Live Overview': '返回直播概览', 'Broadcast': '直播', 'Broadcast Metrics': '直播数据', 'Broadcast thumbnail': '直播缩略图', 'Untitled Broadcast': '无标题直播', 'No broadcasts available for the selected filter': '没有符合条件的直播', 'Live': '直播', 'Replay': '回放', 'Running': '进行中', 'Scheduled': '已预约', 'Ended': '已结束', 'Canceled': '已取消', 'Timed Out': '已超时', 'Pre-Published': '预发布', 'Scheduled for:': '预约时间：', 'Peak Viewers:': '最高同时观看：', 'Watch replay': '看回放', 'Open livestream': '打开直播', 'Title': '标题', 'Status': '状态', 'Duration': '时长', 'Time Range': '时间范围', 'This shows analytics data for the selected time period since the livestream happened.': '显示直播开始后所选时段的数据。',
    'Viewers': '观众', 'Unique Viewers': '独立观众', 'Live Viewers': '直播观众', 'Replay Viewers': '回放观众', 'Total Viewers': '总观众', 'Total Views': '总观看次数', 'Live Views': '直播观看次数', 'Replay Views': '回放观看次数', 'Minutes Watched': '观看分钟数', 'Total Minutes Watched': '总观看分钟数', 'Live Minutes Watched': '直播观看分钟数', 'Replay Minutes Watched': '回放观看分钟数', 'Total time viewers spent watching this broadcast': '观众观看这场直播的总时长', 'Peak Live Viewers': '最高同时观看人数', 'Concurrent Viewers': '同时观看人数', 'Concurrent Viewers Timeline': '同时观看人数走势', 'First 48 Hours Time Series': '前 48 小时走势', 'Minutes from Start': '开播后分钟数', 'No viewer data available': '没有观众数据',

    // 空间
    'Space Analytics': '空间分析', 'Space Stats': '空间数据', 'Back to spaces': '返回空间', 'Filter spaces': '筛选空间', 'No spaces available for the selected filter': '没有符合条件的空间', 'Error loading space details': '空间详情加载失败', 'View Space': '查看空间', 'Open Space': '打开空间', 'View Space Analytics': '查看空间分析', 'Attending Space': '参加空间的人', 'Host': '主持人', 'Speakers': '发言人', 'Listeners': '听众', 'Subscriber Only': '仅限订阅者', 'Recorded': '已录制', 'Play replay': '播放回放', 'Scheduled Start': '预约开始时间', 'Total Participants': '总参与人数', 'Peak Concurrent Listeners': '最高同时收听人数', 'Concurrent Listeners': '同时收听人数', 'Total Replay Watched': '回放总播放数',
  };
  const region = new Map([['Macedonia', 'MK'], ['Swaziland', 'SZ'], ['Turkey', 'TR'], ['CN', 'CN']]);
  let names;
  function country(s) {
    if (!names) {
      names = new Intl.DisplayNames('zh-CN', { type: 'region' });
      const en = new Intl.DisplayNames('en', { type: 'region' });
      const short = new Intl.DisplayNames('en', { type: 'region', style: 'short' });
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        if (names.of(code) !== code) for (const n of [en.of(code), short.of(code)]) if (n.length > 2 && !region.has(n)) region.set(n, code);
      }
    }
    return region.has(s) ? names.of(region.get(s)) : null;
  }
  const word = (s) => (Object.hasOwn(WORDS, s) ? WORDS[s] : country(s));
  const or = (s) => word(s) ?? s;
  const N = '([\\d.,]+\\s?[KMB千万亿]*)';
  // 带数字或名字的句子
  const RULES = [
    [`^${N} views?$`, (n) => `${n} 次观看`], [`^${N} mins?$`, (n) => `${n} 分钟`], ['^hours?$', () => '小时'],
    ['^\\((\\S+) of total\\)$', (p) => `（占总数 ${p}）`],
    ['^Showing the last (\\d+) days?; the longer range took too long to load$', (n) => `只显示最近 ${n} 天，更长的范围加载超时`],
    ['^First (\\d+) hours (\\d+) minutes compared to your typical performance:$', (h, m) => `前 ${h} 小时 ${m} 分钟，和你平时的表现相比：`],
    ['^Active window: (.+)$', (w) => `活跃时段：${or(w)}`], ['^Stream time: (.+)$', (t) => `直播时间：${t}`], ['^Scheduled for: (.+)$', (t) => `预约时间：${t}`], ['^Uploaded on: (.+)$', (t) => `上传于：${t}`], ['^Time: (.+)$', (t) => `时间：${t}`],
    ['^You replied to (@?\\w+)$', (n) => `你回复了 ${n}`],
    ['^(\\d+) of (\\d+)$', (a, b) => `第 ${a} 个，共 ${b} 个`],
    ['^(.+) \\(hours\\)$', (w) => word(w) && `${word(w)}（小时）`], ['^\\((.+)\\)$', (w) => word(w) && `（${word(w)}）`],
    ['^(.+): ([\\d.,<]+\\s?%)$', (w, p) => word(w) && `${word(w)}：${p}`], ['^(.+) icon$', (w) => word(w) && `${word(w)}图标`],
  ].map(([re, f]) => [new RegExp(re), f]);

  // 没有译文返回 null；前后空白保留
  globalThis.wlbAnalyticsZh = (text) => {
    const s = text.trim();
    if (!s || s.length > 200 || !/[A-Za-z]/.test(s)) return null;
    let out = word(s);
    for (let i = 0; out == null && i < RULES.length; i++) { const m = s.match(RULES[i][0]); if (m) out = RULES[i][1](...m.slice(1)) || null; }
    return out == null ? null : text.replace(s, () => out);
  };
})();
