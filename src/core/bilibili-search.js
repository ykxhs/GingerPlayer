import { normalizeTrack } from './player-state.js';

export function mapBilibiliSearchResults(payload) {
  if (payload?.code && payload.code !== 0) {
    throw new Error(formatBilibiliSearchError(payload.message));
  }

  const results = payload?.data?.result;
  if (!Array.isArray(results)) return [];

  return results.map(normalizeBilibiliResult).filter((track) => track.id).slice(0, 12);
}

export function formatBilibiliSearchError(message = '') {
  if (/banned|412|limit|denied|blocked/i.test(message)) {
    return '哔哩哔哩搜索暂时受限，可使用右上角按钮前往站内搜索。';
  }
  return message || '哔哩哔哩搜索暂时不可用，可使用右上角按钮前往站内搜索。';
}

function normalizeBilibiliResult(result) {
  const source = result?.arcurl || result?.url || result?.bvid || result?.aid || '';
  const id = extractVideoId(source);
  const url = id ? createVideoUrl(id, source) : result?.url || result?.arcurl;
  return normalizeTrack({ ...result, id: id || result?.id, url });
}

export function createTrackFromInput(input) {
  const raw = String(input || '').trim();
  const id = extractVideoId(raw);
  if (!id) return null;
  return normalizeTrack({ id, title: id, author: '哔哩哔哩', url: createVideoUrl(id, raw), ...parseSegmentFragment(raw) });
}

export function createTrackFromTab(tab) {
  const id = extractVideoId(tab?.url || '');
  if (!id || !String(tab?.url || '').startsWith('https://www.bilibili.com/video/')) return null;

  return normalizeTrack({
    id,
    title: cleanBilibiliTitle(tab?.title) || id,
    author: '哔哩哔哩',
    url: createVideoUrl(id, tab?.url || '')
  });
}


function parseSegmentFragment(input) {
  const fragment = String(input || '').split('#')[1] || '';
  const [start, end] = fragment.split('-').map((part) => part?.trim()).filter(Boolean);
  return start ? { startTime: start, ...(end ? { endTime: end } : {}) } : {};
}
function extractVideoId(value) {
  const match = String(value || '').match(/(?:video\/)?(BV[0-9A-Za-z]+|av\d+)/i);
  if (!match) return '';
  const id = match[1];
  const prefix = id.slice(0, 2).toLowerCase();
  if (prefix === 'av') return `av${id.slice(2)}`;
  if (prefix === 'bv') return `BV${id.slice(2)}`;
  return id;
}
function createVideoUrl(id, source = '') {
  const url = new URL(`https://www.bilibili.com/video/${id}`);
  try {
    const sourceUrl = new URL(String(source).startsWith('//') ? `https:${source}` : source);
    const page = sourceUrl.searchParams.get('p');
    if (/^[1-9]\d*$/.test(page || '') && Number(page) > 1) url.searchParams.set('p', page);
  } catch {
  }
  return url.toString();
}

function cleanBilibiliTitle(title = '') {
  return String(title)
    .replace(/[_-]?\s*bilibili\s*$/i, '')
    .replace(/[_-]?\s*\u54d4\u54e9\u54d4\u54e9\s*$/u, '')
    .trim();
}
