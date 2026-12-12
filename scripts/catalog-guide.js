import { readFile, writeFile } from 'node:fs/promises';

const catalogUrl = new URL('../src/data/catalog.json', import.meta.url);
const outputUrl = new URL('../docs/catalog.md', import.meta.url);
const { tracks, playlists } = JSON.parse(await readFile(catalogUrl, 'utf8'));
const byId = new Map(tracks.map((track) => [track.songId, track]));

function cell(value) {
  return String(value).replace(/[\\|\[\]_*<>]/g, '\\$&').replace(/[\r\n]+/g, ' ');
}

function songLink(track) {
  if (!/^BV[0-9a-zA-Z]{10}$/.test(track.bvid)) throw new Error('无效的 BV 号 ' + track.bvid);
  const url = new URL('https://www.bilibili.com/video/' + track.bvid + '/');
  if (track.startTime) url.searchParams.set('t', String(track.startTime));
  return `[${cell(track.title)}](${url})`;
}

function seconds(track) {
  return (track.endTime ?? track.duration) - track.startTime;
}

function duration(value) {
  return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
}

const lines = [
  '# GingerPlayer 精选曲库',
  '',
  `从 **${playlists.length} 张主题歌单** 里挑一张，或[按歌手浏览曲库全部 ${tracks.length} 首歌](#artists)。点歌名就能在 B 站打开原视频。`,
  '',
  '在 GingerPlayer 的「歌单」页可以整单播放。想听梁静茹的《勇气》？按 `/`，输入「梁静茹」或「勇气」，在「曲库匹配」里点歌。没找到想听的版本，再点「搜 B 站」。',
  '',
  '[下载安装 GingerPlayer](../README.md)',
  '',
  '<a name="playlists"></a>',
  '',
  '## 歌单目录',
  '',
  '| 歌单 | 曲目 | 时长 | 部分歌手 |',
  '| --- | ---: | ---: | --- |'
];

const sections = [];
for (const playlist of playlists) {
  const songs = playlist.songIds.map((id) => byId.get(id));
  const total = songs.reduce((sum, track) => sum + seconds(track), 0);
  const artists = [...new Set(songs.map((track) => track.artist))].slice(0, 3);
  const name = cell(playlist.name);
  const anchor = 'playlist-' + playlist.id;
  lines.push(`| [${name}](#${anchor}) | ${songs.length} 首 | ${duration(total)} | ${artists.map(cell).join('、')} |`);
  sections.push(
    '',
    `<a name="${anchor}"></a>`,
    '',
    `## ${name}`,
    '',
    '| 顺序 | 歌曲 | 歌手 | 时长 |',
    '| ---: | --- | --- | ---: |',
    ...songs.map((song, index) =>
      `| ${index + 1} | ${songLink(song)} | ${cell(song.artist)} | ${duration(seconds(song))} |`),
    '',
    '[返回歌单目录](#playlists)'
  );
}

const byArtist = new Intl.Collator('zh-Hans-CN', { numeric: true });
const sorted = [...tracks].sort((a, b) => byArtist.compare(a.artist, b.artist) || byArtist.compare(a.title, b.title));
lines.push(
  ...sections,
  '',
  '<a name="artists"></a>',
  '',
  '## 按歌手查找',
  '',
  '| 歌手 | 歌曲 | 时长 | 来源 UP 主 |',
  '| --- | --- | ---: | --- |',
  ...sorted.map((song) =>
    `| ${cell(song.artist)} | ${songLink(song)} | ${duration(seconds(song))} | ${cell(song.uploader)} |`),
  '',
  '[返回歌单目录](#playlists)',
  ''
);

const guide = lines.join('\n');
if (process.argv.includes('--check')) {
  const existing = await readFile(outputUrl, 'utf8');
  if (guide !== existing.replaceAll('\r\n', '\n')) {
    throw new Error('曲库目录已过期，请运行 node scripts/catalog-guide.js 更新。');
  }
} else {
  await writeFile(outputUrl, guide, 'utf8');
}
