<div align="center">

<img src="design/logo.svg" width="128" alt="">

<h1>Wanglaibu for X</h1>

<p>
  <img src="https://img.shields.io/github/manifest-json/v/lqqk7/wanglaibu?label=version&color=C0281B" alt="version">
  <a href="https://chromewebstore.google.com/detail/omoankipfkdheplfofaffcoiealfffpf"><img src="https://img.shields.io/chrome-web-store/v/omoankipfkdheplfofaffcoiealfffpf?label=Chrome%20Web%20Store&color=1B55C4" alt="Chrome Web Store"></a>
  <a href="https://github.com/lqqk7/wanglaibu/releases"><img src="https://img.shields.io/github/downloads/lqqk7/wanglaibu/total?color=2E7D32" alt="downloads"></a>
  <img src="https://img.shields.io/badge/Chrome-123%2B-1B55C4?logo=googlechrome&logoColor=white" alt="Chrome 123+">
  <img src="https://img.shields.io/badge/Manifest-V3-646A73" alt="Manifest V3">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-6B35B0" alt="MIT license"></a>
</p>

<p><a href="README.md">简体中文</a> · <strong>English</strong></p>

<p><strong>Who followed, who left, one page a day.</strong><br>Track X connections, save posts to answer later and find past reads in Chrome’s side panel.<br>Free forever. No ads or separate sign-up. Your records stay in this browser.</p>

<p><a href="https://github.com/lqqk7/wanglaibu/releases/tag/v0.4.0">0.4.0 release notes</a> · <a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#risk-and-disclaimer">Risk</a> · <a href="PRIVACY.md#english-version">Privacy</a> · <a href="https://github.com/lqqk7/wanglaibu/issues">Feedback</a></p>

</div>

![Returning followers and new conversations in Today](store/0.4.0/en/01-today.png)

## Install

### From the Chrome Web Store (recommended)

1. Open [Wanglaibu in the Chrome Web Store](https://chromewebstore.google.com/detail/omoankipfkdheplfofaffcoiealfffpf) and click “Add to Chrome”. The store version updates automatically.
2. Sign in to [x.com](https://x.com), then click the extension icon in the browser toolbar to open the side panel.
3. Read “Terms and data use”, click “Agree and start”, then start a scan.

> An earlier store listing has been unpublished and will not be updated. If Wanglaibu shows the ID `flmgdcaippgapkggomckmikjbegcbhcg` in `chrome://extensions`, you have the old listing. Export a backup in its Settings, install the version above, restore the backup there, then remove the old one.

### Manual install

Store updates go through review and may arrive a few days after a GitHub release. To get a new version sooner, install it manually from the release package. Chrome 123 or later is required.

1. Open the [latest release](https://github.com/lqqk7/wanglaibu/releases/latest) and download `wanglaibu-<version>.zip` under Assets.
2. Unzip it into a permanent folder. Do not move or delete the folder after installing, or the extension will stop working.
3. Open `chrome://extensions` and turn on Developer mode in the top right.
4. Click “Load unpacked” and choose the unzipped folder that contains `manifest.json`.
5. Sign in to [x.com](https://x.com), refresh the page, then click the extension icon to open the side panel.
6. Read “Terms and data use”, click “Agree and start”, then start a scan.

**Updating**: manual installs do not update automatically. Download the new package, replace the contents of the original folder with its files, reload the extension on the extensions page and refresh any open X pages. Do not remove the extension first or use a different folder, or your existing records will be lost or unavailable.

**Switching to the store version**: the two versions do not share data. Export a backup in Settings of the manual install, install the store version and restore the backup there, then remove the manual install.

## Features

| Page | What it does |
| --- | --- |
| Today | Shows your reply list, reminders, recent conversations and follower changes by day. Reminds you of new followers to follow back, people who haven’t followed back after 7 days, recent renames, and mutuals reaching 100 days or an anniversary (with shareable connection cards) |
| People | Four lists: unfollowed me, don’t follow me, I don’t follow, mutual. Click a name to open their X profile directly, with inline Unfollow, Protect, Follow back and Details buttons on every row; plus search, verification filter, active/inactive status filter, time-since-follow filter, sorting, batch actions (auto-skipping recently active contacts) and CSV export |
| Person | Your history with one person, previous names, a private note, follow or unfollow, skip in batch unfollows, and mutual connection card |
| Stats | Daily posts, replies, views, net follows, qualified views, rate and 500K ETA countdown, with a summary as text or an image. Follower count chart and 16-week activity heatmap (shareable as an image), with who came and left on any day you pick. 7-day summary and monthly ledger images, plus a combined Share Image builder where you choose sections and privacy masks to export one image. People who left and came back, and how often |
| Discover | Opens Picks. Switch to Hot, Ideas or History from this tab. Hot tracks posts you have seen and estimates whether they are still rising. Can read an X list you choose, rank posts above their author’s usual views (“Above usual”), and show only posts you have not replied to. Off by default, and not a ranking of all of X |
| Settings | Change language at the top. Expand Semantic history search, X pages, Connections and scans, Data and backups or About to manage features including Chinese text for X Analytics, a follow button on home timeline posts, post pages and replies (Follow, Follow back, Following or Mutual, plus local notes, past unfollows and previous names, off by default), Save post media (per-media Save buttons for X original photos/GIFs/videos, one-click ZIP batch download for multi-media posts via optional downloads permission, plus yt-dlp copy for external video links, off by default), Sleep mode, reply context on Notifications (shows which post each reply answers, off by default), skip list, scan and batch cooldowns, backup and restore, clear local data |

### 0.4.0 · Reply list, recent activity and post comparison

Use Today to keep track of posts you want to answer and catch up on public replies. Open Discover to organize saved posts, compare two sources and find past reads from a few clues. The screenshots show the packaged extension with sample data.

| Reply list | Possible missed replies |
| --- | --- |
| ![Save a single post and set a reminder](store/0.4.0/en/02-reply.png) | ![Check public replies you may have missed in the last seven days](store/0.4.0/en/06-missed.png) |
| **Clean timeline** | **Daily summary** |
| ![Pause filtering and see today's matches](store/0.4.0/en/03-clean.png) | ![An exported Clean timeline summary](store/0.4.0/en/08-clean-report.png) |
| **Topics and notes** | **Compare posts** |
| ![Organize saved posts and notes by topic](store/0.4.0/en/07-ideas.png) | ![Compare two posts and copy both links and notes](store/0.4.0/en/04-compare.png) |

[See a search by memory](store/0.4.0/en/05-history.png) · [All English screenshots](store/0.4.0/en) · [简体中文截图](store/0.4.0/zh)

| Task | Where to start |
| --- | --- |
| Save a post to answer | In Today → Reply list, enable Show Reply later on X. Each click saves one post, even with History off. Pick an hour from now, 20:00 tonight or 09:00 tomorrow. Due items appear in the panel even if you decline optional browser notifications. |
| Check for missed replies | With recording on in Discover → Hot, Possible shows direct replies to you from the last seven days with no direct answer found here. Replying to the same author on another post does not count. Dismiss an item, undo, mark it as replied or reopen it. The list only uses local public exchanges. It never fetches past replies or sends an answer. |
| Catch up with people | Today shows returning followers, starred contacts who came back, active contacts who stopped following you, and new conversations in the last seven days. Open a person to see the history. Active contacts need three direct replies across at least two days in the last 30 days, including a reply from them. New contacts must be first listed in the last seven days with at least two replies each way. |
| Filter short invitations | Turn on Clean timeline in Discover → Picks or Settings → X pages. Preview a sample, or select a phrase on Home or a public post page to add a rule. Filtering only runs on Home. Pause for 30 minutes or resume early. Expand today's counts to copy or download an image. |
| Organize reading | Discover → Ideas combines locally saved posts with ideas. Group by topic, take notes, find similar posts, compare two sources and copy their links with your notes. Links still work as shortcuts when local text expires. Select “Include preferences and ideas” when backing up to export topics and notes. |

Counts are per account and local day. Posts and collapsed rows count after 0.65 seconds of continuous visibility on Home. The same original counts once across tabs. Ads and paused periods are excluded. The image contains the date and totals only.

Clean timeline supports custom phrases and hashtags and checks reposts against the original text and author. This release also fixes a font warning during background scans. Clean timeline recognizes short invites with punctuation or emoji. By memory keeps individual Chinese characters entered as separate clues and ranks literal matches and complete sets of clues first. History and Find similar in Ideas share the optional BGE download. Word matching works without it.

Follow-back deadlines use the start of the current follow or the first confirmed observation of it. Unfollow protection is stored separately from the rolling 5,000 events. Lost timestamps from older builds cannot be recovered. Uncertain records are handled conservatively.

### 0.3.4 · Clean timeline, Last conversation and By memory

Collapse follow-for-follow invitations on Home, revisit a public exchange or find a post from a few words. These screenshots use sample data. Open any image to see it full size.

| Clean timeline | Last conversation |
| --- | --- |
| ![Collapsed invitations with options to show the post or always show the author](store/0.3.4/en/02-clean.png) | ![Revisiting three public messages recorded on this device](store/0.3.4/en/03-chat.png) |
| **Find posts by memory** | **People and groups** |
| ![Finding a post with the words lifetime and pricing](store/0.3.4/en/04-history.png) | ![Filtering contacts by group and protecting accounts](store/0.3.4/en/05-people.png) |

| Goal | Where | How it works |
| --- | --- | --- |
| See fewer follow exchanges and check-ins | Discover → Picks → Clean timeline, or Settings → X pages | Choose Off, Mark only or Collapse per account. Only clear, short invitations on Home qualify. Check the reason, expand one post, always show an author or undo that choice. Exceptions use handles and need updating if a handle changes. |
| Remember the last exchange with someone | Settings → X pages → Last conversation | On Home or a post page, choose Last exchange or Last reply under the author. See up to three locally recorded posts connected by direct replies, in order, with original links. One-way replies are labeled separately. No entry appears without a record. |
| Find a post without the exact words | Discover → History → By memory | Try a few words in any order or include an exact @handle. Filter by date, type, Saved or Later. Click Find or press Enter. Literal matches come first. Partial matches and similar topics appear under Possibly related. |

**Custom rules.** Clean timeline checks reposts on Home using the original text and author. Go to Settings → X pages → Clean timeline → Customize rules to add a whole phrase or hashtag. Select × to remove a rule or ＋ to restore a default. Rules are saved per account and included in backups. Greetings or built-in hashtags alone do not trigger filtering. For example, “Join my team” matches “Join my team!” but leaves “Do not join my team” visible.

All three features are free. Clean timeline works without recording. Collapsed posts accrue no History viewing time until expanded. Hot records loaded posts separately. Enable recording in Discover → Hot to collect new public exchanges. Only locally recorded replies are available. After 30 days from publication, or when the text is missing, only available times and links remain. The extension does not fetch conversation history or read direct messages.

By memory searches only this account’s recorded History, including Saved and Later. It cannot recover posts you never recorded.

There is one extension package. Clean timeline, conversation history and word-based search work without downloading a model. To search Chinese posts by meaning, choose Add semantic search in Discover → History → By memory or download BGE (about 24.3 MB) in Settings → Semantic history search. After download, searches load BGE on demand and may show up to five related posts. Open the original post to check it. Word-based search still works if you delete BGE.

- Wanglaibu contacts Hugging Face and its file hosts only when you select Download. Keep the panel open during the download. Queries and posts stay local. Initial comparisons may take time. Narrow the filters to speed up the search. Results appear in batches and canceling keeps the candidates already shown. After you leave History, the model unloads after three idle minutes. Switching accounts or selecting Unload releases it immediately. The files stay on this device. Legacy E5 files can only be deleted.
- Choose Draft reply in Picks to quote a sentence, write and copy. Closing the editor or switching accounts clears the draft. The extension does not generate follow-up questions, fill X reply fields or post replies.

### 0.3.2 · Username detection and redacted diagnostics

Wanglaibu recognizes your username from more types of profile data already loaded by X. If the page provides none, it requests the signed-in account’s profile from X and uses it only when the account ID matches. If the username remains unavailable, it may retry after a delay, for a total of up to three requests per page while the same account stays signed in. Background tasks reuse a verified username only while the signed-in account ID matches. Reuse stops if profile data conflicts or you switch accounts. This change requires no additional permissions.

If your username still isn’t recognized, open your own X profile and stay there until it loads, then try again. If the problem persists, you can include the redacted diagnostic log in your report.

### 0.3.1 · Username detection fix

When X omitted the profile link, the side panel could show a numeric account ID as a username and block quick and full scans. Wanglaibu now checks the signed-in account’s profile data already loaded by X. If it still can’t identify your username, open your own X profile and try again. No new permissions are required.

### 0.3.0 · Background scans, People and Discover

- Quick and full scans continue after you close the side panel. When X limits requests, the extension saves progress and retries after the reset. You can enable desktop alerts below the scan buttons. Full scans check X’s Quality filter and follower count before updating the roster.
- If you quit Chrome during a manual scan, the extension tries to resume it when Chrome reopens. A scan you paused stays paused until you resume it. Batch actions and Sleep mode can run in the background and require fresh confirmation after a browser restart.
- Filter accounts that unfollowed you to see whom you still follow. The individual Unfollow button is on the right in People and Details. The confirmation shows the display name and username.
- Select multiple groups in Details, or create, rename and delete groups. Enable group labels to see groups and notes under names on X profiles, Home and Lists.
- Choose Discover to open Picks, or use the shortcut in Today. With Hot recording on, Picks selects up to ten posts loaded for your current account from Home, Search, lists, profiles and post pages. Choose 24 hours, 3 days or 7 days and a topic or your own keywords. Under “Find more posts”, review a search before opening X or save multiple X lists by topic. Refresh after browsing.
- Local rules look for firsthand experiences, practical steps, observations and specific questions. Similar posts are grouped. Engagement requests can be found under Hidden and restored. Mark posts useful, choose to see less or reset your feedback. Short posts, media and irony may be misread. Your X timeline and Hot rankings stay unchanged.
- Select “Save idea” for editable prompts to test something, tell a story or consider another angle. Follow the links to the original posts and any related questions. Search Ideas, copy an outline, mark it written, add a published post link or delete it. Prompts use local templates. No model download or cloud generation is needed.
- Topics, lists, feedback and ideas are saved separately per account. To migrate them, select “Include topics, feedback and idea notes in the backup” in Settings before exporting. Keep backups private.

### GIF saving fix in 0.2.7

X animations now save as looping GIFs, both individually and in ZIP archives. Videos remain MP4 files. Conversion happens locally in your browser with no new permissions.

### New in 0.2.6

These screenshots use sample accounts, posts and numbers. Select an image to view it at full size.

| Connection radar and closest contacts | Daily report and weekly summary |
| --- | --- |
| ![Connection radar and closest contacts](store/en/10-radar.png) | ![Daily report and weekly summary](store/en/11-stats.png) |

| Groups and starred contacts | Reading history and posts saved for later |
| --- | --- |
| ![Groups and starred contacts](store/en/12-groups.png) | ![Reading history and posts saved for later](store/en/13-history.png) |

| Monthly reply views and year in review | Post cards with quoted posts |
| --- | --- |
| ![Monthly reply views and year in review](store/en/14-reports.png) | ![Post cards with quoted posts](store/en/15-postcard.png) |

- **Share images**. [Daily report](store/en/reports/daily.png), [Heatmap](store/en/reports/heatmap.png), [Weekly summary](store/en/reports/week.png), [Monthly ledger](store/en/reports/month.png), [Combined report](store/en/reports/combined.png), [Mutual card](store/en/reports/mutual.png), [Connection radar](store/en/reports/radar.png), [Contact ranking](store/en/reports/ranking.png), [Monthly replies](store/en/reports/replies.png) and [Year in review](store/en/reports/year.png). Weekly bars show daily follows and departures. The reply chart groups observed views by the date each reply was posted. Masking options apply only to the monthly ledger or combined report where selected. Check the image before sharing.
- **Stats → Connections** shows your closest contacts, an interactive radar, people you lost touch with and repeat departures and returns. Scores use replies, exchanges, active days and mutual follow duration. Radar settings are saved per account. The radar and shared image include all eligible contacts by default. Enter a positive number to show the top contacts or clear the field to show everyone. Scroll to explore larger radars. Choose all history or the last 1–365 days including today. With a date filter, only contacts with replies in that period qualify and mutual duration points are capped to that window. Copy or download a PNG with the period, avatars and handles. Open a contact to see the first recorded reply and follow order when known.
- **Followers, Replies and Year** show audience composition, departures within 24 hours, retention and reply views. The first conclusive full scan at least seven days after a new follow checks continuous retention. Pending cases are excluded. Share the ranking, monthly reply card or year in review. Reports cover local history, including up to 5,000 relationship events. Views use the latest local observation of posts published in the past 30 days.
- **People → Details**. Open Groups to select existing groups or create one at the bottom. Renaming or deleting a group affects all its members. Unchecking a group removes only this person. Select Done to save. Filter by group, protect a whole group or review its posts recorded over the past week. The Peers tag counts toward the audience breakdown. Star contacts to flag name changes and confirmed lost mutuals in Today for seven days.
- **Post tools**. Open the grid beside “…” at the top right of a post to choose Screenshot or Reply later. If only one feature is enabled, click the camera or clock directly.
- **Discover → History** requires a per-account opt-in that also enables Hot recording. History records a post after at least 45% of it (or the viewport for tall posts) is visible for about 0.65 seconds. Search excerpts by keyword, author, date or type. Save posts, mark them for later replies, delete entries, dim repeats, highlight keywords and resume reading. Up to 2,000 ordinary entries last 30 days. Saved and Later keep up to 500 entries together until removed. Excerpts contain up to 800 characters. To stop Hot recording too, turn it off in Hot.
- **Settings** has separate controls for mutual duration, reply counts, groups and profile history. Enable groups to see groups and notes under names on profiles, Home and Lists without enabling follow buttons. These labels may appear in screenshots or screen shares. Set your join date for anniversary reminders. Post cards request access to X images. Copy original photos or export PNG cards with optional context, quotes, privacy controls, backgrounds and aspect ratios. Expand long posts first. Videos appear as text labels.

### Other screenshots from earlier versions

| People | Batch actions |
| --- | --- |
| ![People](store/en/2-roster.png) | ![Batch actions](store/en/3-batch.png) |

| Person | Hot |
| --- | --- |
| ![Person](store/en/4-person.png) | ![Hot](store/en/5-hot.png) |

| Follower count | Reply context |
| --- | --- |
| ![Follower count](store/en/6-stats.png) | ![Reply context on Notifications](store/en/9-reply.png) |

Accounts, posts and numbers in the screenshots are samples.

The interface is available in English and Simplified Chinese. It follows Chrome’s language by default and can be changed in Settings.

**X Analytics in Chinese**: much of X’s own [Analytics page](https://x.com/i/account_analytics) has no Chinese translation. A switch in Settings shows that text in Chinese. Post text and numbers are unchanged, and turning it off restores the page. It is off by default. CSV files downloaded from that page stay in English.

**Daily numbers**: select “Update” in Stats. The extension opens X’s Analytics and creator pages in turn, reads your own numbers and returns to where you were. Analytics requires X Premium.

- **Posts, replies, views and net follows** come from X Analytics. Posts include quotes. Net follows are new follows minus unfollows. Days follow UTC.
- **Qualified views** are times verified users saw your posts in their Home timeline, not counting replies. This is the number that must reach 500K in 90 days for creator payouts. X only gives a 90-day total, so the extension subtracts one update from the next. Results start on the second day.
- **Rate** = new qualified views ÷ all views in the same period. X rounds the total, so the result is approximate. No rate is shown if the total went down or a day in between is missing.
- **Verified share** = views from verified users ÷ all views. X provides it a day or two late.
- Accounts already earning creator payouts may not have this total. Qualified views and the rate are then not shown.
- **The summary** covers the day, the past 7 days and progress towards 500K qualified views. Copy it as text, or copy or download the image. Your follower total appears only if you scanned that day. The image shows your username.

## Before you use it

**The first scan records your starting point.** Earlier follows and unfollows can’t be recovered. Your first full scan establishes the Followers list baseline. Later full scans can track changes to it.

**There are two kinds of manual scan.**

- **Full scan** reads both your Following and Followers lists. Wanglaibu opens temporary X tabs and collapses rows it has already read so X can load the next page without scrolling. You can switch tabs or close the side panel. Leave the temporary scan tabs open.
- **Quick scan** reads only your Following list. It checks who follows you back and detects former mutuals on that list who have unfollowed you. Quality filter warnings do not block a quick scan. You can start with a quick scan and close the side panel while it runs. Use a full scan to check the entire Followers list and changes to it.

**Check [Quality filter](https://x.com/settings/notifications/filters) before a full scan.** X may hide some followers. Wanglaibu checks this setting before scanning and again before updating your roster. If X settings are unavailable at the last page, the extension saves the full list and retries verification up to three times, waiting 1, 5 and 10 minutes in turn. The scan pauses if the filter is on, the initial check fails or all retries fail. Check that the filter is off before resuming. The extension never changes the setting. To avoid recording false unfollows, it updates your roster only after reaching the last page and matching the number of unique followers to the total shown by X.

**Scans have a cooldown.** The default is 15 minutes, adjustable from 0 to 1440 in Settings. Enter 0 to turn it off. Low values are not recommended. This setting affects the gap between scans. X sets its own request limits. After a manual quick scan, you can start a full scan right away once any X rate limit has cleared.

**Background scans and alerts**

- X’s request limits still apply without scrolling. Larger accounts may need to wait through several resets. Both manual scan types save progress when they hit a rate limit and use a Chrome alarm to retry automatically after the reset.
- If X stops rendering in the background, the same dedicated tab reloads once per page with the saved cursor. If that also fails, the scan pauses. Choose Retry in background or Resume in foreground.
- A blue “↻” means scanning, orange “Ⅱ” means paused or waiting, red “!” means an error, and green “✓” means complete. Hover over the toolbar icon for details or click to open the side panel. Use the checkbox below the scan buttons to receive optional desktop notifications when a scan or batch finishes, or when a background task needs attention.

**Pause and resume**

- **Quitting Chrome during a scan** interrupts it. Reopen the same Chrome profile and Wanglaibu will automatically check your X account, Quality filter and saved progress before trying to resume. You do not need to reopen the side panel or restore the original tab. If X is still limiting requests, the scan waits until the reset.
- **Pause and save** keeps the scan paused even after Chrome restarts. Select “Resume scan” in Today when ready. Pause manually if you do not want the scan to resume automatically.
- When reopening the Followers list, Wanglaibu checks the start of the list before continuing at the saved position. A completed Following stage stays complete. If the lists no longer line up, the position has expired or the totals differ, follow the prompts in the panel to recheck the list.
- Stop and Discard progress remove the checkpoint and preserve your roster. X rate limits still apply. Checkpoints expire 24 hours after the last update or one hour after the rate limit resets, whichever comes later.

**Follow dates are not always exact.** X does not provide them, so the extension shows:

- the day of the action, for follows made in the extension;
- the day the scan found it, for follows that appeared between two scans. The real time may be slightly earlier;
- “Followed before” a date, for follows that already existed at the first scan.

The 7-day reminder counts from when you followed someone. The 100-day reminder, anniversaries and cards count from the later of the two follow dates. If either person unfollows and follows again, the count restarts. If you were already mutuals at the first scan and no start date was recorded, the card omits the duration and no anniversary reminder appears.

**Batch follow back and unfollow**

- The batch limit is 1–200, 15 by default, set separately for follow back and unfollow.
- Batch actions run 4–6 seconds apart, up to 15 every 15 minutes, then wait automatically.
- A cooldown follows each batch. The default is 30 minutes, adjustable from 0 to 1440. Enter 0 to turn it off. Low values are not recommended, as they may trigger X’s rate limits.
- The extension checks the relationship before each action. It skips accounts whose relationship has changed and stops if it cannot verify a relationship. You can stop the batch at any time.
- After you confirm, the batch keeps running when you close the side panel. Quitting Chrome pauses the task. Confirm again after reopening Chrome so the extension can verify the lists before continuing.

**Sleep mode (off by default)**

- Select “Start” under Sleep mode in Settings. The extension checks that X’s Quality filter is off before starting. The first scan covers both lists. Each round ends with a random wait of 30–45 minutes before checking your following list and newest followers again. It runs a full scan again on the first round after three hours or if the new pages cannot be matched to the previous list.
- Each full scan ends by rereading up to three pages of the newest followers. If counts still disagree or the scan was incremental, the last full roster stays intact. Missing entries alone never count as unfollows. The extension checks each relationship with X before acting and skips accounts it cannot verify. If the following count is unconfirmed, only follow-backs are allowed that round.
- Each round has 15 actions in total. It first follows back blue-check accounts in “I don’t follow”; if they can all be followed back that round, the remaining actions unfollow people in “Don’t follow me” (blue check or not), oldest follows first. The unfollow threshold can be 3, 5 or 7 days since following, or any time.
- Sleep mode skips people you previously unfollowed when following back. It protects accounts on your skip list and people you recently interacted with from automatic unfollows. Scans and relationship checks wait in the background for rate limits to reset. Action limits and batch cooldowns still apply.
- The side panel opens a dedicated Sleep mode view showing elapsed time, the current step, list checks, rate limits and retry countdowns. Select “View details” to return after minimizing. After stopping, expand the activity log in the summary. Selecting “Back to settings” clears the session log.
- Keep Chrome running. You can close the side panel or switch tabs. The extension asks the system to stay awake while sleep mode runs, and the display can turn off. Quitting Chrome pauses sleep mode. Confirm again after reopening Chrome to run a fresh scan before continuing.

## Risk and disclaimer

X’s rules do not allow bulk or automated follows and unfollows. Overuse may get your account limited or suspended. The limits above reduce this risk but do not remove it.

**You use this extension at your own risk. The developer is not liable for account limits, suspensions or other losses resulting from its use.**

Wanglaibu is developed by an individual. It is not affiliated with, endorsed by or authorized by X Corp.

## Privacy

The extension reads X data only after you agree to the terms and data use notice. Lists, history and notes stay in your local browser and can be cleared or backed up in Settings. Backup files are not encrypted, so keep them safe. See the [privacy policy](PRIVACY.md#english-version).

## Feedback

If something goes wrong, open Settings → About → Export diagnostic log or use the shortcut beside an error. Preview the redacted report before copying it or saving it as a TXT file. The log can show the source and result of username detection, the type of task page involved, and retry details. It stays on your device and retains up to 2,000 entries from the last 48 hours. You can confirm clearing the log and choose whether to share the exported file.

[Open an issue](https://github.com/lqqk7/wanglaibu/issues) or email [mail@liqq.me](mailto:mail@liqq.me) for problems or suggestions. Please hide any account details you do not want to make public in screenshots.

## Tips

The tool is free forever, and tips are entirely optional. This is a WeChat tip code:

<img src="src/reward.png" alt="WeChat tip code" width="240">

## Development

The extension uses plain JavaScript and [gifenc](src/lib/gifenc/LICENSE.md) for GIF conversion. Before loading from source, use Node.js to prepare the [bundled inference components](src/models/NOTICE.txt). Building the package and running the basic tests require no model download.

Run the following commands from the repository root. End-to-end tests use a temporary Chrome profile and a mock X site. They require Chrome and OpenSSL. The media tests in the release suite also require FFmpeg.

```bash
npm ci --prefix "$(node tools/model-eval/paths.mjs)" --ignore-scripts
node tools/model-eval/runtime.mjs
npm test              # unit tests
npm run e2e           # end-to-end tests
npm run e2e:release   # identity, scans, diagnostics, media and search without a model
npm run pack          # creates dist/wanglaibu-<version>.zip
COMMENTS_ONLY=1 npm run e2e       # verify search and drafts with no BGE files or download requests
COMMENTS_ONLY=models npm run e2e  # offline History and Ideas tests with real BGE from the local evaluation cache
# The browser tests require playwright-core and Chrome for Testing. Set PLAYWRIGHT_CORE, CHROME and CHROME_PATH as needed.
node --test --test-concurrency=1 test/*.browser.mjs test/last-chat-browser.mjs
# Use unpacked extension directories to test an in-place upgrade and an old backup in an isolated profile
WLB_PREVIOUS_UNPACKED=/path/to/0.3.4 WLB_UNPACKED=/path/to/0.4.0 node test/upgrade-from-034.mjs
# Generate both languages from the unpacked release using sample data in a temporary directory
WLB_UNPACKED=/path/to/0.4.0 PROJECT_HYGIENE_TMP=/path/to/scratch node tools/store-040.mjs
node tools/store.mjs  # generates earlier store images in both languages
```

Both [0.4.0](store/0.4.0) and [0.3.4](store/0.3.4) include English and Simplified Chinese screenshots.

| Path | Contents |
| --- | --- |
| `src/page.js` | Reads lists and posts on X pages, and performs follows and unfollows |
| `src/content.js` | Passes messages between the X page and the side panel |
| `src/analytics.js` | Chinese text for X Analytics. The dictionary is in `src/lib/analytics-zh.js` |
| `src/panel.*` | Side panel interface |
| `src/lib/` | Parsing, relationship comparison, stats, post momentum, backups and local storage |
| `src/lib/i18n.js` | English dictionary and language selection. `_locales/` holds the translated extension name and description |
| `design/` | Design files and the script that generates them |

End-to-end tests never touch a real X account. If X changes its endpoints, check `src/page.js` and `src/lib/parse.js` first.

## License

Code is released under the [MIT License](LICENSE). The tip code image is not covered. Remove `src/reward.png` when distributing a modified version, and the tips section in Settings will be hidden.
