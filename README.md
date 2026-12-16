# X Helper

[luyao-wu](https://github.com/luyao-wu) · [简体中文](README.zh-CN.md) · [Download ZIP](https://github.com/luyao-wu/x-helper/archive/refs/heads/main.zip) · [Install userscript](https://raw.githubusercontent.com/luyao-wu/x-helper/main/userscript/x-helper.user.js)

Read view counts next to Like as you scroll through X. Keep Grok in the action bar, hover for the full count, or click through to post analytics when X makes it available.

<img src="assets/panel.png" width="352" alt="X Helper settings with layout choices and an exact count toggle">

## Chrome and Edge

1. [Download the repository](https://github.com/luyao-wu/x-helper/archive/refs/heads/main.zip) and unzip it. Keep the folder that contains `manifest.json`.
2. Enable Developer mode at `chrome://extensions/` or `edge://extensions/`.
3. Select **Load unpacked**, choose the extracted folder and refresh open X tabs.

Open **X Helper** in the browser toolbar. The controls are in Chinese.

| Control | What it does |
| --- | --- |
| 共存模式 | Show views alongside Grok, skipping counters that X already displays. |
| 经典模式 | Ask X to use its classic layout at page startup. Reload the tab when prompted. |
| 显示精确数字 | Switch between compact and full values, such as 12.3K and 12,345. |
| 已启用 | Turn off to remove added counters and restore native text. |

## More options

Choose one installation per browser to avoid loading the counter twice.

- **Userscript** — Open [x-helper.user.js](https://raw.githubusercontent.com/luyao-wu/x-helper/main/userscript/x-helper.user.js) with Tampermonkey or Violentmonkey installed. This edition provides the default layout without a settings panel.
- **Firefox** — After building, open `about:debugging#/runtime/this-firefox` and temporarily load `dist/firefox/manifest.json` for the current session.
- **Safari** — Use a userscript manager or run `xcrun safari-web-extension-converter dist/safari` on a Mac with Xcode after building.

## How it works

The counter reads data already present in the React components on X. It batches changes by post and checks visible counts every three seconds while the tab is in view. Extension settings sync across open X tabs. No API key or external service is needed.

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
