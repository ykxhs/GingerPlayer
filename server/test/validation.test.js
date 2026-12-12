import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBilibiliMetadata, normalizeBilibiliImageUrl, normalizePlaylistInput, normalizeSongInput, normalizeVideoId } from '../src/index.js';

test('normalizes Bilibili ids used by the catalog API', () => {
  assert.equal(normalizeVideoId('bv1xx411c7mD'), 'BV1xx411c7mD');
  assert.equal(normalizeVideoId('AV170001'), 'av170001');
  assert.equal(normalizeVideoId('https://www.bilibili.com/video/BV1xx411c7mD'), '');
});

test('normalizes song timing and rejects invalid ranges', () => {
  assert.deepEqual(normalizeSongInput({ title: '歌曲', startTime: '15', endTime: '75' }), {
    title: '歌曲',
    artist: '',
    startTime: 15,
    endTime: 75,
    sortOrder: 0
  });
  assert.throws(() => normalizeSongInput({ title: '歌曲', startTime: 30, endTime: 20 }), /结束时间/);
  assert.throws(() => normalizeSongInput({ title: '' }), /歌曲名称/);
});

test('loads normalized metadata from Bilibili', async () => {
  let requestedUrl = '';
  const video = await fetchBilibiliMetadata('BV1xx411c7mD', async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({
      code: 0,
      data: {
        bvid: 'BV1xx411c7mD',
        title: '测试视频',
        pic: 'http://i0.hdslb.com/test.jpg',
        owner: { name: '测试 UP 主' },
        duration: 125
      }
    }));
  });

  assert.match(requestedUrl, /bvid=BV1xx411c7mD/);
  assert.deepEqual(video, {
    bvid: 'BV1xx411c7mD',
    title: '测试视频',
    videoTitle: '测试视频',
    uploader: '测试 UP 主',
    songTitle: '',
    cover: 'https://i0.hdslb.com/test.jpg',
    artist: '',
    duration: 125
  });
});

test('keeps the recording channel separate from the song and performer', async () => {
  const title = '在百万豪装录音棚大声听陶喆《普通朋友》【Hi-res】';
  const video = await fetchBilibiliMetadata('BV1xx411c7mD', async () => Response.json({
    code: 0, data: { title, owner: { name: 'JLRS-LeoFM' } }
  }));
  assert.equal(video.videoTitle, title);
  assert.equal(video.songTitle, '普通朋友');
  assert.equal(video.artist, '陶喆');
  assert.equal(video.uploader, 'JLRS-LeoFM');
});

test('uses the aid parameter for av metadata requests', async () => {
  let requestedUrl = '';
  await fetchBilibiliMetadata('av170001', async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({ code: 0, data: { title: 'av 视频' } }));
  });
  assert.match(requestedUrl, /aid=170001/);
});

test('only permits Bilibili image hosts through the cover proxy', () => {
  assert.equal(
    normalizeBilibiliImageUrl('http://i0.hdslb.com/test.jpg'),
    'https://i0.hdslb.com/test.jpg'
  );
  assert.throws(() => normalizeBilibiliImageUrl('https://example.com/test.jpg'), /哔哩哔哩封面/);
  assert.throws(() => normalizeBilibiliImageUrl('https://i0.hdslb.com:8443/a.jpg'), /哔哩哔哩封面/);
  assert.throws(() => normalizeBilibiliImageUrl('https://user@i0.hdslb.com/a.jpg'), /哔哩哔哩封面/);
});

test('normalizes playlist names and unique song ids', () => {
  assert.deepEqual(normalizePlaylistInput({ name: ' 精选 ', songIds: [3, '2', 3] }), {
    name: '精选',
    songIds: [3, 2]
  });
  assert.throws(() => normalizePlaylistInput({ name: '', songIds: [] }), /歌单名称/);
  assert.throws(() => normalizePlaylistInput({ name: '精选', songIds: [0] }), /无效曲目/);
});
