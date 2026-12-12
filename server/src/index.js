import catalog from '../../src/data/catalog.json' with { type: 'json' };
import legacyCredits from './legacy-credits.json' with { type: 'json' };
import { parseSongMetadata } from '../../src/core/player-state.js';

const verifiedVideos = new Map(catalog.tracks.map((track) => [track.bvid, track]));
const initialized = new WeakMap();

// An old deployment may lack video_sources. Fresh bindings check the schema without issuing a write.
function ensureVideoSources(db) {
  if (!initialized.has(db)) {
    const pending = initVideoSources(db).catch((error) => {
      initialized.delete(db);
      throw error;
    });
    initialized.set(db, pending);
  }
  return initialized.get(db);
}

async function initVideoSources(db) {
  const table = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'video_sources'").first();
  if (table) return;
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS video_sources (
      bvid TEXT PRIMARY KEY REFERENCES videos(bvid) ON DELETE CASCADE,
      uploader TEXT NOT NULL DEFAULT '',
      duration INTEGER NOT NULL DEFAULT 0
    )
  `).run();
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
};

class ValidationError extends Error {}
class UpstreamError extends Error {}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) return await serveAsset(request, env);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
      return await routeApi(request, env, url.pathname, url.searchParams);
    } catch (error) {
      const status = error instanceof ValidationError ? 400 : error instanceof UpstreamError ? 502 : 500;
      return json({ ok: false, error: status < 500 || error instanceof UpstreamError ? error.message : '服务器暂时不可用' }, status);
    }
  }
};

async function routeApi(request, env, pathname, searchParams) {
  if (request.method !== 'GET' && !isAuthorized(request, env)) {
    return json({ ok: false, error: env.ADMIN_TOKEN ? '管理密钥不正确' : '服务器尚未配置管理密钥' }, env.ADMIN_TOKEN ? 401 : 503);
  }

  if (request.method === 'GET' && pathname === '/api/health') return json({ ok: true });
  if (request.method === 'GET' && pathname === '/api/library') return json(await getLibrary(env.DB));
  if (request.method === 'GET' && pathname === '/api/catalog') return json({ ok: true, videos: await getCatalog(env.DB) });
  if (request.method === 'GET' && pathname === '/api/videos') return json({ ok: true, videos: await getVideos(env.DB) });
  if (request.method === 'GET' && pathname === '/api/playlists') return json({ ok: true, playlists: await getPlaylists(env.DB) });
  if (request.method === 'POST' && pathname === '/api/playlists') return createPlaylist(request, env.DB);
  if (request.method === 'GET' && pathname === '/api/cover') return proxyBilibiliCover(searchParams.get('url'));

  const playlistMatch = pathname.match(/^\/api\/playlists\/(\d+)$/);
  if (playlistMatch && request.method === 'PUT') return updatePlaylist(request, env.DB, Number(playlistMatch[1]));
  if (playlistMatch && request.method === 'DELETE') return deletePlaylist(env.DB, Number(playlistMatch[1]));

  const metadataMatch = pathname.match(/^\/api\/bilibili\/([^/]+)$/);
  if (request.method === 'GET' && metadataMatch) {
    const bvid = normalizeVideoId(decodeURIComponent(metadataMatch[1]));
    if (!bvid) throw new ValidationError('视频编号格式不正确');
    try {
      return json({ ok: true, video: await fetchBilibiliMetadata(bvid) });
    } catch (error) {
      if (!(error instanceof UpstreamError)) throw error;
      const saved = await savedMetadata(env.DB, bvid);
      if (!saved) throw error;
      return json({ ok: true, video: saved });
    }
  }

  const songsMatch = pathname.match(/^\/api\/videos\/([^/]+)\/songs$/);
  if (songsMatch) {
    const bvid = normalizeVideoId(decodeURIComponent(songsMatch[1]));
    if (!bvid) throw new ValidationError('视频编号格式不正确');
    if (request.method === 'GET') return json({ ok: true, songs: await getSongs(env.DB, bvid) });
    if (request.method === 'POST') return addSong(request, env.DB, bvid);
  }

  const songMatch = pathname.match(/^\/api\/songs\/(\d+)$/);
  if (songMatch && request.method === 'PUT') return updateSong(request, env.DB, Number(songMatch[1]));
  if (songMatch && request.method === 'DELETE') return deleteSong(env.DB, Number(songMatch[1]));

  const videoMatch = pathname.match(/^\/api\/videos\/([^/]+)$/);
  if (videoMatch && request.method === 'DELETE') {
    const bvid = normalizeVideoId(decodeURIComponent(videoMatch[1]));
    if (!bvid) throw new ValidationError('视频编号格式不正确');
    return deleteVideo(env.DB, bvid);
  }

  return json({ ok: false, error: '接口不存在' }, 404);
}

// Only the original imported text may be replaced by an editorial correction.
// Any later change to the title or artist takes precedence, independently of the other field.
function publicCredits(song) {
  const verified = verifiedVideos.get(song.bvid);
  const old = verified?.songId === song.id ? legacyCredits[song.id] : undefined;
  return {
    title: old && old.title === song.title ? verified.title : song.title,
    artist: old && old.artist === song.artist ? verified.artist : song.artist
  };
}

async function getLibrary(db) {
  if (!db) return catalog;
  const [videos, playlists] = await Promise.all([getCatalog(db), getPlaylists(db)]);
  const tracks = videos.flatMap((video) => video.songs.map((song) => ({
    songId: song.id,
    bvid: video.bvid,
    ...publicCredits(song),
    videoTitle: video.videoTitle,
    uploader: video.uploader,
    cover: publicCover(video),
    duration: video.duration,
    startTime: song.start_time,
    endTime: song.end_time
  })));
  if (!tracks.length && !playlists.length) return catalog;
  const byId = new Map(tracks.map((track) => [track.songId, track.bvid]));
  const editorial = catalog.playlists.filter((item) => typeof item.id === 'string').map((item) => ({
    ...item,
    songIds: item.songIds.filter((id) => {
      const bvid = byId.get(id);
      return bvid && verifiedVideos.get(bvid)?.songId === id;
    })
  }));
  const remote = playlists.map((item) => ({
    id: item.id, name: item.name, songIds: item.tracks.map((track) => track.songId)
  }));
  return { tracks, playlists: [...remote, ...editorial].filter((item) => item.songIds.length) };
}

async function getCatalog(db) {
  await ensureVideoSources(db);
  const [videosResult, songsResult] = await db.batch([
    db.prepare(`
      SELECT v.bvid, v.title, v.cover, v.updated_at, vs.uploader, vs.duration
      FROM videos v LEFT JOIN video_sources vs ON vs.bvid = v.bvid
      ORDER BY v.updated_at DESC, v.bvid
    `),
    db.prepare('SELECT id, bvid, title, artist, start_time, end_time, sort_order FROM songs ORDER BY bvid, sort_order, id')
  ]);
  const videos = videosResult.results.map((video) => ({ ...video, ...sourceFields(video), songs: [] }));
  const byId = new Map(videos.map((video) => [video.bvid, video]));
  songsResult.results.forEach((song) => byId.get(song.bvid)?.songs.push(song));
  return videos;
}

function sourceFields(video) {
  const verified = verifiedVideos.get(video.bvid);
  return {
    videoTitle: video.title,
    uploader: video.uploader || verified?.uploader || '',
    duration: video.duration || verified?.duration || 0
  };
}

// Some old entries store resized versions of the same archive image.
// Keep custom covers intact if the image itself has changed.
function publicCover(video) {
  const verified = verifiedVideos.get(video.bvid);
  const archive = (url) => /^https:\/\/i\d+\.hdslb\.com(\/bfs\/archive\/[a-f0-9]+\.jpg)(?:@[^/]+)?$/i.exec(url)?.[1];
  const original = archive(verified?.cover);
  return original && original === archive(video.cover) ? verified.cover : video.cover;
}

async function savedMetadata(db, bvid) {
  if (!db) return null;
  await ensureVideoSources(db);
  const video = await db.prepare(`
    SELECT v.bvid, v.title, v.cover, vs.uploader, vs.duration
    FROM videos v LEFT JOIN video_sources vs ON vs.bvid = v.bvid WHERE v.bvid = ?
  `).bind(bvid).first();
  if (!video) return null;
  const songs = await getSongs(db, bvid);
  const credits = songs.length === 1 ? publicCredits(songs[0]) : null;
  return {
    bvid, title: video.title, ...sourceFields(video), cover: publicCover(video),
    songTitle: credits?.title || '', artist: credits?.artist || '', source: 'catalog'
  };
}

async function getVideos(db) {
  await ensureVideoSources(db);
  const result = await db.prepare(`
    SELECT v.bvid, v.title, vs.uploader, vs.duration, v.cover, v.updated_at, COUNT(s.id) AS song_count
    FROM videos v
    LEFT JOIN video_sources vs ON vs.bvid = v.bvid
    LEFT JOIN songs s ON s.bvid = v.bvid
    GROUP BY v.bvid
    ORDER BY v.updated_at DESC
  `).all();
  return result.results.map((video) => ({ ...video, ...sourceFields(video) }));
}

async function getSongs(db, bvid) {
  const result = await db.prepare(`
    SELECT id, bvid, title, artist, start_time, end_time, sort_order
    FROM songs WHERE bvid = ? ORDER BY sort_order, id
  `).bind(bvid).all();
  return result.results;
}

async function getPlaylists(db) {
  await ensureVideoSources(db);
  const [playlistsResult, songsResult] = await db.batch([
    db.prepare('SELECT id, name, updated_at FROM playlists ORDER BY updated_at DESC, id DESC'),
    db.prepare(`
      SELECT ps.playlist_id, s.id AS song_id, s.bvid, s.title, s.artist,
             s.start_time, s.end_time, v.cover, v.title AS video_title, vs.uploader, vs.duration
      FROM playlist_songs ps
      JOIN songs s ON s.id = ps.song_id
      JOIN videos v ON v.bvid = s.bvid
      LEFT JOIN video_sources vs ON vs.bvid = v.bvid
      ORDER BY ps.playlist_id, ps.sort_order, ps.song_id
    `)
  ]);
  const playlists = playlistsResult.results.map((playlist) => ({
    id: playlist.id,
    name: playlist.name,
    updatedAt: playlist.updated_at,
    tracks: []
  }));
  const byId = new Map(playlists.map((playlist) => [playlist.id, playlist]));
  songsResult.results.forEach((song) => byId.get(song.playlist_id)?.tracks.push({
    songId: song.song_id,
    bvid: song.bvid,
    title: song.title,
    artist: song.artist,
    ...sourceFields({ ...song, title: song.video_title }),
    cover: song.cover,
    startTime: song.start_time,
    endTime: song.end_time,
    url: `https://www.bilibili.com/video/${song.bvid}`
  }));
  return playlists;
}

async function createPlaylist(request, db) {
  const input = normalizePlaylistInput(await readJson(request), false);
  const now = new Date().toISOString();
  const result = await db.prepare(
    'INSERT INTO playlists (name, created_at, updated_at) VALUES (?, ?, ?) RETURNING id'
  ).bind(input.name, now, now).first();
  return json({ ok: true, id: result.id }, 201);
}

async function updatePlaylist(request, db, id) {
  const input = normalizePlaylistInput(await readJson(request), true);
  const existing = await db.prepare('SELECT id FROM playlists WHERE id = ?').bind(id).first();
  if (!existing) return json({ ok: false, error: '歌单不存在' }, 404);

  const statements = [
    db.prepare('UPDATE playlists SET name = ?, updated_at = ? WHERE id = ?')
      .bind(input.name, new Date().toISOString(), id),
    db.prepare('DELETE FROM playlist_songs WHERE playlist_id = ?').bind(id),
    ...input.songIds.map((songId, index) => db.prepare(`
      INSERT INTO playlist_songs (playlist_id, song_id, sort_order)
      SELECT ?, id, ? FROM songs WHERE id = ?
    `).bind(id, index, songId))
  ];
  await db.batch(statements);
  return json({ ok: true });
}

async function deletePlaylist(db, id) {
  const result = await db.prepare('DELETE FROM playlists WHERE id = ?').bind(id).run();
  if (!result.meta.changes) return json({ ok: false, error: '歌单不存在' }, 404);
  return json({ ok: true });
}

async function addSong(request, db, bvid) {
  const input = normalizeSongInput(await readJson(request));
  const videoTitle = cleanText(input.videoTitle, 160, '视频标题');
  const cover = normalizeCover(input.cover);
  const now = new Date().toISOString();
  await ensureVideoSources(db);
  await db.batch([
    db.prepare(`
      INSERT INTO videos (bvid, title, cover, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(bvid) DO UPDATE SET
        title = CASE WHEN excluded.title = '' THEN videos.title ELSE excluded.title END,
        cover = CASE WHEN excluded.cover = '' THEN videos.cover ELSE excluded.cover END,
        updated_at = excluded.updated_at
    `).bind(bvid, videoTitle, cover, now),
    ...sourceChange(db, bvid, input),
    db.prepare(`
      INSERT INTO songs (bvid, title, artist, start_time, end_time, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(bvid, input.title, input.artist, input.startTime, input.endTime, input.sortOrder)
  ]);
  return json({ ok: true }, 201);
}

function sourceChange(db, bvid, input, editing = false) {
  const uploader = cleanText(input.uploader, 120, 'UP 主');
  const duration = normalizeInteger(input.duration, 0, '视频时长');
  const changeUploader = Boolean(uploader) || (editing && input.uploader !== undefined);
  if (!changeUploader && !duration) return [];
  return [db.prepare(`
    INSERT INTO video_sources (bvid, uploader, duration) VALUES (?, ?, ?)
    ON CONFLICT(bvid) DO UPDATE SET
      uploader = CASE WHEN ? THEN excluded.uploader ELSE video_sources.uploader END,
      duration = CASE WHEN excluded.duration > 0 THEN excluded.duration ELSE video_sources.duration END
  `).bind(bvid, uploader, duration, Number(changeUploader))];
}

async function updateSong(request, db, id) {
  const input = normalizeSongInput(await readJson(request));
  const song = await db.prepare('SELECT bvid FROM songs WHERE id = ?').bind(id).first();
  if (!song) return json({ ok: false, error: '歌曲不存在' }, 404);
  await ensureVideoSources(db);
  const [result] = await db.batch([
    db.prepare(`
      UPDATE songs SET title = ?, artist = ?, start_time = ?, end_time = ?, sort_order = ? WHERE id = ?
    `).bind(input.title, input.artist, input.startTime, input.endTime, input.sortOrder, id),
    db.prepare(`
      UPDATE videos SET title = COALESCE(?, title), cover = COALESCE(?, cover), updated_at = ? WHERE bvid = ?
    `).bind(
      input.videoTitle === undefined ? null : cleanText(input.videoTitle, 160, '视频标题'),
      input.cover === undefined ? null : normalizeCover(input.cover),
      new Date().toISOString(), song.bvid
    ),
    ...sourceChange(db, song.bvid, input, true)
  ]);
  if (!result.meta.changes) return json({ ok: false, error: '歌曲不存在' }, 404);
  return json({ ok: true });
}

async function deleteSong(db, id) {
  const result = await db.prepare('DELETE FROM songs WHERE id = ?').bind(id).run();
  if (!result.meta.changes) return json({ ok: false, error: '歌曲不存在' }, 404);
  return json({ ok: true });
}

async function deleteVideo(db, bvid) {
  await db.batch([
    db.prepare('DELETE FROM songs WHERE bvid = ?').bind(bvid),
    db.prepare('DELETE FROM videos WHERE bvid = ?').bind(bvid)
  ]);
  return json({ ok: true });
}

function isAuthorized(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  return request.headers.get('Authorization') === `Bearer ${env.ADMIN_TOKEN}`;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new ValidationError('请求内容不是有效的 JSON');
  }
}

export function normalizeVideoId(value) {
  const match = String(value || '').trim().match(/^(BV[0-9A-Za-z]+|av\d+)$/i);
  if (!match) return '';
  const id = match[1];
  return id.slice(0, 2).toLowerCase() === 'bv' ? `BV${id.slice(2)}` : `av${id.slice(2)}`;
}

export async function fetchBilibiliMetadata(value, fetchImpl = fetch) {
  const id = normalizeVideoId(value);
  if (!id) throw new ValidationError('视频编号格式不正确');

  const avMatch = id.match(/^av(\d+)$/i);
  const url = new URL('https://api.bilibili.com/x/web-interface/view');
  url.searchParams.set(avMatch ? 'aid' : 'bvid', avMatch ? avMatch[1] : id);

  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        Referer: 'https://www.bilibili.com/'
      },
      signal: AbortSignal.timeout(6000),
      cf: { cacheEverything: true, cacheTtl: 300 }
    });
  } catch {
    throw new UpstreamError('暂时无法连接哔哩哔哩');
  }

  if (!response.ok) throw new UpstreamError('读取哔哩哔哩视频信息失败');

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new UpstreamError('哔哩哔哩返回了无效数据');
  }
  if (payload?.code !== 0 || !payload?.data) {
    throw new UpstreamError(payload?.message || '未找到该视频');
  }

  const info = payload.data;
  const videoTitle = String(info.title || id).trim().slice(0, 160);
  const uploader = String(info.owner?.name || '').trim().slice(0, 120);
  const song = parseSongMetadata(videoTitle, uploader);
  return {
    bvid: normalizeVideoId(info.bvid) || id,
    title: videoTitle,
    videoTitle,
    uploader,
    songTitle: song.title === videoTitle && !song.artist ? '' : song.title,
    artist: song.artist,
    cover: normalizeRemoteCover(info.pic),
    duration: Math.max(0, Math.round(Number(info.duration) || 0))
  };
}

async function proxyBilibiliCover(value) {
  const url = normalizeBilibiliImageUrl(value);
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(4500),
    headers: { Referer: 'https://www.bilibili.com/' },
    cf: { cacheEverything: true, cacheTtl: 86400 }
  }).catch(() => null);
  const contentType = response?.headers.get('Content-Type') || '';
  if (!response?.ok || !/^image\/(?:jpeg|png|webp|gif|avif)(?:;|$)/i.test(contentType)) {
    // Only redirect to an archive image. Never forward arbitrary paths or query strings.
    if (!/^https:\/\/i\d+\.hdslb\.com\/bfs\/archive\/[a-f0-9]+\.(?:jpg|png|webp)(?:@[\w.-]+)?$/i.test(url)) {
      throw new UpstreamError('视频封面读取失败');
    }
    return new Response(null, {
      status: 302,
      headers: { Location: url, 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'public, max-age=300' }
    });
  }
  return new Response(response.body, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=86400',
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export function normalizeSongInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('请求内容必须是 JSON 对象');
  }

  const title = cleanText(value.title, 200, '歌曲名称');
  if (!title) throw new ValidationError('歌曲名称不能为空');
  const artist = cleanText(value.artist || '', 120, '歌手');
  const startTime = normalizeInteger(value.startTime, 0, '开始时间');
  const endTime = value.endTime === null || value.endTime === undefined || value.endTime === ''
    ? null
    : normalizeInteger(value.endTime, null, '结束时间');
  if (endTime !== null && endTime <= startTime) throw new ValidationError('结束时间必须晚于开始时间');
  const sortOrder = normalizeInteger(value.sortOrder, 0, '排序');
  return { ...value, title, artist, startTime, endTime, sortOrder };
}

export function normalizePlaylistInput(value, includeSongs = true) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('请求内容必须是 JSON 对象');
  }
  const name = cleanText(value.name, 60, '歌单名称');
  if (!name) throw new ValidationError('歌单名称不能为空');
  if (!includeSongs) return { name };
  if (!Array.isArray(value.songIds)) throw new ValidationError('歌单曲目必须是数组');
  const songIds = [...new Set(value.songIds.map(Number))];
  if (songIds.some((id) => !Number.isInteger(id) || id <= 0)) throw new ValidationError('歌单包含无效曲目');
  return { name, songIds };
}

function cleanText(value, maxLength, label) {
  const text = String(value || '').trim();
  if (text.length > maxLength) throw new ValidationError(`${label}不能超过 ${maxLength} 个字符`);
  return text;
}

function normalizeInteger(value, fallback, label) {
  if (value === '' || value === null || value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new ValidationError(`${label}必须是非负整数秒数`);
  return number;
}

function normalizeCover(value) {
  const cover = String(value || '').trim();
  if (!cover) return '';
  try {
    const url = new URL(cover);
    if (url.protocol !== 'https:') throw new Error();
    return url.toString();
  } catch {
    throw new ValidationError('封面地址必须是 HTTPS 链接');
  }
}

function normalizeRemoteCover(value) {
  try {
    return normalizeBilibiliImageUrl(value);
  } catch {
    return '';
  }
}

export function normalizeBilibiliImageUrl(value) {
  const cover = String(value || '').trim().replace(/^\/\//, 'https://').replace(/^http:/i, 'https:');
  try {
    const url = new URL(cover);
    const host = url.hostname.toLowerCase();
    const allowed = host === 'hdslb.com' || host.endsWith('.hdslb.com') || host === 'biliimg.com' || host.endsWith('.biliimg.com');
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !allowed) throw new Error();
    return url.toString();
  } catch {
    throw new ValidationError('只支持哔哩哔哩封面地址');
  }
}

async function serveAsset(request, env) {
  if (new URL(request.url).pathname === '/') request = new Request(new URL('/index.html', request.url), request);
  const publicPage = request.method === 'GET' && new URL(request.url).pathname === '/index.html' && env.DB;
  if (publicPage) {
    // A conditional request for the static shell must not omit the latest public songs.
    request = new Request(request.url);
  }
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  const contentType = headers.get('Content-Type') || '';
  if (/text\/html|text\/css|javascript/.test(contentType)) headers.set('Cache-Control', 'no-cache');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  const frame = new URL(request.url).pathname === '/metadata.html';
  const policy = frame
    ? "default-src 'none'; script-src 'self' https://api.bilibili.com; base-uri 'none'; frame-ancestors 'self'"
    : "default-src 'self'; img-src 'self' data: https://*.hdslb.com/bfs/archive/; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
  headers.set('Content-Security-Policy', policy);
  if (publicPage && response.status === 200 && contentType.includes('text/html')) {
    const [html, data] = await Promise.all([response.text(), getLibrary(env.DB).catch(() => null)]);
    // Treat titles and other editable fields as text, never HTML or executable script.
    const payload = JSON.stringify(data || catalog).replaceAll('&', '\\u0026').replaceAll('<', '\\u003c');
    const snapshot = '<template id="libraryData"' + (data ? '' : ' data-fallback') + '>' + payload + '</template>';
    headers.set('Cache-Control', 'no-store');
    for (const key of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding']) headers.delete(key);
    return new Response(html.replace('<!-- library-data -->', () => snapshot), { headers });
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' }
  });
}
