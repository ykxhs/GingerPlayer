import test from 'node:test';
import assert from 'node:assert/strict';

import { getBilibiliVideoTrack, resolveBilibiliAudio } from '../src/core/bilibili-audio.js';

test('resolves a multipart BV track to its DASH audio stream', async () => {
  const requests = [];
  const fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (String(url).includes('/x/web-interface/view')) {
      return jsonResponse({
        code: 0,
        data: {
          bvid: 'BV1xx411c7mD',
          title: '测试歌曲',
          pic: 'http://i0.hdslb.com/test.jpg',
          duration: 240,
          owner: { name: '测试歌手' },
          pages: [{ cid: 11 }, { cid: 22 }]
        }
      });
    }
    return jsonResponse({
      code: 0,
      data: { dash: { audio: [{ baseUrl: 'http://audio.bilivideo.com/song.m4s' }] } }
    });
  };

  const result = await resolveBilibiliAudio(
    { id: 'BV1xx411c7mD', url: 'https://www.bilibili.com/video/BV1xx411c7mD?p=2' },
    fetch
  );

  assert.match(requests[0].url, /\/x\/web-interface\/view\?bvid=BV1xx411c7mD/);
  assert.match(requests[1].url, /\/x\/player\/playurl\?/);
  assert.match(requests[1].url, /bvid=BV1xx411c7mD/);
  assert.match(requests[1].url, /cid=22/);
  assert.equal(requests[0].options.credentials, 'include');
  assert.equal(result.audioUrl, 'https://audio.bilivideo.com/song.m4s');
  assert.equal(result.title, '测试歌曲');
  assert.equal(result.artist, '');
  assert.equal(result.uploader, '测试歌手');
  assert.equal(result.videoTitle, '测试歌曲');
  assert.equal(result.cover, 'https://i0.hdslb.com/test.jpg');
  assert.equal(result.duration, 240);
});

test('fetches only video metadata for direct searches, choosing the requested part', async () => {
  const track = await getBilibiliVideoTrack({ id: 'BV1xx411c7mD', url: 'https://www.bilibili.com/video/BV1xx411c7mD?p=2' }, async (url) => {
    assert.equal(url.pathname, '/x/web-interface/view');
    return jsonResponse({ code: 0, data: {
      title: '录音室合集', owner: { name: 'JLRS-LeoFM' },
      pages: [{ cid: 1 }, { cid: 2, part: '陶喆《普通朋友》', duration: 257 }]
    } });
  });
  assert.equal(track.title, '普通朋友');
  assert.equal(track.artist, '陶喆');
  assert.equal(track.uploader, 'JLRS-LeoFM');
  assert.equal(track.videoTitle, '录音室合集');
  assert.equal(track.duration, '04:17');
});

test('retains curated metadata and selects the highest available audio bitrate', async () => {
  const result = await resolveBilibiliAudio({
    id: 'catalog-song-12', bvid: 'BV1xx411c7mD', title: '精选曲目', artist: '演唱者'
  }, async (url) => {
    if (url.pathname.endsWith('/view')) return jsonResponse({ code: 0, data: { title: '原视频', owner: { name: 'UP主' }, cid: 3 } });
    return jsonResponse({ code: 0, data: { dash: { audio: [
      { baseUrl: 'https://audio.example/low', bandwidth: 128000 },
      { base_url: 'https://audio.example/high', bandwidth: 192000 }
    ] } } });
  });
  assert.equal(result.audioUrl, 'https://audio.example/high');
  assert.equal(result.title, '精选曲目');
  assert.equal(result.artist, '演唱者');
  assert.equal(result.uploader, 'UP主');
  assert.equal(result.videoTitle, '原视频');
});

test('resolves av ids through the aid API parameter', async () => {
  const urls = [];
  const fetch = async (url) => {
    urls.push(String(url));
    if (urls.length === 1) {
      return jsonResponse({ code: 0, data: { aid: 170001, bvid: 'BV17x411w7KC', cid: 279786 } });
    }
    return jsonResponse({ code: 0, data: { dash: { audio: [{ base_url: 'https://audio.example/song.m4s' }] } } });
  };

  const result = await resolveBilibiliAudio({ id: 'av170001' }, fetch);

  assert.match(urls[0], /aid=170001/);
  assert.match(urls[1], /avid=170001/);
  assert.equal(result.audioUrl, 'https://audio.example/song.m4s');
});

test('resolves imported catalog tracks through their BVID source', async () => {
  const urls = [];
  await resolveBilibiliAudio({ id: 'catalog-song-21', bvid: 'BV1xx411c7mD' }, async (url) => {
    urls.push(String(url));
    if (urls.length === 1) {
      return jsonResponse({ code: 0, data: { bvid: 'BV1xx411c7mD', cid: 42, pages: [{ cid: 42 }] } });
    }
    return jsonResponse({ code: 0, data: { dash: { audio: [{ base_url: 'https://audio.example/song.m4s' }] } } });
  });

  assert.match(urls[0], /bvid=BV1xx411c7mD/);
});

test('rejects videos without a DASH audio stream', async () => {
  let call = 0;
  const fetch = async () => {
    call += 1;
    return call === 1
      ? jsonResponse({ code: 0, data: { bvid: 'BV1xx411c7mD', cid: 11 } })
      : jsonResponse({ code: 0, data: { dash: { audio: [] } } });
  };

  await assert.rejects(
    resolveBilibiliAudio({ id: 'BV1xx411c7mD' }, fetch),
    /未找到可播放的音频流/
  );
});

test('keeps an edited song name and deliberately blank artist when retrieving video information', async () => {
  const track = await getBilibiliVideoTrack({ id: 'av123', title: '本地歌名', artist: '', metadataEdited: true }, async () =>
    jsonResponse({ code: 0, data: { cid: 1, title: '陶喆《普通朋友》', owner: { name: 'JLRS-LeoFM' } } }));
  assert.equal(track.title, '本地歌名');
  assert.equal(track.artist, '');
  assert.equal(track.videoTitle, '陶喆《普通朋友》');
  assert.equal(track.uploader, 'JLRS-LeoFM');
});

test('reports an actionable failure for an invalid video API response', async () => {
  await assert.rejects(
    getBilibiliVideoTrack({ id: 'av123' }, async () => ({ ok: true, json: () => JSON.parse('<html>') })),
    /获取视频信息失败/
  );
});

function jsonResponse(payload) {
  return { ok: true, json: async () => payload };
}
