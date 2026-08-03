import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveBilibiliAudio } from '../src/core/bilibili-audio.js';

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
  assert.equal(result.artist, '测试歌手');
  assert.equal(result.cover, 'https://i0.hdslb.com/test.jpg');
  assert.equal(result.duration, 240);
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

function jsonResponse(payload) {
  return { ok: true, json: async () => payload };
}
