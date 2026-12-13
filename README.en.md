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

<p><strong>Who came, who left, one page a day.</strong><br>A Chrome side panel that tracks follower changes on your X account, with batch follow back and unfollow.<br>Free forever. No ads, no sign-up. Data stays in your local browser.</p>

<p><a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#risk-and-disclaimer">Risk</a> · <a href="PRIVACY.md#english-version">Privacy</a> · <a href="https://github.com/lqqk7/wanglaibu/issues">Feedback</a></p>

</div>

![Today: new followers and unfollows by day](store/en/1-today.png)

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
| Today | Lists new followers and unfollows by day. Reminds you of new followers to follow back, people who haven’t followed back after 7 days, recent renames, and mutuals reaching 100 days or an anniversary (with shareable connection cards) |
| People | Four lists: unfollowed me, don’t follow me, I don’t follow, mutual. Click a name to open their X profile directly, with inline Unfollow, Protect, Follow back and Details buttons on every row; plus search, verification filter, active/inactive status filter, time-since-follow filter, sorting, batch actions (auto-skipping recently active contacts) and CSV export |
| Person | Your history with one person, previous names, a private note, follow or unfollow, skip in batch unfollows, and mutual connection card |
| Stats | Daily posts, replies, views, net follows, qualified views, rate and 500K ETA countdown, with a summary as text or an image. Follower count chart and 16-week activity heatmap (shareable as an image), with who came and left on any day you pick. 7-day summary and monthly ledger images, plus a combined Share Image builder where you choose sections and privacy masks to export one image. People who left and came back, and how often |
| Hot | Tracks posts you have seen and estimates whether they are still rising. Can read an X list you choose, rank posts above their author’s usual views (“Above usual”), and show only posts you have not replied to. Off by default, and not a ranking of all of X |
| Settings | Display language, Chinese text for X Analytics, a follow button on home timeline posts, post pages and replies (Follow, Follow back, Following or Mutual, plus local notes, past unfollows and previous names, off by default), Save post media (per-media Save buttons for X original photos/GIFs/videos, one-click ZIP batch download for multi-media posts via optional downloads permission, plus yt-dlp copy for external video links, off by default), Sleep mode, reply context on Notifications (shows which post each reply answers, off by default), skip list, scan and batch cooldowns, backup and restore, clear local data |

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
- **People → Details** accepts comma-separated groups. Filter by group, protect a whole group or review its posts recorded over the past week. The Peers tag counts toward the audience breakdown. Star contacts to flag name changes and confirmed lost mutuals in Today for seven days.
- **Hot → History** requires a per-account opt-in that also enables Hot recording. History records a post after at least 45% of it (or the viewport for tall posts) is visible for about 0.65 seconds. Search excerpts by keyword, author, date or type. Save posts, mark them for later replies, delete entries, dim repeats, highlight keywords and resume reading. Up to 2,000 ordinary entries last 30 days. Saved and Later keep up to 500 entries together until removed. Excerpts contain up to 800 characters. To stop Hot recording too, turn it off in Hot.
- **Settings** has separate controls for mutual duration, reply counts, groups and profile history. Set your join date for anniversary reminders. Post cards request access to X images. Copy original photos or export PNG cards with optional context, quotes, privacy controls, backgrounds and aspect ratios. Expand long posts first. Videos appear as text labels.

### Other screenshots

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

**Changes appear from the second scan.** The first scan only saves your starting point. It cannot recover earlier follows or unfollows.

**There are two kinds of scan:**

- **Full scan** reads every account you follow and every follower. It is the most complete, and takes longer on larger accounts. The first scan is always a full scan.
- **Quick scan** reads every account you follow, but only the top of your follower list. It stops after 40 known followers in a row. If someone you don’t follow unfollows you, a quick scan cannot tell who it was. The extension checks against the follower count X shows and suggests a full scan when the numbers differ. One new follower and one unfollow cancel out and cannot be caught this way, so run a full scan from time to time.

**Scans have a cooldown.** The default is 15 minutes, adjustable from 0 to 1440 in Settings. Enter 0 to turn it off. Low values are not recommended. X limits how many pages can be read in 15 minutes, so scanning too often makes a scan pause until the limit resets. Neither scan is available during the cooldown, unless a quick scan’s numbers don’t match. You can then run a full scan right away.

Only the X page itself can load the follower list, so the page scrolls on its own during a scan. The extension reads the list data the page receives. It does not take screenshots. Keep that X page visible during a scan. Don’t switch tabs, minimize the window or close the side panel. The scan pauses while the page is hidden and continues when you return. Closing the side panel stops it.

**Follow dates are not always exact.** X does not provide them, so the extension shows:

- the day of the action, for follows made in the extension;
- the day the scan found it, for follows that appeared between two scans. The real time may be slightly earlier;
- “Followed before” a date, for follows that already existed at the first scan.

The 7-day, 100-day and anniversary reminders use these dates. If someone followed you before the first scan, the date is unknown and there is no anniversary reminder.

**Batch actions are limited:**

- The batch limit is 1–200, 15 by default, set separately for follow back and unfollow.
- Actions run 5–8 seconds apart, up to 15 every 15 minutes, then wait automatically.
- A cooldown follows each batch. The default is 30 minutes, adjustable from 0 to 1440. Enter 0 to turn it off. Low values are not recommended, as they may trigger X’s rate limits.
- Any error from X stops the batch. You can also stop it at any time.

**Sleep mode (off by default):**

- Select “Start” in Settings and confirm. It scans every 30–60 minutes (random): quick scans normally, and a full scan only when the numbers don’t match or the last full scan was over 4 hours ago.
- Each round has 15 actions in total. It first follows back blue-check accounts in “I don’t follow”; if they can all be followed back that round, the remaining actions unfollow people in “Don’t follow me” (blue check or not), oldest follows first. The unfollow threshold can be 3, 5 or 7 days since following, or any time.
- People you unfollowed won’t be followed again, and people on the skip list won’t be unfollowed. Rate limits and batch cooldown still apply, and any X error stops it.
- While it runs, keep the computer awake, the browser and side panel open, and the X page in front and untouched. The extension keeps the screen awake; closing the side panel stops it.

## Risk and disclaimer

X’s rules do not allow bulk or automated follows and unfollows. Overuse may get your account limited or suspended. The limits above reduce this risk but do not remove it.

**You use this extension at your own risk. The developer is not liable for account limits, suspensions or other losses resulting from its use.**

Wanglaibu is developed by an individual. It is not affiliated with, endorsed by or authorized by X Corp.

## Privacy

The extension reads X data only after you agree to the terms and data use notice. Lists, history and notes stay in your local browser and can be cleared or backed up in Settings. Backup files are not encrypted, so keep them safe. See the [privacy policy](PRIVACY.md#english-version).

## Feedback

[Open an issue](https://github.com/lqqk7/wanglaibu/issues) or email [mail@liqq.me](mailto:mail@liqq.me) for problems or suggestions. Please hide any account details you do not want to make public in screenshots.

## Tips

The tool is free forever, and tips are entirely optional. This is a WeChat tip code:

<img src="src/reward.png" alt="WeChat tip code" width="240">

## Development

Plain JavaScript with [gifenc](src/lib/gifenc/LICENSE.md) 1.0.3 bundled. No build step is required. Tests and tools need Node.js. End-to-end tests also need Chrome and OpenSSL. Install FFmpeg to run the GIF and ZIP tests with `MEDIA_ONLY=1 npm run e2e`.

```bash
npm test              # unit tests
npm run e2e           # end-to-end tests in real Chrome against a mock X
npm run pack          # creates dist/wanglaibu-<version>.zip
node tools/store.mjs  # creates store images in both languages
```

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
