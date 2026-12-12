import { catalogTracks, pageNumbers, readView, sectionTracks, sectionView, songPage, viewUrl } from './pagination.js';
import { createDiscovery, splitArtists } from './discovery.js';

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
const clearSearch = document.querySelector('#clearSearch');
const tools = document.querySelector('#tools');
const pageSize = document.querySelector('#pageSize');
const sortBy = document.querySelector('#sortBy');
const pagers = document.querySelectorAll('.pager');
const pageFooter = document.querySelector('#pageFooter');
const pageRange = document.querySelector('#pageRange');
const pageInput = document.querySelector('#pageInput');
const notice = document.querySelector('#notice');
const catalog = document.querySelector('#catalog');
const artistIndex = document.querySelector('#artistIndex');
const artistQuery = document.querySelector('#artistQuery');
const artistList = document.querySelector('#artistList');
const moreArtists = document.querySelector('#moreArtists');
const relatedArtists = document.querySelector('#relatedArtists');
const openArtists = document.querySelector('#openArtists');
const back = document.querySelector('#backToLibrary');
const profile = document.querySelector('#profile');
const profileHeading = document.querySelector('#profileHeading');
const artIds = [1, 2, 3, 4, 'youth-pop', 'j-pop-k-pop', 'chinese-ballads', 'cinema'];
const collections = new Map();
let library = [];
let byId;
let discovery;
let displayedProfile;
let displayedSize;
let selected = null;
let staticCatalog = false;
let view = readView(location.href);
let noticeTimer;

function filterSongs(event) {
  if (!event.isComposing && event.target.value !== view.query) navigate({ query: event.target.value }, true);
}
for (const input of [query, artistQuery]) {
  input.addEventListener('input', filterSongs);
  input.addEventListener('compositionend', filterSongs);
}
document.querySelector('#resetArtistQuery').addEventListener('click', () => {
  navigate({ query: '' }, true);
  artistQuery.focus();
});
clearSearch.addEventListener('click', () => {
  navigate({ query: '' }, true);
  query.focus();
});
pageSize.addEventListener('change', () => navigate({ size: Number(pageSize.value) }));
sortBy.addEventListener('change', () => navigate({ sort: sortBy.value }));
for (const pager of pagers) {
  pager.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const offset = button.dataset.action === 'prev' ? -1 : 1;
    goToPage(button.dataset.page ? Number(button.dataset.page) : view.page + offset);
  });
}
document.querySelector('#pageJump').addEventListener('submit', (event) => {
  event.preventDefault();
  goToPage(pageInput.valueAsNumber);
});
document.querySelector('#share').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    notice.textContent = '已复制当前列表链接';
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.hidden = true, 2200);
  } catch {
    window.prompt('复制当前列表链接', location.href);
  }
});
allSongs.addEventListener('click', () => openPlaylist(null));
document.querySelector('main').addEventListener('click', (event) => {
  const link = event.target.closest('a[data-route]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link === back && history.state?.backSteps) {
    history.go(-history.state.backSteps);
    return;
  }
  const next = readView(link.href);
  if (link.href !== location.href) navigate(next, false, true);
  if (next.playlist) showList();
  else {
    const heading = next.artists ? document.querySelector('#artistHeading') : profileHeading;
    if (!profile.hidden || !artistIndex.hidden) heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
});
window.addEventListener('popstate', () => {
  if (discovery) restoreSelection();
});
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
      event.target.matches('input, select, textarea, [contenteditable]')) return;
  if (event.key === '/' && !query.disabled) {
    event.preventDefault();
    const input = view.artists ? artistQuery : query;
    input.focus();
    input.select();
  }
});
retry.addEventListener('click', load);
document.querySelector('#refreshCatalog').addEventListener('click', () => location.reload());
load();

async function readCatalog() {
  const embedded = document.querySelector('#libraryData');
  if (embedded) {
    document.querySelector('#offline').hidden = !embedded.hasAttribute('data-fallback');
    return JSON.parse(embedded.content.textContent);
  }
  // The standalone static export has neither an injected snapshot nor a Worker.
  const response = await fetch('catalog.json', { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('无法读取静态曲库');
  staticCatalog = true;
  return response.json();
}

async function load() {
  retry.hidden = true;
  feedback.textContent = '正在读取曲库…';
  let data;
  try {
    data = await readCatalog();
    if (!Array.isArray(data.tracks) || !Array.isArray(data.playlists)) throw new Error('曲库不完整');
  } catch {
    feedback.textContent = '曲库暂时无法连接';
    retry.hidden = false;
    return;
  }
  library = catalogTracks(data.tracks);
  byId = new Map(library.map((song) => [song.songId, song]));
  playlists.replaceChildren();
  collections.clear();
  for (const list of data.playlists) {
    const tracks = list.songIds.map((id) => byId.get(id)).filter(Boolean);
    if (tracks.length) playlists.append(playlistCard(list, tracks));
  }
  discovery = createDiscovery(library, [...collections.values()]);
  document.querySelector('#browseNav').hidden = false;
  query.disabled = false;
  tools.hidden = false;
  restoreSelection();
  if (!window.scrollY && !view.artists && !view.song && !view.artist && (view.page > 1 || view.query || selected)) {
    songHeading.scrollIntoView({ block: 'start' });
  }
}

function setCover(image, url) {
  const source = (value) => staticCatalog ? value : 'api/cover?url=' + encodeURIComponent(value);
  const preview = /^https:\/\/i\d+\.hdslb\.com\/bfs\/archive\/[a-f0-9]+\.(?:jpg|png|webp)$/i.test(url);
  const candidates = [];
  // Use the public CDN for small archive thumbnails. Keep the cover service as fallback.
  if (preview) candidates.push(url + '@144w_144h_1c.webp');
  if (url) candidates.push(source(url));
  candidates.push('icon-48.png');
  function loadNext() {
    image.src = candidates.shift();
    if (candidates.length) image.addEventListener('error', loadNext, { once: true });
  }
  loadNext();
}

function playlistArtwork(id, tracks) {
  const art = artIds.findIndex((key) => String(key) === String(id));
  const image = document.createElement(art === -1 ? 'img' : 'i');
  image.setAttribute('aria-hidden', 'true');
  if (art === -1) setCover(image, tracks[0].cover);
  else image.dataset.art = art;
  return image;
}

function playlistCard({ id, name }, tracks) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  const image = playlistArtwork(id, tracks);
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
  button.addEventListener('click', () => openPlaylist(selected === item ? null : item));
  return button;
}

function openPlaylist(list) {
  navigate(sectionView(view, { playlist: list ? String(list.id) : '' }), false, true);
  if (window.matchMedia('(max-width: 700px)').matches) showList();
}

function restoreSelection() {
  view = readView(location.href);
  renderSongs(true);
}

function navigate(changes, replace = false, entering = false) {
  view = { ...view, page: 1, ...changes };
  renderSongs(replace, entering);
}

function showList() {
  songHeading.focus({ preventScroll: true });
  songHeading.scrollIntoView({ block: 'start' });
}

function goToPage(page) {
  if (view.page !== page) navigate({ page });
  showList();
}

function pageButton(label, text, disabled) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-controls', 'songs');
  button.disabled = disabled;
  return button;
}

function renderPagination({ current, pages, offset, items, total }) {
  pageFooter.hidden = pages <= 1;
  for (const pager of pagers) {
    pager.hidden = pages <= 1;
    if (pager.hidden) continue;
    const prev = pageButton('上一页', '‹', current === 1);
    const next = pageButton('下一页', '›', current === pages);
    prev.dataset.action = 'prev';
    next.dataset.action = 'next';
    const numbers = pageNumbers(current, pages).map((number) => {
      if (!number) {
        const dots = document.createElement('span');
        dots.textContent = '…';
        dots.setAttribute('aria-hidden', 'true');
        return dots;
      }
      const button = pageButton('第 ' + number + ' 页', number, false);
      button.dataset.page = number;
      if (number === current) button.setAttribute('aria-current', 'page');
      return button;
    });
    pager.replaceChildren(prev, ...numbers, next);
  }
  pageRange.textContent = total ? (offset + 1) + '–' + (offset + items.length) + ' / 共 ' + total + ' 首' : '';
  pageInput.max = pages;
  pageInput.value = current;
}

function setLink(link, target) {
  link.dataset.route = '';
  link.href = viewUrl(location.href, sectionView(view, target));
}

function artistLinks(container, credit) {
  container.replaceChildren();
  const names = splitArtists(credit);
  if (!names.length) container.textContent = credit || '未知歌手';
  for (const name of names) {
    const link = document.createElement('a');
    link.textContent = name;
    link.dataset.artist = name;
    setLink(link, { artist: name });
    if (container.childNodes.length) container.append('、');
    container.append(link);
  }
}

function artistCard({ name, tracks }) {
  const link = document.createElement('a');
  link.dataset.artist = name;
  setLink(link, { artist: name });
  const initial = document.createElement('span');
  initial.setAttribute('aria-hidden', 'true');
  initial.textContent = [...name][0].toUpperCase();
  const title = document.createElement('strong');
  title.textContent = name;
  const count = document.createElement('small');
  count.textContent = tracks.length + ' 首';
  link.append(initial, title, count);
  return link;
}

function renderArtistIndex() {
  if (artistQuery.value !== view.query) artistQuery.value = view.query;
  const compact = (value) => value.normalize('NFKC').toLowerCase().replace(/[.\s]/g, '');
  const filter = compact(view.query);
  const matches = discovery.artists.filter(({ name }) => compact(name).includes(filter));
  document.querySelector('#artistCount').textContent = matches.length + ' 位';
  document.querySelector('#noArtists').hidden = matches.length > 0;
  artistList.replaceChildren(...matches.map(artistCard));
}

function playbackUrl(track) {
  const url = new URL('https://www.bilibili.com/video/' + track.bvid);
  if (track.startTime) url.searchParams.set('t', track.startTime);
  return url.href;
}

function renderProfile(artist, song) {
  if (displayedProfile === (song || artist) && displayedSize === view.size) return;
  displayedProfile = song || artist;
  displayedSize = view.size;
  const track = song || artist.tracks[0];
  const previous = profile.querySelector('img');
  if (previous.dataset.cover !== (track.cover || '')) {
    const image = previous.cloneNode();
    image.dataset.cover = track.cover || '';
    setCover(image, track.cover);
    previous.replaceWith(image);
  }
  profileHeading.textContent = song ? song.title : artist.name;
  document.querySelector('#profileType').textContent = song ? '歌曲' : '歌手';
  const byline = document.querySelector('#profileByline');
  const source = document.querySelector('#profileSource');
  const play = document.querySelector('#profilePlay');
  play.hidden = source.hidden = !song;
  if (song) {
    artistLinks(byline, song.artist);
    source.textContent = [song.uploader && 'UP 主 ' + song.uploader, song.videoTitle || song.bvid]
      .filter(Boolean).join(' · ');
    play.href = playbackUrl(song);
    play.setAttribute('aria-label', '在 B 站播放《' + song.title + '》');
  } else {
    byline.textContent = '收录 ' + artist.tracks.length + ' 首歌曲 · ' + artist.playlists.length + ' 张歌单';
    const others = discovery.relatedArtists(artist, 4);
    relatedArtists.replaceChildren(...others.map(artistCard));
  }
  const lists = artist ? artist.playlists : [...collections.values()].filter((list) => list.tracks.includes(song));
  document.querySelector('#relatedShelf').hidden = !lists.length;
  document.querySelector('#relatedPlaylists').replaceChildren(...lists.map(({ id, name, tracks }) => {
    const link = document.createElement('a');
    link.dataset.playlist = id;
    setLink(link, { playlist: String(id) });
    link.append(playlistArtwork(id, tracks), name);
    return link;
  }));
}

// The back link returns to the original list, even after sorting or paging on the profile.
function syncLocation(replace, entering) {
  const href = viewUrl(location.href, view);
  if (href !== location.href) {
    if (replace) history.replaceState(history.state, '', href);
    else {
      let state = null;
      if (!back.hidden) {
        if (entering) state = { from: location.href, backSteps: 1 };
        else if (history.state?.from) state = { ...history.state, backSteps: history.state.backSteps + 1 };
      }
      history.pushState(state, '', href);
    }
  }
  back.href = history.state?.from || viewUrl(location.href, sectionView(view));
  back.querySelector('span').textContent = history.state?.from ? '返回上一页' : '返回曲库';
  setLink(openArtists, { artists: true });
}

function renderSongs(replace, entering = false) {
  selected?.button.setAttribute('aria-pressed', 'false');
  selected = collections.get(view.playlist) || null;
  if (!selected) view.playlist = '';
  selected?.button.setAttribute('aria-pressed', 'true');
  const { artist, song, reasons, tracks } = sectionTracks(view, discovery, byId, selected?.tracks || library);
  view.artist = artist?.name || '';
  if (!song) view.song = 0;
  profile.hidden = !artist && !song;
  moreArtists.hidden = true;
  artistIndex.hidden = !view.artists;
  catalog.hidden = openArtists.hidden = view.artists;
  back.hidden = profile.hidden && !view.artists;
  featured.hidden = !back.hidden || !collections.size;
  document.querySelector('#playlistHeading').hidden = featured.hidden;
  document.title = [artist?.name || song?.title || selected?.name || (view.artists ? '歌手索引' : '精选曲库'), 'GingerPlayer'].join(' · ');
  if (view.artists) {
    view.page = 1;
    syncLocation(replace, entering);
    renderArtistIndex();
    return;
  }
  songHeading.textContent = song ? '相似歌曲' : artist ? '收录歌曲' : selected?.name || '全部歌曲';
  allSongs.hidden = !selected;
  if (query.value !== view.query) query.value = view.query;
  query.placeholder = selected ? '在歌单中搜索' : !profile.hidden ? '在当前列表中搜索' : '搜索歌名、歌手、UP 主或 BV 号';
  pageSize.value = view.size;
  sortBy.value = view.sort;
  const result = songPage(tracks, view);
  view.page = result.current;
  syncLocation(replace, entering);
  if (!profile.hidden) renderProfile(artist, song);
  moreArtists.hidden = !artist || !relatedArtists.childElementCount;
  songCount.textContent = result.total + ' 首';
  songs.start = result.offset + 1;
  songs.replaceChildren(...result.items.map((track, index) => createRow(track, result.offset + index + 1, reasons.get(track))));
  renderPagination(result);
  empty.hidden = result.total > 0;
  clearSearch.hidden = empty.hidden || !view.query.trim();
  if (!result.total) feedback.textContent = view.query.trim() ? '没有匹配的歌曲，试试其他关键词'
    : song ? '暂时没有相似歌曲，点歌手名看看其他作品' : '还没有收录歌曲';
}

function createRow(track, position, reason) {
  const row = songRow.content.firstElementChild.cloneNode(true);
  const artist = track.artist || '未知歌手';
  const start = track.startTime || 0;
  const end = track.endTime || track.duration;
  row.querySelector('.position').textContent = position;
  setCover(row.querySelector('img'), track.cover);
  row.querySelector('strong').textContent = track.title;
  row.querySelector('.song').title = track.title + ' · ' + artist;
  artistLinks(row.querySelector('.artist'), artist);
  artistLinks(row.querySelector('.mobile-artist'), artist);
  if (reason) {
    const explanation = row.querySelector('.reason');
    explanation.hidden = false;
    explanation.textContent = reason;
  }
  const similar = row.querySelector('.similar');
  similar.dataset.song = track.songId;
  setLink(similar, { song: track.songId });
  similar.setAttribute('aria-label', '查看《' + track.title + '》的相似歌曲');
  row.querySelector('summary').textContent = track.uploader ? 'UP 主 ' + track.uploader : '视频信息';
  const range = start || track.endTime ? formatTime(start) + (end ? ' – ' + formatTime(end) : ' 起') : '';
  row.querySelector('.source').textContent = [track.videoTitle, track.bvid, range].filter(Boolean).join(' · ');
  row.querySelector('.duration').textContent = end > start ? formatTime(end - start) : '—';
  const play = row.querySelector('.play');
  play.href = playbackUrl(track);
  play.title = '在哔哩哔哩播放 ' + artist + '《' + track.title + '》';
  play.setAttribute('aria-label', play.title);
  return row;
}

function formatTime(seconds) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}
