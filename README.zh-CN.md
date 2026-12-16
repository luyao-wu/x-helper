# X Helper

[luyao-wu](https://github.com/luyao-wu) · [English](README.md) · [隐私政策](PRIVACY.md) · [下载源码](https://github.com/luyao-wu/x-helper/archive/refs/heads/main.zip) · [安装用户脚本](https://raw.githubusercontent.com/luyao-wu/x-helper/main/userscript/x-helper.user.js)

在 X 网页版刷时间线时，直接在点赞旁查看帖子浏览量。默认保留底部 Grok 按钮。鼠标移到浏览量上即可看到完整数字，点击可打开 X 提供的帖子分析入口。

<img src="assets/panel.png" width="352" alt="X Helper 设置面板，显示共存模式、经典模式和精确数字开关">

## 在 Chrome 中使用

1. [下载 ZIP](https://github.com/luyao-wu/x-helper/archive/refs/heads/main.zip)，解压后保留含有 `manifest.json` 的 `x-helper-main` 文件夹。
2. 访问 `chrome://extensions/`，打开开发者模式。Edge 用户访问 `edge://extensions/`。
3. 点击「加载已解压的扩展程序」，选择该文件夹。
4. 从工具栏打开 **X Helper**，阅读[隐私政策](PRIVACY.md)，选择「同意并启用」，再刷新已打开的 X 标签页。选择「暂不启用」会保持关闭，之后可重新打开面板再决定。

**更新已安装的版本**　用新版文件覆盖原先加载的目录，在 `chrome://extensions/` 中点击 X Helper 卡片上的「重新加载」，再刷新已打开的 X 标签页。单独刷新网页仍会使用 Chrome 已加载的扩展版本。

## 设置与隐私

扩展在你同意并启用后才读取帖子数据。浏览量和帖子链接仅在设备上处理，你的设置保存在浏览器本地。

- 开启「显示精确数字」后，`1.2万` 可显示为 `12,345`。切换「经典模式」时按提示刷新页面。
- 关闭面板顶部开关可以暂停读取帖子，同时保留同意状态和偏好。
- 点击「撤回同意」即可停止处理帖子信息，之后需重新同意才能使用。若之前使用了经典模式，请刷新已打开的 X 页面。

## 其他安装方式

浏览器扩展与用户脚本任选一种，避免同时启用。

- **用户脚本**　安装 Tampermonkey 或 Violentmonkey 后，打开 [x-helper.user.js](https://raw.githubusercontent.com/luyao-wu/x-helper/main/userscript/x-helper.user.js)。脚本独立运行，不经过扩展的同意和设置面板。要停用或删除脚本，请使用用户脚本管理器。
- **Firefox**　构建后，打开 `about:debugging#/runtime/this-firefox`，临时载入 `dist/firefox/manifest.json`。重启后需重新载入。
- **Safari**　可使用支持用户脚本的扩展，或在装有 Xcode 的 Mac 上执行 `xcrun safari-web-extension-converter dist/safari` 转换构建目录。

## 工作方式

X Helper 支持新版和旧版 X 操作栏。它从当前帖子的 React 组件读取计数，必要时使用操作栏无障碍标签中的完整浏览量，不需要 API 密钥。原生计数已显示时不重复添加。帖子详情页保留主帖原有数字，单独处理下方回复。

扩展按帧合并帖子变动，每 3 秒校对可见帖子的数字，切到后台时跳过定时校对。暂停时会移除补充的计数，并还原扩展修改过的数字。多个 X 标签页共享扩展设置。

经典模式会尝试在页面初始化时恢复 X 的原生布局。X 未提供浏览量时不会显示估算值。X 改版或调整数据字段可能影响功能。

## 开发

使用 Node.js 22。构建和静态检查只依赖 Node，生成压缩包还需系统提供 `zip`。

```sh
npm run audit:security
npm run build
npm run build:zip
```

输出目录为 `dist/`。构建同时会从 [页面脚本](src/content-main.js) 生成 [用户脚本](userscript/x-helper.user.js)。

```sh
npm ci
npx playwright install chromium
npm test
```

测试在 Chromium 的临时环境里使用模拟帖子，不需要个人账号。测试覆盖增量渲染、滚动、去重、暂停恢复和多标签页同步。线上 X、Firefox 和 Safari 仍需单独验证。

[MIT 许可证](LICENSE) · © 2026 luyao-wu
