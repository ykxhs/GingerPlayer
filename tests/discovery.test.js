import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCatalog } from '../src/core/catalog.js';
import { createDiscovery, splitArtists } from '../src/core/discovery.js';

const data = JSON.parse(await readFile(new URL('../src/data/catalog.json', import.meta.url), 'utf8'));

test('splits collaborations, deduplicates credits and preserves punctuation in group and stage names', () => {
  assert.deepEqual(splitArtists('飞轮海、S.H.E × A-Lin feat. Alan Walker & S.H.E'), ['飞轮海', 'S.H.E', 'A-Lin', 'Alan Walker']);
  assert.deepEqual(splitArtists('AC/DC / Boney M.；ラムジ (Lambsey)'), ['AC/DC', 'Boney M.', 'ラムジ (Lambsey)']);
  assert.deepEqual(splitArtists('林俊杰，陶喆 ft. 方大同'), ['林俊杰', '陶喆', '方大同']);
  assert.deepEqual(splitArtists('未知歌手、群星'), []);
  assert.deepEqual(splitArtists(null), []);
});

test('indexes individual singers and unique playlists using the supplied object references', () => {
  const duet = { songId: 9, title: '新窝', artist: '飞轮海、S.H.E', uploader: '录音室' };
  const solo = { id: 'catalog-song-4', title: '中国话', artist: 'S.H.E' };
  const anonymous = { songId: 5, title: '没有署名', uploader: '录音室' };
  const list = { name: '精选', songIds: ['9', 4, 5, 404], tracks: [duet, solo] };
  const discovery = createDiscovery([duet, solo, anonymous], [list]);
  assert.deepEqual(discovery.artists.map(({ name }) => name), ['S.H.E', '飞轮海']);
  const artist = discovery.getArtist('  ｓ．ｈ．ｅ ');
  assert.equal(artist, discovery.artists[0]);
  assert.equal(artist.tracks[0], solo);
  assert.equal(artist.tracks[1], duet);
  assert.equal(artist.playlists.length, 1);
  assert.equal(artist.playlists[0], list);
  assert.equal(discovery.getArtist('飞轮海').tracks[0], duet);
  assert.equal(discovery.getArtist('录音室'), undefined);
});

test('prefers common artists, multiple shared playlists and distinct voices with stable tie-breaking', () => {
  const [seed, first, second, overlap, other] = ['歌手', '歌手', '歌手', '合拍', '朋友'].map((artist, i) =>
    ({ id: 'catalog-song-' + (i + 1), artist, title: '歌曲' + i }));
  const tracks = [seed, first, second, other, overlap];
  const lists = [{ name: '全部', tracks }, { name: '另一张', songIds: [1, 4] }];
  const { related } = createDiscovery(tracks, lists);
  const picks = related(seed, 3);
  assert.equal(picks[0].track, first);
  assert.match(picks[0].reason, /同歌手.*歌手/);
  assert.equal(picks[1].track, overlap);
  assert.match(picks[1].reason, /2 张歌单/);
  assert.equal(picks[2].track, other);
  assert.deepEqual(related(seed, 3), picks);
  assert.deepEqual(related(seed, 0), []);
});

test('an external recording can borrow a matching collaboration’s playlists even with reversed credits', () => {
  const seed = { songId: 1, bvid: 'BV1xx411c7mD', title: 'A，B', artist: '甲、乙' };
  const peer = { songId: 2, title: '另一首', artist: '丙' };
  const { related } = createDiscovery([seed, peer], [{ name: '推荐', tracks: [{ ...seed }, peer] }]);
  const external = { id: 'BV2xx411c7mD', title: 'ａ, B', artist: '乙 & 甲' };
  assert.deepEqual(related(external), [{ track: peer, reason: '同歌单 · 推荐' }]);
  assert.deepEqual(related({ ...external, artist: '其他歌手' }), []);
});

test('distinguishes video clips, recognizes the same source and never repeats alternative versions', () => {
  const bvid = 'BV1xx411c7mD';
  const first = { bvid, title: '第一首', artist: '甲', startTime: 0 };
  const second = { bvid, title: '第二首', artist: '乙', startTime: 80 };
  const duplicate = { id: 'av2048', title: '第二首（Live）', artist: '乙' };
  const otherVersion = { id: 'av4096', title: '第一首', artist: '甲' };
  const tracks = [first, second, duplicate, otherVersion];
  const { related } = createDiscovery(tracks, [{ name: '分段', tracks: tracks.map((track) => ({ ...track })) }]);
  const [pick, ...rest] = related({ id: bvid, title: '未识别的合集名' });
  assert.equal(pick.track, second);
  assert.deepEqual(rest, []);
  assert.equal(related({ id: bvid + ':t80-160' })[0].track.title, '第一首');
});

test('returns no matches without evidence, even if all recordings have the same uploader', () => {
  const first = { title: '第一首', artist: '甲', uploader: 'JLRS-LeoFM' };
  const other = { title: '第二首', artist: '乙', uploader: first.uploader };
  const { related } = createDiscovery([first, other], []);
  assert.deepEqual(related(first), []);
  assert.deepEqual(related({ title: '外部歌曲', uploader: first.uploader }), []);
  assert.deepEqual(related(null), []);
  assert.deepEqual(createDiscovery().related(first), []);
  assert.deepEqual(createDiscovery([{ title: '新歌', artist: '周杰伦' }]).related({ title: '另一首', artist: '许嵩' }), []);
});

test('song-specific genre overlap breaks playlist ties and does not transfer to unrelated songs', () => {
  const tracks = [
    { title: '江南', artist: '林俊杰' }, { title: '红日', artist: '李克勤' }, { title: '东风破', artist: '周杰伦' }
  ];
  const { related } = createDiscovery(tracks, [{ name: '经典', tracks }]);
  assert.equal(related(tracks[0])[0].track, tracks[2]);
  assert.deepEqual(createDiscovery(tracks).related(tracks[0]), [{ track: tracks[2], reason: '国风流行' }]);
});

test('rotates equally relevant suggestions instead of always starting at the first catalog entry', () => {
  const tracks = Array.from({ length: 6 }, (_, i) => ({ title: '歌曲' + i, artist: '歌手' + i }));
  const { related } = createDiscovery(tracks, [{ name: '歌单', tracks }]);
  assert.equal(new Set(tracks.map((song) => related(song, 1)[0].track)).size, tracks.length);
});

test('related artists prioritize collaborators, then matches across multiple songs, excluding the artist', () => {
  const [duet, solo, near, frequent, other] = ['甲、乙', '甲', '丙', '丁', '戊'].map((artist, i) =>
    ({ songId: i + 1, artist, title: '歌曲' + i }));
  const { getArtist, relatedArtists } = createDiscovery([duet, solo, near, frequent, other], [
    { name: '合唱精选', tracks: [duet, near, frequent] },
    { name: '个人精选', tracks: [solo, frequent, other] }
  ]);
  const artist = getArtist('甲');
  const peers = relatedArtists(artist);
  assert.equal(peers[0], getArtist('乙'));
  assert.equal(peers[1], getArtist('丁'));
  assert.equal(new Set(peers).size, 4);
  assert.ok(!peers.includes(artist));
  assert.deepEqual(relatedArtists(artist, 2), peers.slice(0, 2));
  assert.deepEqual(relatedArtists(artist, 0), []);
  assert.deepEqual(relatedArtists(undefined), []);
});

test('the bundled catalog and extension catalog produce the same recommendations and artist coverage', () => {
  const normalized = buildCatalog(data);
  const raw = createDiscovery(data.tracks, data.playlists);
  const extension = createDiscovery(normalized.tracks, normalized.playlists);
  assert.deepEqual(extension.artists.map((artist) => artist.name), raw.artists.map((artist) => artist.name));
  assert.ok(raw.getArtist('S.H.E').tracks.some((track) => track.title === '新窝'));
  assert.equal(raw.relatedArtists(raw.getArtist('S.H.E'))[0], raw.getArtist('飞轮海'));
  for (const artist of raw.artists) {
    const peers = raw.relatedArtists(artist);
    assert.ok(peers.length && peers.length <= 4);
    assert.equal(new Set(peers).size, peers.length);
    assert.ok(peers.every((peer) => peer !== artist && raw.artists.includes(peer)));
  }
  for (const [i, track] of data.tracks.entries()) {
    const matches = raw.related(track);
    assert.ok(matches.length > 0 && matches.length <= 6, track.title);
    assert.equal(new Set(matches.map((item) => item.track.songId)).size, matches.length);
    for (const match of matches) {
      assert.ok(data.tracks.includes(match.track));
      assert.notEqual(match.track.songId, track.songId);
      assert.ok(match.reason && !match.reason.includes('JLRS-LeoFM'));
    }
    assert.deepEqual(
      extension.related(normalized.tracks[i]).map(({ track }) => track.songId),
      matches.map(({ track }) => track.songId)
    );
  }
});

test('cloud edits and reversed API order do not reshuffle artist pages or break recommendation ties', () => {
  const ordered = createDiscovery(data.tracks, data.playlists);
  const reversed = createDiscovery([...data.tracks].reverse(), [...data.playlists].reverse());
  assert.deepEqual(reversed.artists, ordered.artists);
  for (const track of data.tracks) assert.deepEqual(reversed.related(track), ordered.related(track));
});
