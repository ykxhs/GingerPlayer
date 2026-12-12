const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const pageSizes = [10, 20, 50];
const sorts = ['default', 'latest', 'title', 'artist', 'duration'];

// The live API orders videos by last edit, while the offline catalog uses song IDs.
// Normalize once so a retry, an edit or a new recording won't reshuffle existing pages.
export function catalogTracks(tracks) {
  return tracks.filter((song) => /^(?:BV[\da-z]+|av\d+)$/i.test(song?.bvid))
    .sort((a, b) => a.songId - b.songId);
}

export function readView(href) {
  const url = new URL(href);
  const size = Number(url.searchParams.get('size'));
  const page = Number(url.searchParams.get('page'));
  const sort = url.searchParams.get('sort');
  const id = url.searchParams.get('song');
  const song = /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : 0;
  const artist = song ? '' : (url.searchParams.get('artist') || '').trim().slice(0, 120);
  const artists = !song && !artist && url.searchParams.get('artists') === '1';
  return {
    song, artist, artists,
    playlist: song || artist || artists ? '' : url.searchParams.get('playlist') || '',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    size: pageSizes.includes(size) ? size : 20,
    sort: sorts.includes(sort) ? sort : 'default',
    query: (new URLSearchParams(url.hash.slice(1)).get('q') || '').slice(0, 120)
  };
}

// Switching sections resets the list controls, but keeps the listener's page size.
export function sectionView({ size }, target = {}) {
  return { song: 0, artist: '', artists: false, playlist: '', page: 1, sort: 'default', query: '', size, ...target };
}

// Keep the explanation attached to its recording when the user filters or reorders suggestions.
export function sectionTracks(view, discovery, byId, fallback) {
  const artist = discovery.getArtist(view.artist);
  const song = byId.get(view.song);
  const reasons = new Map();
  if (song) {
    for (const { track, reason } of discovery.related(song)) reasons.set(track, reason);
  }
  return { artist, song, reasons, tracks: song ? [...reasons.keys()] : artist?.tracks || fallback };
}

export function viewUrl(href, { playlist, artist, artists, song, page, size, sort, query }) {
  const url = new URL(href);
  const params = { playlist, artist, artists: artists && 1, song,
    page: page > 1 && page, size: size !== 20 && size, sort: sort !== 'default' && sort };
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  // Keep search text in the fragment so it isn't sent to the server when reloading.
  if (query.trim()) url.hash = new URLSearchParams({ q: query }).toString();
  else if (url.hash.startsWith('#q=')) url.hash = '';
  return url.href;
}

function lengthInSeconds(track) {
  const length = (track.endTime || track.duration) - (track.startTime || 0);
  return length > 0 ? length : Infinity;
}

export function songPage(tracks, { query, sort, page, size }) {
  const terms = query.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = tracks.filter((track) => {
    if (!terms.length) return true;
    const source = [track.title, track.artist, track.uploader, track.videoTitle, track.bvid].join(' ')
      .normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    return terms.every((term) => source.includes(term));
  });
  if (sort === 'latest') {
    matches.sort((a, b) => b.songId - a.songId);
  } else if (sort === 'title' || sort === 'artist') {
    matches.sort((a, b) => collator.compare(a[sort] || '', b[sort] || '') || collator.compare(a.title, b.title));
  } else if (sort === 'duration') {
    matches.sort((a, b) => lengthInSeconds(a) - lengthInSeconds(b));
  }
  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Number.isSafeInteger(page) && page > 0 ? Math.min(page, pages) : 1;
  const offset = (current - 1) * size;
  return { current, pages, offset, total, items: matches.slice(offset, offset + size) };
}

// Always expose the ends, plus a bounded window around the current page.
export function pageNumbers(current, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, null, pages];
  if (current >= pages - 3) return [1, null, pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, null, current - 1, current, current + 1, null, pages];
}
