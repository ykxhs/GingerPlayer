# GingerPlayer 曲库服务

[公开曲库](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/) · [曲库管理](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/admin.html) · [公开数据](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/api/library)

`/` 展示精选歌单和歌曲。选中歌单后可以复制地址分享。可按歌名、歌手、UP 主、视频标题或 BV 号查找，点播放按钮会在哔哩哔哩打开对应片段。歌曲信息与视频来源分开保存，多个片段可以共用一个视频。

Worker 在首页响应中附带公开曲库，浏览器收到后即可筛选、排序和分页。数据库暂时不可用时，首页会显示内置曲库和重新连接按钮。分享链接可以包含 `playlist`、`page`、`size` 和 `sort`，例如 [每页 10 首，按歌手排序的第 2 页](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?size=10&sort=artist&page=2)。搜索词保存在链接的 `#q=` 片段中，打开链接时不会随网页请求发送到服务器。

公开页面支持[歌手索引](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?artists=1)、[单个歌手](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?artist=梁静茹)和[相似歌曲](https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/?song=3)链接。网页和插件使用[同一个推荐模块](../src/core/discovery.js)，按歌手、歌单和曲风标签从已有曲目中筛选。构建时自动复制此模块，更新推荐逻辑后请重新构建网页和扩展。

## 预览网页

在 `server/` 中使用 Node.js 24 执行 `npm ci` 和 `npm run build:public`，再通过本地 HTTP 服务打开 `.wrangler/public/`。构建时会将插件的高清歌单封面转换为网页缩略图。这个目录只包含公开网页和内置曲库，可用于静态托管。播放和视频封面仍需联网。

## 本地管理

在 `server/` 中安装依赖并初始化本地 D1 数据库。

```sh
npm ci
npx wrangler d1 execute ginger-player-db --local --file=schema.sql
npm test
```

将本地管理密钥写入未纳入版本控制的 `.dev.vars`，格式为 `ADMIN_TOKEN=你生成的随机密钥`。执行 `npm run dev`，打开终端显示的本机地址。访问 `/admin.html` 并填入密钥，即可添加歌曲、校对歌手和视频来源、维护歌单。浏览器仅在当前标签页会话中保存密钥。

## 自行部署

1. 执行 `npx wrangler login`，用 `npx wrangler d1 create ginger-player-db` 创建自己的数据库。
2. 在 `wrangler.jsonc` 中填写自己的 Worker 名称、数据库名称和 ID。保留绑定名 `DB`。
3. 确认指向自己的数据库后，执行 `npx wrangler d1 execute ginger-player-db --remote --file=schema.sql`。已有的曲库会保留原始歌曲和歌单，服务也会自动补建存放 UP 主和视频时长的 `video_sources` 表。
4. 执行 `npm run deploy` 发布，再通过 `npx wrangler secret put ADMIN_TOKEN` 设置独立的线上随机密钥。未设置时，服务拒绝写入。请勿将密钥放进插件、网页或仓库。

## 数据与权限

- 若上游视频接口暂不可用，已收录视频可用数据库中的信息填充，返回值带有 `source: "catalog"` 标记。管理页对尚未收录的视频可尝试浏览器端读取，也支持手动录入。
- 网页优先从哔哩哔哩图片服务加载 144 像素的歌曲缩略图，失败时再通过曲库封面服务加载原图。图片请求不发送来源页地址。
- `GET /api/library` 公开返回 `tracks` 和 `playlists`，结构与 [内置曲库](../src/data/catalog.json) 相同。歌单通过有序的 `songIds` 引用歌曲。时间单位为秒。数据库为空时，公开页面展示内置曲库，管理页仅显示数据库中的内容。
- 如果历史曲名或歌手仍与 [初次导入的文字](src/legacy-credits.json) 完全相同，并且视频与歌曲编号都匹配，公开曲库使用内置曲库的校对版本。管理页始终显示数据库原文，单独修改歌名或歌手后会保留修改。
- `GET /api/catalog`、`GET /api/videos`、`GET /api/videos/{bvid}/songs` 和 `GET /api/playlists` 保留旧版读取格式。歌名和歌手使用 `title`、`artist`，原视频标题和 UP 主使用 `videoTitle`、`uploader`。
- 读取不需要登录。新增、修改和删除操作均需 `Authorization: Bearer <管理密钥>`。服务只保存公开曲目信息，不保存音频、B 站 Cookie 或用户的个人收藏。
