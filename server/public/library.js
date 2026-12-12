const featured = document.querySelector('#featured');
const playlists = document.querySelector('#playlists');
const songHeading = document.querySelector('#songHeading');
const songCount = document.querySelector('#songCount');
const songs = document.querySelector('#songs');
const songRow = document.querySelector('#songRow');
const query = document.querySelector('#query');
const allSongs = document.querySelector('#allSongs');
const empty = document.querySelector('#empty');
const feedback = document.querySelector('#feedback');
const retry = document.querySelector('#retry');
const artIds = [1, 2, 3, 4, 'youth-pop', 'j-pop-k-pop', 'chinese-ballads', 'cinema'];
const collections = new Map();
let library = [];
let selected = null;
let staticCatalog = false;

query.addEventListener('input', renderSongs);
allSongs.addEventListener('click', () => openPlaylist(null));
window.addEventListener('popstate', restoreSelection);
retry.addEventListener('click', load);
load();

async function load() {
  retry.hidden = true;
  feedback.textContent = '正在读取曲库…';
  for (const path of ['api/library', 'catalog.json']) {
    try {
      const response = await fetch(path, { signal: AbortSignal.timeout(6000) });
      if (!response.ok) continue;
      const data = await response.json();
      if (!Array.isArray(data.tracks) || !Array.isArray(data.playlists)) continue;
      staticCatalog = path !== 'api/library';
      library = data.tracks.filter((song) => /^(?:BV[\da-z]+|av\d+)$/i.test(song?.bvid));
      const byId = new Map(library.map((song) => [song.songId, song]));
      playlists.replaceChildren();
      collections.clear();
      for (const list of data.playlists) {
        const tracks = list.songIds.map((id) => byId.get(id)).filter(Boolean);
        if (tracks.length) playlists.append(playlistCard(list, tracks));
      }
      featured.hidden = !playlists.childElementCount;
      query.disabled = false;
      restoreSelection();
      return;
    } catch {
      // A static preview serves the same catalog JSON without a Worker.
    }
  }
  feedback.textContent = '曲库暂时无法连接';
  retry.hidden = false;
}

function setCover(image, url) {
  image.addEventListener('error', () => { image.src = 'icon-48.png'; }, { once: true });
  if (!url) image.src = 'icon-48.png';
  else image.src = staticCatalog ? url : 'api/cover?url=' + encodeURIComponent(url);
}

function playlistCard({ id, name }, tracks) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  const art = artIds.indexOf(id);
  const image = document.createElement(art === -1 ? 'img' : 'i');
  image.setAttribute('aria-hidden', 'true');
  if (art === -1) setCover(image, tracks[0].cover);
  else image.dataset.art = art;
  const text = document.createElement('span');
  const title = document.createElement('strong');
  title.textContent = name;
  const artists = [...new Set(tracks.map((track) => track.artist).filter(Boolean))];
  const byline = document.createElement('span');
  byline.textContent = artists.slice(0, 3).join('、');
  const count = document.createElement('span');
  count.textContent = tracks.length + ' 首';
  text.append(title, byline, count);
  button.append(image, text);
  const item = { id, button, name, tracks };
  collections.set(String(id), item);
  button.addEventListener('click', () => {
    openPlaylist(selected === item ? null : item);
    if (window.matchMedia('(max-width: 700px)').matches) songHeading.scrollIntoView({ block: 'start' });
  });
  return button;
}

function openPlaylist(list) {
  const url = new URL(location.href);
  if (list) url.searchParams.set('playlist', list.id);
  else url.searchParams.delete('playlist');
  history.pushState(null, '', url);
  restoreSelection();
}

function restoreSelection() {
  selected?.button.setAttribute('aria-pressed', 'false');
  selected = collections.get(new URL(location.href).searchParams.get('playlist')) || null;
  selected?.button.setAttribute('aria-pressed', 'true');
  songHeading.textContent = selected?.name || '全部歌曲';
  allSongs.hidden = !selected;
  query.value = '';
  query.placeholder = selected ? '在歌单中搜索' : '搜索歌名、歌手、UP 主或 BV 号';
  renderSongs();
}

function renderSongs() {
  const terms = query.value.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tracks = selected?.tracks || library;
  const matching = tracks.filter((track) => {
    const source = [track.title, track.artist, track.uploader, track.videoTitle, track.bvid].join(' ')
      .normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    return terms.every((term) => source.includes(term));
  });
  songCount.textContent = matching.length + ' 首';
  songs.replaceChildren(...matching.map(createRow));
  empty.hidden = matching.length > 0;
  if (!matching.length) feedback.textContent = terms.length ? '没有匹配的歌曲，试试其他关键词' : '还没有收录歌曲';
}

function createRow(track) {
  const row = songRow.content.firstElementChild.cloneNode(true);
  const artist = track.artist || '未知歌手';
  const start = track.startTime || 0;
  const end = track.endTime || track.duration;
  const url = new URL('https://www.bilibili.com/video/' + track.bvid);
  if (start) url.searchParams.set('t', start);
  setCover(row.querySelector('img'), track.cover);
  row.querySelector('strong').textContent = track.title;
  row.querySelector('.artist').textContent = artist;
  row.querySelector('.mobile-artist').textContent = artist;
  row.querySelector('summary').textContent = track.uploader ? 'UP 主 ' + track.uploader : '视频信息';
  const range = start || track.endTime ? formatTime(start) + (end ? ' – ' + formatTime(end) : ' 起') : '';
  row.querySelector('.source').textContent = [track.videoTitle, track.bvid, range].filter(Boolean).join(' · ');
  row.querySelector('.duration').textContent = end > start ? formatTime(end - start) : '—';
  const play = row.querySelector('.play');
  play.href = url;
  play.title = '在哔哩哔哩播放 ' + artist + '《' + track.title + '》';
  play.setAttribute('aria-label', play.title);
  return row;
}

function formatTime(seconds) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}
