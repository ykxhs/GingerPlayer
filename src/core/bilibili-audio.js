const API_ROOT = 'https://api.bilibili.com';

export async function resolveBilibiliAudio(track, fetchImpl = fetch) {
  const id = String(track?.id || '').trim();
  const avMatch = id.match(/^av(\d+)$/i);
  const bvMatch = id.match(/^BV[0-9A-Za-z]+$/i);
  if (!avMatch && !bvMatch) throw new Error('无效的哔哩哔哩视频编号');

  const viewUrl = new URL('/x/web-interface/view', API_ROOT);
  viewUrl.searchParams.set(avMatch ? 'aid' : 'bvid', avMatch ? avMatch[1] : id);
  const info = await fetchApi(viewUrl, fetchImpl, '获取视频信息失败');
  const pageIndex = getPageIndex(track?.url);
  const cid = info.pages?.[pageIndex]?.cid || info.cid || info.pages?.[0]?.cid;
  if (!cid) throw new Error('未找到视频分P信息');

  const playUrl = new URL('/x/player/playurl', API_ROOT);
  if (avMatch) playUrl.searchParams.set('avid', avMatch[1]);
  else playUrl.searchParams.set('bvid', info.bvid || id);
  playUrl.searchParams.set('cid', String(cid));
  playUrl.searchParams.set('qn', '0');
  playUrl.searchParams.set('fnval', '16');

  const playback = await fetchApi(playUrl, fetchImpl, '获取音频地址失败');
  const audio = playback.dash?.audio?.[0];
  const audioUrl = audio?.baseUrl || audio?.base_url;
  if (!audioUrl) throw new Error('未找到可播放的音频流');

  return {
    audioUrl: forceHttps(audioUrl),
    title: info.title || track?.title || id,
    artist: info.owner?.name || track?.artist || '哔哩哔哩',
    cover: forceHttps(info.pic || track?.cover || ''),
    duration: Number(info.duration) || 0
  };
}

async function fetchApi(url, fetchImpl, fallbackMessage) {
  const response = await fetchImpl(url, { credentials: 'include' });
  if (!response.ok) throw new Error(fallbackMessage);
  const payload = await response.json();
  if (payload?.code !== 0) throw new Error(payload?.message || fallbackMessage);
  return payload.data || {};
}

function getPageIndex(value) {
  try {
    const page = Number(new URL(value).searchParams.get('p'));
    return Number.isInteger(page) && page > 1 ? page - 1 : 0;
  } catch {
    return 0;
  }
}

function forceHttps(value) {
  return String(value || '').replace(/^http:/i, 'https:');
}
