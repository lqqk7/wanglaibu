[English version](#english-version)

# 往来簿 for X 隐私政策

修订日期为 2026 年 12 月 31 日

**往来簿将记录保存在当前浏览器中。开发者不设服务器接收这些记录，也不出售这些数据。** 扩展会访问 X 以提供相关功能。仅当你主动下载模型时，浏览器才会访问 Hugging Face 及其文件分发服务。

## 处理哪些数据

- **你的 X 账号**：账号编号、用户名、注册日期、关注数和粉丝数。
- **你的关注和粉丝名单**：对方的账号编号、用户名、昵称、注册日期、头像地址、简介、认证状态、关注数、粉丝数、发帖数、账号是否锁定或受限、你们之间的关注关系，以及对方修改昵称或用户名的记录。
- **往来记录**。保存扫描发现的关注变化、你在扩展中执行的关注和取关、对应时间以及每天最后一次扫描时的粉丝总数。按账号和推友编号单独保留最近的关注、取关或名册确认状态和时间，供回关期限与挂机保护使用。这些状态不会随最近 5,000 条动态滚动删除。推友动态根据名册和已有的公开往来在本机计算。
- **你的每日数据**：每天的发帖数、回复数、曝光数、蓝 V 用户带来的曝光数、新增关注和取关数，以及更新时的有效曝光累计值。仅在你点击「更新数据」后，从 X 的分析页和创作者页读取并保存。
- **你填写的内容**：分组、特别关注、关键词、备注、跳过名单、单次上限、冷却时间、界面语言、X 分析页汉化开关、通知页回复上下文开关、关注按钮开关、睡眠挂机的取关门槛，以及你在“在火”中填写的 X 列表编号。
- **你浏览到的帖子（默认关闭）**：开启“在火”记录（包括主动开启足迹时）后保存，包括帖子文字、发布时间、公开互动数据、作者公开资料、所回复帖子的编号和看到的时间，以及你和谁在何时互相回复过。你在“在火”中点击“翻一遍”时，扩展会打开你填写的 X 列表页并向下滚动，由 X 页面自身加载帖子，读取完毕后回到原来的页面。
- **值得读与灵感夹**。开启「在火」记录后，扩展随帖子保存来源类型、正文是否截断、引用和媒体标记，以及帖子里的展开链接。按账号保存主题、列表编号、时间范围、推荐反馈及你主动保存的专题、题目、笔记、原帖与相关帖子编号、写作状态、时间和可选成稿链接。原帖的保留期不因收藏灵感而延长。笔记和题目中你保留的文字会一直保留至删除。灵感夹合并展示本机收藏与笔记，查找相似内容、对照两条来源均在本机完成。主动复制时，所选的原帖链接和笔记会写入系统剪贴板。可重置反馈、删除笔记或清空本机数据。
- **足迹（默认关闭）**：按账号开启后，额外保存进入可视区域并停留的帖子编号、作者、正文摘录（最多 800 个字符）、媒体类型、浏览时间、阅读位置、收藏和稍后再回标记。扩展根据页面滚动后帖子的可见范围和停留时间判断阅读进度。仅在 X 页面工作。
- **登录校验信息**：扩展使用 X 网页当前的登录状态和校验信息，向 x.com 读取名单或提交关注、取关请求。页面未提供你的用户名时，扩展会向 x.com 查询当前登录账号的资料。若未能识别用户名，可在等待后重试。同一页面连续登录同一账号期间，最多主动查询 3 次。校验信息不会保存，也不会发送给其他方。扩展不读取你的密码和私信。

**待回清单。** 即使「在火」和足迹都已关闭，你也可以在「今日 → 待回清单」开启「稍后再回」入口。每次点击只保存选中的帖子，不开启自动记录。扩展按账号保存原帖编号、作者用户名、可用的作者编号和显示名、最多 800 个字符的摘录、媒体类型、标记时间、回复状态和时间、提醒时间及该次提醒是否已通知。待回与收藏合计最多 500 条。仅手动保存为待回的帖子，移出待回后即删除。已标为回复且未收藏的条目按普通足迹管理。

清单依据本机已有的公开往来，将找到直接回复的待回帖子移入「已回复」，并提示近 7 天可能漏回的来帖。你也可以手动标为已回复或忽略提示。忽略记录只包含帖子编号和忽略时间，最多 500 条，7 天后失效。扩展不会为此补抓历史对话或代发回复。

**手动扫描。** 扩展会在扫描前打开临时 X 页面，读取通知设置中的「质量过滤」开关，不会修改设置。快速扫描只核对「正在关注」中的互关关系，开关开启或无法确认时会提示。完整扫描使用当前登录状态读取「正在关注」和粉丝名单，写入前再次检查开关。若开关开启或无法确认，完整扫描会暂停。粉丝页通过收起已读行或在同一专用标签内按游标重新加载来翻页，读到末页并核对去重后的粉丝数与 X 总数一致后才更新名册。

**后台运行和提醒。** 关闭侧栏后，手动快速扫描和完整扫描仍可继续。遇到限流时，扩展使用 Chrome 定时任务（`alarms` 权限）在重置后自动重试。退出 Chrome 会中断扫描，重开时扩展会检查未完成的手动扫描和断点，尝试恢复。若后台页面停止加载，你可以选择在前台继续。扩展图标角标会提示扫描完成或需要处理。

**浏览器通知。** 扫描及后台任务通知和待回通知分别开启，共用可选的 `notifications` 权限。两项开关适用于当前浏览器用户资料。前者只提示任务状态和下一步操作。开启待回通知后，扩展通过 Chrome 定时任务检查当前 X 账号的提醒。通知只提示打开「今日」查看到期事项，不显示作者或正文。未授权时，侧栏仍可显示到期提醒。

**扫描断点。** 手动扫描按账号在本机保存临时断点，包括已读取的名单、分页游标、扫描阶段、标签页与文档标识、进度和限流截止时间。扩展还在本机保存后台任务状态和临时标签页地址。断点不含登录凭据，不随备份导出。重开粉丝页时，扩展会核对名单开头，再将保存的分页游标用于同一账号的 X 名单翻页请求。扫描完成、主动停止、放弃进度、恢复该账号备份或清空本机数据时会删除断点。断点在最后更新 24 小时后或限流结束一小时后失效，取较晚者，再次读取时清理。

**脱敏诊断日志。** 同意数据说明后，扩展在本机记录诊断事件，用于排查问题。只记录预先定义的诊断字段，包括事件时间、扩展版本、浏览器主版本、系统类别、界面语言、页面布局宽窄、账号识别步骤和资料解析的结果、用户名识别来源、识别失败时所在的任务页面类别和重试情况、扫描阶段和进度、人数核对结果及差额、质量过滤状态、限流等待、重试和续扫状态、批量操作与挂机状态、操作类别、HTTP 状态和标准错误码。日志不记录用户名、昵称、账号 ID、名单、备注、分组、私信、帖子正文、网址、Cookie、令牌、请求头、原始请求内容、原始接口返回或分页游标。

**清爽时间线。** 默认关闭。按账号保存模式、短语和标签、移除的内置规则、始终显示的作者用户名和暂停截止时间。只在 X 首页标记或收起符合规则的短邀约，转帖按原文和原作者判断。在首页或公开帖详情页选中的词句，点击添加后才存为规则。预览框中的文字不保存。临时展开状态只在当前页面有效。收起时不累计足迹停留时间。「在火」记录由独立开关控制。

**清爽时间线今日统计。** 无需开启足迹。清爽时间线开启且未暂停时，首页帖子或折叠条连续可见至少 0.65 秒才计入，跳过广告。同一账号下，同一原帖及其转帖跨标签页每天只计一次，以首次满足条件时的状态为准。统计仅保存当天分类计数，以及根据账号编号、本地日期和原帖编号计算的去重摘要，不保存作者、正文或单条浏览时间。换日后由定时任务清理，浏览器启动时也会检查过期记录。分享图只显示日期和汇总数据。

**上次聊过什么**。默认关闭。在 X 首页或帖子页按当前账号和作者编号检查已有的公开回复记录。点击入口后，从本机沿直接回复关系查看最多三条原文摘录、时间及原帖链接。没有可核实的上文时不补写。发布满 30 天的正文不再用于回看。关闭入口不会删除原有往来记录。此功能不会开启帖子记录、读取私信或向 X 补查对话。入口和展开的文字可能出现在截屏或屏幕共享中。

**凭记忆找帖**。输入的搜索词与当前账号已记录的足迹在本机比对。灵感夹查找相似内容也可使用同一模型在本机比对原帖、题目和笔记。查询和比对内容不上传，不写入检索历史。文字线索检索无需下载模型。安装包内含本地推理运行时，不含模型权重。只有主动点击下载才会获取中文 BGE 模型文件。检索向量只在当前侧栏内存中使用，离开检索或结束对照后空闲时自动释放，切换账号、删除或清空足迹、卸载或关闭侧栏时立即释放。文件在同一浏览器资料内共用，不随备份导出。可在「设置 → 足迹语义搜索」中删除 BGE 或旧版 E5，也可清空本机数据或移除扩展。

**评论草稿**。草稿仅在侧栏内存中编辑，关闭编辑框或切换账号后清空。主动复制的文字会留在系统剪贴板。扩展不会填写 X 回复框或代发。

推荐、相似内容匹配和选题模板在本机运行。使用「值得读」中的 X 主题搜索时会将确认的搜索词发往 X，打开列表和原帖也会访问 X。足迹搜索不会发起这些请求。

首次打开扩展时，会先显示“使用条款与数据说明”。在你点击“同意并开始使用”之前，扩展不会连接或保存你的 X 数据。同意后，扩展会识别 x.com 页面自身加载的名单、帖子和分析页数据；账号编号用于区分本机不同账号，注册日期用于周年提醒。名单在扫描或操作关注时保存，自动记录帖子需另外开启。单条保存待回帖子不会开启自动记录。

X 分析页汉化默认关闭。打开后，扩展在你的浏览器中将该页面的英文文字替换为中文，不保存页面内容，也不向翻译服务发送内容。

通知页回复上下文默认关闭。打开后，你在 X 通知页看到别人的回复时，扩展会找出这条回复所回复的帖子，以及那条帖子所回复的上一层帖子，读取帖子文字、发布时间和作者公开资料，在回复上方显示一行说明。所需帖子优先取自 X 页面自身加载的数据，缺少时由扩展使用你当前的 X 登录状态向 x.com 读取。这些帖子只临时留在当前页面的内存中，关闭或刷新页面即丢弃，不会保存。

开启分组显示后，扩展会在 X 个人主页、首页时间线和列表的作者名下显示本机分组和备注。页面脚本可能读取这些内容，截图或共享屏幕时也可能包含它们。

关注按钮默认关闭。打开后，你在 X 主页时间线或帖子页（主帖和下面的评论）浏览时，扩展从 X 页面自身加载的数据中识别每条帖子的作者以及你们之间的关注关系，在帖子右上角显示“关注”“回关”“已关注”或“已互关”，不额外向 X 读取数据。这些关系只临时留在当前页面的内存中，不会保存。扩展还会结合本机已保存的备注、历史取关和改名记录，在悬浮提示或帖子上方显示相应提示，并允许点击备注直接修改。你点击“关注”或“回关”时，扩展使用你当前的 X 登录状态向 x.com 提交关注请求，并把这次关注和对方的公开资料记入你的往来记录。

批量回关、批量取关和睡眠挂机均须由你发起并确认。关闭侧栏后，任务仍可运行。扩展会在本机按账号保存任务进度和待处理账号，并在每次操作前使用你当前的 X 登录状态向 x.com 核对关注关系。退出 Chrome 会暂停任务。重开后须由你重新确认，扩展核对名单后再继续操作。

睡眠挂机默认关闭。首轮完整扫描，每轮结束后随机等待 30 到 45 分钟。后续核对正在关注名单和最新粉丝，定期完整扫描。带有操作账号、时间和结果的本次过程记录保存在本机，关闭总结后清除。扩展按设置自动回关和取关，每轮最多 15 个，适用与手动批量操作相同的限速和冷却。质量过滤开启或状态不明时，挂机会停止。挂机期间，扩展使用浏览器的电源管理接口（power 权限）请求系统保持唤醒，停止后释放。该接口不读取也不传输任何数据。

帖子媒体保存默认关闭。开启时才会向浏览器申请可选的下载权限（downloads）。打开后，扩展从 X 页面自身加载的数据中识别帖子附带的 X 原图、GIF 和视频直链（仅限 pbs.twimg.com 与 video.twimg.com）。图片和普通视频直接保存。扩展使用本地离屏文档（offscreen 权限）将 X 提供的动图视频转换为循环 GIF，或将多个媒体打包为 ZIP，保存完成或取消后释放临时 Blob 链接。若帖子里包含 YouTube、B 站等外部视频网站链接，扩展只在本地生成可复制的 yt-dlp 命令或原链接，不访问也不下载其他网站的内容。

推友往来雷达会从 X 图片服务器读取头像，按账号保留显示人数和时间范围。雷达分享图包含本人和所选范围内推友的用户名，头像无法加载时以缩写代替。帖子截图和复制原图默认关闭，开启时请求可选的 https://pbs.twimg.com/* 访问权限。制作图片时读取当前页面的帖子内容、选定的上文和引用，以及 X 图片服务器上的头像和图片，在本机生成 PNG，按你的操作复制或下载。图片可能包含用户名和正文，分享前可在预览中检查。

## 用于什么

数据用于整理名册、查看关注变化和推友动态、回顾公开往来、管理待回和提醒，以及执行你发起的关注或取关（包括你开启的睡眠挂机）。扩展还会在本机生成统计与报告、判断帖子热度、整理灵感和笔记，并按你的设置显示回复上下文和往来标签、过滤首页短邀约、检索足迹或恢复阅读位置。数据不用于广告、信用评估或训练模型。

## 保存在哪里，保存多久

- 数据保存在你的浏览器本机存储中，不通过浏览器账号同步。扩展没有另行加密，能够使用你的电脑和浏览器用户资料的人可能看到这些数据。
- “在火”中的帖子在发布满 30 天后，于下次启动浏览器或打开侧边栏时删除。双方回复的编号、账号编号和时间单独保留，用于长期往来统计。
- 普通足迹按最近浏览或标为已回复的较晚时间保留 30 天，每个账号最多 2,000 条，启动浏览器或使用足迹时清理。收藏和稍后再回合计最多 500 条，保留至取消标记或删除。关系变化和留存样本各保留最近 5,000 条。
- 脱敏诊断日志只在本机保存，每个浏览器用户资料保留最近 48 小时内最多 2,000 条。超过保留范围的记录会自动过期。日志由该浏览器用户资料下的账号共用，可能包含多个账号的操作事件，但不标识具体账号。
- 其他数据保留到你清空或卸载扩展为止。

## 与谁共享

扩展不会将你的 X 数据交给第三方。扩展与 X 的网站通信，以读取图片、名单、关注关系和每日数据、在页面未显示用户名时读取本人账号资料、读取通知页回复所回复的帖子、读取 X 的公开网页脚本文件，以及提交你发起的关注或取关。X 如何处理这些请求，适用 X 自己的隐私政策。

仅在你点击下载模型时，浏览器会请求 Hugging Face 及其文件分发服务。对方可看到 IP 地址、所请求的模型文件及常规网络请求信息。下载请求不携带登录凭据、X 账号、帖子、搜索词、笔记或评论草稿。加载和检索无需连接模型服务。

你可以将名单导出为 CSV 文件，也可以导出 JSON 备份，用于换电脑或重装后恢复。备份包含各账号的名单、往来记录、粉丝总数、每日数据、备注、分组、特别关注、留存样本、已记录的帖子和回复，以及足迹（含关键词、阅读位置、单条保存的帖子和待回或已回复状态）。常规设置中包括「在火」列表编号和清爽时间线的模式、规则与作者例外。只有勾选「包含阅读偏好和灵感夹」，才会导出「值得读」的主题、列表、时间范围、反馈，以及灵感夹的专题与笔记。

备份不包含登录校验信息、扫描断点、模型文件、提醒时间和通知标记、通知设置、忽略记录、「稍后再回」入口开关、清爽时间线暂停时间、今日统计或去重摘要。CSV 和 JSON 文件均未加密，请妥善保管。

脱敏诊断日志不随备份导出。你可以主动预览、复制诊断信息或保存为 TXT 文件。扩展不会自动上传日志，文件由你自行保管并决定是否发送。

所有数据分享图都在你的浏览器中生成，扩展不会上传或代为发布。图片可能包含你和推友的用户名、头像、粉丝总数、互动排名、回复次数和曝光等数据。月账可打码用户名，组合图可分别隐藏本人的用户名和粉丝总数、打码他人的用户名。这些设置只适用于对应的分享图，请在分享前检查图片。

设置页中的赞赏码是一张图片。扫码后的付款由微信处理，扩展不会获得付款信息。

## 你的控制权

- 在「今日 → 待回清单」可关掉单条保存入口或浏览器通知、取消提醒、移出待回。关闭入口不会删除已保存的条目。
- 在“足迹”中可单独删除或清空足迹。关闭足迹后，“在火”仍会记录帖子。关闭“在火”记录会同时暂停足迹。恢复备份后，导入的足迹需重新开启记录。
- 在“设置”中关闭通知页开关，即可停止读取和显示回复上下文。
- 在“设置”中关闭关注按钮开关，即可停止识别和显示关注按钮。
- 可在「设置 → 关于 → 导出诊断日志」中确认清空本机诊断记录。操作不会删除已导出的文件。错误提示旁也可打开诊断日志。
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

Last updated December 31, 2026

**Wanglaibu keeps records in this browser. The developer does not operate a server to receive these records or sell your data.** The extension contacts X to provide its features. Your browser contacts Hugging Face and its file hosts only when you choose to download a model.

### Data handled

- **Your X account**: account ID, username, join date, and following and follower counts.
- **Your following and follower lists**: each account's ID, username, display name, join date, avatar address, bio, verification status, following, follower and post counts, whether it is protected or restricted, how you follow each other, and changes to their username or display name.
- **Connection history.** The extension stores detected changes, follows and unfollows you perform in the extension, their times and your follower count at each day's last scan. For follow-back deadlines and Sleep mode protection, it separately keeps the latest follow, unfollow or roster observation and its time per account and contact ID. These states are retained beyond the most recent 5,000 events. Contact updates use the local roster and existing public exchanges.
- **Your daily numbers**: posts, replies, views, views from verified users, new follows and unfollows for each day, and your qualified view total at each update. These are read from X's Analytics and creator pages and saved only after you select “Update”.
- **What you enter**: groups, starred contacts, keywords, notes, skip list, batch limits, cooldown time, display language, the X Analytics translation switch, the Notifications reply context switch, the follow button switch, the Sleep mode unfollow threshold, and the X list ID you enter in the Hot tab.
- **Posts you view (off by default)**: saved when Hot recording is enabled, including when you enable History. This includes post text, publication time, public engagement counts, the author's public profile, the ID of the post it replies to, when you saw the post, and IDs, authors, recipients and times of replies in both directions. When you select “Read list” in the Hot tab, the extension opens the X list you entered and scrolls it so that the X page loads its posts, then returns to your previous page.
- **Sign-in verification data**: the extension uses the current X page's signed-in session and verification values to read lists from x.com and submit follow or unfollow requests. If the page does not provide your username, the extension requests the signed-in account's profile from x.com. If the username remains unavailable, it may retry after a delay, for a total of up to three requests per page while the same account stays signed in. Verification values are not saved or sent to anyone else. The extension does not read your password or direct messages.

**Picks and Ideas.** With Hot recording enabled, stored posts also include source types, truncation, quote and media flags and expanded links. Topics, list IDs, time ranges, feedback, your topic folders, saved titles, notes, source and related post IDs, writing status, timestamps and optional published links are stored per account. Saving an idea does not extend post retention. Text kept in a saved title or note remains until deleted. Ideas displays saved posts alongside notes. Similarity matching and source comparisons run locally. Copying sources places the selected links and notes on the system clipboard. You can reset feedback, delete ideas or clear local data.

**Reply list.** Even with both Hot and History off, you can enable the Reply later shortcut in Today → Reply list. Each click saves only the selected post and leaves automatic recording off. The extension stores the post ID, author handle, author ID and display name when available, an excerpt of up to 800 characters, media types, when you marked the post, reply status and time, the reminder time and whether a notification was issued for that reminder. Later and Saved share a limit of 500 posts per account. Removing a post saved only through Reply later deletes that entry. Replied items outside Saved follow the retention rules for ordinary History.

The list uses existing local records of public exchanges to move posts with a direct reply to Replied and flag possible missed replies from the past seven days. You can also mark an item as replied or dismiss a suggestion. Dismissal records contain only post IDs and dismissal times, up to 500 items for seven days. The extension does not fetch past conversations for this list or send replies on your behalf.

**Manual scans.** The extension opens a temporary X tab to check Quality filter before scanning. It never changes that setting. A quick scan checks follow backs in Following and displays a warning if the filter is on or unavailable. A full scan reads Following and Followers in your current session. It checks the filter again before updating your roster and pauses if either check fails. It collapses rows or reloads the same tab with the saved cursor. It updates the roster only after reaching the last page and matching the unique follower count to the total shown by X.

**Background scans and alerts.** Manual quick and full scans continue when you close the side panel. When X rate limits requests, a Chrome alarm (the `alarms` permission) schedules a retry after the reset. Quitting Chrome stops the scan. When Chrome reopens, the extension checks unfinished manual scans and their checkpoints and tries to resume them. If X stops loading in the background, you can choose to continue in the foreground. A badge on the extension icon indicates completion or a need for attention.

**Browser notifications.** Scan and background task alerts and reply reminders have separate switches in the current browser profile. They share the optional `notifications` permission. Task alerts show only the status and next step. With reply notifications enabled, Chrome alarms check reminders for the current X account. A notification directs you to Today when a reply is due, without showing authors or post text. Due items remain visible in the panel without this permission.

**Scan checkpoints.** Manual scans store a temporary checkpoint locally per account. It includes list entries, the pagination cursor, scan stage, tab and document identifiers, progress and rate limit reset time. The extension also stores the background task status and temporary tab URL locally. Checkpoints contain no sign-in credentials and are excluded from backups. When reopening Followers, the extension checks the start of the list before using the saved cursor in the X pagination request for the same account. Finishing or stopping a scan, discarding progress, restoring that account or clearing local data removes the checkpoint. It expires 24 hours after the last update or one hour after the rate limit resets, whichever comes later, and is cleared on the next read.

**Redacted diagnostic logs.** Once you accept the data notice, the extension records diagnostic events locally to help troubleshoot problems. It records only predefined fields, such as event times, extension version, browser major version, operating system category, interface language, narrow or wide layout, account detection and profile parsing results, the source used to identify the username, the type of task page where detection failed, retry details for account detection, scan stages and progress, count check results and differences, Quality Filter status, rate-limit waits, retry and resume status, batch and Sleep mode status, action categories, HTTP status codes, and standard error codes. The log excludes handles, display names, account IDs, follower and following lists, notes, groups, direct messages, post text, URLs, cookies, tokens, request headers, raw request contents, raw API responses, and pagination cursors.

**Clean timeline.** Off by default. The extension stores the mode, phrases, hashtags, removed defaults, allowed author handles and pause deadline per account. It marks or collapses matching short invitations only on X Home, checking reposts against the original text and author. Text selected on Home or a public post page becomes a rule only when you add it. Preview text is never saved. Expansion choices last only on the current page. Collapsed posts do not add History reading time. Hot recording is independent.

**Daily Clean timeline statistics.** History is not required. While Clean timeline is on and unpaused, Home posts or collapsed notices count after at least 0.65 seconds of continuous visibility. Ads are skipped. An original post and its reposts count once per account and local day across tabs, based on the first qualifying view. Statistics store only daily category totals and deduplication hashes derived from the account ID, local date and original post ID. They exclude authors, text and individual viewing times. An alarm clears old statistics when the local date changes. The extension also checks for expired records at browser startup. Share images show only the date and totals.

**Last conversation.** Off by default. On Home or post pages, the extension checks existing public reply records for the current account and author ID. Clicking the entry shows up to three locally recorded excerpts, times and original links along a verified direct reply chain. Missing context is never generated. Text is unavailable here 30 days after publication. Disabling the entry leaves existing logs intact. This feature does not enable recording, read direct messages or request conversation history from X. Entries and open conversations may appear in screenshots or screen shares.

**By memory.** Searches run locally over the current account’s History. Find similar in Ideas can use the same model to compare local source text, titles and notes. Queries and comparison text are never uploaded or saved as search history. Word-based search works without a model. The extension includes a local inference runtime. It downloads Chinese BGE model files only when you choose Download. Embeddings stay in the current panel’s memory and are released after idle time outside search or comparison, or immediately when you switch accounts, delete or clear History, unload, or close the panel. Files are shared within a browser profile and excluded from backups. Delete BGE or old E5 files in Settings → Semantic history search, clear local data or remove the extension.

**Reply drafts.** Drafts stay in panel memory until you close the editor or switch accounts. Copied text goes to the system clipboard. The extension never fills or sends a reply on X.

Recommendations, matching and writing prompts run locally. Opening an X topic search from Picks sends the terms you confirm to X. Lists and original posts also open on X. History search does not make these requests.

History is off by default and enabled separately per account. When enabled, it records X posts that remain visible long enough, including post ID, author, excerpt (up to 800 characters), media types, time viewed, reading position, and Saved and Later flags. Visibility after scrolling and time in view are used to determine reading progress on X.

The extension shows “Terms and data use” when first opened. Until you select “Agree and start”, it does not connect to or save your X data. After you agree, it recognizes list, post and analytics data that x.com pages load. The extension uses your account ID to separate accounts and your join date for anniversary reminders. Lists are stored when you scan or follow someone. Automatic post recording requires a separate opt-in. Saving one post for later leaves recording off if it was off.

Chinese text for X Analytics is off by default. When on, the extension replaces English text on that page with Chinese inside your browser. It does not save the page content or send it to a translation service.

Reply context on the Notifications page is off by default. When on and you view replies on X's Notifications page, the extension finds the post each reply answers and the post one level above that, reads their text, publication time and author's public profile, and shows a line above the reply. It uses data the X page has already loaded where possible, and otherwise reads the posts from x.com using your current X session. These posts are kept only in the current page's memory and are discarded when the page is closed or refreshed. They are not saved.

When group labels are enabled, the extension displays local groups and notes on X profiles, Home and lists. Page scripts may read this information. It may also appear in screenshots and screen shares.

The follow button is off by default. When on and you browse your X home timeline or a post page (the post and its replies), the extension identifies each post's author and how you follow each other from data the X page has already loaded, and shows “Follow”, “Follow back”, “Following” or “Mutual” at the top right of the post. It makes no extra requests to X for this. These relationships are kept only in the current page's memory and are not saved. It may also show your locally saved note, past unfollow history or previous name above the post or in the tooltip, and lets you edit the note inline. When you select “Follow” or “Follow back”, the extension submits the follow request to x.com using your current X session and records the follow and the account's public profile in your connection history.

Batch follow backs, batch unfollows and Sleep mode require your confirmation. They keep running when you close the side panel. The extension saves progress and the remaining queue locally for each account. It checks the relationship with x.com before each action using the current X session. Quitting Chrome pauses these tasks. After restarting Chrome, you must confirm again. The extension checks both lists before continuing.

Sleep mode is off by default. It starts with a full scan and waits a random 30 to 45 minutes after each round. Later rounds check your following list and latest followers, with periodic full scans. The session log contains accounts, times and outcomes. It stays on this device until you dismiss the summary. Sleep mode stops if Quality filter is on or unavailable. It follows back or unfollows according to your settings, with a maximum of 15 actions per round and the same rate limits and cooldown as manual batches. The extension uses the browser’s `power` permission to request that the system stay awake during Sleep mode. The display can turn off. Stopping Sleep mode releases this request. The power management API neither reads nor transmits data.

Saving post media is off by default and requests the optional downloads permission only when turned on. When on, the extension identifies native X photo, GIF and video URLs (restricted strictly to pbs.twimg.com and video.twimg.com) from data the X page already loads. Photos and ordinary videos are saved directly. A local offscreen document converts X animations to looping GIFs and packages multiple items into ZIP files. Temporary Blob URLs are revoked after completion or cancellation. For external video links such as YouTube or Bilibili, it only copies a local yt-dlp command or link to your clipboard and never accesses or downloads from external sites.

The radar loads avatars from X and remembers the contact limit and time window per account. Radar images include your handle and the handles of displayed contacts. Initials replace unavailable avatars. Post cards and photo copying are off by default. Enabling them requests optional access to https://pbs.twimg.com/* for photos and avatars. The extension renders visible post content, selected context, quotes and images locally as PNG files for you to copy or download. Previews may include usernames and post text.

### How data is used

The extension uses data to organize contacts, show follow changes and contact updates, revisit public conversations, manage replies and reminders, and carry out follows or unfollows you request, including through Sleep mode. Local features also include statistics and reports, post momentum estimates, Ideas and notes, optional reply context and relationship labels, filtering short invitations on Home, History search and reading positions. Data is not used for advertising, credit assessment or model training.

### Storage and retention

- Data is kept in your browser's local storage and is not synced through your browser account. The extension does not add its own encryption, so anyone with access to your computer and browser profile may be able to see it.
- Hot posts published more than 30 days ago are deleted the next time you start the browser or open the side panel. Reply IDs, account IDs and timestamps are retained separately for long-term reports.
- Ordinary history lasts 30 days after the last view or reply mark, whichever is later, up to 2,000 entries per account. Cleanup runs at browser startup or when using History. Saved and Later keep up to 500 entries together until unpinned or removed. Relationship changes and retention samples each keep up to 5,000 entries.
- Redacted diagnostic logs are kept locally, up to 2,000 entries from the most recent 48 hours per browser profile. Entries outside those limits expire automatically. A profile’s log may include events from multiple accounts without identifying those accounts.
- Other data is kept until you clear it or uninstall the extension.

### Sharing

The extension does not share your X data with third parties. It communicates with X's websites to read images, lists and daily numbers, read your own account profile when the page does not show your username, read the posts that replies on the Notifications page answer, read X's public web script files, and submit follows or unfollows you request. X's own privacy policy applies to how X handles those requests.

Only when you choose to download a model does the browser contact Hugging Face and its file delivery service. They receive your IP address, requested file names and ordinary network request information. Requests omit credentials, X account details, posts, search terms, notes and drafts. Loading models and searching do not contact a model service.

You can export lists as CSV files or create a JSON backup to restore after reinstalling or changing computers. Backups include rosters, connection history, follower counts, daily numbers, notes, groups, stars, retention samples, recorded posts and replies, and History (including keywords, reading positions, individually saved posts and their Later or Replied status). Standard settings include the Hot list ID and the Clean timeline mode, rules and author exceptions. Only selecting “Include preferences and ideas” adds Picks topics, lists, time ranges and feedback, along with Ideas folders and notes.

Backups exclude sign-in verification data, scan checkpoints, model files, reminder times, notification flags and preferences, dismissed suggestions, the Reply later shortcut setting, Clean timeline pauses, daily Clean timeline statistics and deduplication hashes. Neither CSV nor JSON files are encrypted. Keep exported files safe.

Redacted diagnostic logs are excluded from backups. You can preview and copy the report or save it as a TXT file. The extension never uploads the log automatically. You decide how to keep or share exported files.

All report images are generated in your browser. The extension does not upload or publish them. Images may show your handle and other people’s handles, avatars, follower totals, rankings, reply counts and views. The monthly ledger can mask handles. In a combined report, you can hide your handle and follower total and mask other handles independently. These options apply only to the respective image. Check each image before sharing.

The tip code in Settings is an image. Payments made by scanning it are handled by WeChat, and the extension receives no payment information.

### Your controls

- In Today → Reply list, hide the Reply later shortcut, turn off browser notifications, cancel reminders or remove pending items. Hiding the shortcut leaves existing items intact.
- Remove individual entries or clear History. Turning History off leaves Hot recording active. Turning off Hot recording pauses History too. Imported history needs a fresh opt-in to resume recording.
- Turn off the Notifications switch in Settings to stop reading and showing reply context.
- Turn off the follow button switch in Settings to stop identifying relationships and showing follow buttons.
- Go to Settings → About → Export diagnostic log to clear local diagnostic entries after confirming. This does not delete files you have already exported. Errors may also offer a shortcut to the diagnostic log.
- Select “Clear local data” in Settings to delete everything the extension has saved and withdraw your consent. Files you have exported are not affected and must be deleted separately. This cannot be undone, and you must agree again before further use.
- Uninstalling the extension also deletes its local data.

### Limited Use

Wanglaibu's use of user data complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

### Changes and contact

If this policy changes, this page and its effective date will be updated. Significant changes to data handling will also be shown in the extension.

For questions, [open a GitHub issue](https://github.com/lqqk7/wanglaibu/issues) (publicly visible) or email [mail@liqq.me](mailto:mail@liqq.me).

Wanglaibu is developed by an individual and is not affiliated with X Corp.
