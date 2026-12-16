# X Helper

[luyao-wu](https://github.com/luyao-wu) · [简体中文](README.zh-CN.md) · [Privacy policy](PRIVACY.md#english) · [Download ZIP](https://github.com/luyao-wu/x-helper/archive/refs/heads/main.zip) · [Install userscript](https://raw.githubusercontent.com/luyao-wu/x-helper/main/userscript/x-helper.user.js)

Read view counts next to Like as you scroll through X. Keep Grok in the action bar, hover for the full count, or click through to post analytics when X makes it available.

<img src="assets/panel.png" width="352" alt="X Helper settings with layout choices and an exact count toggle">

## Chrome and Edge

1. [Download the repository](https://github.com/luyao-wu/x-helper/archive/refs/heads/main.zip) and unzip it. Keep the folder that contains `manifest.json`.
2. Enable Developer mode at `chrome://extensions/` or `edge://extensions/`.
3. Select **Load unpacked** and choose the extracted folder.
4. Open **X Helper** in the toolbar. Read the [privacy policy](PRIVACY.md#english), choose **同意并启用** (Agree and enable) and refresh any open X tabs. Choosing **暂不启用** (Not now) leaves the counter off. You can decide later by reopening the popup.

**Updating an unpacked installation** — Replace the files in the folder you originally loaded. Click **Reload** on the X Helper card in `chrome://extensions/` or `edge://extensions/`, then refresh your X tabs. Refreshing the website alone leaves the old extension code loaded.

## Settings and privacy

The extension waits for your consent before reading post data. It processes counts and post links on your device and stores your choices locally in the browser. The popup controls are in Chinese.

| Control | What it does |
| --- | --- |
| 共存模式 | Show views alongside Grok, skipping counters that X already displays. |
| 经典模式 | Try to restore X's native counter at page startup. Reload the tab when prompted. |
| 显示精确数字 | Switch between compact and full values, such as 12.3K and 12,345. |
| 已启用 | Turn off to pause counting and restore native text. Your consent and preferences are kept. |
| 撤回同意 | Withdraw consent and stop processing posts until you agree again. Reload open X tabs if you used classic mode. |

## More options

Choose one installation per browser to avoid loading the counter twice.

- **Userscript** — Open [x-helper.user.js](https://raw.githubusercontent.com/luyao-wu/x-helper/main/userscript/x-helper.user.js) with Tampermonkey or Violentmonkey installed. This standalone version runs independently of the extension's consent and settings panel. Use your userscript manager to disable or remove it.
- **Firefox** — After building, open `about:debugging#/runtime/this-firefox` and temporarily load `dist/firefox/manifest.json` for the current session.
- **Safari** — Use a userscript manager or run `xcrun safari-web-extension-converter dist/safari` on a Mac with Xcode after building.

## How it works

The counter supports both generations of X's action bar. It reads the post's React components and can fall back to the full view count in the action bar's accessibility label. It keeps existing counters in place, including the main post on a thread, and handles each reply separately.

It batches changes by post and checks visible counts every three seconds while the tab is in view. Extension settings sync across open X tabs. No API key or external service is needed.

X Helper leaves out counts that X does not provide. Changes to the web app can affect the counter and the classic layout option.

## Development

Use Node.js 22. Static checks and builds use Node built-ins. ZIP packaging also requires the system `zip` command.

```sh
npm run audit:security
npm run build
npm run build:zip
```

Browser builds go into `dist/`. The build regenerates the [userscript](userscript/x-helper.user.js) from the [page script](src/content-main.js).

```sh
npm ci
npx playwright install chromium
npm test
```

Tests use local fixtures and isolated Chromium profiles. They exercise rendering, scrolling, duplicate prevention, pausing and cross-tab updates. Live X, Firefox and Safari need separate checks.

[MIT license](LICENSE) · © 2026 luyao-wu
