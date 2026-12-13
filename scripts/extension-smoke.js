import { once } from 'node:events';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = resolve(process.env.GINGER_EXTENSION_DIR || projectRoot);

function findChromePath() {
  return [
    process.env.CHROME_PATH,
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
    process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/snap/bin/chromium'
  ].filter(Boolean).find((candidate) => existsSync(candidate));
}

function connectDevTools(browser) {
  const input = browser.stdio[3];
  const output = browser.stdio[4];
  const decoder = new StringDecoder('utf8');
  const pending = new Map();
  let text = '';
  let nextId = 0;

  output.on('data', (chunk) => {
    text += decoder.write(chunk);
    let boundary = text.indexOf('\0');
    while (boundary !== -1) {
      const reply = JSON.parse(text.slice(0, boundary));
      text = text.slice(boundary + 1);
      pending.get(reply.id)?.(reply);
      boundary = text.indexOf('\0');
    }
  });

  return (method, params = {}, sessionId) => new Promise((resolveCommand, reject) => {
    const id = ++nextId;
    const settle = () => {
      clearTimeout(timeout);
      pending.delete(id);
    };
    const timeout = setTimeout(() => {
      settle();
      reject(new Error(method + ' timed out'));
    }, 10000);
    pending.set(id, (reply) => {
      settle();
      if (reply.error) reject(new Error(method + ': ' + reply.error.message));
      else resolveCommand(reply.result);
    });
    input.write(JSON.stringify({ id, method, params, sessionId }) + '\0', (error) => {
      if (!error) return;
      settle();
      reject(error);
    });
  });
}

async function openPage(send, url, width, height) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Page.navigate', { url }, sessionId);

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true
    }, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result?.value;
  }

  async function waitFor(expression, description) {
    const deadline = Date.now() + 30000;
    do {
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        if (!/context was destroyed|Cannot find context/i.test(error.message)) throw error;
      }
      await delay(100);
    } while (Date.now() < deadline);
    const visible = await evaluate('document.body?.innerText.slice(0, 400)');
    throw new Error(`Timed out waiting for ${description}. Visible text: ${visible}`);
  }

  async function screenshot(name) {
    await evaluate(`(async () => {
      await document.fonts.ready;
      const visible = [...document.images].filter(image => {
        const rect = image.getBoundingClientRect();
        return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight;
      });
      await Promise.race([
        Promise.allSettled(visible.map(image => image.decode())),
        new Promise(resolve => setTimeout(resolve, 5000))
      ]);
    })()`);
    await delay(350);
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const bytes = Buffer.from(data, 'base64');
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), width);
    assert.equal(bytes.readUInt32BE(20), height);
    assert.ok(bytes.length > 10000, `${name}.png looks blank`);
    const artifacts = join(projectRoot, 'artifacts');
    mkdirSync(artifacts, { recursive: true });
    const path = join(artifacts, name + '.png');
    writeFileSync(path, bytes);
    console.log(`PASS screenshot ${width}x${height}: ${path}`);
  }

  const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  async function pointerClick(selector, whilePressed) {
    const point = await evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)});
      if (!button || button.disabled) return null;
      button.scrollIntoView({ block: 'center', behavior: 'instant' });
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      return button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`);
    assert.ok(point, 'Not clickable: ' + selector);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 }, sessionId);
      if (type === 'mousePressed') await whilePressed?.();
    }
  }
  const close = () => send('Target.closeTarget', { targetId });
  return { evaluate, waitFor, click, pointerClick, screenshot, close };
}

async function verifyLibrary(page, catalog) {
  await page.click('#nav [data-page="library"]');
  await page.waitFor(`document.querySelectorAll('.song').length === ${catalog.tracks.length}`, 'the complete song library');
}

async function verifyArtists(page, catalog, screenshotPrefix) {
  const artist = '梁静茹';
  const songs = catalog.tracks.filter(track => track.artist === artist).map(track => track.title);
  assert.ok(songs.length > 1);
  const card = `.artist-card[data-artist="${artist}"]`;
  const profile = `document.querySelector('.artist-hero')?.innerText.includes(${JSON.stringify(artist)}) &&
    ${JSON.stringify(songs)}.every(title => [...document.querySelectorAll('.song')].some(row =>
      row.innerText.includes(title) && row.querySelector('[data-action="play"]')))`;
  const capture = async name => {
    assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#main").scrollWidth <= document.querySelector("#main").clientWidth + 1'),
      name + ' has horizontal overflow');
    if (screenshotPrefix !== null) await page.screenshot(screenshotPrefix + name);
  };
  await page.click('#nav [data-page="artists"]');
  await page.waitFor(`!!document.querySelector('${card}')`, 'the artist index');
  await capture('artists');
  await page.click(card);
  await page.waitFor(profile, 'the artist profile and playable tracks');
  await capture('artist');

  const firstRow = await page.evaluate(`document.querySelector('.song [data-action="similar"]')?.closest('.song').innerText`);
  const source = songs.find(title => firstRow?.includes(title));
  assert.ok(source, 'The artist track should offer similar songs');
  await page.click('.song [data-action="similar"]');
  await page.waitFor("!!document.querySelector('.similar-songs .song .reason')", 'similar songs and recommendation reasons');
  const recommendations = await page.evaluate(`[...document.querySelectorAll('.similar-songs .song')].map(row => ({
    title: row.querySelector('.play-song b')?.textContent,
    reason: row.querySelector('.reason')?.innerText.trim(),
    playable: !!row.querySelector('[data-action="play"]:not(:disabled)')
  }))`);
  const titles = recommendations.map(({ title, reason, playable }) => {
    assert.ok(reason && playable, 'Every recommendation should give a reason and a play action');
    const track = catalog.tracks.find(item => item.title === title);
    assert.ok(track, 'Unknown recommendation: ' + title);
    assert.notEqual(track.title, source, 'Recommendations should exclude the source track');
    return track.title;
  });
  assert.equal(new Set(titles).size, titles.length, 'Duplicate recommendations');
  await capture('similar');
  await page.click('[data-action="back"]');
  await page.waitFor(profile, 'returning from recommendations to the artist');

  await verifyLibrary(page, catalog);
  await page.evaluate(`[...document.querySelectorAll('.song')].find(row =>
    row.innerText.includes(${JSON.stringify(songs[0])})).querySelector('[data-action="artist"]').click()`);
  await page.waitFor(profile, 'opening the artist from a song row');
  await verifyLibrary(page, catalog);
  const duet = '.song:has([data-artist="飞轮海"])';
  const credit = duet + ' [data-artist="S.H.E"]';
  await page.evaluate(`(() => {
    const button = document.querySelector('${credit}');
    button.scrollIntoView({block:'center'});
    const rect = button.getBoundingClientRect();
    if (!button.contains(document.elementFromPoint(rect.left + 2, rect.top + 2))) throw new Error('Artist button is blocked');
    button.click();
  })()`);
  await page.waitFor(`document.querySelector('.artist-hero h1')?.innerText === 'S.H.E' &&
    document.querySelector('.related-artists [data-artist="飞轮海"]') && document.querySelector('${duet}')`, 'collaboration credits');
  await page.click('[data-action="back"]');
  await page.waitFor(`document.querySelectorAll('.song').length === ${catalog.tracks.length} && document.querySelector('#main').scrollTop > 0`,
    'returning to the scrolled library');
  console.log(`PASS ${artist} artist profile, ${titles.length} explained recommendations and return navigation`);
}

async function verifyFastFavoriteSwitch(send, url) {
  const page = await openPage(send, url + '#home/list/4', 448, 600);
  try {
    await page.waitFor("document.querySelector('.song .play-song b')?.textContent === '流年'", 'the ballads opener');
    const result = await page.evaluate(`(async () => {
      const original = chrome.runtime.sendMessage;
      const pending = [];
      const tick = () => new Promise(resolve => setTimeout(resolve, 0));
      const playAll = () => document.querySelector('#content [data-action="playAll"]').click();
      const stub = (message, ...args) => message.type === 'PLAY_COLLECTION'
        ? new Promise(resolve => pending.push({ message, resolve }))
        : original.call(chrome.runtime, message, ...args);
      try {
        chrome.runtime.sendMessage = stub;
        if (chrome.runtime.sendMessage !== stub) throw new Error('Cannot isolate playback requests');
        playAll();
        await tick();
        const loadingLabel = document.querySelector('#toggle').title;
        document.querySelector('#nav [data-page="favorites"]').click();
        await tick();
        playAll();
        await tick();
        const requests = pending.map(({ message }) => Boolean(message.favorites));
        // The new request finishes first. The delayed failure must not replace its UI.
        pending[1]?.resolve({ ok: true });
        await tick();
        pending[0]?.resolve({ ok: false, error: '旧歌单连接失败' });
        await tick();
        return {
          requests, loadingLabel,
          notice: document.querySelector('#notice').textContent,
          busy: document.querySelector('#toggle').getAttribute('aria-busy')
        };
      } finally {
        chrome.runtime.sendMessage = original;
        for (const { resolve } of pending) resolve({ ok: true });
      }
    })()`);
    assert.deepEqual(result.requests, [false, true], 'Favorites must be sent before the previous request settles');
    assert.equal(result.loadingLabel, '取消加载');
    assert.doesNotMatch(result.notice, /旧歌单连接失败/);
    assert.notEqual(result.busy, 'true');
    console.log('PASS switching immediately to Favorites ignores a delayed playlist error');
  } finally {
    await page.close();
  }
}

async function verifyArtistSwitch(send, url) {
  const page = await openPage(send, url + '#home/list/4', 448, 600);
  try {
    await page.waitFor("document.querySelector('.song .play-song b')?.textContent === '流年'", 'the old queue');
    const call = (message) => page.evaluate('chrome.runtime.sendMessage(' + JSON.stringify(message) + ')');
    const old = await page.evaluate(`(async () => {
      const { buildCatalog } = await import(chrome.runtime.getURL('src/core/catalog.js'));
      const catalog = buildCatalog(await (await fetch('src/data/catalog.json')).json());
      return catalog.playlists.find(list => list.id === '4').tracks;
    })()`);
    assert.ok((await call({ type: 'UPDATE_LIBRARY', action: 'addTracks', args: [old] })).ok);
    await page.waitFor("document.querySelector('#playing b')?.textContent === '流年'", 'previous song in the footer');
    await page.pointerClick('#nav [data-page="artists"]');
    await page.pointerClick('.artist-card[data-artist="梁静茹"]');
    // A player update can arrive during the physical click, before mouseup.
    await page.evaluate(`(() => {
      const original = chrome.runtime.sendMessage;
      window.picks = [];
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message.type !== 'PLAY_COLLECTION') return original.call(chrome.runtime, message, ...args);
        window.picks.push({ titles: message.tracks?.map(t => t.title), start: message.startTrackId });
        return Promise.resolve({ok:true});
      };
    })()`);
    await page.pointerClick('.artist-hero [data-action="playAll"]', async () => {
      assert.ok((await call({ type: 'SET_VOLUME', volume: 0 })).ok);
      await page.waitFor("document.querySelector('#volume').value === '0'", 'a player update during pointer press');
    });
    assert.deepEqual(await page.evaluate('window.picks'), [{ titles: ['可惜不是你', '勇气'] }], 'artist Play All during a player update');
    console.log('PASS artist Play All across a concurrent player update');
    await call({ type: 'CLEAR_QUEUE' });
    await page.waitFor("!document.querySelector('#count').textContent", 'an empty queue');
    const checked = await page.evaluate(`(async () => {
      const { buildCatalog } = await import(chrome.runtime.getURL('src/core/catalog.js'));
      const { createDiscovery } = await import(chrome.runtime.getURL('src/core/discovery.js'));
      const catalog = buildCatalog(await (await fetch('src/data/catalog.json')).json());
      const { artists } = createDiscovery(catalog.tracks, catalog.playlists);
      const click = async el => { el.click(); await Promise.resolve(); };
      const visible = () => [...document.querySelectorAll('#content .song .play-song b')].map(b => b.textContent);
      const check = (titles, start) => {
        const pick = window.picks.pop();
        if (!pick || pick.start !== start || JSON.stringify(titles) !== JSON.stringify(pick.titles))
          throw new Error('Wrong playback request for ' + titles.join(', '));
      };
      let rows = 0;
      for (const artist of artists) {
        await click(document.querySelector('#nav [data-page="artists"]'));
        await click([...document.querySelectorAll('.artist-card')].find(el => el.dataset.artist === artist.name));
        const titles = artist.tracks.map(t => t.title);
        if (JSON.stringify(titles) !== JSON.stringify(visible()) ||
            document.querySelector('#playing b').textContent !== titles[0]) throw new Error('Wrong preview for ' + artist.name);
        await click(document.querySelector('.artist-hero [data-action="playAll"]'));
        check(titles);
        for (const [index, button] of document.querySelectorAll('.song .play-song').entries()) {
          await click(button);
          check(titles, artist.tracks[index].id);
          rows++;
        }
      }
      const search = document.querySelector('#search');
      search.value = '梁静茹';
      search.dispatchEvent(new Event('input'));
      await click(document.querySelector('#toggle'));
      check(['可惜不是你', '勇气']);
      return { artists: artists.length, rows };
    })()`);
    console.log('PASS ' + checked.artists + ' artist queues, ' + checked.rows + ' artist picks and empty-queue search playback');
  } finally {
    await page.evaluate("chrome.runtime.sendMessage({type:'CLEAR_QUEUE'})");
    await page.close();
  }
}

async function verifyPopup(send, url, screenshots) {
  await verifyArtistSwitch(send, url);
  const catalog = JSON.parse(readFileSync(join(extensionRoot, 'src/data/catalog.json'), 'utf8'));
  const loaded = `document.querySelectorAll('.album').length === ${catalog.playlists.length}`;
  if (screenshots) {
    const full = await openPage(send, url + '?full=1', 1280, 900);
    await full.waitFor(loaded, 'the full playlist grid');
    await full.screenshot('home');
    await verifyLibrary(full, catalog);
    await full.screenshot('library');
    await verifyArtists(full, catalog, '');
    await full.close();
  }

  const popup = await openPage(send, url, 448, 600);
  await popup.waitFor(loaded, 'the popup playlist grid');
  const status = await popup.evaluate(`chrome.runtime.sendMessage({ type: 'GET_PLAYBACK_STATUS' })
    .then(reply => ({ name: chrome.runtime.getManifest().name, ok: reply?.ok }))`);
  assert.equal(status?.name, 'GingerPlayer');
  assert.equal(status?.ok, true, 'The GingerPlayer worker did not respond.');
  console.log('PASS extension popup and service worker: ' + url);
  if (screenshots) await popup.screenshot('popup');

  await popup.click('.album .open-album');
  await popup.waitFor("document.querySelectorAll('.song').length > 0", 'playlist songs');
  await verifyLibrary(popup, catalog);
  await verifyArtists(popup, catalog, screenshots ? 'popup-' : null);
  await popup.evaluate(`(() => {
    const search = document.querySelector('#search');
    search.value = '梁静茹';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const count = catalog.tracks.filter((song) => song.artist.includes('梁静茹')).length;
  assert.ok(count > 0);
  await popup.waitFor(`document.querySelectorAll('.song').length === ${count} &&
    [...document.querySelectorAll('.song')].every(song => song.innerText.includes('梁静茹'))`, 'local artist search');
  console.log(`PASS ${catalog.playlists.length} playlists, ${catalog.tracks.length} songs and local search`);

  await popup.click('.artist-card[data-artist="梁静茹"]');
  await popup.waitFor("!!document.querySelector('.artist-hero')", 'artist from local search');
  await popup.click('[data-action="back"]');
  await popup.waitFor("document.querySelector('#search').value === '梁静茹' && document.querySelector('.song .favorite')", 'restoring local search');
  await popup.click('.song .favorite');
  await popup.waitFor(`chrome.storage.local.get('gingerPlayerState')
    .then(data => data.gingerPlayerState?.favoriteIds?.length === 1)`, 'the saved favorite');
  await verifyFastFavoriteSwitch(send, url);
  await popup.click('.song .more');
  await popup.waitFor(`!!document.querySelector('dialog[open] [data-action="edit"]')`, 'the song actions');
  await popup.click('dialog[open] [data-action="edit"]');
  await popup.waitFor(`document.querySelector('dialog[open] #artist')?.value === '梁静茹'`, 'the song editor');
  await popup.evaluate(`(() => {
    const title = document.querySelector('dialog[open] #title');
    title.value = '收藏歌曲测试';
    document.querySelector('dialog[open] #artist').value = '歌手测试';
    title.form.requestSubmit();
  })()`);
  await popup.waitFor("!document.querySelector('dialog[open]')", 'the saved song');
  await popup.click('#nav [data-page="favorites"]');
  await popup.waitFor(`document.querySelectorAll('.song').length === 1 &&
    document.querySelector('.song').innerText.includes('收藏歌曲测试') &&
    document.querySelector('.song').innerText.includes('歌手测试')`, 'edited credits in favorites');
  await popup.click('.song [data-action="artist"]');
  await popup.waitFor("document.querySelector('.artist-hero h1')?.innerText === '歌手测试' && document.querySelector('.song')?.innerText.includes('收藏歌曲测试')", 'reindexed local artist edit');
  console.log('PASS favorite and edited title/artist');
  await popup.click('#nav [data-page="home"]');
  await popup.click('.open-album');
  await popup.click('[data-action="saveList"]');
  await popup.waitFor('document.querySelector("[data-action=saveList]")?.disabled', 'personal playlist saved');
  await popup.click('[data-action="back"]');
  await popup.click('.local');
  await popup.click('.song .more');
  await popup.click('[data-action="removeFromList"]');
  await popup.waitFor(`document.querySelectorAll('.song').length === ${catalog.playlists[0].songIds.length - 1}`, 'removing from a personal copy');
  await popup.click('[data-action="back"]');
  await popup.click('.open-album');
  assert.equal(await popup.evaluate("document.querySelectorAll('.song').length"), catalog.playlists[0].songIds.length);
  console.log('PASS independent playlist copies');

  await popup.click('#backup');
  await popup.evaluate(`(async () => {
    const { exportLibrary } = await import(chrome.runtime.getURL('src/core/player-state.js'));
    const saved = (await chrome.storage.local.get('gingerPlayerState')).gingerPlayerState;
    const data = exportLibrary(saved);
    data.playlists.push({ id: 'restored', name: '测试恢复', trackIds: data.favoriteIds });
    const files = new DataTransfer();
    files.items.add(new File([JSON.stringify(data)], 'backup.json', { type: 'application/json' }));
    const input = document.querySelector('#restore');
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await popup.waitFor(`!document.querySelector('dialog[open]') && chrome.storage.local.get('gingerPlayerState')
    .then(data => data.gingerPlayerState.playlists.length === 2 && data.gingerPlayerState.favoriteIds.length === 1)`, 'merge user backup');
  console.log('PASS JSON backup merge without duplicating favorite or existing playlists');

  const searchFor = (term) => popup.evaluate(`(() => {
    const field = document.querySelector('#search');
    field.value = ${JSON.stringify(term)};
    field.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  await searchFor(catalog.playlists[0].name);
  await popup.waitFor(`document.querySelector('.matched-featured [data-action="playAlbum"]') &&
    document.querySelector('.matched-playlists [data-action="openLocal"]')`, 'separate featured and personal playlist search results');
  await popup.click('.matched-playlists [data-action="openLocal"]');
  await popup.waitFor("!!document.querySelector('[data-action=rename]')", 'opening the local playlist result');
  await popup.click('[data-action=back]');
  await popup.waitFor("!!document.querySelector('.matched-playlists')", 'the restored playlist search');
  await popup.evaluate(`chrome.runtime.sendMessage({type:'UPDATE_LIBRARY',action:'favoriteTrack',
    args:[{id:'av123456',title:'本地收藏测试',artist:'小姜',duration:'3:5'}]})`);
  await searchFor('本地收藏测试');
  await popup.waitFor(`document.querySelector('[data-search-group="personal"] .song')?.innerText.includes('03:05') &&
    !document.querySelector('[data-search-group="online"]')`, 'a saved non-catalog track without external search');
  await searchFor('');
  await popup.click('#nav [data-page="home"]');
  await popup.click('.open-album');
  console.log('PASS personal music search and playlist navigation');

  if (process.env.GINGER_LIVE === '1') await verifyPlayback(popup, send, url);
}

async function verifyPlayback(popup, send, url) {
  await popup.click('#refresh');
  await popup.waitFor("!document.querySelector('#refresh').disabled", 'catalog update');
  const message = await popup.evaluate("document.querySelector('#notice').textContent");
  assert.match(message, /曲库已更新/);
  console.log('PASS ' + message);
  await popup.evaluate("chrome.runtime.sendMessage({type:'SET_VOLUME', volume:0})");
  await popup.click('[data-action="playAll"]');
  const playing = `chrome.runtime.sendMessage({type:'GET_PLAYBACK_STATUS'}).then(r => r.status && !r.status.paused && r.status.currentTime > 0.1)`;
  await popup.waitFor(playing, 'real Bilibili audio playback');
  const status = (page) => page.evaluate("chrome.runtime.sendMessage({type:'GET_PLAYBACK_STATUS'}).then(r => r.status)");
  const first = await status(popup);
  await popup.close();
  await delay(1600);
  const reopened = await openPage(send, url, 448, 600);
  await reopened.waitFor("document.querySelectorAll('.album').length > 0", 'popup reopen');
  const next = await status(reopened);
  assert.equal(next.playbackId, first.playbackId);
  assert.ok(next.currentTime > first.currentTime + 0.5);
  console.log('PASS audio continues after the popup closes');
  await reopened.click('#toggle');
  await reopened.waitFor("chrome.runtime.sendMessage({type:'GET_PLAYBACK_STATUS'}).then(r => r.status?.paused)", 'pause');
  await reopened.evaluate(`(() => {
    const slider = document.querySelector('#progress');
    slider.value = ${next.duration - 2};
    for (const event of ['input','change']) slider.dispatchEvent(new Event(event));
  })()`);
  await reopened.waitFor(`chrome.runtime.sendMessage({type:'GET_PLAYBACK_STATUS'}).then(r => r.status.currentTime >= ${next.duration - 3})`, 'seeking');
  await reopened.click('#toggle');
  await reopened.waitFor(`chrome.runtime.sendMessage({type:'GET_PLAYBACK_STATUS'}).then(r => r.status && !r.status.paused && r.status.trackId !== '${first.trackId}')`, 'advance after end');
  const queue = () => reopened.evaluate(`chrome.storage.local.get('gingerPlayerState')
    .then(data => data.gingerPlayerState.queue.map(t => t.id))`);
  const before = await queue();
  const seed = (await status(reopened)).trackId;
  await reopened.click('#discover');
  await reopened.waitFor("!!document.querySelector('.similar-songs .song')", 'recommendations for the playing song');
  const expected = await reopened.evaluate("document.querySelectorAll('.similar-songs .song').length");
  assert.deepEqual(await queue(), before);
  await reopened.click('[data-action="playAll"]');
  await reopened.waitFor(`chrome.runtime.sendMessage({type:'GET_PLAYBACK_STATUS'}).then(r =>
    r.status && !r.status.paused && r.status.currentTime > 0.1 && r.status.trackId !== '${seed}')`, 'real recommended song playback');
  const after = await queue();
  assert.equal(after.length, expected);
  assert.ok(!after.includes(seed) && after.every(id => /^catalog-song-\d+$/.test(id)));
  assert.equal((await status(reopened)).trackId, after[0]);
  console.log('PASS recommended playback with ' + after.length + ' curated songs, excluding the seed');
  await reopened.evaluate(`(() => {
    const slider = document.querySelector('#progress');
    slider.value = 23;
    for (const event of ['input','change']) slider.dispatchEvent(new Event(event));
  })()`);
  await reopened.waitFor(`chrome.storage.local.get('gingerPlayerState').then(({ gingerPlayerState: state }) =>
    state.isPlaying && state.selectedTrackId === '${after[0]}' && state.playbackPosition >= 22)`, 'saving a seek while playing');
  await reopened.evaluate("document.querySelector('.similar-songs .favorite').focus()");
  await reopened.waitFor(`chrome.storage.local.get('gingerPlayerState').then(({ gingerPlayerState: state }) =>
    state.playbackPosition >= 32)`, 'periodic playback checkpoint');
  assert.ok(await reopened.evaluate("document.activeElement.matches('.similar-songs .favorite')"), 'saving progress should preserve keyboard focus');
  console.log('PASS live playback checkpoints and keyboard focus');
  await reopened.evaluate("chrome.runtime.sendMessage({type:'CLEAR_QUEUE'})");
  console.log('PASS pause, seek, resume and automatic transition to the next track');
  await verifyFavoriteQueue(reopened, send, url);
}

async function verifyFavoriteQueue(page, send, url) {
  // Drop the synthetic av123456 fixture before any Favorites playback. This profile is disposable.
  const cleared = await page.evaluate(`chrome.runtime.sendMessage({
    type: 'UPDATE_LIBRARY', action: 'clearFavoriteTracks', args: []
  })`);
  assert.ok(cleared.ok);
  const lists = await page.evaluate(`(async () => {
    const { cacheKey, buildCatalog } = await import(chrome.runtime.getURL('src/core/catalog.js'));
    const data = await chrome.storage.local.get([cacheKey, 'gingerPlayerState']);
    const saved = data.gingerPlayerState.tracksById;
    // The earlier editor test renamed a song also present in the ballads.
    // Capture that override before changing queues, exactly as the user sees it.
    return buildCatalog(data[cacheKey]).playlists.map(list => ({
      ...list,
      tracks: list.tracks.map(track => saved[track.id]?.metadataEdited ? saved[track.id] : track)
    }));
  })()`);
  const ktv = lists.find(list => list.name === '华语 KTV 经典');
  const ballads = lists.find(list => list.name === '深夜华语慢歌');
  assert.equal(ballads.tracks[0].title, '流年');
  const ids = tracks => tracks.map(track => track.id);
  const click = page.pointerClick;
  const open = async list => {
    await click('#nav [data-page="home"]');
    await click(`.album[data-album="${list.id}"] .open-album`);
    await page.waitFor(`document.querySelector('#content h1')?.textContent === ${JSON.stringify(list.name)}`, list.name);
  };
  const checkPlaying = async (tracks, index = 0) => {
    const selected = tracks[index];
    await page.waitFor(`chrome.storage.local.get('gingerPlayerState').then(async ({ gingerPlayerState: state }) => {
      if (state.selectedTrackId !== ${JSON.stringify(selected.id)} || !state.isPlaying ||
          document.querySelector('#toggle').hasAttribute('aria-busy')) return false;
      const audio = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'getStatus' });
      return audio?.ok && !audio.paused && audio.currentTime > 0.1 && audio.playbackId === state.playbackId &&
        audio.trackId === state.selectedTrackId && audio.volume === 0 &&
        document.querySelector('#playing b')?.textContent === ${JSON.stringify(selected.title)};
    })`, 'actual audio and player bar for ' + selected.title);
    const queue = await page.evaluate(`chrome.storage.local.get('gingerPlayerState')
      .then(data => data.gingerPlayerState.queue.map(track => track.id))`);
    assert.deepEqual(queue, ids(tracks), 'wrong queue while playing ' + selected.title);
    await click('#nav [data-page="queue"]');
    await page.waitFor("document.querySelector('#content h1')?.textContent === '播放队列'", 'opening the queue');
    const titles = await page.evaluate("[...document.querySelectorAll('#content .song .play-song b')].map(b => b.textContent)");
    assert.deepEqual(titles, tracks.map(track => track.title), 'visible queue while playing ' + selected.title);
    assert.equal(await page.evaluate("document.querySelector('#content .song.selected .play-song b')?.textContent"), selected.title);
  };

  await open(ktv);
  const favorites = [ktv.tracks[0], ktv.tracks[1]];
  for (let i = 0; i < favorites.length; i++) {
    const selector = `.song[data-index="${i}"] .favorite`;
    await click(selector);
    await page.waitFor(`document.querySelector('${selector}').classList.contains('accent')`, 'adding a real favorite');
  }
  const saved = await page.evaluate("chrome.storage.local.get('gingerPlayerState').then(d => d.gingerPlayerState.favoriteIds)");
  assert.deepEqual(saved, ids(favorites));
  await open(ballads);
  await click('#content [data-action="playAll"]');
  await checkPlaying(ballads.tracks);
  const full = await openPage(send, url + '?full=1#artists', 1280, 900);
  await full.waitFor("!!document.querySelector('.artist-card[data-artist=\"S.H.E\"]')", 'full player artist list');
  await full.pointerClick('.artist-card[data-artist="S.H.E"]');
  const artistSongs = await page.evaluate(`(async () => {
    const { cacheKey, buildCatalog } = await import(chrome.runtime.getURL('src/core/catalog.js'));
    const { tracks } = buildCatalog((await chrome.storage.local.get(cacheKey))[cacheKey]);
    return tracks.filter(track => track.artist.split('、').includes('S.H.E'));
  })()`);
  await full.pointerClick('.artist-hero [data-action="playAll"]', async () => {
    await page.evaluate("chrome.runtime.sendMessage({type:'UPDATE_LIBRARY',action:'setPlayMode',args:['queue']})");
    await full.waitFor("document.querySelector('#mode').title === '列表循环'", 'playback mode change during artist click');
  });
  await full.waitFor(`document.querySelector('#playing b')?.textContent === ${JSON.stringify(artistSongs[0].title)}
    && document.querySelector('#toggle').title === '暂停'`, 'artist playing in full player');
  await page.waitFor(`document.querySelector('#content .song.selected .play-song b')?.textContent === ${JSON.stringify(artistSongs[0].title)}`,
    'the already open popup queue to follow the full player');
  await full.close();
  await checkPlaying(artistSongs);
  await page.evaluate("chrome.runtime.sendMessage({type:'UPDATE_LIBRARY',action:'setPlayMode',args:['sequence']})");
  console.log('PASS real playback from 流年 to S.H.E during a concurrent player update');
  await open(ballads);
  await click('#content [data-action="playAll"]');
  await checkPlaying(ballads.tracks);
  await click('#nav [data-page="favorites"]');
  await page.waitFor("document.querySelectorAll('#content .song').length === 2", 'two playable favorites');
  await click('#content [data-action="playAll"]');
  await checkPlaying(favorites);
  await open(ktv);
  await click('.song[data-index="1"] [data-action="play"]');
  await checkPlaying(ktv.tracks, 1);
  await page.evaluate("chrome.runtime.sendMessage({ type: 'CLEAR_QUEUE' })");
  console.log('PASS real clicks replace 流年 with the Favorites queue, then start a different playlist at song two');
}

export async function runExtensionSmoke({ screenshots = false } = {}) {
  const chromePath = findChromePath();
  if (!chromePath) throw new Error('Chrome executable not found. Set CHROME_PATH and retry.');

  const temporaryRoot = realpathSync(tmpdir());
  const profile = mkdtempSync(join(temporaryRoot, 'ginger-extension-smoke-'));
  const browser = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging',
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true });
  const closed = once(browser, 'close').catch(() => {});
  const send = connectDevTools(browser);
  let stderr = '';
  browser.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-3000); });

  try {
    const { id } = await send('Extensions.loadUnpacked', { path: extensionRoot });
    const popupUrl = 'chrome-extension://' + id + '/popup.html';
    await verifyPopup(send, popupUrl, screenshots);
    await send('Browser.close');
  } catch (error) {
    if (stderr.trim()) console.error(stderr.trim());
    throw error;
  } finally {
    if (browser.exitCode === null && browser.signalCode === null) browser.kill();
    await closed;
    if (existsSync(profile) && dirname(realpathSync(profile)) === temporaryRoot) {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runExtensionSmoke().catch((error) => {
    console.error('FAIL extension smoke: ' + error.message);
    process.exitCode = 1;
  });
}
