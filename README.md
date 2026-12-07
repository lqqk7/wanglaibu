<div align="center">

<img src="design/logo.svg" width="128" alt="">

<h1>往来簿 for X</h1>

<p>
  <img src="https://img.shields.io/github/manifest-json/v/lqqk7/wanglaibu?label=version&color=C0281B" alt="version">
  <a href="https://chromewebstore.google.com/detail/omoankipfkdheplfofaffcoiealfffpf"><img src="https://img.shields.io/chrome-web-store/v/omoankipfkdheplfofaffcoiealfffpf?label=Chrome%20%E5%BA%94%E7%94%A8%E5%95%86%E5%BA%97&color=1B55C4" alt="Chrome 应用商店"></a>
  <a href="https://github.com/lqqk7/wanglaibu/releases"><img src="https://img.shields.io/github/downloads/lqqk7/wanglaibu/total?color=2E7D32" alt="downloads"></a>
  <img src="https://img.shields.io/badge/Chrome-123%2B-1B55C4?logo=googlechrome&logoColor=white" alt="Chrome 123+">
  <img src="https://img.shields.io/badge/Manifest-V3-646A73" alt="Manifest V3">
  <img src="https://img.shields.io/badge/dependencies-0-8A5200?logo=javascript&logoColor=F7DF1E" alt="JavaScript, zero dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-6B35B0" alt="MIT license"></a>
</p>

<p><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<p><strong>谁来了，谁走了，一天记一页。</strong><br>Chrome 侧边栏扩展，记录 X 账号的关注变化，支持批量回关和取关。<br>永久免费，没有广告，不需要注册，数据只保存在你的本地浏览器。</p>

<p><a href="#安装">安装</a> · <a href="#功能">功能</a> · <a href="#风险与免责声明">风险</a> · <a href="PRIVACY.md">隐私政策</a> · <a href="https://github.com/lqqk7/wanglaibu/issues">反馈</a></p>

</div>

![今日：按天记录新关注和取关](store/1-today.png)

## 安装

### 从 Chrome 应用商店安装（推荐）

1. 打开[往来簿的商店页面](https://chromewebstore.google.com/detail/omoankipfkdheplfofaffcoiealfffpf)，点击「添加至 Chrome」。商店版会自动更新。
2. 登录 [x.com](https://x.com)，点击浏览器工具栏的扩展图标打开侧边栏。
3. 阅读使用条款与数据说明，点击「同意并开始使用」，然后开始扫描。

> 往来簿在商店有过一个旧条目，现已停止发布，不再更新。在 `chrome://extensions` 中，如果往来簿的 ID 是 `flmgdcaippgapkggomckmikjbegcbhcg`，说明装的是旧条目：请先在设置页导出备份，安装上面的新版后从备份恢复，再移除旧版。

### 手动安装

商店版需经审核才会更新，可能比 GitHub 上的最新版本晚几天。如需提前使用新版本，可以下载安装包手动安装，需要 Chrome 123 或更高版本：

1. 打开[最新版本](https://github.com/lqqk7/wanglaibu/releases/latest)页面，在 Assets 中下载 `wanglaibu-<版本>.zip`。
2. 解压到一个固定的文件夹。安装后请勿移动或删除该文件夹，否则扩展无法运行。
3. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择解压后包含 `manifest.json` 的文件夹。
5. 登录 [x.com](https://x.com)，刷新页面，再点击扩展图标打开侧边栏。
6. 阅读使用条款与数据说明，点击「同意并开始使用」，然后开始扫描。

**更新**：手动安装的版本不会自动更新。请下载新版安装包，用其中的文件替换原文件夹里的内容，在扩展程序页重新加载往来簿，并刷新已经打开的 X 页面。请勿先移除扩展，也不要更换文件夹位置，否则原有记录会丢失或无法读取。

**改用商店版**：商店版与手动安装版的数据不互通。请先在手动安装版的设置页导出备份，安装商店版后从备份恢复，再移除手动安装版。

## 功能

| 页面 | 内容 |
| --- | --- |
| 今日 | 按天列出新关注者和取关者；提醒尚未回关的新粉丝、关注满 7 天仍未回关的人，以及互相关注满 100 天或满周年的人 |
| 名册 | 取关了我、没回关我、我没回关、互相关注，共四份名单；支持搜索、蓝 V 筛选、按关注时长筛选、排序、批量操作和导出 CSV |
| 个人页 | 与某个人的来往经过、备注、单独关注或取关、批量取关时跳过 |
| 统计 | 每日发帖、回复、曝光、涨粉、有效曝光和转化率，可生成战报文字和图片；粉丝总数曲线，点选某天可查看当天的新关注和取关；最近 7 天小结图，可复制或下载；取关后又回来的人及次数 |
| 在火 | 统计你刷到的帖子，判断热度是否还在上涨；可一键翻阅你指定的 X 列表，按“比平时火”排序，筛出你还没回复的帖子；默认关闭，不是全站榜单 |
| 设置 | 界面语言、X 分析页汉化、通知页回复上下文（显示每条回复回的是哪条帖子，默认关闭）、跳过名单、扫描和批量操作的冷却时间、备份与恢复、清空本机数据 |

| 名册 | 批量操作 |
| --- | --- |
| ![名册](store/2-roster.png) | ![批量操作](store/3-batch.png) |

| 个人页 | 在火 |
| --- | --- |
| ![个人页](store/4-person.png) | ![在火](store/5-hot.png) |

| 粉丝曲线 | 一周小结 |
| --- | --- |
| ![粉丝曲线](store/6-stats.png) | ![一周小结](store/7-week.png) |

| 每日数据 | 通知页回复上下文 |
| --- | --- |
| ![每日数据](store/8-daily.png) | ![通知页回复上下文](store/9-reply.png) |

截图中的账号、帖子和数字均为示例。

界面支持简体中文和英文，默认跟随 Chrome 的语言，可以在设置页切换。

**X 分析页汉化**：X 自带的[分析页](https://x.com/i/account_analytics)有大量文字没有中文翻译。在设置页打开开关后，扩展会将这些文字显示为中文，帖子正文和数字保持不变，关闭后恢复原样。此功能默认关闭。从该页下载的 CSV 文件仍为英文。

**每日数据**：在统计页点击「更新数据」，扩展会依次打开 X 的分析页和创作者页读取你自己的数据，完成后返回原页面。分析页需要开通 X Premium。

- **发帖、回复、曝光、涨粉**取自 X 分析页。发帖包含引用；涨粉为新关注减取关；日期按 UTC 划分，北京时间 8:00 换天。
- **有效曝光**指蓝 V 用户在首页时间线看到你帖子的次数，不含回复，即创作者收益要求 90 天内满 50 万的数字。X 只提供 90 天累计值，扩展用两次更新之差计算新增，因此从第二天起才有结果。
- **转化率** = 新增有效曝光 ÷ 同期总曝光。X 显示的累计值经过取整，结果为约数。累计值减少，或中间有日期缺少数据时，不显示转化率。
- **蓝 V 占比** = 蓝 V 用户带来的曝光 ÷ 总曝光。X 延迟一至两天提供。
- 已开通创作者收益的账号可能没有这条进度，此时不显示有效曝光和转化率。
- **战报**包含当天数据、近 7 天合计和 90 天有效曝光进度，可以复制文字，也可以复制或下载图片。粉丝总数只在当天扫描过时显示。图片带有你的用户名。

## 使用须知

**变化从第二次扫描开始显示。** 第一次扫描只记录现状，无法补出此前谁来过、谁走过。

**扫描分为两种：**

- **完整扫描**：读取全部关注和粉丝，结果最完整。账号越大，用时越长。第一次使用时执行。
- **快速扫描**：读取全部关注，粉丝列表只读取靠前的部分，连续遇到 40 个已记录的粉丝即停止。你未关注的人取关时，快速扫描无法识别是谁。扩展会用 X 显示的粉丝总数核对，数量不一致时提示进行完整扫描。一人关注、另一人取关会使总数不变，核对无法发现，建议定期进行完整扫描。

**扫描有冷却时间**，默认 15 分钟，可在设置页设为 0–1440 分钟，填 0 关闭，不建议设置过低。X 会限制 15 分钟内可读取的页数，扫描过于频繁时会中途暂停，限制解除后自动继续。冷却期间两种扫描均不可用；仅当快速扫描后人数不一致时，可以立即进行一次完整扫描。

粉丝列表只能由 X 页面自行加载，因此扫描粉丝时页面会自动滚动。扩展读取的是页面收到的名单数据，不截取屏幕。扫描期间请让该 X 页面保持可见，不要切换标签页、最小化窗口或关闭侧边栏。页面不可见时扫描会暂停，切回后继续；关闭侧边栏会停止扫描。

**关注时间不一定是准确日期。** X 不提供关注日期，扩展按以下口径显示：

- 在扩展中执行的关注，显示操作当天。
- 两次扫描之间新增的关注，显示扫描发现的日期，实际时间可能略早。
- 第一次扫描前已有的关注，显示“某日前关注”。

满 7 天未回关、满 100 天和周年提醒均按上述口径计算。互相关注的起始日期早于第一次扫描时，扩展无法得知，不会提醒。

**批量操作有以下限制：**

- 单次上限为 1–200，默认 15；回关和取关分别设置。
- 每次操作间隔 5–8 秒，每 15 分钟最多 15 次，达到后自动等待。
- 每批结束后进入冷却，默认 30 分钟，可设为 0–1440 分钟，填 0 关闭。不建议设置过低，以免触发 X 限速。
- X 返回错误时整批停止，也可以随时手动停止。

## 风险与免责声明

X 的规则不允许批量或自动关注、取关，操作过多可能导致账号受限或封禁。上述限制只能降低风险，不能消除风险。

**使用本扩展的风险由使用者自行承担。因使用本扩展导致的账号受限、封禁或其他损失，与开发者无关。**

往来簿由个人开发，与 X Corp. 没有关联，也未获其认可或授权。

## 隐私

扩展在你同意使用条款与数据说明后才会读取 X 数据。名单、记录和备注只保存在你的本地浏览器中，可以在设置页全部清空，也可以导出备份。备份文件未加密，请妥善保管。详见[隐私政策](PRIVACY.md)。

## 反馈

遇到问题或有建议，请[提交 Issue](https://github.com/lqqk7/wanglaibu/issues)，或发送邮件至 [mail@liqq.me](mailto:mail@liqq.me)。请先遮住截图中不希望公开的账号信息。

## 赞赏

工具永久免费使用，赞赏随缘。

赏口猫粮，随缘就好：

<img src="src/reward.png" alt="微信赞赏码" width="240">

## 开发

扩展使用原生 JavaScript 编写，没有运行时依赖，无需构建。测试和工具脚本需要 Node.js；端到端测试还需要本机安装 Chrome 和 OpenSSL。

```bash
npm test              # 单元测试
npm run e2e           # 真实 Chrome 配合模拟 X 的端到端测试
npm run pack          # 生成 dist/wanglaibu-<版本>.zip
node tools/store.mjs  # 生成中英文商店截图和宣传图
```

| 路径 | 内容 |
| --- | --- |
| `src/page.js` | 在 X 页面中读取名单和帖子，执行关注和取关 |
| `src/content.js` | 在 X 页面与侧边栏之间转发消息 |
| `src/analytics.js` | X 分析页汉化，词典在 `src/lib/analytics-zh.js` |
| `src/panel.*` | 侧边栏界面 |
| `src/lib/` | 数据解析、关系比对、统计、热度判断、备份和本机存储 |
| `src/lib/i18n.js` | 英文词典和语言选择；`_locales/` 存放扩展名称和简介的译文 |
| `design/` | 设计稿及其生成脚本 |

端到端测试不访问真实 X 账号。X 调整接口后，优先检查 `src/page.js` 和 `src/lib/parse.js`。

## 许可

代码以 [MIT 许可证](LICENSE)开源。赞赏码图片不在许可范围内，分发修改版时请移除 `src/reward.png`；移除后，设置页不再显示赞赏区域。
