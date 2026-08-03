import test from 'node:test';
import assert from 'node:assert/strict';

import { createTrackFromInput, createTrackFromTab, mapBilibiliSearchResults } from '../src/core/bilibili-search.js';

test('maps successful Bilibili search payloads to normalized tracks', () => {
  const tracks = mapBilibiliSearchResults({
    code: 0,
    data: {
      result: [
        {
          bvid: 'BV1xx411c7mD',
          title: '<em class="keyword">Song</em>',
          author: 'Singer',
          pic: '//i0.hdslb.com/bfs/archive/cover.jpg',
          length: '04:20'
        }
      ]
    }
  });

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, 'Song');
  assert.equal(tracks[0].url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});

test('maps Bilibili arcurl-only search results to playable tracks', () => {
  const tracks = mapBilibiliSearchResults({
    code: 0,
    data: {
      result: [
        {
          arcurl: 'https://www.bilibili.com/video/BV1xx411c7mD?from=search',
          title: 'Arcurl Song',
          author: 'Singer'
        }
      ]
    }
  });

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].id, 'BV1xx411c7mD');
  assert.equal(tracks[0].url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});

test('canonicalizes protocol-relative Bilibili result URLs to https video links', () => {
  const tracks = mapBilibiliSearchResults({
    code: 0,
    data: {
      result: [
        {
          bvid: 'BV1xx411c7mD',
          url: '//www.bilibili.com/video/BV1xx411c7mD?from=search',
          title: 'Protocol Relative Song',
          author: 'Singer'
        }
      ]
    }
  });

  assert.equal(tracks[0].url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});test('filters invalid Bilibili search results before applying the display limit', () => {
  const invalid = Array.from({ length: 12 }, (_, index) => ({
    id: index + 1,
    title: `Internal ${index + 1}`,
    author: 'Singer'
  }));
  const tracks = mapBilibiliSearchResults({
    code: 0,
    data: {
      result: [
        ...invalid,
        {
          bvid: 'BV1xx411c7mD',
          title: 'Playable Song',
          author: 'Singer'
        }
      ]
    }
  });

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].id, 'BV1xx411c7mD');
});
test('prefers Bilibili bvid over numeric search result ids', () => {
  const tracks = mapBilibiliSearchResults({
    code: 0,
    data: {
      result: [
        {
          id: 12345,
          aid: 12345,
          bvid: 'BV1xx411c7mD',
          title: 'Song',
          author: 'Singer'
        }
      ]
    }
  });

  assert.equal(tracks[0].id, 'BV1xx411c7mD');
  assert.equal(tracks[0].url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});

test('maps numeric Bilibili aid values to playable av links', () => {
  const tracks = mapBilibiliSearchResults({
    code: 0,
    data: {
      result: [
        {
          aid: 170001,
          title: 'Old Song',
          author: 'Singer'
        }
      ]
    }
  });

  assert.equal(tracks[0].id, 'av170001');
  assert.equal(tracks[0].url, 'https://www.bilibili.com/video/av170001');
});

test('turns Bilibili API bans into a user-facing search fallback message', () => {
  assert.throws(
    () => mapBilibiliSearchResults({ code: -412, message: 'request was banned' }),
    /哔哩哔哩搜索暂时受限/
  );
});

test('creates a playable track from a BV id', () => {
  assert.deepEqual(createTrackFromInput('BV1xx411c7mD'), {
    id: 'BV1xx411c7mD',
    title: 'BV1xx411c7mD',
    artist: '哔哩哔哩',
    cover: '',
    duration: '',
    url: 'https://www.bilibili.com/video/BV1xx411c7mD'
  });
});


test('creates a segmented track from a BV id with a time range fragment', () => {
  const track = createTrackFromInput('BV1xx411c7mD#00:15-01:45');

  assert.equal(track.id, 'BV1xx411c7mD');
  assert.equal(track.startTime, 15);
  assert.equal(track.endTime, 105);
  assert.equal(track.duration, '01:30');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});
test('normalizes lowercase BV prefixes without changing the id body', () => {
  const track = createTrackFromInput('bv1xx411c7mD');

  assert.equal(track.id, 'BV1xx411c7mD');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});

test('creates a playable track from a Bilibili video URL', () => {
  const track = createTrackFromInput('https://www.bilibili.com/video/BV1xx411c7mD/?spm_id_from=333.1007');

  assert.equal(track.id, 'BV1xx411c7mD');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});
test('preserves Bilibili multipart page numbers from video URLs', () => {
  const track = createTrackFromInput('https://www.bilibili.com/video/BV1xx411c7mD/?p=2&spm_id_from=333.1007');

  assert.equal(track.id, 'BV1xx411c7mD');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV1xx411c7mD?p=2');
});

test('creates a playable track from an av id', () => {
  const track = createTrackFromInput('av170001');

  assert.equal(track.id, 'av170001');
  assert.equal(track.title, 'av170001');
  assert.equal(track.url, 'https://www.bilibili.com/video/av170001');
});

test('normalizes mixed-case av ids', () => {
  const track = createTrackFromInput('Av170001');

  assert.equal(track.id, 'av170001');
  assert.equal(track.url, 'https://www.bilibili.com/video/av170001');
});

test('creates a playable track from an av video URL', () => {
  const track = createTrackFromInput('https://www.bilibili.com/video/av170001/?p=1');

  assert.equal(track.id, 'av170001');
  assert.equal(track.url, 'https://www.bilibili.com/video/av170001');
});
test('creates a playable track from an active Bilibili tab', () => {
  const track = createTrackFromTab({
    url: 'https://www.bilibili.com/video/BV1xx411c7mD/?spm_id_from=333.1007',
    title: 'Live Song - bilibili'
  });

  assert.equal(track.id, 'BV1xx411c7mD');
  assert.equal(track.title, 'Live Song');
  assert.equal(track.artist, '哔哩哔哩');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV1xx411c7mD');
});
test('preserves multipart page numbers from active Bilibili tabs', () => {
  const track = createTrackFromTab({
    url: 'https://www.bilibili.com/video/BV1xx411c7mD/?p=3&vd_source=abc',
    title: 'Third Part - bilibili'
  });

  assert.equal(track.id, 'BV1xx411c7mD');
  assert.equal(track.title, 'Third Part');
  assert.equal(track.url, 'https://www.bilibili.com/video/BV1xx411c7mD?p=3');
});

test('creates a playable track from an active av Bilibili tab', () => {
  const track = createTrackFromTab({
    url: 'https://www.bilibili.com/video/av170001/?p=1',
    title: 'Classic Song - bilibili'
  });

  assert.equal(track.id, 'av170001');
  assert.equal(track.title, 'Classic Song');
  assert.equal(track.url, 'https://www.bilibili.com/video/av170001');
});

test('ignores non-video tabs when creating tracks', () => {
  assert.equal(createTrackFromTab({ url: 'https://search.bilibili.com/all?keyword=music', title: 'search' }), null);
});
test('cleans Chinese Bilibili suffixes from active tab titles', () => {
  const track = createTrackFromTab({
    url: 'https://www.bilibili.com/video/BV1xx411c7mD/',
    title: 'Live Song - \u54d4\u54e9\u54d4\u54e9'
  });

  assert.equal(track.title, 'Live Song');
});
