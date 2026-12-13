<p align="center"><img src="assets/icons/icon-128.png" width="76" alt=""></p>

<h1 align="center">GingerPlayer</h1>

<p align="center">在 Chrome 里听 B 站的歌。关掉弹窗，音乐继续。</p>

<p align="center">
  <a href="https://github.com/ykxhs/GingerPlayer/raw/refs/heads/main/downloads/GingerPlayer.zip"><strong>下载播放器 v0.4.3 · ZIP</strong></a>　·　
  <a href="https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/">在线选歌</a>　·　
  <a href="docs/catalog.md">曲目表</a>　·　
  <a href="https://github.com/ykxhs/GingerPlayer/issues/new/choose">推荐歌曲或反馈问题</a>
</p>

![GingerPlayer 完整播放器中的八张精选歌单](docs/home.png)

## 第一次安装

1. [下载 GingerPlayer.zip](https://github.com/ykxhs/GingerPlayer/raw/refs/heads/main/downloads/GingerPlayer.zip)，解压到一个你打算长期保留的文件夹。
2. 在电脑版 Chrome 地址栏输入 `chrome://extensions`，打开右上角的「开发者模式」。
3. 点「加载已解压的扩展程序」，选择解压后**直接包含 `manifest.json` 的文件夹**。
4. 在工具栏的扩展菜单里固定 GingerPlayer。点生姜图标，再点任意歌单封面右下角的播放键。

请保留解压后的文件夹。当前版本手动安装和更新，无需运行其他程序。浏览器若由单位管理，可能无法加载本地扩展。

## 想听什么？

<img align="right" width="300" src="docs/popup.png" alt="工具栏弹窗和底部播放控件">

**挑一张歌单。** 喜欢一起唱的歌，可以从[华语 KTV 经典](docs/catalog.md#playlist-1)开始。晚上想放慢节奏，试试[华语 R&B · 入夜](docs/catalog.md#playlist-2)。直接点封面可以查看曲目和播放顺序。

**搜歌曲和歌单。** 输入歌名、歌手或歌单名，就能找到精选曲库、收藏和个人歌单里的内容。「播放全部」只播放所在分组。想找其他版本，再点「搜 B 站」或按回车。支持粘贴 BV 号、av 号和完整视频链接。

**跟着歌手听。** 点「歌手」或歌曲旁的歌手名，查看收录作品、相关歌单和合作歌手。比如《新窝》可以从 [S.H.E](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?artist=S.H.E) 和[飞轮海](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?artist=飞轮海)的主页找到。

**留住喜欢的版本。** 点爱心收藏，或点「···」将歌曲加入自己的歌单。点「保存歌单」会得到独立副本，可以改名、增删曲目。刷新精选曲库不会覆盖个人歌单。

**只听一段。** 在完整视频链接或 BV 号后加上 `#00:15-01:45`，回车后点结果，就能从第 15 秒听到 1 分 45 秒。多分 P 链接可以保留 `?p=2`。

**边看边加。** 在 B 站视频页打开扩展，点「当前视频」即可加入队列。点弹窗右上角的斜箭头，可以在新标签页使用完整播放器。

<br clear="right">

## 从一首歌接着听

打开[梁静茹的主页](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?artist=梁静茹)，点《可惜不是你》旁的[「相似」](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?song=3)，可以接着听《勇气》，也能发现同一张歌单里的其他作品。歌手页和推荐页的链接都可以分享。

![梁静茹的歌手主页，含收录歌曲、歌单和其他歌手](docs/artist.png)

在插件中，点歌曲旁的「相似」或播放栏的波形图标查看推荐，当前播放不受影响。点「播放推荐」会用推荐歌曲替换队列，想保留队列就点单首歌旁的加号。点推荐页顶部的封面，会从原曲开始接着播。

推荐只从精选曲库挑选，优先考虑同歌手、共同歌单和曲风标签。每首都有推荐理由，不需要上传播放历史。外部歌曲没有合适的匹配时，播放器会提示你浏览其他歌手。

## 曲库和音源

[打开云端曲库](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/) 可以先搜歌、查看视频来源，点播放会在 B 站打开原视频。选中歌单后复制地址就能分享，例如[银幕与游戏原声](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?playlist=cinema)。如果网页暂时打不开，也可直接使用插件内置曲库。

「全部歌曲」默认每页 20 首，可改为 10 或 50 首。按 `/` 搜索整个列表，或按歌名、歌手、时长排序。想看最近加了哪些歌，可以选[最新收录](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?sort=latest)。列表上下都能翻页，底部可输入页码跳转。点「分享」会复制包含当前歌单、搜索词、排序和页码的链接。

从[歌手索引](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?artists=1)可以浏览 38 位歌手和组合。内置 [8 张歌单与 59 首歌曲](docs/catalog.md)，其中 58 首来自 [JLRS-LeoFM](https://space.bilibili.com/3493093607213343/)，另 1 首来自十月Free-music。歌曲信息随扩展安装，播放时向哔哩哔哩请求音频。点击右上角的刷新图标可以更新曲库。更新失败时仍可浏览和搜索本地曲目。

歌名、歌手与 UP 主、视频原名分开显示。外部搜索结果会尝试从视频标题中识别歌曲。遇到误识别，点「··· → 歌曲信息与编辑」就能查看原视频并修正本机显示。

![完整曲库列出歌名、歌手、来源 UP 主和时长](docs/library.png)

## 播放与快捷键

想只听收藏，打开「收藏」点「播放全部」，队列会立即换成你的收藏。点歌单或曲库里的某首歌，会从这首开始接着播。音频还在连接时也可以换歌，播放器会按最后一次选择播放。

在歌手主页点「播放全部」，队列会换成这位歌手的作品，包含合唱。底栏的播放键控制已有队列。队列为空时，底栏显示即将播放的第一首，搜索后会从第一个有歌曲的分组开始播。

想保留当前队列，点歌曲旁的加号可以追加，点「··· → 下一首播放」可以插队。播放键左侧的模式按钮可切换顺序播放、列表循环、单曲循环和随机播放。

| 操作 | 快捷键 |
| --- | --- |
| 聚焦搜索框 | `/` |
| 播放或暂停 | `Alt + Shift + P` |
| 上一首 / 下一首 | `Alt + Shift + ←` / `Alt + Shift + →` |

快捷键冲突时，可在 `chrome://extensions/shortcuts` 更改。也可以用浏览器的媒体控件切歌。

**接着上次的位置听。** 播放时每隔约 10 秒在本机记录一次进度，拖动或暂停时也会记录。重开浏览器后点播放即可继续。

**遇到失效音源。** 「播放全部」和自动切歌最多连续尝试 3 首。单曲循环和手动点歌不会自动跳到别的歌。如果连接失败，新队列会保留，点播放可以重试。

## 更新和备份

- **原地更新**　下载新版，解压后覆盖原文件夹里的扩展文件，在 `chrome://extensions` 点 GingerPlayer 的重新加载按钮。不要先卸载，卸载会清除浏览器里保存的数据。
- **确认版本**　重新打开播放器，点搜索框右侧的「备份与恢复」即可查看当前运行的版本。刷新曲库只会更新歌曲和歌单。
- **换电脑或换目录**　先点搜索框右侧的备份图标，选「导出备份」。在新安装的播放器里打开同一入口，选择 JSON 文件合并。备份包含收藏、个人歌单和手动修正的信息，不含音频或播放记录。如果同一份歌单已在本机，或同一首歌已在本机改过名，会优先保留本机版本。

## 常见问题

**为什么有些歌播放不了？**　先点「··· → 打开原视频」检查视频能否正常播放。账号登录、地区、版权、视频下架或临时限流都可能影响播放。原视频正常时可以重新点歌重试。播放器不能绕过平台限制。

**为什么搜索不到 B 站视频？**　内置曲库支持本地搜索。B 站搜索受限时，请用「站内搜索」打开网页，再粘贴完整视频链接，或在视频页点「当前视频」。

**关闭弹窗会停吗？**　关闭弹窗或原视频标签页仍能后台播放。退出浏览器、停用或重新加载扩展会中断播放。

**数据发给谁？**　歌单、收藏、最近播放、队列与编辑记录存储在当前浏览器。曲库关键词匹配在本机完成。显示封面、播放和主动搜索会访问哔哩哔哩及其媒体服务，刷新曲库会访问 GingerPlayer 曲库服务。扩展使用 Chrome 的 offscreen 后台播放能力，不向网页注入脚本。

[推荐歌曲或报告问题](https://github.com/ykxhs/GingerPlayer/issues/new/choose) · [版本变化](docs/changes.md) · [参与开发](docs/manual-e2e.md)

GingerPlayer 是独立项目，与哔哩哔哩无官方关联。歌曲和视频归各自权利人所有，安装包不包含音频文件。
