import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const catalog = JSON.parse(await readFile(new URL('../src/data/catalog.json', import.meta.url), 'utf8'));

test('bundled songs have distinct IDs, usable Bilibili sources and separate credits', () => {
  const ids = new Set();
  for (const song of catalog.tracks) {
    assert.ok(Number.isSafeInteger(song.songId) && song.songId > 0);
    assert.ok(!ids.has(song.songId), `Duplicate song ${song.songId}`);
    ids.add(song.songId);
    assert.match(song.bvid, /^BV[0-9a-zA-Z]{10}$/);
    for (const field of ['title', 'artist', 'videoTitle', 'uploader']) {
      assert.ok(song[field]?.trim(), `${song.bvid} is missing ${field}`);
    }
    assert.match(song.cover, /^https:\/\/[^/]+\.(?:hdslb|biliimg)\.com\//);
    assert.ok(song.duration > 0 && song.startTime >= 0 && song.startTime < song.duration);
    assert.ok(song.endTime === null || (song.endTime > song.startTime && song.endTime <= song.duration));
  }
});

test('bundled playlists reference existing songs in a unique playback order', () => {
  const songs = new Set(catalog.tracks.map((track) => track.songId));
  const playlistIds = new Set();
  assert.ok(catalog.playlists.length > 0);
  for (const playlist of catalog.playlists) {
    const id = String(playlist.id);
    assert.ok(playlist.id && !playlistIds.has(id), `Invalid playlist ID ${id}`);
    playlistIds.add(id);
    assert.ok(playlist.name.trim() && playlist.songIds.length > 0);
    assert.equal(new Set(playlist.songIds).size, playlist.songIds.length, playlist.name);
    for (const songId of playlist.songIds) {
      assert.ok(songs.has(songId), `${playlist.name} references missing song ${songId}`);
    }
  }
});
