import { normalizeTrack } from './player-state.js';

const origin = 'https://ginger-player-catalog.gingerplayer-ykxhs.workers.dev';
export const cacheKey = 'gingerCatalog-v3';
// This order also selects each playlist's tile in the shared cover sheet.
export const artIds = Object.freeze(['1', '2', '3', '4', 'youth-pop', 'j-pop-k-pop', 'chinese-ballads', 'cinema']);
const playlistOrder = new Map(artIds.map((id, index) => [id, index]));
const playlistIdCollator = new Intl.Collator('en', { numeric: true });
const videoId = /^(?:BV[\da-z]{10}|av\d+)$/i;

function comparePlaylists(a, b) {
  const left = playlistOrder.get(a.id) ?? artIds.length;
  const right = playlistOrder.get(b.id) ?? artIds.length;
  return left - right || playlistIdCollator.compare(a.id, b.id) || a.id.localeCompare(b.id, 'en');
}

export function buildCatalog(data) {
  const songs = new Map();
  for (const raw of data.tracks) {
    const id = Number(raw.songId);
    if (!Number.isSafeInteger(id) || id <= 0 || !videoId.test(raw.bvid) ||
        songs.has(id) || !raw.title?.trim()) throw new Error('曲库数据不完整');
    const track = normalizeTrack({ ...raw, trackId: 'catalog-song-' + id });
    songs.set(id, { ...track, songId: id });
  }
  const playlists = data.playlists.map(({ id, name, songIds }) => ({
    id: String(id ?? '').trim(), name: name.trim(), tracks: [...new Set(songIds.map(Number))].map((key) => songs.get(key))
  })).filter((item) => item.name && item.tracks.length);
  if (!songs.size || !playlists.length || new Set(playlists.map((list) => list.id)).size !== playlists.length ||
      playlists.some((list) => !list.id || list.tracks.includes(undefined))) {
    throw new Error('歌单与曲库不匹配');
  }
  // D1 returns recent edits first. Keep the library stable without changing a playlist's own sequence.
  const tracks = [...songs.values()].sort((a, b) => a.songId - b.songId);
  return { tracks, playlists: playlists.sort(comparePlaylists) };
}

// Earlier cloud editors accepted truncated video IDs. Drop only those known bad rows and their
// memberships. Ambiguous song IDs or unrelated dangling references must still reject the update.
function playableRecords(data) {
  const skipped = new Set();
  const tracks = data.tracks.filter((track) => {
    if (videoId.test(track.bvid)) return true;
    const id = Number(track.songId);
    if (!Number.isSafeInteger(id) || id <= 0 || skipped.has(id)) throw new Error('曲库数据不完整');
    skipped.add(id);
    return false;
  });
  if (!skipped.size) return data;
  if (tracks.some((track) => skipped.has(Number(track.songId)))) throw new Error('曲库数据不完整');
  const playlists = data.playlists.map((list) => ({
    ...list, songIds: list.songIds.filter((id) => !skipped.has(Number(id)))
  }));
  return { tracks, playlists };
}

// Existing installations can still use the two original Worker endpoints.
export function fromLegacyApi(seed, catalog, collections) {
  const byId = new Map(seed.tracks.map((song) => [song.songId, song]));
  const tracks = catalog.videos.flatMap((video) => video.songs.map((song) => {
    const known = byId.get(song.id);
    if (known?.bvid === video.bvid && !video.videoTitle) return known;
    return {
      songId: song.id, bvid: video.bvid, title: song.title, artist: song.artist,
      videoTitle: video.videoTitle || video.title, uploader: video.uploader,
      cover: video.cover, duration: video.duration, startTime: song.start_time, endTime: song.end_time
    };
  }));
  const playlists = collections.playlists.map(({ id, name, tracks }) => ({
    id, name, songIds: tracks.map((track) => Number(track.songId))
  }));
  const verified = new Set(tracks.filter((track) => byId.get(track.songId)?.bvid === track.bvid)
    .map((track) => track.songId));
  for (const list of seed.playlists.filter((item) => typeof item.id === 'string')) {
    playlists.push({ ...list, songIds: list.songIds.filter((id) => verified.has(id)) });
  }
  return { tracks, playlists };
}

export async function refreshCatalog(seed, request = fetch) {
  const get = async (endpoint) => {
    const response = await request(origin + '/api/' + endpoint, { signal: AbortSignal.timeout(9000) });
    if (endpoint === 'library' && (response.status === 404 || response.headers.get('content-type')?.includes('text/html'))) return null;
    if (!response.ok) throw new Error('曲库服务暂不可用');
    return response.json();
  };
  const response = await get('library') || fromLegacyApi(seed, ...await Promise.all([get('catalog'), get('playlists')]));
  const data = playableRecords(response);
  const catalog = buildCatalog(data);
  try {
    await globalThis.chrome?.storage?.local.set({ [cacheKey]: data });
  } catch {
    catalog.cacheFailed = true;
  }
  return catalog;
}

export function searchCatalog(tracks, query) {
  const compact = (value) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const terms = query.trim().split(/\s+/).map(compact);
  const full = compact(query);
  return tracks.flatMap((track) => {
    const title = compact(track.title);
    const artist = compact(track.artist);
    const text = [title + artist, artist + title, compact(track.bvid || track.id), compact(track.uploader)].join(' ');
    if (!terms.every((term) => text.includes(term))) return [];
    const score = title === full ? 3 : artist === full ? 2 : title.includes(full) ? 1 : 0;
    return [{ track, score }];
  }).sort((a, b) => b.score - a.score).map(({ track }) => track);
}
