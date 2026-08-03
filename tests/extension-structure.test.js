import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const rootPath = fileURLToPath(root);
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

test('manifest packages the popup, service worker, icons, and offscreen player', () => {
  const manifest = JSON.parse(readText('manifest.json'));
  const files = [
    manifest.action.default_popup,
    manifest.background.service_worker,
    'offscreen.html',
    'src/offscreen.js',
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ];

  assert.equal(manifest.manifest_version, 3);
  for (const file of new Set(files)) {
    assert.equal(existsSync(join(rootPath, file)), true, `${file} should exist`);
  }
});

test('manifest grants offscreen audio permissions without page injection', () => {
  const manifest = JSON.parse(readText('manifest.json'));

  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('tabs'));
  assert.ok(manifest.permissions.includes('offscreen'));
  assert.ok(manifest.permissions.includes('declarativeNetRequestWithHostAccess'));
  assert.ok(!manifest.permissions.includes('scripting'));
  assert.equal(manifest.content_scripts, undefined);
  assert.ok(manifest.host_permissions.includes('https://api.bilibili.com/*'));
  assert.ok(manifest.host_permissions.includes('https://*.bilivideo.com/*'));
});

test('media rules add the Bilibili referer required by audio CDN requests', () => {
  const manifest = JSON.parse(readText('manifest.json'));
  const ruleset = manifest.declarative_net_request?.rule_resources?.[0];

  assert.equal(ruleset?.enabled, true);
  assert.equal(ruleset?.path, 'rules/bilibili-media.json');

  const rules = JSON.parse(readText(ruleset.path));
  assert.deepEqual(rules.map((rule) => rule.condition.urlFilter), [
    '||bilivideo.com/',
    '||bilivideo.cn/'
  ]);
  for (const rule of rules) {
    assert.equal(rule.action.type, 'modifyHeaders');
    assert.ok(rule.condition.resourceTypes.includes('media'));
    assert.ok(rule.condition.resourceTypes.includes('xmlhttprequest'));
    assert.deepEqual(rule.action.requestHeaders, [{
      header: 'Referer',
      operation: 'set',
      value: 'https://www.bilibili.com/'
    }]);
  }
});

test('background resolves audio and sends playback controls to the offscreen document', () => {
  const background = readText('src/background.js');

  assert.match(background, /resolveBilibiliAudio/);
  assert.match(background, /chrome\.offscreen\.createDocument/);
  assert.match(background, /reasons: \['AUDIO_PLAYBACK'\]/);
  assert.match(background, /target: 'offscreen'/);
  assert.match(background, /action: 'play'/);
  assert.match(background, /action: 'pause'/);
  assert.match(background, /action: 'getStatus'/);
  assert.match(background, /saveState\(setPlaying\(markRecentlyPlayed\(nextState, next\), true\)\)/);
  assert.doesNotMatch(background, /GINGER_PLAY|sendToPlaybackTab|chrome\.tabs\.update|chrome\.tabs\.create/);
});

test('offscreen document owns the audio element and playback lifecycle', () => {
  const html = readText('offscreen.html');
  const script = readText('src/offscreen.js');

  assert.match(html, /<audio id="audioPlayer"/);
  assert.match(html, /src="src\/offscreen\.js"/);
  assert.match(script, /message\.target !== 'offscreen'/);
  assert.match(script, /audio\.play\(\)/);
  assert.match(script, /audio\.pause\(\)/);
  assert.match(script, /audio\.currentTime = startTime \+ relativeTime/);
  assert.match(script, /await seekTo\(message\.currentTime\)/);
  assert.match(script, /addEventListener\('seeked', onSeeked/);
  assert.match(script, /OFFSCREEN_TRACK_ENDED/);
  assert.match(script, /navigator\.mediaSession/);
});

test('popup is presented in Chinese', () => {
  const html = readText('popup.html');
  const popup = readText('src/popup.js');

  assert.match(html, /<html lang="zh-CN">/);
  for (const phrase of ['哔哩哔哩音乐', '添加当前哔哩哔哩视频', '播放队列', '搜索结果', '收藏', '最近播放', '音量']) {
    assert.match(html, new RegExp(phrase));
  }
  for (const phrase of ['正在播放', '已暂停', '搜索失败', '已加入播放队列', '后台播放']) {
    assert.match(popup, new RegExp(phrase));
  }
  assert.doesNotMatch(html, />Queue<|>Search<|>Likes<|>Recent</);
});

test('Chinese tabs and playback controls stay on one line', () => {
  const css = readText('src/popup.css');

  assert.match(css, /\.controls \{[\s\S]*?flex-wrap: nowrap/);
  assert.match(css, /\.now-playing \.controls \.icon-button \{[\s\S]*?width: 26px/);
  assert.match(css, /\.tab \{[\s\S]*?white-space: nowrap/);
});

test('playback controls sit inside the now-playing card beside the cover', () => {
  const html = readText('popup.html');
  const css = readText('src/popup.css');

  assert.match(html, /<section class="now-playing"[\s\S]*?<div class="track-copy">[\s\S]*?<section class="controls"[\s\S]*?<\/section>\s*<\/div>\s*<\/section>/);
  assert.match(css, /\.now-playing \.controls \{[\s\S]*?flex-wrap: nowrap/);
  assert.match(css, /\.now-playing \.controls \.icon-button \{[\s\S]*?width: 26px/);
  assert.match(css, /\.now-playing \.controls \.play-button \{[\s\S]*?width: 38px/);
});

test('queue cards stay compact by moving secondary actions into a menu', () => {
  const popup = readText('src/popup.js');
  const css = readText('src/popup.css');

  assert.match(popup, /function createTrackMenu/);
  assert.match(popup, /打开源视频[\s\S]*?上移[\s\S]*?下移[\s\S]*?移除/);
  assert.match(css, /\.track-menu-panel/);
  assert.doesNotMatch(css, /\.track-card\.is-queue \.track-actions \{[\s\S]*?grid-column/);
});

test('popup provides local playlist management and an add-to-playlist dialog', () => {
  const html = readText('popup.html');
  const popup = readText('src/popup.js');

  assert.match(html, /data-tab="playlists"/);
  assert.match(html, /id="playlistsPanel"/);
  assert.match(html, /id="playlistCreateForm"/);
  assert.match(html, /id="playlistDialog"/);
  assert.match(popup, /addTrackToPlaylist/);
  assert.match(popup, /getPlaylistTracks/);
  assert.match(popup, /openPlaylistDialog/);
});

test('volume is compact and repeat modes share one cycling button', () => {
  const html = readText('popup.html');
  const popup = readText('src/popup.js');
  const css = readText('src/popup.css');

  assert.match(html, /id="volumeButton"/);
  assert.match(html, /id="volumePopover"[\s\S]*?id="volumeSlider"/);
  assert.doesNotMatch(html, /class="volume"|id="repeatOneButton"|id="shuffleButton"/);
  assert.match(popup, /repeat\.addEventListener\('click', cycleRepeatMode\)/);
  assert.match(popup, /volumeButton\.addEventListener\('click', toggleVolumePopover\)/);
  assert.match(popup, /顺序播放[\s\S]*?队列循环[\s\S]*?单曲循环[\s\S]*?随机播放/);
  assert.match(popup, /setPlayMode\(nextState, nextMode\)/);
  assert.doesNotMatch(popup, /shuffle\.addEventListener/);
  assert.match(css, /\.volume-popover\[hidden\]/);
  assert.match(css, /font-family: "Segoe UI Symbol"/);
});

test('popup uses the redesigned light visual theme', () => {
  const css = readText('src/popup.css');

  assert.match(css, /color-scheme: light/);
  assert.match(css, /--surface: #ffffff/);
  assert.match(css, /--pink: #fb5f8f/);
  assert.match(css, /--cyan: #149dc3/);
  assert.match(css, /\.now-playing \{[\s\S]*?background: var\(--surface\)/);
  assert.doesNotMatch(css, /linear-gradient/);
});

test('progress scrubbing previews locally and seeks once when committed', () => {
  const popup = readText('src/popup.js');

  assert.match(popup, /progressBar\.addEventListener\('input', handleProgressPreview\)/);
  assert.match(popup, /progressBar\.addEventListener\('change', handleProgressCommit\)/);
  assert.match(popup, /isProgressScrubbing = true/);
  assert.match(popup, /progressCommitTimerId = setTimeout/);
  assert.match(popup, /commitProgressSeek\(targetTime\)/);
  assert.match(popup, /if \(isProgressScrubbing\) return/);
  assert.match(popup, /action: 'seek', currentTime: targetTime/);
});

test('package checks the background audio files and no removed page bridge', () => {
  const packageJson = JSON.parse(readText('package.json'));

  assert.match(packageJson.scripts.check, /src\/core\/bilibili-audio\.js/);
  assert.match(packageJson.scripts.check, /src\/offscreen\.js/);
  assert.doesNotMatch(packageJson.scripts.check, /bilibili-player-bridge|playback-target/);
});

test('README describes offscreen background playback', () => {
  const readme = readText('README.md');

  assert.match(readme, /offscreen/i);
  assert.match(readme, /后台播放/);
  assert.doesNotMatch(readme, /play it through a real Bilibili video tab/i);
});
