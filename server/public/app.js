const elements = {
  token: document.querySelector('#adminToken'),
  form: document.querySelector('#songForm'),
  editorTitle: document.querySelector('#editorTitle'),
  cancelEdit: document.querySelector('#cancelEditButton'),
  save: document.querySelector('#saveButton'),
  filter: document.querySelector('#filterInput'),
  status: document.querySelector('#status'),
  list: document.querySelector('#videoList'),
  emptyTemplate: document.querySelector('#emptyTemplate'),
  bvid: document.querySelector('#bvid'),
  fetchMetadata: document.querySelector('#fetchMetadataButton'),
  metadataStatus: document.querySelector('#metadataStatus'),
  metadataPreview: document.querySelector('#metadataPreview'),
  metadataCover: document.querySelector('#metadataCover'),
  metadataTitle: document.querySelector('#metadataTitle'),
  metadataMeta: document.querySelector('#metadataMeta'),
  videoTitle: document.querySelector('#videoTitle'),
  uploader: document.querySelector('#uploader'),
  cover: document.querySelector('#cover'),
  title: document.querySelector('#title'),
  artist: document.querySelector('#artist'),
  startTime: document.querySelector('#startTime'),
  endTime: document.querySelector('#endTime'),
  sortOrder: document.querySelector('#sortOrder'),
  playlistCreateForm: document.querySelector('#playlistCreateForm'),
  playlistCreateName: document.querySelector('#playlistCreateName'),
  playlistEmpty: document.querySelector('#playlistEmpty'),
  playlistEditor: document.querySelector('#playlistEditor'),
  playlistSelect: document.querySelector('#playlistSelect'),
  playlistDelete: document.querySelector('#playlistDeleteButton'),
  playlistName: document.querySelector('#playlistName'),
  playlistSongFilter: document.querySelector('#playlistSongFilter'),
  playlistSongCount: document.querySelector('#playlistSongCount'),
  playlistSongList: document.querySelector('#playlistSongList'),
  playlistSave: document.querySelector('#playlistSaveButton'),
  pagination: document.querySelector('#catalogPagination'),
  previousPage: document.querySelector('#previousPageButton'),
  nextPage: document.querySelector('#nextPageButton'),
  pageInput: document.querySelector('#pageInput'),
  pageTotal: document.querySelector('#pageTotal'),
  pageSummary: document.querySelector('#pageSummary')
};

const CATALOG_PAGE_SIZE = 20;
let catalog = [];
let playlists = [];
let selectedPlaylistId = null;
let catalogPage = 1;
let editingId = null;
let metadataTimer = null;
let metadataRequest = null;
let loadedMetadataId = '';
let loadedDuration = 0;
let autoMetadata = {};

elements.token.value = sessionStorage.getItem('ginger-admin-token') || '';
elements.token.addEventListener('input', () => sessionStorage.setItem('ginger-admin-token', elements.token.value));
elements.form.addEventListener('submit', saveSong);
elements.cancelEdit.addEventListener('click', resetForm);
elements.filter.addEventListener('input', () => {
  catalogPage = 1;
  renderCatalog();
});
elements.bvid.addEventListener('input', scheduleMetadataLoad);
elements.bvid.addEventListener('blur', () => loadVideoMetadata());
elements.fetchMetadata.addEventListener('click', () => loadVideoMetadata(true));
elements.metadataCover.addEventListener('error', () => { elements.metadataCover.src = 'icon-48.png'; });
elements.playlistCreateForm.addEventListener('submit', createCloudPlaylist);
elements.playlistSelect.addEventListener('change', () => {
  selectedPlaylistId = Number(elements.playlistSelect.value);
  renderPlaylists();
});
elements.playlistDelete.addEventListener('click', deleteCloudPlaylist);
elements.playlistSave.addEventListener('click', saveCloudPlaylist);
elements.playlistSongFilter.addEventListener('input', filterPlaylistSongs);
elements.playlistSongList.addEventListener('change', updatePlaylistSongCount);
elements.previousPage.addEventListener('click', () => changeCatalogPage(catalogPage - 1));
elements.nextPage.addEventListener('click', () => changeCatalogPage(catalogPage + 1));
elements.pageInput.addEventListener('change', () => changeCatalogPage(Number(elements.pageInput.value)));

loadCatalog();

function scheduleMetadataLoad() {
  clearTimeout(metadataTimer);
  metadataRequest?.abort();
  if (editingId) return;
  const id = normalizeVideoInput(elements.bvid.value);
  if (!id) {
    if (loadedMetadataId) clearAutoMetadata();
    loadedMetadataId = '';
    setMetadataState('idle');
    return;
  }
  if (id !== loadedMetadataId) {
    clearAutoMetadata();
    loadedMetadataId = '';
    setMetadataState('idle');
  }
  metadataTimer = setTimeout(() => loadVideoMetadata(), 450);
}

async function loadVideoMetadata(force = false) {
  clearTimeout(metadataTimer);
  if (editingId) return;
  const id = normalizeVideoInput(elements.bvid.value);
  if (!id) {
    if (force || elements.bvid.value.trim()) setMetadataState('error', '请输入正确的 BV 或 av 号');
    return;
  }
  if (!force && id === loadedMetadataId) return;

  metadataRequest?.abort();
  const controller = new AbortController();
  metadataRequest = controller;
  setMetadataState('loading');

  try {
    const video = await fetchVideoMetadata(id, controller.signal);
    if (controller.signal.aborted || editingId || normalizeVideoInput(elements.bvid.value) !== id) return;
    elements.bvid.value = video.bvid;
    const defaults = {
      videoTitle: video.videoTitle || video.title,
      cover: video.cover,
      uploader: video.uploader,
      title: video.songTitle,
      artist: video.artist
    };
    for (const [key, value] of Object.entries(defaults)) {
      if (value && (!elements[key].value.trim() || elements[key].value === autoMetadata[key])) {
        elements[key].value = value;
        autoMetadata[key] = value;
      }
    }
    loadedMetadataId = video.bvid;
    loadedDuration = video.duration || 0;
    setMetadataState('success', video);
  } catch (error) {
    if (error.name !== 'AbortError') setMetadataState('error', error.message);
  } finally {
    if (metadataRequest === controller) metadataRequest = null;
  }
}

function clearAutoMetadata() {
  loadedDuration = 0;
  for (const [key, value] of Object.entries(autoMetadata)) {
    if (elements[key].value === value) elements[key].value = '';
  }
  autoMetadata = {};
}

function setMetadataState(state, value = '') {
  elements.fetchMetadata.disabled = state === 'loading' || editingId !== null;
  elements.metadataStatus.className = `field-status${state === 'error' ? ' is-error' : state === 'success' ? ' is-success' : ''}`;
  if (state === 'loading') {
    elements.metadataStatus.textContent = '正在读取视频信息...';
    return;
  }
  if (state === 'error') {
    elements.metadataStatus.textContent = value;
    elements.metadataPreview.hidden = true;
    return;
  }
  if (state === 'success') {
    const prompt = value.source === 'catalog' ? '已读取曲库记录，请核对歌名和歌手' : '已读取视频，请核对歌名和歌手';
    elements.metadataStatus.textContent = editingId ? '' : prompt;
    elements.metadataCover.src = coverProxyUrl(value.cover);
    elements.metadataTitle.textContent = value.title || value.bvid;
    elements.metadataMeta.textContent = [value.bvid, value.uploader, value.duration ? formatTime(value.duration) : ''].filter(Boolean).join(' · ');
    elements.metadataPreview.hidden = false;
    return;
  }
  elements.metadataStatus.textContent = '';
  elements.metadataPreview.hidden = true;
}

function normalizeVideoInput(value) {
  const match = String(value || '').trim().match(/^(BV[0-9A-Za-z]+|av\d+)$/i);
  if (!match) return '';
  const id = match[1];
  return id.slice(0, 2).toLowerCase() === 'bv' ? `BV${id.slice(2)}` : `av${id.slice(2)}`;
}

async function fetchVideoMetadata(id, signal) {
  try {
    const response = await request(`/api/bilibili/${encodeURIComponent(id)}`, { signal });
    if (!response.video?.bvid) throw new Error('未返回视频信息');
    return response.video;
  } catch (error) {
    if (signal.aborted) throw error;
    return fetchMetadataJsonp(id, signal);
  }
}

// JSONP returns the raw video title. Only suggest credits for one clearly quoted song.
function fallbackCredits(videoTitle, uploader) {
  const match = videoTitle.match(/^([^《》]*)《([^《》]+(?:《[^《》]+》[^《》]*)?)》([^《》]*)$/);
  if (!match) return { songTitle: '', artist: '' };
  const songTitle = match[2].replace(/[（(]《[^》]+》[^）)]*曲[）)]$/, '').trim();
  const artist = [match[1], match[3]].map((part) => part
    .replace(/【[^】]*】|\[[^\]]*\]/g, '')
    .trim()
    .replace(/^(?:在)?(?:百万(?:级|豪装)?|专业|顶级)?录音(?:室|棚)(?:大声听|试听|听)?\s*/, '')
    .replace(/^[\s·|丨:：—–-]+|[\s·|丨:：—–-]+$/g, '')
  ).find((name) => name && name !== uploader && name.length <= 48 &&
    !/录音|音质|翻唱|推荐|合集|经典|歌词|完整版|单曲循环|无损|听歌|hi[\s-]?res|\b(?:mv|live)\b|[，,：:。！!？?]/i.test(name));
  return { songTitle, artist: artist || '' };
}

// Run third-party JSONP in an opaque origin so it cannot read the admin form or session storage.
function fetchMetadataJsonp(id, signal) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.sandbox = 'allow-scripts';
    frame.src = `metadata.html#${encodeURIComponent(id)}`;
    const cleanup = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      window.removeEventListener('message', receive);
      frame.remove();
    };
    const abort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const receive = (event) => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return;
      const info = event.data?.video;
      cleanup();
      const bvid = normalizeVideoInput(info?.bvid);
      if (!bvid || (id.startsWith('av') ? 'av' + info.aid !== id : bvid !== id)) {
        reject(new Error('视频读取失败，可手动填写'));
        return;
      }
      const videoTitle = String(info.title || id).trim().slice(0, 160);
      const uploader = String(info.owner?.name || '').trim().slice(0, 120);
      resolve({
        bvid,
        title: videoTitle,
        videoTitle,
        uploader,
        ...fallbackCredits(videoTitle, uploader),
        cover: String(info.pic || '').trim().replace(/^\/\//, 'https://').replace(/^http:/i, 'https:'),
        duration: Math.max(0, Math.round(Number(info.duration) || 0))
      });
    };
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('视频读取超时，可手动填写'));
    }, 8000);
    window.addEventListener('message', receive);
    signal.addEventListener('abort', abort, { once: true });
    document.body.append(frame);
  });
}

function coverProxyUrl(value) {
  return value ? `/api/cover?url=${encodeURIComponent(value)}` : 'icon-48.png';
}

async function loadCatalog(message = '') {
  setStatus(message || '正在读取曲目库...');
  try {
    const [catalogResponse, playlistResponse] = await Promise.all([
      request('/api/catalog'),
      request('/api/playlists')
    ]);
    catalog = catalogResponse.videos || [];
    playlists = playlistResponse.playlists || [];
    if (!playlists.some((playlist) => playlist.id === selectedPlaylistId)) selectedPlaylistId = playlists[0]?.id || null;
    renderCatalog();
    renderPlaylists();
    setStatus(message || `已收录 ${catalog.length} 个视频`, message ? 'success' : '');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

function renderPlaylists() {
  elements.playlistEmpty.hidden = playlists.length > 0;
  elements.playlistEditor.hidden = playlists.length === 0;
  elements.playlistSelect.textContent = '';
  playlists.forEach((playlist) => elements.playlistSelect.append(new Option(
    `${playlist.name} (${playlist.tracks.length})`,
    playlist.id
  )));

  const selected = playlists.find((playlist) => playlist.id === selectedPlaylistId);
  if (!selected) return;
  elements.playlistSelect.value = String(selected.id);
  elements.playlistName.value = selected.name;
  const selectedPositions = new Map(selected.tracks.map((track, index) => [track.songId, index]));
  const songs = catalog.flatMap((video) => video.songs.map((song) => ({ ...song, video })));
  songs.sort((a, b) => (selectedPositions.get(a.id) ?? songs.length) - (selectedPositions.get(b.id) ?? songs.length));
  elements.playlistSongList.textContent = '';

  songs.forEach(({ video, ...song }) => {
    const label = document.createElement('label');
    label.className = 'playlist-song-option';
    label.dataset.search = [song.title, song.artist, video.bvid, video.title, video.uploader].join(' ').toLowerCase();
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = song.id;
    checkbox.checked = selectedPositions.has(song.id);
    const cover = document.createElement('img');
    cover.alt = '';
    cover.loading = 'lazy';
    cover.src = coverProxyUrl(video.cover);
    cover.addEventListener('error', () => { cover.src = 'icon-48.png'; }, { once: true });
    const copy = document.createElement('span');
    copy.innerHTML = '<strong></strong><small></small>';
    copy.querySelector('strong').textContent = song.title;
    copy.querySelector('small').textContent = [song.artist, video.bvid].filter(Boolean).join(' · ');
    label.append(checkbox, cover, copy);
    elements.playlistSongList.append(label);
  });
  updatePlaylistSongCount();
  filterPlaylistSongs();
}

function filterPlaylistSongs() {
  const keyword = elements.playlistSongFilter.value.trim().toLowerCase();
  for (const row of elements.playlistSongList.children) {
    row.hidden = !row.dataset.search.includes(keyword);
  }
}

function updatePlaylistSongCount() {
  const count = elements.playlistSongList.querySelectorAll('input:checked').length;
  elements.playlistSongCount.textContent = `${count} 首`;
}

async function createCloudPlaylist(event) {
  event.preventDefault();
  try {
    const response = await request('/api/playlists', {
      method: 'POST',
      body: JSON.stringify({ name: elements.playlistCreateName.value })
    });
    selectedPlaylistId = response.id;
    elements.playlistCreateForm.reset();
    await loadCatalog('歌单已创建');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

async function saveCloudPlaylist() {
  if (!selectedPlaylistId) return;
  elements.playlistSave.disabled = true;
  try {
    const songIds = [...elements.playlistSongList.querySelectorAll('input:checked')].map((input) => Number(input.value));
    await request(`/api/playlists/${selectedPlaylistId}`, {
      method: 'PUT',
      body: JSON.stringify({ name: elements.playlistName.value, songIds })
    });
    await loadCatalog('歌单已保存，插件现在可以导入');
  } catch (error) {
    setStatus(error.message, 'error');
  } finally {
    elements.playlistSave.disabled = false;
  }
}

async function deleteCloudPlaylist() {
  const selected = playlists.find((playlist) => playlist.id === selectedPlaylistId);
  if (!selected || !confirm(`删除歌单“${selected.name}”？`)) return;
  try {
    await request(`/api/playlists/${selected.id}`, { method: 'DELETE' });
    selectedPlaylistId = null;
    await loadCatalog('歌单已删除');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

async function saveSong(event) {
  event.preventDefault();
  const token = elements.token.value.trim();
  if (!token) {
    elements.token.focus();
    setStatus('请先填写管理密钥', 'error');
    return;
  }

  elements.save.disabled = true;
  try {
    const wasEditing = Boolean(editingId);
    const payload = {
      videoTitle: elements.videoTitle.value,
      uploader: elements.uploader.value,
      duration: loadedDuration,
      cover: elements.cover.value,
      title: elements.title.value,
      artist: elements.artist.value,
      startTime: parseTime(elements.startTime.value),
      endTime: parseTime(elements.endTime.value, null),
      sortOrder: Number(elements.sortOrder.value) || 0
    };
    const path = editingId ? `/api/songs/${editingId}` : `/api/videos/${encodeURIComponent(elements.bvid.value.trim())}/songs`;
    const method = editingId ? 'PUT' : 'POST';

    await request(path, { method, body: JSON.stringify(payload) });
    resetForm();
    await loadCatalog(wasEditing ? '歌曲已更新' : '歌曲已保存');
  } catch (error) {
    setStatus(error.message, 'error');
  } finally {
    elements.save.disabled = false;
  }
}

function renderCatalog() {
  const keyword = elements.filter.value.trim().toLowerCase();
  const visible = catalog.filter((video) => {
    const text = [video.bvid, video.title, video.uploader, ...video.songs.flatMap((song) => [song.title, song.artist])].join(' ').toLowerCase();
    return !keyword || text.includes(keyword);
  });
  elements.list.textContent = '';
  if (!visible.length) {
    elements.list.append(elements.emptyTemplate.content.cloneNode(true));
    elements.pagination.hidden = true;
    return;
  }
  const totalPages = Math.ceil(visible.length / CATALOG_PAGE_SIZE);
  catalogPage = Math.min(totalPages, Math.max(1, catalogPage));
  const pageStart = (catalogPage - 1) * CATALOG_PAGE_SIZE;
  visible.slice(pageStart, pageStart + CATALOG_PAGE_SIZE).forEach((video) => elements.list.append(createVideoCard(video)));
  elements.pagination.hidden = false;
  elements.pageInput.max = String(totalPages);
  elements.pageInput.value = String(catalogPage);
  elements.pageTotal.textContent = `/ ${totalPages} 页`;
  elements.pageSummary.textContent = `共 ${visible.length} 个视频`;
  elements.previousPage.disabled = catalogPage === 1;
  elements.nextPage.disabled = catalogPage === totalPages;
}

function changeCatalogPage(page) {
  const nextPage = Number.isFinite(page) ? Math.floor(page) : 1;
  if (nextPage === catalogPage) {
    elements.pageInput.value = String(catalogPage);
    return;
  }
  catalogPage = Math.max(1, nextPage);
  renderCatalog();
  elements.list.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function createVideoCard(video) {
  const card = document.createElement('article');
  card.className = 'video-card';
  const singleSong = video.songs.length === 1 ? video.songs[0] : null;
  card.classList.toggle('is-single', Boolean(singleSong));

  const header = document.createElement('header');
  header.className = 'video-header';
  const summary = document.createElement('div');
  summary.className = 'video-summary';
  const cover = document.createElement('img');
  cover.alt = '';
  cover.src = coverProxyUrl(video.cover);
  cover.addEventListener('error', () => { cover.src = 'icon-48.png'; }, { once: true });
  const copy = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = singleSong?.title || video.title || video.bvid;
  if (singleSong && video.title) title.title = video.title;
  const meta = document.createElement('span');
  meta.textContent = singleSong
    ? [singleSong.artist, video.uploader && `UP 主 ${video.uploader}`, video.bvid].filter(Boolean).join(' · ')
    : `${video.bvid} · ${video.songs.length} 首`;
  copy.append(title, meta);
  summary.append(cover, copy);

  const videoActions = document.createElement('div');
  videoActions.className = 'video-actions';
  if (singleSong) videoActions.append(actionButton('✎', '编辑歌曲', () => editSong(video, singleSong)));
  videoActions.append(actionButton('×', singleSong ? '删除歌曲' : '删除视频及全部歌曲', () => removeVideo(video), true));
  header.append(summary, videoActions);

  card.append(header);
  if (singleSong) return card;

  const songs = document.createElement('div');
  songs.className = 'song-list';
  video.songs.forEach((song) => songs.append(createSongRow(video, song)));
  card.append(songs);
  return card;
}

function createSongRow(video, song) {
  const row = document.createElement('div');
  row.className = 'song-row';
  const copy = document.createElement('div');
  copy.className = 'song-copy';
  const title = document.createElement('strong');
  title.textContent = song.title;
  const meta = document.createElement('span');
  meta.textContent = [song.artist, formatRange(song.start_time, song.end_time)].filter(Boolean).join(' · ');
  copy.append(title, meta);

  const actions = document.createElement('div');
  actions.className = 'song-actions';
  actions.append(
    actionButton('✎', '编辑歌曲', () => editSong(video, song)),
    actionButton('×', '删除歌曲', () => removeSong(song), true)
  );
  row.append(copy, actions);
  return row;
}

function editSong(video, song) {
  clearTimeout(metadataTimer);
  metadataRequest?.abort();
  editingId = song.id;
  elements.editorTitle.textContent = '编辑歌曲';
  elements.save.textContent = '保存修改';
  elements.cancelEdit.hidden = false;
  elements.bvid.value = video.bvid;
  elements.bvid.disabled = true;
  elements.fetchMetadata.disabled = true;
  elements.videoTitle.value = video.title || '';
  elements.uploader.value = video.uploader || '';
  elements.cover.value = video.cover || '';
  elements.title.value = song.title;
  elements.artist.value = song.artist || '';
  elements.startTime.value = formatTime(song.start_time);
  elements.endTime.value = song.end_time === null ? '' : formatTime(song.end_time);
  elements.sortOrder.value = song.sort_order;
  loadedMetadataId = video.bvid;
  loadedDuration = video.duration || 0;
  autoMetadata = {};
  setMetadataState('success', video);
  elements.title.focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
  clearTimeout(metadataTimer);
  metadataRequest?.abort();
  metadataRequest = null;
  editingId = null;
  elements.form.reset();
  elements.sortOrder.value = '0';
  elements.editorTitle.textContent = '添加视频歌曲';
  elements.save.textContent = '保存歌曲';
  elements.cancelEdit.hidden = true;
  elements.bvid.disabled = false;
  elements.fetchMetadata.disabled = false;
  elements.videoTitle.disabled = false;
  elements.cover.disabled = false;
  loadedMetadataId = '';
  loadedDuration = 0;
  autoMetadata = {};
  setMetadataState('idle');
}

async function removeSong(song) {
  if (!confirm(`删除歌曲“${song.title}”？`)) return;
  try {
    await request(`/api/songs/${song.id}`, { method: 'DELETE' });
    await loadCatalog('歌曲已删除');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

async function removeVideo(video) {
  if (!confirm(`删除视频“${video.title || video.bvid}”及其全部歌曲？`)) return;
  try {
    await request(`/api/videos/${encodeURIComponent(video.bvid)}`, { method: 'DELETE' });
    await loadCatalog('视频已删除');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

function actionButton(text, label, onClick, danger = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.classList.toggle('danger', danger);
  button.addEventListener('click', onClick);
  return button;
}

async function request(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}) };
  const token = elements.token.value.trim();
  if (token && options.method && options.method !== 'GET') headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `请求失败 (${response.status})`);
  return body;
}

function parseTime(value, fallback = 0) {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  if (/^\d+$/.test(raw)) return Number(raw);
  const parts = raw.split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) {
    throw new Error('时间格式应为秒数或 mm:ss');
  }
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function formatRange(start, end) {
  if (end === null || end === undefined) return start ? `从 ${formatTime(start)}` : '';
  return `${formatTime(start)} - ${formatTime(end)}`;
}

function formatTime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function setStatus(message, type = '') {
  elements.status.textContent = message;
  elements.status.className = `status${type ? ` is-${type}` : ''}`;
}
