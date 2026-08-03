# GingerPlayer

GingerPlayer 是一个 Manifest V3 Chrome 扩展，可将哔哩哔哩视频的 DASH 音频交给扩展 offscreen 页面后台播放。点击播放不会打开、跳转或激活视频页面，关闭弹窗后音乐仍会继续。

## 安装

1. 打开 `chrome://extensions`。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择 `D:\develop\GingerPlayer`。

## 使用

- 支持关键词、BV号、av号和完整视频链接搜索。
- BV/av号或链接后可追加 `#00:15-01:45`，只后台播放指定片段。
- 可以把当前打开的哔哩哔哩视频加入播放队列。
- 支持播放/暂停、进度、音量、上一首、下一首、随机排序、队列循环和单曲循环。
- 可新建、重命名、删除歌单，并从任意歌曲卡片加入歌单或整单播放。
- 播放队列、歌单、收藏和最近播放保存在 Chrome 本地存储中。
- Chrome 媒体控制可显示歌曲信息并控制后台播放器。
- 右上角和曲目卡片的外链按钮只用于用户主动查看源视频，不参与播放。

## 架构

- `src/background.js` 获取视频信息、`cid` 和 DASH 音频地址，并协调播放队列。
- `offscreen.html` 与 `src/offscreen.js` 持有真正的 `<audio>` 元素，负责后台播放。
- `rules/bilibili-media.json` 只为哔哩哔哩媒体 CDN 请求补充播放所需的站点来源。
- `popup.html` 与 `src/popup.js` 提供中文播放器界面。
- 扩展不注入 Bilibili 页面，也不依赖视频标签页持续存在。

## 验证

Windows PowerShell 建议使用：

```powershell
npm.cmd test
npm.cmd run check
npm.cmd run diagnose
npm.cmd run visual:smoke
npm.cmd run extension:smoke
npm.cmd run bilibili:probe
```

真实 Chrome 后台播放验收步骤见 [docs/manual-e2e.md](docs/manual-e2e.md)。部分正式版 Google Chrome 会拒绝命令行 `--load-extension`，这时可手动加载扩展，或通过 `CHROME_PATH` 指向 Chromium / Chrome for Testing 后重跑自动化检查。

## 注意

- 音频地址由哔哩哔哩接口实时生成并带有有效期，每次开始新歌曲时都会重新获取。
- 接口限流、登录状态或版权区域限制可能导致个别视频无法解析或播放。
