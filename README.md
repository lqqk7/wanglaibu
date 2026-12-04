<div align="center">

<img src="design/logo.svg" width="128" alt="">

<h1>往来簿 for X</h1>

<p>
  <img src="https://img.shields.io/github/manifest-json/v/lqqk7/wanglaibu?label=version&color=C0281B" alt="version">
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

**Chrome 应用商店**：[往来簿](https://chromewebstore.google.com/detail/flmgdcaippgapkggomckmikjbegcbhcg)

> 正在上架审核中，审核通过并发布后即可从上述链接安装。

上架前可以从源码安装，需要 Chrome 123 或更高版本：

1. 下载本仓库源码并解压，或使用 `git clone`。
2. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。
4. 登录 [x.com](https://x.com)，刷新页面，再点击扩展图标打开侧边栏。
5. 阅读使用条款与数据说明，点击「同意并开始使用」，然后开始扫描。

更新源码后，请在扩展程序页重新加载往来簿，并刷新已经打开的 X 页面。

## 功能

| 页面 | 内容 |
| --- | --- |
| 今日 | 按天列出新关注者和取关者；提醒尚未回关的新粉丝、关注满 7 天仍未回关的人，以及互相关注满 100 天或满周年的人 |
| 名册 | 取关了我、没回关我、我没回关、互相关注，共四份名单；支持搜索、蓝 V 筛选、按关注时长筛选、排序、批量操作和导出 CSV |
| 个人页 | 与某个人的来往经过、备注、单独关注或取关、批量取关时跳过 |
| 统计 | 粉丝总数曲线，点选某天可查看当天的新关注和取关；最近 7 天小结图，可复制或下载；取关后又回来的人及次数 |
| 在火 | 统计你刷到的帖子，判断热度是否还在上涨；默认关闭，不是全站榜单 |
| 设置 | 界面语言、X 分析页汉化、跳过名单、冷却时间、备份与恢复、清空本机数据 |

| 名册 | 批量操作 |
| --- | --- |
| ![名册](store/2-roster.png) | ![批量操作](store/3-batch.png) |

| 个人页 | 在火 |
| --- | --- |
| ![个人页](store/4-person.png) | ![在火](store/5-hot.png) |

| 粉丝曲线 | 一周小结 |
| --- | --- |
| ![粉丝曲线](store/6-stats.png) | ![一周小结](store/7-week.png) |

截图中的账号、帖子和数字均为示例。

界面支持简体中文和英文，默认跟随 Chrome 的语言，可以在设置页切换。

**X 分析页汉化**：X 自带的[分析页](https://x.com/i/account_analytics)有大量文字没有中文翻译。在设置页打开开关后，扩展会将这些文字显示为中文，帖子正文和数字保持不变，关闭后恢复原样。此功能默认关闭。从该页下载的 CSV 文件仍为英文。

## 使用须知

**变化从第二次扫描开始显示。** 第一次扫描只记录现状，无法补出此前谁来过、谁走过。

**扫描分为两种：**

- **完整扫描**：读取全部关注和粉丝，结果最完整。账号越大，用时越长。第一次使用时执行。
- **快速扫描**：读取全部关注，粉丝列表只读取靠前的部分，连续遇到 40 个已记录的粉丝即停止。你未关注的人取关时，快速扫描无法识别是谁。扩展会用 X 显示的粉丝总数核对，数量不一致时提示进行完整扫描。一人关注、另一人取关会使总数不变，核对无法发现，建议定期进行完整扫描。

粉丝列表只能由 X 页面自行加载，因此扫描粉丝时页面会自动滚动。扩展读取的是页面收到的名单数据，不截取屏幕。

**关注时间不一定是准确日期。** X 不提供关注日期，扩展按以下口径显示：

- 在扩展中执行的关注，显示操作当天。
- 两次扫描之间新增的关注，显示扫描发现的日期，实际时间可能略早。
- 第一次扫描前已有的关注，显示“某日前关注”。

满 7 天未回关、满 100 天和周年提醒均按上述口径计算。互相关注的起始日期早于第一次扫描时，扩展无法得知，不会提醒。

**批量操作有以下限制：**

- 单次上限为 1–200，默认 15；回关和取关分别设置。
- 每次操作间隔 5–8 秒，每 15 分钟最多 15 次，达到后自动等待。
- 每批结束后进入冷却，默认 30 分钟，可设为 0–1440 分钟，填 0 关闭。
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
