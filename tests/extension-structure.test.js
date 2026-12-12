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
  assert.ok(!manifest.permissions.includes('tabs'));
  assert.ok(manifest.permissions.includes('offscreen'));
  assert.ok(manifest.permissions.includes('declarativeNetRequestWithHostAccess'));
  assert.ok(!manifest.permissions.includes('scripting'));
  assert.equal(manifest.content_scripts, undefined);
  assert.ok(manifest.host_permissions.includes('https://api.bilibili.com/*'));
  assert.ok(manifest.host_permissions.includes('https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev/*'));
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
  assert.match(background, /saveState\(compactState\(state\)\)/);
  assert.doesNotMatch(readText('src/popup.js'), /\bsaveState\b/);
  assert.doesNotMatch(background, /GINGER_PLAY|sendToPlaybackTab|chrome\.tabs\.update|chrome\.tabs\.create/);
});

test('offscreen document owns the audio element and playback lifecycle', () => {
  const html = readText('offscreen.html');
  const script = readText('src/offscreen.js');

  assert.match(html, /<audio id="audioPlayer"/);
  assert.match(html, /src="src\/offscreen\.js"/);
  assert.match(script, /message\?\.target !== 'offscreen'/);
  assert.match(script, /audio\.play\(\)/);
  assert.match(script, /audio\.pause\(\)/);
  assert.match(script, /const targetTime = startTime \+ clamped/);
  assert.match(script, /await seekTo\(message\.currentTime\)/);
  assert.match(script, /addEventListener\('seeked', onSeeked/);
  assert.match(script, /OFFSCREEN_TRACK_ENDED/);
  assert.match(script, /navigator\.mediaSession/);
});

test('popup has distinct views, browsable playlists, search and keyboard-accessible playback', () => {
  const html = readText('popup.html');
  assert.match(html, /lang="zh-CN"/);
  const pages = Array.from(html.matchAll(/data-page="(\w+)"/g), (match) => match[1]);
  assert.deepEqual(pages, ['home', 'library', 'artists', 'favorites', 'recent', 'queue']);
  assert.doesNotMatch(html, /<select\b/);
  for (const id of ['expand', 'refresh', 'backup', 'current', 'toggle', 'next', 'prev', 'mode', 'search', 'progress', 'volume', 'discover']) {
    assert.match(html, new RegExp('id="' + id + '"[^>]+(?:title|aria-label)="[^"]+"'));
  }
  assert.ok(existsSync(join(rootPath, 'assets/playlist-art.png')));
  assert.ok(existsSync(join(rootPath, 'src/data/catalog.json')));
});

test('runtime imports and static assets are present in the installation archive allowlist', () => {
  const script = readText('scripts/package.ps1');
  const manifest = JSON.parse(readText('manifest.json'));
  const files = [...script.matchAll(/^\s*'([^']+\.(?:js|css|html|json|png))'\s*$/gm)].map((match) => match[1]);
  assert.ok(files.includes(manifest.background.service_worker));
  assert.ok(files.includes(manifest.action.default_popup));
  for (const file of files) {
    assert.doesNotMatch(file, /(?:server|test|artifacts|^\.|\.\.)/);
    assert.ok(existsSync(join(rootPath, file)), file);
    if (!file.endsWith('.js')) continue;
    for (const [, path] of readText(file).matchAll(/from '(\.[^']+)'/g)) {
      const imported = new URL(path, new URL(file, root)).href.slice(root.href.length);
      assert.ok(files.includes(imported), imported);
    }
  }
});

test('a seek commits once after local preview', () => {
  const popup = readText('src/popup.js');
  const preview = popup.slice(popup.indexOf('progress.oninput'), popup.indexOf('progress.onchange'));
  assert.match(preview, /#elapsed/);
  assert.doesNotMatch(preview, /SEEK_PLAYBACK/);
  assert.equal(popup.match(/SEEK_PLAYBACK/g)?.length, 1);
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
