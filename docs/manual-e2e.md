# GingerPlayer 开发与验收

日常安装见[用户指南](../README.md)。开发时可以在 `chrome://extensions` 加载项目根目录。扩展本身使用原生 ES 模块，无须构建。

## 运行检查

使用 Node.js 24。Windows PowerShell 下可用 `npm.cmd` 代替 `npm`。

```sh
npm test
npm run check
npm run diagnose
npm run extension:smoke
npm run visual:smoke
```

Chrome 冒烟测试在独立临时配置中加载扩展，检查歌单、曲库搜索、收藏、改名、歌单副本隔离、合唱署名、歌手主页和推荐返回路径。可用 `CHROME_PATH` 指定 Chrome。截图输出在 `artifacts/`。设置 `GINGER_LIVE=1` 可静音验证实际曲库刷新、B 站音频、关闭弹窗、暂停、跳转、自动切歌和推荐播放队列，需要能访问相关站点。

## 发布前

1. 更新 `src/data/catalog.json` 后，运行 `node scripts/catalog-guide.js` 重新生成[曲目表](catalog.md)。用 `node scripts/catalog-guide.js --check` 检查一致性。
2. 同步 `manifest.json`、`package.json`、用户指南和版本说明。新增运行时文件时更新 `scripts/package.ps1` 的打包清单。
3. 在 PowerShell 运行 `& .\scripts\package.ps1`。脚本写入 `downloads/GingerPlayer.zip`、检查解压后的文件哈希，并把当前进程的 `GINGER_EXTENSION_DIR` 设置为验证目录。
4. 在同一个 PowerShell 会话执行 `npm.cmd run visual:smoke` 验证解压包，审阅弹窗和完整版截图并更新用户指南图片。
5. 手动检查 B 站视频页的「当前视频」、快捷键和浏览器媒体控件。导出个人备份，在独立浏览器配置中导入两次，确认没有复制歌单或覆盖已有歌曲编辑。

`src/background.js` 串行处理播放和个人数据变更。`src/offscreen.js` 管理媒体元素和系统媒体控件。`src/core/catalog.js` 读取随包曲库和远程更新，界面只在主动请求时搜索 B 站。可选的曲库服务见[服务说明](../server/README.md)。
