import { normalizeTrack } from './player-state.js';

export function mapBilibiliSearchResults(payload, keyword = '') {
  if (payload?.code && payload.code !== 0) {
    throw new Error(formatBilibiliSearchError(payload.message));
  }

  const results = payload?.data?.result;
  if (!Array.isArray(results)) return [];

  const query = String(keyword).toLowerCase().replace(/\s+/g, '');
  const candidates = new Map();
  for (const result of results) {
    const track = normalizeBilibiliResult(result);
    if (!track.id) continue;
    const score = searchScore(track, query);
    if (!candidates.has(track.id) || candidates.get(track.id).score < score) candidates.set(track.id, { track, score });
  }
  return [...candidates.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ track }) => track);
}

function searchScore(track, query) {
  const title = track.title.toLowerCase().replace(/\s+/g, '');
  const artist = track.artist.toLowerCase().replace(/\s+/g, '');
  let score = 0;
  if (query && (title === query || artist + title === query || title + artist === query)) score += 10;
  if (track.uploader === 'JLRS-LeoFM') score += 4;
  if (/录音室|录音棚|官方\s*MV|official\s*(?:music\s*)?video/i.test(track.videoTitle)) score += 2;
  if (artist) score += 1;
  if (/合集|串烧|歌单|伴奏|混剪|盘点|教学|教程|小时/.test(track.videoTitle)) score -= 5;
  return score;
}

export function formatBilibiliSearchError(message = '') {
  if (/banned|412|limit|denied|blocked/i.test(message)) {
    return '哔哩哔哩搜索暂时受限，可直接粘贴 BV 号或视频链接。';
  }
  return message || '哔哩哔哩搜索暂时不可用，可直接粘贴 BV 号或视频链接。';
}

function normalizeBilibiliResult(result) {
  const url = result?.arcurl || result?.url;
  const id = extractVideoId(result?.bvid) || extractVideoId(url) || extractVideoId(result?.id);
  return normalizeTrack({
    id, aid: result?.aid, url,
    videoTitle: result?.title,
    uploader: result?.author || result?.owner?.name,
    pic: result?.pic,
    duration: result?.duration || result?.length
  });
}

export function createTrackFromInput(input) {
  const raw = String(input || '').trim();
  const id = extractVideoId(raw);
  if (!id) return null;
  return normalizeTrack({ id, url: raw, ...parseSegmentFragment(raw) });
}

export function createTrackFromTab(tab) {
  const id = extractVideoId(tab?.url || '');
  if (!id || !String(tab?.url || '').startsWith('https://www.bilibili.com/video/')) return null;

  return normalizeTrack({
    id,
    videoTitle: cleanBilibiliTitle(tab?.title),
    url: tab.url
  });
}

function parseSegmentFragment(input) {
  const fragment = String(input || '').split('#')[1] || '';
  if (!/^[\d:-]/.test(fragment)) return {};
  const parts = fragment.split('-').map((part) => part.trim());
  const [startTime, endTime] = parts.map((part) => {
    if (!/^\d+(?::[0-5]?\d){0,2}$/.test(part)) throw new Error('片段时间格式应为 #00:15-01:45');
    const seconds = part.split(':').reduce((seconds, value) => seconds * 60 + Number(value), 0);
    if (!Number.isSafeInteger(seconds)) throw new Error('片段时间超出范围');
    return seconds;
  });
  if (parts.length > 2 || endTime <= startTime) throw new Error('片段结束时间应晚于开始时间');
  return { startTime, endTime };
}

function extractVideoId(value) {
  const match = String(value || '').trim().match(/^(?:(?:https?:)?\/\/(?:(?:www|m)\.)?bilibili\.com\/video\/)?(BV\d[0-9A-Za-z]+|av\d+)(?=\/?(?:[?#]|$))/i);
  if (!match) return '';
  const id = match[1];
  return (id.toLowerCase().startsWith('av') ? 'av' : 'BV') + id.slice(2);
}

function cleanBilibiliTitle(title = '') {
  return String(title)
    .replace(/[_-]?\s*bilibili\s*$/i, '')
    .replace(/[_-]?\s*\u54d4\u54e9\u54d4\u54e9\s*$/u, '')
    .trim();
}
