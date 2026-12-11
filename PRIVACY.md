[English version](#english-version)

# 往来簿 for X 隐私政策

生效日期：2026 年 12 月 11 日

**往来簿没有服务器。扩展处理的数据保存在你的浏览器中，不会发送给开发者，也不会出售或分享给第三方。**

## 处理哪些数据

- **你的 X 账号**：账号编号、用户名、关注数和粉丝数。
- **你的关注和粉丝名单**：对方的账号编号、用户名、昵称、头像地址、简介、认证状态、关注数、粉丝数、发帖数、账号是否锁定或受限、你们之间的关注关系，以及对方修改昵称或用户名的记录。
- **往来记录**：扩展发现的新增关注和取关、你在扩展中执行的关注和取关，以及对应时间；每天最后一次扫描时的粉丝总数。
- **你的每日数据**：每天的发帖数、回复数、曝光数、蓝 V 用户带来的曝光数、新增关注和取关数，以及更新时的有效曝光累计值。仅在你点击「更新数据」后，从 X 的分析页和创作者页读取并保存。
- **你填写的内容**：备注、跳过名单、单次上限、冷却时间、界面语言、X 分析页汉化开关、通知页回复上下文开关、关注按钮开关、睡眠挂机的取关门槛，以及你在“在火”中填写的 X 列表编号。
- **你浏览到的帖子（默认关闭）**：仅在你打开“在火”中的记录开关后保存，包括帖子文字、发布时间、公开互动数据、作者公开资料、所回复帖子的编号和看到的时间，以及谁在何时回复过你。你在“在火”中点击“翻一遍”时，扩展会打开你填写的 X 列表页并向下滚动，由 X 页面自身加载帖子，读取完毕后回到原来的页面。
- **登录校验信息**：扩展使用 X 网页当前的登录状态和校验信息，向 x.com 读取名单或提交关注、取关请求。校验信息不会保存，也不会发送给其他方。扩展不读取你的密码和私信。

首次打开扩展时，会先显示“使用条款与数据说明”。在你点击“同意并开始使用”之前，扩展不会连接或保存你的 X 数据。同意后，扩展会识别 x.com 页面自身加载的名单、帖子和分析页数据；未开始扫描、未点击更新、未打开记录开关时，这些数据只临时留在页面内存中，不会保存。

X 分析页汉化默认关闭。打开后，扩展在你的浏览器中将该页面的英文文字替换为中文，不保存页面内容，也不向翻译服务发送内容。

通知页回复上下文默认关闭。打开后，你在 X 通知页看到别人的回复时，扩展会找出这条回复所回复的帖子，以及那条帖子所回复的上一层帖子，读取帖子文字、发布时间和作者公开资料，在回复上方显示一行说明。所需帖子优先取自 X 页面自身加载的数据，缺少时由扩展使用你当前的 X 登录状态向 x.com 读取。这些帖子只临时留在当前页面的内存中，关闭或刷新页面即丢弃，不会保存。

关注按钮默认关闭。打开后，你在 X 主页时间线或帖子页（主帖和下面的评论）浏览时，扩展从 X 页面自身加载的数据中识别每条帖子的作者以及你们之间的关注关系，在帖子右上角显示“关注”“回关”“已关注”或“已互关”，不额外向 X 读取数据。这些关系只临时留在当前页面的内存中，不会保存。扩展还会结合本机已保存的备注、历史取关和改名记录，在悬浮提示或帖子上方显示相应提示，并允许点击备注直接修改。你点击“关注”或“回关”时，扩展使用你当前的 X 登录状态向 x.com 提交关注请求，并把这次关注和对方的公开资料记入你的往来记录。

睡眠挂机默认关闭，只在你于设置中点击“开始挂机”并确认后运行，关闭侧边栏或点击“停止挂机”即停止。运行期间，扩展每隔 30 到 60 分钟使用你当前的 X 登录状态扫描一次名单，并按设置自动回关和取关，每轮最多 15 个，适用与手动批量操作相同的限速和冷却。为防止屏幕休眠导致中断，扩展在挂机期间使用浏览器的电源管理接口（power 权限）保持屏幕常亮，停止后立即释放。该接口不读取也不传输任何数据。

帖子媒体保存默认关闭。开启时才会向浏览器申请可选的下载权限（downloads）。打开后，扩展从 X 页面自身加载的数据中识别帖子附带的 X 原图、GIF 和视频直链（仅限 pbs.twimg.com 与 video.twimg.com），单张由浏览器直接保存，多图/多视频可在本地离屏文档（offscreen 权限，仅用于生成本地 ZIP 的临时 Blob 链接并在下载后立即释放）打包成单个 ZIP 后下载到本机，不额外请求 X；若帖子里包含 YouTube、B 站等外部视频网站链接，扩展只在本地生成可复制的 yt-dlp 命令或原链接，不访问也不下载其他网站的内容。

## 用于什么

数据只用于向你提供扩展界面中的功能：显示关注变化和名单、记录往来经过、生成统计和每日数据、提醒和小结图、判断帖子热度、显示回复所回复的帖子，以及执行你发起的关注或取关（包括你开启的睡眠挂机）。不用于广告、用户画像、信用评估或训练模型。

## 保存在哪里，保存多久

- 数据保存在你的浏览器本机存储中，不通过浏览器账号同步。扩展没有另行加密，能够使用你的电脑和浏览器用户资料的人可能看到这些数据。
- 帖子在发布满 30 天后，于下次启动浏览器或打开侧边栏时删除。
- 其他数据保留到你清空或卸载扩展为止。

## 与谁共享

不与任何第三方共享。扩展只与 X 的网站通信，以读取名单和每日数据、读取通知页回复所回复的帖子、读取 X 的公开网页脚本文件，以及提交你发起的关注或取关。X 如何处理这些请求，适用 X 自己的隐私政策。

你可以将名单导出为 CSV 文件，也可以导出备份文件，用于换电脑或重装后恢复。备份包含名单、往来记录、粉丝总数、每日数据、备注、设置以及已记录的帖子和回复，不包含登录校验信息。两种文件均未加密，由你自行保管。

战报图和一周小结图在你的浏览器中生成，扩展不会上传或代为发布。战报图包含你的用户名和每日数据，小结图可能包含回复你最多的人的用户名，发布前请自行确认。

设置页中的赞赏码是一张图片。扫码后的付款由微信处理，扩展不会获得付款信息。

## 你的控制权

- 在“在火”中关闭开关，即可停止记录帖子。
- 在“设置”中关闭通知页开关，即可停止读取和显示回复上下文。
- 在“设置”中关闭关注按钮开关，即可停止识别和显示关注按钮。
- 在“设置”中点击“清空本机数据”，即可删除扩展保存的全部数据并撤回同意。已导出的文件不受影响，需要自行删除。此操作不能恢复，再次使用前需要重新同意。
- 卸载扩展会同时删除其本机数据。

## 有限使用声明

往来簿对用户数据的使用符合 Chrome 应用商店用户数据政策，包括其中的有限使用要求。

## 变更与联系方式

政策有变更时，将更新本页和生效日期。数据处理方式发生重大变化时，还会在扩展中提示。

如有疑问，请在 [GitHub 提交 Issue](https://github.com/lqqk7/wanglaibu/issues)（内容公开可见），或发送邮件至 [mail@liqq.me](mailto:mail@liqq.me)。

往来簿由个人开发，与 X Corp. 没有关联。

---

<a id="english-version"></a>

## Privacy Policy for Wanglaibu for X (往来簿)

Effective December 11, 2026

**Wanglaibu has no server. The data it handles stays in your browser. It is not sent to the developer, sold, or shared with third parties.**

### Data handled

- **Your X account**: account ID, username, and following and follower counts.
- **Your following and follower lists**: each account's ID, username, display name, avatar address, bio, verification status, following, follower and post counts, whether it is protected or restricted, how you follow each other, and changes to their username or display name.
- **Connection history**: follows and unfollows the extension detects, those you carry out in the extension, their times, and your follower count at the last scan of each day.
- **Your daily numbers**: posts, replies, views, views from verified users, new follows and unfollows for each day, and your qualified view total at each update. These are read from X's Analytics and creator pages and saved only after you select “Update”.
- **What you enter**: notes, skip list, batch limits, cooldown time, display language, the X Analytics translation switch, the Notifications reply context switch, the follow button switch, the Sleep mode unfollow threshold, and the X list ID you enter in the Hot tab.
- **Posts you view (off by default)**: saved only after you turn on recording in the Hot tab. This includes post text, publication time, public engagement counts, the author's public profile, the ID of the post it replies to, when you saw the post, and who replied to you and when. When you select “Read list” in the Hot tab, the extension opens the X list you entered and scrolls it so that the X page loads its posts, then returns to your previous page.
- **Sign-in verification data**: the extension uses the current X page's signed-in session and verification values to read lists from x.com and submit follow or unfollow requests. Verification values are not saved or sent to anyone else. The extension does not read your password or direct messages.

The extension shows “Terms and data use” when first opened. Until you select “Agree and start”, it does not connect to or save your X data. After you agree, it recognizes list, post and analytics data that x.com pages load. Unless you start a scan, select “Update” or turn on recording, this data stays temporarily in page memory and is not saved.

Chinese text for X Analytics is off by default. When on, the extension replaces English text on that page with Chinese inside your browser. It does not save the page content or send it to a translation service.

Reply context on the Notifications page is off by default. When on and you view replies on X's Notifications page, the extension finds the post each reply answers and the post one level above that, reads their text, publication time and author's public profile, and shows a line above the reply. It uses data the X page has already loaded where possible, and otherwise reads the posts from x.com using your current X session. These posts are kept only in the current page's memory and are discarded when the page is closed or refreshed. They are not saved.

The follow button is off by default. When on and you browse your X home timeline or a post page (the post and its replies), the extension identifies each post's author and how you follow each other from data the X page has already loaded, and shows “Follow”, “Follow back”, “Following” or “Mutual” at the top right of the post. It makes no extra requests to X for this. These relationships are kept only in the current page's memory and are not saved. It may also show your locally saved note, past unfollow history or previous name above the post or in the tooltip, and lets you edit the note inline. When you select “Follow” or “Follow back”, the extension submits the follow request to x.com using your current X session and records the follow and the account's public profile in your connection history.

Sleep mode is off by default. It runs only after you select “Start” in Settings and confirm, and it stops when you close the side panel or select “Stop”. While it runs, the extension scans your lists every 30 to 60 minutes using your current X session and follows back or unfollows according to your settings, at most 15 accounts per round, with the same rate limits and cooldown as manual batch actions. To keep the screen from sleeping and interrupting it, the extension uses the browser's power management API (the power permission) during Sleep mode and releases it as soon as it stops. This API does not read or transmit any data.

Saving post media is off by default and requests the optional downloads permission only when turned on. When on, the extension identifies native X photo, GIF and video URLs (restricted strictly to pbs.twimg.com and video.twimg.com) from data the X page already loads; single items download directly through Chrome, and multi-media posts can be packaged locally into a single ZIP file (using Chrome’s offscreen permission solely to create a temporary local Blob URL that is revoked right after download) without extra requests to X. For external video links such as YouTube or Bilibili, it only copies a local yt-dlp command or link to your clipboard and never accesses or downloads from external sites.

### How data is used

Data is used only to provide the features you see: showing follower changes and lists, keeping connection history, producing stats, daily numbers, reminders and summary images, estimating post momentum, showing what replies are answering, and carrying out follows or unfollows you request, including those made by Sleep mode you turn on. It is not used for advertising, profiling, credit assessment or model training.

### Storage and retention

- Data is kept in your browser's local storage and is not synced through your browser account. The extension does not add its own encryption, so anyone with access to your computer and browser profile may be able to see it.
- Posts published more than 30 days ago are deleted the next time you start the browser or open the side panel.
- Other data is kept until you clear it or uninstall the extension.

### Sharing

Data is not shared with third parties. The extension communicates only with X's websites, to read lists and daily numbers, read the posts that replies on the Notifications page answer, read X's public web script files, and submit follows or unfollows you request. X's own privacy policy applies to how X handles those requests.

You can export lists as CSV files, and export a backup file to restore on another computer or after reinstalling. A backup contains your lists, connection history, follower counts, daily numbers, notes, settings, and any recorded posts and replies. It does not contain sign-in verification data. Neither file is encrypted, and you are responsible for keeping them safe.

The daily and weekly summary images are created in your browser. The extension does not upload or post them. The daily image includes your username and daily numbers. The weekly image may include the username of the person who replied to you most. Check them before you share them.

The tip code in Settings is an image. Payments made by scanning it are handled by WeChat, and the extension receives no payment information.

### Your controls

- Turn off recording in the Hot tab to stop saving posts.
- Turn off the Notifications switch in Settings to stop reading and showing reply context.
- Turn off the follow button switch in Settings to stop identifying relationships and showing follow buttons.
- Select “Clear local data” in Settings to delete everything the extension has saved and withdraw your consent. Files you have exported are not affected and must be deleted separately. This cannot be undone, and you must agree again before further use.
- Uninstalling the extension also deletes its local data.

### Limited Use

Wanglaibu's use of user data complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

### Changes and contact

If this policy changes, this page and its effective date will be updated. Significant changes to data handling will also be shown in the extension.

For questions, [open a GitHub issue](https://github.com/lqqk7/wanglaibu/issues) (publicly visible) or email [mail@liqq.me](mailto:mail@liqq.me).

Wanglaibu is developed by an individual and is not affiliated with X Corp.
