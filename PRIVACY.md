# X Helper 隐私政策

[English](#english) · [项目主页](README.zh-CN.md)

本政策适用于 luyao-wu 开发的 **X Helper 1.0.2 Chrome 扩展**。扩展在 X 网页上显示和格式化帖子浏览量。独立安装的用户脚本由用户脚本管理器单独控制。

## 同意与使用范围

首次打开扩展面板时，你可以选择「同意并启用」或「暂不启用」。在你同意并启用前，扩展不会读取帖子信息。扩展只在以下网站的 HTTPS 页面上处理帖子数据。

- `x.com` 和 `mobile.x.com`
- `twitter.com` 和 `mobile.twitter.com`

## 处理哪些信息

| 信息 | 用途 |
| --- | --- |
| 帖子标识、帖子链接、公开账号名、浏览量 | 将浏览量匹配到对应帖子，生成指向 X 帖子分析页的链接。 |
| 当前页面路径、语言、操作栏标签和布局 | 区分主帖和回复，定位计数位置，选择数字格式并避免重复显示。选择经典模式时，扩展会尝试调整当前页的布局开关。 |
| 当前标签页的网址 | 同意后打开面板时，扩展通过 `activeTab` 判断当前标签页是否受支持，并在需要时提供刷新按钮。即使打开的是其他网站，也会在本机进行网址判断。 |
| 同意状态、启用状态、显示模式和数字格式 | 在同一浏览器配置文件的各个 X 标签页中应用你的选择。 |

## 存储和共享

扩展在设备上处理页面信息，不保存帖子、账号名、浏览量或网址记录。仅将上表最后一行的设置保存在 Chrome 的扩展本地存储（`chrome.storage.local`）中。扩展不读取登录 Cookie 或密码，不向开发者或第三方上传这些信息，也不出售数据或使用广告、跟踪或统计服务。

点击帖子分析链接或刷新页面时，浏览器会访问 X，适用 [X 隐私政策](https://x.com/privacy)。

## 暂停、撤回和删除

- 关闭面板顶部的开关即可**暂停**读取帖子和显示计数。你的同意状态和显示偏好会保留。
- 在面板中点击「**撤回同意**」即可停止处理帖子信息。再次使用时需重新同意。若之前使用了经典模式，请刷新已打开的 X 页面以恢复网站自身的布局设置。
- 要**删除设置**，请在 `chrome://extensions/` 中移除 X Helper，Chrome 会清除扩展本地存储。1.0.2 不再将偏好写入网站本地存储。旧版本可能留下名为 `x-helper.settings` 的副本，可通过清除相应网站的数据删除。清除网站数据也可能使你退出登录。

## 数据使用与联系

X Helper 对通过 Google API 获取的信息的使用遵守 [Chrome 网上应用店用户数据政策及其有限使用要求](https://developer.chrome.com/docs/webstore/program-policies/limited-use)。

如有疑问，请通过 [GitHub 项目反馈页](https://github.com/luyao-wu/x-helper/issues) 联系开发者。反馈内容公开可见，请勿提交账号凭据或其他敏感信息。

## English

This privacy policy covers **X Helper 1.0.2 for Chrome**, developed by luyao-wu. The extension displays and formats post view counts on X. If you install the standalone userscript, its controls are separate and managed by your userscript manager.

### Consent and scope

When you first open the popup, choose **同意并启用** (Agree and enable) or **暂不启用** (Not now). The extension waits for your consent and activation before reading post data. It processes posts only on HTTPS pages at `x.com`, `mobile.x.com`, `twitter.com` and `mobile.twitter.com`.

### Information used

| Information | Purpose |
| --- | --- |
| Post IDs, post links, public account handles and view counts | Match each count to its post and link to post analytics on X. |
| Page path, language, action labels and layout | Distinguish replies from the main post, place and format counts, and avoid duplicates. Classic mode also tries to adjust a layout setting on the current page. |
| Active tab URL | When you open the popup after consent, the extension uses `activeTab` to check whether it supports the current tab and offer a reload button when needed. This local URL check also applies when the tab is on another site. |
| Consent, enabled status, display mode and number format | Apply your choices across open X tabs in the same browser profile. |

### Storage and sharing

X Helper processes page information on your device. It keeps no history of posts, account handles, view counts or URLs. Only the preferences in the last row above are saved in the extension's local storage (`chrome.storage.local`). X Helper does not read login cookies or passwords, upload this information to the developer or third parties, sell data, or use advertising, tracking or analytics services.

Clicking a post analytics link or reloading a page takes your browser to X, where the [X Privacy Policy](https://x.com/privacy) applies.

### Pause, withdraw consent or delete settings

- **Pause** using the switch at the top of the popup. The extension stops reading posts and displaying counts while keeping your consent and preferences.
- **Withdraw consent** by selecting **撤回同意** in the popup. The extension stops processing posts until you agree again. If you used classic mode, reload open X tabs to restore the site's own layout settings.
- **Delete settings** by removing X Helper at `chrome://extensions/`. Chrome clears the extension's local storage on removal. Version 1.0.2 no longer writes preferences to website storage. Older versions may have left a copy called `x-helper.settings`. Clearing site data for the affected site removes this copy and may sign you out.

### Data use and contact

X Helper uses information received from Google APIs in accordance with the [Chrome Web Store User Data Policy, including the Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

Contact the developer through [GitHub Issues](https://github.com/luyao-wu/x-helper/issues). Issues are public, so please leave out credentials and other sensitive information.
