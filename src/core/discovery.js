const key = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const artistKey = (value) => key(value).replace(/\./g, '');
const unknown = new Set(['未知', '未知歌手', '未知艺术家', '群星', '哔哩哔哩', 'unknown', 'unknownartist', 'variousartists']);

export function splitArtists(value) {
  if (typeof value !== 'string') return [];
  const artists = new Map();
  // Keep punctuation belonging to a group name, including when the group guests on a song.
  const parts = value.split(/\b(AC\/DC|Simon & Garfunkel|Earth, Wind & Fire)\b/i);
  for (const [i, part] of parts.entries()) {
    const names = i % 2 ? [part] : part.split(/[、，,;；&＆/／×+＋]|\s+(?:feat\.?|ft\.?|featuring|x|vs\.?)\s+/i);
    for (const raw of names) {
      const name = raw.trim();
      const id = artistKey(name);
      if (id && !unknown.has(id) && !artists.has(id)) artists.set(id, name);
    }
  }
  return [...artists.values()];
}

const titleKey = (value) => key(value).replace(/\((?:live|现场版|录音室版|完整版|remaster(?:ed)?)\)$/, '')
  .replace(/[\p{P}\s]/gu, '');
const songKey = (ids, title) => ids.length && title ? [...ids].sort().join('、') + ':' + title : '';

// Curated per recording. Never assign a genre to every song by an artist or a channel.
const editorial = {
  国风流行: ['周杰伦:东风破', '林俊杰:江南', '汪苏泷:三国杀', '周传雄:弱水三千', '许嵩:一见如故', '金池、孙伯纶:白首相依'],
  '华语 R&B': ['方大同:爱爱爱', '方大同:苏丽珍', '方大同:南音', '方大同:特别的人', '陶喆:普通朋友', '陶喆:Melody', '陶喆:爱，很简单', '林俊杰:江南'],
  流行舞曲: ['Apink:LUV', 'Apink:NoNoNo', 'Apink:Mr. Chu', 'S.H.E:波斯猫', 'Boney M.:Sunny'],
  流行摇滚: ['S.H.E:Super Star', 'BEYOND:灰色轨迹', 'CNBLUE:외톨이야（孤独的人）'],
  粤语慢歌: ['陈奕迅:富士山下', '陈奕迅:人来人往', '陈奕迅:不如不见', '刘德华:暗里着迷', '谭咏麟:一生中最爱', '谭咏麟:讲不出再见'],
  抒情女声: ['梁静茹:可惜不是你', '梁静茹:勇气', '王菲:流年', '王菲:棋子', 'A-Lin:P.S.我爱你', '杨丞琳:左边', '张惠妹:也许明天'],
  抒情对唱: ['黄霄雲、刘端端:空心', '金池、孙伯纶:白首相依'],
  唱作流行: ['门尼:假贵族（The Guilt）', '方大同:特别的人', '邓紫棋:光年之外', '汪苏泷:三国杀']
};
const groupsBySong = new Map();
for (const [label, entries] of Object.entries(editorial)) {
  for (const entry of entries) {
    const [artist, title] = entry.split(':');
    const signature = songKey(splitArtists(artist).map(artistKey), titleKey(title));
    if (!groupsBySong.has(signature)) groupsBySong.set(signature, []);
    groupsBySong.get(signature).push(label);
  }
}

function describe(track) {
  const artists = splitArtists(track.artist);
  const artistIds = artists.map(artistKey);
  const title = titleKey(track.title);
  const signature = songKey(artistIds, title);
  const groups = [...(groupsBySong.get(signature) || [])];
  if (artists.length > 1) groups.push('合作曲目');

  const id = String(track.id || '');
  const songId = String(track.songId ?? /^catalog-song-(\d+)$/.exec(id)?.[1] ?? '');
  const bvid = track.bvid || /^(BV[\da-z]+|av\d+)(?=:|$)/i.exec(id)?.[1];
  const page = /[?&]p=(\d+)/.exec(track.url)?.[1] || /:p(\d+)/.exec(id)?.[1] || 1;
  const start = track.startTime ?? /:t(\d+)/.exec(id)?.[1] ?? 0;
  const source = bvid ? bvid + ':' + Number(page) + ':' + Number(start) : '';
  return { track, artists, artistIds, groups, songId, source, title, signature, playlists: [] };
}

export function createDiscovery(tracks = [], playlists = []) {
  const songs = tracks.map(describe);
  // D1 returns recent edits first. Use the stable catalog order for ties in both clients.
  if (songs.every((song) => song.songId)) songs.sort((a, b) => Number(a.songId) - Number(b.songId));
  const byId = new Map();
  const bySource = new Map();
  const bySignature = new Map();
  const byTrack = new Map();
  const byArtist = new Map();
  for (const song of songs) {
    if (song.songId) byId.set(song.songId, song);
    if (song.source) bySource.set(song.source, song);
    if (song.signature && !bySignature.has(song.signature)) bySignature.set(song.signature, song);
    byTrack.set(song.track, song);
    for (const [i, id] of song.artistIds.entries()) {
      if (!byArtist.has(id)) byArtist.set(id, { name: song.artists[i], tracks: [], playlists: [] });
      byArtist.get(id).tracks.push(song.track);
    }
  }
  function match(song) {
    return byTrack.get(song.track) || byId.get(song.songId) || bySource.get(song.source) || bySignature.get(song.signature);
  }
  const sortedLists = [...playlists].sort((a, b) =>
    String(a.id ?? '').localeCompare(String(b.id ?? ''), 'en', { numeric: true }));
  for (const list of sortedLists) {
    const members = new Set((list.songIds || []).map((id) => byId.get(String(id))));
    for (const track of list.tracks || []) members.add(byTrack.get(track) || match(describe(track)));
    const credited = new Set();
    for (const song of members) {
      if (!song) continue;
      song.playlists.push(list);
      for (const id of song.artistIds) credited.add(id);
    }
    for (const id of credited) byArtist.get(id).playlists.push(list);
  }

  function related(track, limit = 6) {
    if (!track || !Number.isFinite(limit) || limit < 1) return [];
    const requested = byTrack.get(track) || describe(track);
    const original = match(requested);
    const seed = requested.artistIds.length ? requested : original || requested;
    const lists = original?.playlists || [];
    const artistLists = new Map();
    for (const id of seed.artistIds) {
      const artist = byArtist.get(id);
      for (const list of artist?.playlists || []) artistLists.set(list, artist.name);
    }
    const songIds = new Set([requested.songId, original?.songId]);
    const titles = new Set([requested.title, original?.title]);
    const sources = new Set([requested.source, original?.source]);
    const candidates = [];
    // Break ties by rotating from the requested song, so the first catalog rows do not dominate.
    const offset = songs.indexOf(original) + 1;
    for (let i = 0; i < songs.length; i++) {
      const song = songs[(i + offset) % songs.length];
      if (song === original || song.track === track) continue;
      const common = song.artistIds.findIndex((id) => seed.artistIds.includes(id));
      const shared = song.playlists.filter((item) => lists.includes(item));
      const sharedArtistList = song.playlists.find((item) => artistLists.has(item));
      const group = song.groups.find((name) => seed.groups.includes(name));
      const overlap = Math.min(3, shared.length) * 2 + Number(Boolean(group));
      if (common >= 0) candidates.push({ song, score: 14 + overlap, reason: '同歌手 · ' + song.artists[common] });
      else if (shared.length) candidates.push({
        song, score: 6 + overlap,
        reason: shared.length > 1 ? '同在 ' + shared.length + ' 张歌单' : (group || '同歌单') + ' · ' + shared[0].name
      });
      else if (group) candidates.push({ song, score: group === '合作曲目' ? 1 : 3, reason: group });
      else if (sharedArtistList) candidates.push({
        song, score: 2, reason: artistLists.get(sharedArtistList) + '也在《' + sharedArtistList.name + '》'
      });
    }

    // Prefer a new voice over a second consecutive song by the same performer.
    const results = [];
    const heard = new Map();
    while (results.length < Math.floor(limit)) {
      let best;
      let highest = -Infinity;
      for (const entry of candidates) {
        const { song } = entry;
        if ((song.songId && songIds.has(song.songId)) || (song.title && titles.has(song.title)) ||
            (song.source && sources.has(song.source))) continue;
        const repeats = Math.max(0, ...song.artistIds.map((id) => heard.get(id) || 0));
        const score = entry.score - repeats * 10;
        if (score > highest) {
          best = entry;
          highest = score;
        }
      }
      if (!best) break;
      const { song, reason } = best;
      results.push({ track: song.track, reason });
      candidates.splice(candidates.indexOf(best), 1);
      songIds.add(song.songId);
      titles.add(song.title);
      sources.add(song.source);
      for (const id of song.artistIds) heard.set(id, (heard.get(id) || 0) + 1);
    }
    return results;
  }

  function relatedArtists(artist, limit = 4) {
    const self = byArtist.get(artistKey(artist?.name));
    if (!self || !Number.isFinite(limit) || limit < 1) return [];
    const peers = new Map();
    for (const track of self.tracks) {
      // Count each peer once per song, even when several of their recordings are suggested.
      const seen = new Set();
      function credit(other, rank) {
        for (const id of byTrack.get(other).artistIds) {
          const peer = byArtist.get(id);
          if (peer === self || seen.has(peer)) continue;
          seen.add(peer);
          if (!peers.has(peer)) peers.set(peer, { artist: peer, collaborations: 0, songs: 0, score: 0 });
          const entry = peers.get(peer);
          if (rank === 0) entry.collaborations++;
          entry.songs++;
          entry.score += 1 / (1 + rank);
        }
      }
      credit(track, 0);
      related(track).forEach((pick, index) => credit(pick.track, index + 1));
    }
    return [...peers.values()]
      .sort((a, b) => b.collaborations - a.collaborations || b.songs - a.songs || b.score - a.score)
      .slice(0, limit).map((peer) => peer.artist);
  }

  const artists = [...byArtist.values()].sort((a, b) => b.tracks.length - a.tracks.length);
  return { artists, getArtist: (name) => byArtist.get(artistKey(name)), related, relatedArtists };
}
