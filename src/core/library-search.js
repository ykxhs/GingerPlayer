import { createTrackFromInput } from './bilibili-search.js';
import { searchCatalog } from './catalog.js';
import { getVideoPage } from './player-state.js';

// A catalog entry and a direct Bilibili result may point to the same recording
// under different IDs. Keep other parts and clips of the video distinct.
function sourceKey(track) {
  return [track.bvid || track.id, getVideoPage(track.url), track.startTime || 0, track.endTime || 0].join(':');
}

export function findSource(tracks, term) {
  let direct;
  try { direct = createTrackFromInput(term); } catch { return null; }
  if (!direct) return null;
  const key = sourceKey(direct);
  return tracks.find((track) => sourceKey(track) === key) || null;
}

function matchingTracks(tracks, term) {
  const matches = searchCatalog(tracks, term);
  const direct = findSource(tracks, term);
  if (direct && !matches.includes(direct)) matches.unshift(direct);
  return matches;
}

function personalTracks(state) {
  const ids = new Set(state.favoriteIds);
  for (const list of state.playlists) {
    for (const id of list.trackIds) ids.add(id);
  }
  // Search history, the queue and recent plays alone do not make a saved song.
  for (const track of Object.values(state.tracksById)) {
    if (track.metadataEdited) ids.add(track.id);
  }
  return [...ids].map((id) => state.tracksById[id]).filter(Boolean);
}

export function searchLibrary({ tracks, featured = [], state, term, artist, online = [] }) {
  const ids = new Set();
  const sources = new Set();
  function unseen(track) {
    const source = sourceKey(track);
    if (ids.has(track.id) || sources.has(source)) return false;
    ids.add(track.id);
    sources.add(source);
    return true;
  }
  const catalog = matchingTracks(tracks, term).concat(artist?.tracks || []).filter(unseen);
  const personal = matchingTracks(personalTracks(state), term).filter(unseen);
  const terms = term.normalize('NFKC').trim().toLowerCase().split(/\s+/);
  function matchesName(list) {
    const name = list.name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    return terms.every((part) => name.includes(part));
  }
  return {
    catalog, personal, online: online.filter(unseen),
    featured: featured.filter(matchesName), playlists: state.playlists.filter(matchesName)
  };
}
