import { catalogTracks, pageNumbers, readView, songPage, viewUrl } from './pagination.js';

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
const artIds = [1, 2, 3, 4, 'youth-pop', 'j-pop-k-pop', 'chinese-ballads', 'cinema'];
const collections = new Map();
let library = [];
let selected = null;
let staticCatalog = false;
let view = readView(location.href);
let noticeTimer;

function filterSongs(event) {
  if (!event.isComposing && query.value !== view.query) navigate({ query: query.value }, true);
}
query.addEventListener('input', filterSongs);
query.addEventListener('compositionend', filterSongs);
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
window.addEventListener('popstate', () => {
  if (!tools.hidden) restoreSelection();
});
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
      event.target.matches('input, select, textarea, [contenteditable]')) return;
  if (event.key === '/' && !query.disabled) {
    event.preventDefault();
    query.focus();
    query.select();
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
  const byId = new Map(library.map((song) => [song.songId, song]));
  playlists.replaceChildren();
  collections.clear();
  for (const list of data.playlists) {
    const tracks = list.songIds.map((id) => byId.get(id)).filter(Boolean);
    if (tracks.length) playlists.append(playlistCard(list, tracks));
  }
  featured.hidden = !playlists.childElementCount;
  query.disabled = false;
  tools.hidden = false;
  restoreSelection();
  if (!window.scrollY && (view.page > 1 || view.query || selected)) {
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

function playlistCard({ id, name }, tracks) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  const art = artIds.findIndex((key) => String(key) === String(id));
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
  button.addEventListener('click', () => openPlaylist(selected === item ? null : item));
  return button;
}

function openPlaylist(list) {
  navigate({ playlist: list ? String(list.id) : '', query: '', sort: 'default' });
  if (window.matchMedia('(max-width: 700px)').matches) showList();
}

function restoreSelection() {
  view = readView(location.href);
  renderSongs(true);
}

function navigate(changes, replace = false) {
  view = { ...view, page: 1, ...changes };
  renderSongs(replace);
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

function renderSongs(replace) {
  selected?.button.setAttribute('aria-pressed', 'false');
  selected = collections.get(view.playlist) || null;
  if (!selected) view.playlist = '';
  selected?.button.setAttribute('aria-pressed', 'true');
  songHeading.textContent = selected?.name || '全部歌曲';
  allSongs.hidden = !selected;
  if (query.value !== view.query) query.value = view.query;
  query.placeholder = selected ? '在歌单中搜索' : '搜索歌名、歌手、UP 主或 BV 号';
  pageSize.value = view.size;
  sortBy.value = view.sort;
  const result = songPage(selected?.tracks || library, view);
  view.page = result.current;
  const href = viewUrl(location.href, view);
  if (href !== location.href) {
    if (replace) history.replaceState(null, '', href);
    else history.pushState(null, '', href);
  }
  songCount.textContent = result.total + ' 首';
  songs.start = result.offset + 1;
  songs.replaceChildren(...result.items.map((track, index) => createRow(track, result.offset + index + 1)));
  renderPagination(result);
  empty.hidden = result.total > 0;
  clearSearch.hidden = empty.hidden || !view.query.trim();
  if (!result.total) feedback.textContent = view.query.trim() ? '没有匹配的歌曲，试试其他关键词' : '还没有收录歌曲';
}

function createRow(track, position) {
  const row = songRow.content.firstElementChild.cloneNode(true);
  const artist = track.artist || '未知歌手';
  const start = track.startTime || 0;
  const end = track.endTime || track.duration;
  const url = new URL('https://www.bilibili.com/video/' + track.bvid);
  if (start) url.searchParams.set('t', start);
  row.querySelector('.position').textContent = position;
  setCover(row.querySelector('img'), track.cover);
  row.querySelector('strong').textContent = track.title;
  row.querySelector('.song').title = track.title + ' · ' + artist;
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
