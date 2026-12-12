import { getVideoPage, normalizeTrack, parseSongMetadata } from './player-state.js';

const API_ROOT = 'https://api.bilibili.com';

async function readVideo(track, fetchImpl) {
  const id = String(track?.bvid || track?.id || '').trim();
  const avMatch = id.match(/^av(\d+)$/i);
  const bvMatch = id.match(/^BV[0-9A-Za-z]+$/i);
  if (!avMatch && !bvMatch) throw new Error('无效的哔哩哔哩视频编号');

  const viewUrl = new URL('/x/web-interface/view', API_ROOT);
  viewUrl.searchParams.set(avMatch ? 'aid' : 'bvid', avMatch ? avMatch[1] : id);
  const info = await fetchApi(viewUrl, fetchImpl, '获取视频信息失败');
  const pageIndex = getVideoPage(track?.url) - 1;
  const page = info.pages?.[pageIndex];
  if (pageIndex && !page?.cid) throw new Error('未找到指定的视频分P');
  const cid = page?.cid || info.cid;
  if (!cid) throw new Error('未找到视频分P信息');

  const videoTitle = info.title || track.videoTitle || '';
  const uploader = info.owner?.name || track.uploader || '';
  const partTitle = info.pages?.length > 1 && !/^P?\d+$/i.test(page?.part) ? page?.part : '';
  const parsed = parseSongMetadata(partTitle || videoTitle, uploader);
  const hasSong = track.metadataEdited || track.songId || String(track.id).startsWith('catalog-song-');
  const metadata = {
    title: hasSong || !parsed.title ? track.title || id : parsed.title,
    artist: hasSong ? track.artist || '' : parsed.artist || track.artist || '',
    videoTitle,
    uploader,
    cover: forceHttps(info.pic || track.cover || ''),
    duration: Number(page?.duration || info.duration) || 0
  };
  return { id: avMatch ? avMatch[1] : info.bvid || id, isAv: Boolean(avMatch), cid, metadata };
}

export async function getBilibiliVideoTrack(track, fetchImpl = fetch) {
  const { metadata } = await readVideo(track, fetchImpl);
  return normalizeTrack({ ...track, ...metadata });
}

export async function resolveBilibiliAudio(track, fetchImpl = fetch) {
  const { id, isAv, cid, metadata } = await readVideo(track, fetchImpl);
  const playUrl = new URL('/x/player/playurl', API_ROOT);
  playUrl.searchParams.set(isAv ? 'avid' : 'bvid', id);
  playUrl.searchParams.set('cid', String(cid));
  playUrl.searchParams.set('qn', '0');
  playUrl.searchParams.set('fnval', '16');

  const playback = await fetchApi(playUrl, fetchImpl, '获取音频地址失败');
  const audio = playback.dash?.audio
    ?.filter((item) => item?.baseUrl || item?.base_url)
    .sort((a, b) => (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0))[0];
  const audioUrl = audio?.baseUrl || audio?.base_url;
  if (!audioUrl) throw new Error('未找到可播放的音频流');

  return {
    ...metadata,
    audioUrl: forceHttps(audioUrl),
    duration: Number(playback.dash?.duration) || metadata.duration
  };
}

async function fetchApi(url, fetchImpl, fallbackMessage) {
  let payload;
  try {
    const response = await fetchImpl(url, { credentials: 'include', signal: AbortSignal.timeout(8000) });
    if (response.ok) payload = await response.json();
  } catch {
    throw new Error(fallbackMessage);
  }
  if (payload?.code !== 0) throw new Error(payload?.message || fallbackMessage);
  return payload.data || {};
}

function forceHttps(value) {
  return String(value || '').replace(/^(?:http:)?\/\//i, 'https://');
}
