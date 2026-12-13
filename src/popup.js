import { createDiscovery, splitArtists } from './core/discovery.js';
import { icon } from './icons.js';
import { artIds, buildCatalog, cacheKey, refreshCatalog } from './core/catalog.js';
import { findSource, searchLibrary } from './core/library-search.js';
import { createInitialState, exportLibrary, getFavoriteTracks, getPlaylistTracks, getRecentTracks,
  getSelectedTrack, hydrateState } from './core/player-state.js';
import { loadState, subscribeState } from './core/storage.js';

const $ = (selector) => document.querySelector(selector);
const main = $('#main');
const content = $('#content');
const search = $('#search');
const dialog = $('#dialog');
const full = new URLSearchParams(location.search).has('full');
document.body.classList.toggle('full', full);
const inExtension = Boolean(globalThis.chrome?.runtime?.id);
const modes = { sequence: '顺序播放', queue: '列表循环', one: '单曲循环', shuffle: '随机播放' };
const pages = { home: '精选歌单', library: '精选曲库', artists: '曲库歌手', favorites: '我的收藏', recent: '最近播放', queue: '播放队列' };
const escape = (text) => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const time = (seconds) => [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((n) => String(n).padStart(2, '0')).join(':');
let page = 'home';
let opened = null;
let state = createInitialState();
let seed, catalog, discovery, status, current, remote, focusedTrack, noticeTimer;
let pageTracks = [];
let searchGroups;
let heldButton = null;
let listNeedsRender = false;
let seeking = false;
let pendingPlay = null;
let lastVolume = 0.8;

function notify(text, delay = 2800) {
  const notice = $('#notice');
  notice.textContent = text;
  notice.hidden = !text;
  clearTimeout(noticeTimer);
  if (text && delay) noticeTimer = setTimeout(() => notice.hidden = true, delay);
}

function run(task) {
  Promise.resolve().then(task).catch((error) => {
    if (dialog.open) $('#formError').textContent = error.message;
    else notify(error.message || '操作失败，请重试', 5000);
  });
}

async function send(type, fields = {}, playRequest) {
  if (!inExtension) throw new Error('请在浏览器中安装 GingerPlayer 后使用此功能');
  if (!chrome.runtime?.id) throw new Error('扩展已更新，请重新打开播放器');
  const result = await chrome.runtime.sendMessage({ type, ...fields });
  if (playRequest && pendingPlay !== playRequest) return;
  if (!result?.ok) throw new Error(result?.error || '播放器暂时无响应，请重试');
  if ('status' in result) {
    status = result.status;
    // A newly opened popup may have read the old queue just before listening
    // for storage changes. Reconcile with the worker without replaying a song.
    if (status?.playbackId && status.playbackId !== state.playbackId) {
      const before = state;
      const saved = await loadState(state, { strict: true });
      if (state === before && saved.playbackId === status?.playbackId) onPlayerState(saved);
    }
    renderTime();
  }
  return result;
}

const update = (action, ...args) => send('UPDATE_LIBRARY', { action, args });
const query = () => search.value.trim();
const online = () => remote?.term === query() ? remote : null;
function edited(track) {
  const saved = state.tracksById[track.id];
  return saved?.metadataEdited ? { ...track, title: saved.title, artist: saved.artist, metadataEdited: true } : track;
}

function button(action, symbol, label, cls = '', text = '', disabled = false) {
  return `<button type="button" data-action="${action}" class="${cls}" title="${escape(label)}" aria-label="${escape(label)}"
    ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol) : ''}${escape(text)}</button>`;
}

function setIcon(selector, name, label, active = false) {
  const el = $(selector);
  el.innerHTML = icon(name);
  el.title = label;
  el.setAttribute('aria-label', label);
  el.classList.toggle('accent', active);
}

function cover(track) {
  const src = track?.cover;
  const img = /^https:\/\/i\d+\.hdslb\.com\//i.test(src)
    ? `<img src="${escape(src)}" loading="lazy" alt="" referrerpolicy="no-referrer">` : '';
  return `<span class="cover">${icon('note')}${img}</span>`;
}

function trackText(track, info = false) {
  const label = track.title + ' · ' + (track.artist || '未知歌手') + (info ? ' · 歌曲信息' : '');
  return `<div class="track-text">
    <button data-action="${info ? 'editCurrent' : 'play'}" class="play-song" title="${escape(label)}"><b>${escape(track.title)}</b></button>
    ${credits(track)}
  </div>`;
}

function art(id) {
  const i = artIds.indexOf(String(id));
  return i < 0 ? `<span class="art generic">${icon('note')}</span>`
    : `<span class="art a${i}"></span>`;
}

function albumCard(list) {
  const name = escape(list.name);
  return `<article class="album" data-album="${escape(list.id)}">
    <button class="open-album" data-action="open" title="${name}">
      ${art(list.id)}<strong>${name}</strong><small>${list.tracks.length} 首</small>
    </button>
    ${button('playAlbum', 'play', '播放 ' + list.name, 'quick-play')}
  </article>`;
}

function personalCard(list) {
  const selected = opened?.local && opened.id === list.id && !query();
  const thumb = list.id.startsWith('catalog-playlist-') ? art(list.id.slice(17)) : cover(state.tracksById[list.trackIds[0]]);
  return `<button data-action="openLocal" data-album="${escape(list.id)}" class="local ${selected ? 'active' : ''}">
    ${thumb}<span>${escape(list.name)}</span><small>${list.trackIds.length}</small></button>`;
}

function personalLists() {
  return `<div class="heading"><h2>我的歌单</h2>${button('create', 'add', '新建歌单', 'subtle', '新建')}</div>
    <div class="local-lists">${state.playlists.map(personalCard).join('')}</div>`;
}

function selectedList() {
  if (!opened || opened.kind) return null;
  if (!opened.local) return catalog.playlists.find((item) => item.id === opened.id);
  const list = state.playlists.find((item) => item.id === opened.id);
  return list && { ...list, tracks: getPlaylistTracks(state, list.id) };
}

function row(track, i, reason, position) {
  const active = track.id === state.selectedTrackId;
  const favorite = state.favoriteIds.includes(track.id);
  return `<div class="song ${active ? 'selected' : ''}" data-index="${i}">
    <div class="song-main">
      <span class="index">${active && state.isPlaying ? icon('volume') : String(position).padStart(2, '0')}</span>
      ${cover(track)}
      ${trackText(track)}
    </div>
    ${reason ? `<span class="reason" title="${escape(reason)}">${escape(reason)}</span>`
      : `<span class="source" title="${escape(track.videoTitle)}">${escape(track.uploader || '哔哩哔哩')}</span>`}
    <time>${escape(track.duration || '–:–')}</time>
    ${button('similar', 'similar', '听相似歌曲', 'similar', '相似')}
    ${button('favorite', favorite ? 'liked' : 'heart', favorite ? '取消收藏' : '收藏', 'favorite' + (favorite ? ' accent' : ''))}
    ${button('add', 'add', '加入播放队列', 'add')}
    ${button('more', 'more', '更多操作', 'more')}
  </div>`;
}

function rows(tracks, reasons = []) {
  if (!searchGroups) pageTracks = tracks;
  return tracks.map((track, index) => row(track, index, reasons[index], index + 1)).join('');
}

function artistLink(name, body, cls = '') {
  return `<button data-action="artist" data-artist="${escape(name)}" class="${cls}"
    title="${escape(name)} · 歌手主页">${body}</button>`;
}

function credits(track) {
  const names = splitArtists(track.artist);
  const html = names.map((name) => discovery.getArtist(name) && (query() || opened?.kind !== 'artist' || opened.id !== name)
    ? artistLink(name, escape(name)) : escape(name)).join('、');
  return `<small class="credits">${html || escape(track.artist || '未知歌手')}</small>`;
}

function artistPortrait(name) {
  // The Bilibili covers are studio video thumbnails, not portraits.
  const tone = Array.from(name).reduce((hash, char) => (hash * 31 + char.codePointAt(0)) % 360, 0);
  return `<span aria-hidden="true" class="record" style="--hue:${tone}">${escape(Array.from(name)[0])}</span>`;
}

function artistCards(artists) {
  return `<div class="artist-grid">${artists.map(({ name, tracks }) => artistLink(name,
    artistPortrait(name) + `<span class="track-text"><b>${escape(name)}</b><small>${tracks.length} 首 · ${escape(tracks[0].title)}</small></span>`,
    'artist-card')).join('')}</div>`;
}

function artistIndex() {
  const { artists } = discovery;
  return `<div class="heading"><h1>曲库歌手</h1><small>${artists.length} 位</small></div>` +
    (artists.length ? artistCards(artists) : empty('暂时还没有歌手信息'));
}

function backButton(label = '返回') {
  return button('back', 'back', label, 'subtle back', label);
}

function artistPage() {
  const artist = discovery.getArtist(opened.id);
  if (!artist) return backButton() + empty('曲库中已没有这位歌手的作品', 'toArtists', '查看全部歌手');
  const { name, tracks, playlists } = artist;
  const others = discovery.relatedArtists(artist);
  const albums = playlists.length ? `<section class="artist-albums"><h2>收录歌单</h2><div class="local-lists">${playlists.map((list) =>
    `<button class="local" data-action="open" data-album="${escape(list.id)}">${art(list.id)}<span>${escape(list.name)}</span></button>`
  ).join('')}</div></section>` : '';
  return backButton() + `<section class="artist-hero">
    ${artistPortrait(name)}
    <div><small>歌手主页</small><h1>${escape(name)}</h1><small>${tracks.length} 首歌曲 · ${playlists.length} 张歌单</small></div>
    ${button('playAll', 'play', '播放全部', 'primary', '播放全部')}
    </section>` + rows(tracks) + albums +
    (others.length ? '<section class="related-artists"><h2>还可以听听</h2>' + artistCards(others) + '</section>' : '');
}

function similarPage() {
  const track = songSeed();
  if (!track) return backButton() + empty('暂时找不到这首歌');
  const picks = discovery.related(track);
  const hero = `<section class="song-hero">
    <button data-action="playSeed" title="先播放这首歌，再听相似歌曲">${cover(track)}${icon('play')}</button>
    <div><small>相似歌曲</small><h1>${escape(track.title)}</h1>${credits(track)}</div>
    ${picks.length ? button('playAll', 'play', '播放推荐歌曲', 'primary', '播放推荐') : ''}
    </section>`;
  return backButton() + hero + (picks.length
    ? `<section class="similar-songs"><h2>精选曲库推荐 <small>${picks.length} 首</small></h2>` +
      rows(picks.map((pick) => pick.track), picks.map((pick) => pick.reason)) + '</section>'
    : empty('精选曲库暂时没有匹配的歌曲，试试其他歌手吧', 'toArtists', '浏览歌手'));
}

function empty(text, action = 'toLibrary', label = '去曲库找歌') {
  return `<div class="empty">${icon('disc')}<p>${escape(text)}</p>${button(action, '', label, 'soft', label)}</div>`;
}

function heading(title, count, actions = '') {
  return `<div class="heading"><h1>${escape(title)}</h1><small>${count} 首</small>${actions}</div>`;
}

function listing(tracks, title, list) {
  let options = '';
  if (list) {
    const saved = state.playlists.some((item) => item.id === 'catalog-playlist-' + list.id);
    options = opened.local ? button('rename', 'edit', '重命名') + button('delete', 'trash', '删除歌单')
      : button('saveList', saved ? 'done' : 'add', '保存到我的歌单', 'soft', saved ? '已保存' : '保存歌单', saved);
  } else if (['queue', 'favorites', 'recent'].includes(page) && tracks.length) {
    options = button('clear', 'trash', '清空' + title);
  }
  const actions = tracks.length ? button('playAll', 'play', '播放全部', 'primary', '播放全部') : '';
  const back = list ? backButton() : '';
  const source = page === 'library' ? '<div class="column-labels"><span>歌曲 / 歌手</span><span>来源 UP 主</span><span>时长</span></div>' : '';
  return back + heading(title, tracks.length, options + actions) +
    (tracks.length ? source + rows(tracks) : empty(list ? '歌单还是空的，在歌曲的更多操作里添加吧。'
      : ({ recent: '播放过的歌曲会出现在这里', favorites: '点歌曲旁的爱心，收藏喜欢的歌', queue: '还没有加入队列的歌曲' })[page]));
}

function searchSection(group, title, action) {
  const tracks = searchGroups[group];
  if (!tracks.length) return '';
  const control = action || button('playAll', 'play', '播放「' + title + '」中的全部歌曲', 'primary', '播放全部');
  return `<section data-search-group="${group}">${heading(title, tracks.length, control)}${rows(tracks)}</section>`;
}

function matchingPlaylists(lists, personal) {
  if (!lists.length) return '';
  const card = personal ? personalCard : albumCard;
  return `<section class="${personal ? 'matched-playlists' : 'matched-featured'}">
    <div class="heading"><h2>${personal ? '我的歌单' : '精选歌单'}</h2><small>${lists.length} 张</small></div>
    <div class="${personal ? 'local-lists' : 'grid'}">${lists.map(card).join('')}</div></section>`;
}

function searchResults() {
  const term = query();
  const artist = discovery.getArtist(term);
  const result = online();
  searchGroups = searchLibrary({
    tracks: catalog.tracks.map(edited), featured: catalog.playlists, state, term, artist,
    online: result?.tracks?.map(edited)
  });
  const more = button('web', 'link', '前往 B 站搜索', 'subtle', '站内搜索');
  const artists = artist ? [artist] : page === 'artists'
    ? discovery.artists.filter(({ name }) => name.toLowerCase().includes(term.toLowerCase())).slice(0, 6) : [];
  const local = (artists.length ? artistCards(artists) : '')
    + matchingPlaylists(searchGroups.featured, false) + matchingPlaylists(searchGroups.playlists, true)
    + searchSection('catalog', '曲库匹配') + searchSection('personal', '我的音乐');
  if (result?.pending) return local + '<p class="hint">正在搜索哔哩哔哩…</p>';
  if (result?.error) return local + `<div class="hint">${escape(result.error)} ${more}</div>`;
  if (!result) return local || empty('本地没有找到，试试在 B 站搜索', 'online', '搜 B 站');
  if (!searchGroups.online.length) return local + `<div class="hint">B 站没有更多匹配结果 ${more}</div>`;
  return local + searchSection('online', '哔哩哔哩', more);
}

function matchingSource(term) {
  const item = findSource(catalog.tracks, term);
  return item ? edited(item) : null;
}

function render() {
  if (!catalog) return;
  discovery ??= createDiscovery(catalog.tracks.map(edited), catalog.playlists);
  // Replacing a pressed button between pointerdown and click loses the click.
  // Keep the row indices and their track lists together until activation finishes.
  if (heldButton?.isConnected) {
    listNeedsRender = true;
    renderPlayer();
    return;
  }
  listNeedsRender = false;
  pageTracks = [];
  searchGroups = null;
  const list = selectedList();
  if (!list && !opened?.kind) opened = null;
  for (const tab of document.querySelectorAll('#nav button')) {
    tab.setAttribute('aria-current', !query() && tab.dataset.page === page ? 'page' : 'false');
  }
  $('#count').textContent = state.queue.length || '';
  $('#online').hidden = !query();
  $('#online').disabled = Boolean(online()?.pending);
  if (full) $('#personal').innerHTML = personalLists();
  if (query()) content.innerHTML = searchResults();
  else if (page === 'artists') content.innerHTML = opened ? artistPage() : artistIndex();
  else if (opened?.kind === 'song') content.innerHTML = similarPage();
  else if (list) content.innerHTML = listing(list.tracks.map(edited), list.name, list);
  else if (page === 'home') {
    const albums = `<section class="albums"><div class="heading"><h1>精选歌单</h1><small>${catalog.playlists.length} 张</small>
      ${button('toLibrary', '', '浏览全部曲库', 'subtle', '全部歌曲 ›')}</div>
      <div class="grid">${catalog.playlists.map(albumCard).join('')}</div></section>`;
    content.innerHTML = albums + '<div class="inline-personal">' + personalLists() + '</div>';
  } else {
    const tracks = { library: catalog.tracks.map(edited), favorites: getFavoriteTracks(state),
      recent: getRecentTracks(state), queue: state.queue }[page];
    content.innerHTML = listing(tracks, pages[page]);
  }
  renderPlayer();
}

function songSeed() {
  const saved = Object.hasOwn(state.tracksById, opened.id) && state.tracksById[opened.id];
  const track = catalog.tracks.find((item) => item.id === opened.id) || saved || opened.track;
  return track && edited(track);
}

function showSimilar(track) {
  if (dialog.open) dialog.close();
  if (opened?.kind === 'song' && opened.id === track.id && !query()) return;
  go('library', { kind: 'song', id: track.id, track });
}

function pageHash() {
  const kind = opened?.kind || (opened?.local ? 'mine' : 'list');
  return page + (opened ? '/' + kind + '/' + encodeURIComponent(opened.id) : '');
}

function go(view, detail = null, restore = null) {
  if (!restore) {
    history.replaceState({ ...history.state, search: search.value, scroll: main.scrollTop,
      remote: online()?.pending ? null : online() }, '');
  }
  page = view;
  opened = detail;
  search.value = restore?.search || '';
  remote = restore?.remote || null;
  render();
  main.scrollTop = restore?.scroll || 0;
  if (!restore) {
    const track = detail?.kind === 'song' && !detail.track.songId ? detail.track : undefined;
    history.pushState({ nested: Boolean(detail), track }, '', '#' + pageHash());
    main.focus({ preventScroll: true });
  }
}

function back() {
  if (history.state?.nested) history.back();
  else go(page);
}

function restorePage() {
  const [route, initialQuery] = location.hash.slice(1).split('/q/');
  const [view, kind, key] = route.split('/');
  const saved = history.state || {};
  let detail = null;
  try {
    const id = decodeURIComponent(key || '');
    if (id && view === 'home' && ['mine', 'list'].includes(kind)) detail = { id, local: kind === 'mine' };
    if (id && view === 'artists' && kind === 'artist') detail = { kind, id };
    if (id && view === 'library' && kind === 'song') detail = { kind, id, track: saved.track };
    if (initialQuery && saved.search == null) saved.search = decodeURIComponent(initialQuery);
  } catch { detail = null; }
  go(Object.hasOwn(pages, view) ? view : 'home', detail, saved);
}

function showDialog(title, html, submit = null) {
  dialog.innerHTML = `<div class="heading"><h2 id="heading">${escape(title)}</h2>${button('close', 'close', '关闭')}</div>
    <form>${html}<div id="formError" role="alert"></div>
    ${submit ? '<button class="primary submit">保存</button>' : ''}</form>`;
  dialog.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      await submit?.();
      dialog.close();
    });
  };
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input:not([type=file])')?.select();
}

function editSong(track) {
  showDialog('歌曲信息', `<label>歌名<input id="title" required maxlength="200" value="${escape(track.title)}"></label>
    <label>歌手<input id="artist" maxlength="120" placeholder="未知歌手" value="${escape(track.artist)}"></label>
    <dl><dt>UP 主</dt><dd>${escape(track.uploader || '暂无信息')}</dd>
    <dt>原视频</dt><dd>${escape(track.videoTitle || track.bvid || track.id)}</dd></dl>
    ${button('source', 'link', '打开原视频', 'subtle', '在 B 站查看原视频')}`, async () => {
    await update('updateTrackMetadata', track, { title: $('#title').value.trim(), artist: $('#artist').value.trim() });
    notify('已在本机保存歌曲信息');
  });
}

function showMenu(track) {
  const index = state.queue.findIndex((item) => item.id === track.id);
  const queue = page === 'queue' && !query();
  const action = (id, name, text, disabled = false) => button(id, name, text, 'menu-item', text, disabled);
  showDialog(track.title,
    action('similar', 'similar', '听相似歌曲') +
    action('edit', 'edit', '歌曲信息与编辑') +
    action('toList', 'note', '加入歌单') +
    action('playNext', 'next', '下一首播放', state.selectedTrackId === track.id) +
    (!queue ? action('add', 'add', index === -1 ? '加入播放队列' : '已在播放队列', index !== -1) : '') +
    action('source', 'link', '打开原视频') +
    (queue ? action('up', 'up', '上移', index < 1) + action('down', 'down', '下移', index === state.queue.length - 1)
      + action('remove', 'close', '从队列移除') : '') +
    (opened?.local && !query() ? action('removeFromList', 'close', '从歌单移除') : ''));
}

function choosePlaylist(track) {
  showDialog('加入歌单', button('createWithSong', 'add', '新建歌单', 'menu-item accent', '新建歌单') +
    state.playlists.map((list) => {
      const has = list.trackIds.includes(track.id);
      return `<button type="button" class="menu-item" data-action="choose" data-album="${escape(list.id)}" ${has ? 'disabled' : ''}>
        ${icon(has ? 'done' : 'note')}${escape(list.name)}${has ? ' · 已加入' : ''}</button>`;
    }).join(''));
}

function namePlaylist(list, track) {
  showDialog(list ? '重命名歌单' : '新建歌单',
    `<label>歌单名称<input id="name" maxlength="60" required value="${escape(list?.name)}" placeholder="给歌单起个名字"></label>`,
    async () => {
      const name = $('#name').value.trim();
      if (!name) throw new Error('请输入歌单名称');
      const id = list?.id || crypto.randomUUID();
      if (list) await update('renamePlaylist', id, name);
      else if (track) await update('createPlaylistWithTrack', name, id, track);
      else await update('createPlaylist', name, id);
      if (!track) {
        state = hydrateState(await loadState(state));
        go('home', { id, local: true });
      }
      else notify('已加入「' + name + '」');
    });
}

function playCollection(tracks, startTrackId) {
  if (!tracks?.length) return notify('请先选择一首歌曲或歌单');
  let source = { tracks };
  if (!searchGroups && page === 'favorites') source = { favorites: true };
  if (!searchGroups && opened?.local) source = { playlistId: opened.id };
  return play('PLAY_COLLECTION', { ...source, startTrackId });
}

async function play(type, fields) {
  const pausing = fields.command === 'pause' || (fields.command === 'toggle-playback' && state.isPlaying);
  const request = pendingPlay = { loading: !pausing };
  const connecting = '正在连接音频…';
  $('#toggle').setAttribute('aria-busy', 'true');
  renderToggle();
  notify(pausing ? '' : connecting, 0);
  try {
    const result = await send(type, fields, request);
    if (type === 'PLAY_COLLECTION' && result?.status?.playbackId === state.playbackId &&
        state.isPlaying && !state.error && pendingPlay === request && $('#notice').textContent === connecting) {
      notify('已切换队列 · ' + state.queue.length + ' 首', 1600);
    }
  } catch (error) {
    if (pendingPlay === request) throw error;
  } finally {
    if (pendingPlay === request) {
      pendingPlay = null;
      $('#toggle').removeAttribute('aria-busy');
      renderToggle();
      if ($('#notice').textContent === connecting) notify('');
    }
  }
}

async function act(target) {
  const action = target.dataset.action;
  const id = target.closest('[data-album]')?.dataset.album;
  const list = selectedList();
  const row = target.closest('[data-index]');
  const group = target.closest('[data-search-group]')?.dataset.searchGroup;
  const tracks = group ? searchGroups[group] : pageTracks;
  if (row) focusedTrack = tracks[Number(row.dataset.index)];
  const track = focusedTrack;
  switch (action) {
    case 'download': return downloadBackup();
    case 'open': return go('home', { id, local: false });
    case 'openLocal': return go('home', { id, local: true });
    case 'back': return back();
    case 'toArtists': return go('artists');
    case 'artist': return go('artists', { kind: 'artist', id: target.dataset.artist });
    case 'similar': return showSimilar(track);
    case 'playSeed': {
      const seed = songSeed();
      return playCollection([seed, ...pageTracks], seed.id);
    }
    case 'toLibrary': return go('library');
    case 'playAlbum': return playCollection(catalog.playlists.find((item) => item.id === id).tracks.map(edited));
    case 'saveList':
      await update('importPlaylist', list);
      return notify('已保存到我的歌单');
    case 'create': return namePlaylist();
    case 'createWithSong': return namePlaylist(null, track);
    case 'rename': return namePlaylist(list);
    case 'delete':
      if (!confirm('删除歌单「' + list.name + '」？收藏和播放队列会保留。')) return;
      await update('removePlaylist', list.id);
      return go('home');
    case 'clear':
      if (!confirm('确定清空' + pages[page] + '？' + (page === 'queue' ? '播放会停止。' : ''))) return;
      if (page === 'queue') return send('CLEAR_QUEUE');
      return update(page === 'recent' ? 'clearRecentTracks' : 'clearFavoriteTracks');
    case 'playAll': return playCollection(tracks);
    case 'play':
      if (!group && page === 'queue') {
        if (track.id === state.selectedTrackId) return togglePlayback();
        return play('PLAY_TRACK', { track });
      }
      return playCollection(tracks, track.id);
    case 'favorite': return update('favoriteTrack', track);
    case 'more': return showMenu(track);
    case 'editCurrent': return editSong(focusedTrack = current);
    case 'edit': return editSong(track);
    case 'toList': return choosePlaylist(track);
    case 'source': return window.open(track.url, '_blank', 'noopener,noreferrer');
    case 'web': return window.open('https://search.bilibili.com/all?keyword=' + encodeURIComponent(query()), '_blank', 'noopener,noreferrer');
    case 'online': return searchOnline();
  }
  dialog.close();
  switch (action) {
    case 'choose':
      await update('addTrackToPlaylist', id, track);
      return notify('已加入歌单');
    case 'add':
      return notify((await update('addToQueue', track)).addedCount ? '已加入队列' : '已在队列中');
    case 'playNext':
      await update('queueTrackNext', track);
      return notify('已排到下一首');
    case 'up': case 'down': return update('moveQueueItem', track.id, action === 'up' ? -1 : 1);
    case 'remove': return send('REMOVE_QUEUE_TRACK', { trackId: track.id });
    case 'removeFromList': return update('removeTrackFromPlaylist', list.id, track.id);
  }
}

async function searchOnline() {
  const term = query();
  if (!term || online()?.pending) return;
  if (matchingSource(term)) return notify('已在曲库找到这个视频');
  const request = remote = { term, pending: true };
  render();
  try {
    request.tracks = (await send('SEARCH_BILIBILI', { query: term })).tracks;
  } catch (error) {
    request.error = error.message;
  } finally {
    request.pending = false;
    if (remote === request) render();
  }
}

function range(input, fraction) {
  input.style.setProperty('--filled', (Math.min(1, Math.max(0, fraction || 0)) * 100) + '%');
}

function renderTime() {
  if (seeking || !catalog) return;
  const audio = status?.playbackId === state.playbackId && status?.trackId === state.selectedTrackId ? status : null;
  const seconds = audio?.currentTime ?? state.playbackPosition;
  const progress = $('#progress');
  progress.disabled = !audio?.duration;
  progress.max = audio?.duration || 1;
  progress.value = audio?.duration ? seconds : 0;
  range(progress, progress.value / progress.max);
  $('#elapsed').textContent = time(seconds);
  $('#duration').textContent = audio?.duration ? time(audio.duration) : current?.duration || '00:00';
}

function initialTracks() {
  if (searchGroups) {
    const { catalog, personal, online } = searchGroups;
    return [catalog, personal, online].find(group => group.length) || [];
  }
  if (!opened && (page === 'home' || page === 'artists')) return catalog.tracks.map(edited);
  return pageTracks;
}

function renderToggle() {
  const loading = pendingPlay?.loading;
  setIcon('#toggle', loading || state.isPlaying ? 'pause' : 'play',
    loading ? '取消加载' : state.isPlaying ? '暂停' : '播放');
  $('#toggle').disabled = !loading && !current;
}

function renderPlayer() {
  current = getSelectedTrack(state) || initialTracks()[0];
  const playing = $('#playing');
  if (!playing.contains(heldButton)) {
    playing.innerHTML = current ? cover(current) + trackText(current, true) : '<small>尚未选择歌曲</small>';
    playing.title = current ? current.title + ' · ' + (current.artist || '未知歌手') + ' · 歌曲信息' : '';
  }
  $('#like').disabled = $('#discover').disabled = !current;
  const liked = current && state.favoriteIds.includes(current.id);
  setIcon('#like', liked ? 'liked' : 'heart', liked ? '取消收藏' : '收藏', liked);
  renderToggle();
  setIcon('#mode', state.playMode === 'queue' ? 'repeat' : state.playMode, modes[state.playMode], state.playMode !== 'sequence');
  setIcon('#mute', state.volume ? 'volume' : 'mute', state.volume ? '静音' : '恢复音量');
  $('#volume').value = state.volume;
  range($('#volume'), state.volume);
  $('#prev').disabled = $('#next').disabled = !state.queue.length;
  renderTime();
}

function togglePlayback() {
  if (pendingPlay?.loading) return play('PLAYER_COMMAND', { command: 'pause' });
  if (!state.queue.length) return playCollection(initialTracks());
  return play('PLAYER_COMMAND', { command: 'toggle-playback' });
}

function openBackup() {
  const version = globalThis.chrome?.runtime?.getManifest?.().version || '';
  showDialog('备份与恢复', `<small>GingerPlayer ${escape(version)}</small>
    <p>备份本机的收藏、个人歌单与改过的歌曲信息，不包含音频或播放记录。</p>
    ${button('download', 'backup', '导出备份', 'soft', '导出备份')}
    <label>从备份合并<input type="file" accept=".json,application/json" id="restore"></label>
    <small>合并会保留本机已有的歌单和手动修改过的歌曲信息。</small>`);
  $('#restore').onchange = () => run(async () => {
    const file = $('#restore').files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) throw new Error('备份文件不能超过 8 MB');
    let backup;
    try { backup = JSON.parse(await file.text()); }
    catch { throw new Error('请使用 GingerPlayer 导出的 JSON 备份'); }
    await update('mergeLibrary', backup);
    dialog.close();
    notify('已合并备份，原有数据已保留');
  });
}

async function downloadBackup() {
  state = hydrateState(await loadState(state, { strict: true }));
  const file = new Blob([JSON.stringify(exportLibrary(state), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = 'GingerPlayer-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function releaseButton() {
  heldButton = null;
  if (listNeedsRender) render();
}

function bindControls() {
  for (const el of document.querySelectorAll('[data-icon]')) {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
    if (el.title) el.setAttribute('aria-label', el.title);
  }
  const hold = event => {
    heldButton = event.target.closest('#content button, #personal button, #playing button');
  };
  document.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) hold(event);
  });
  document.addEventListener('keydown', event => {
    if (event.code === 'Space' && !event.repeat) hold(event);
  });
  // A release outside the button produces no click. Flush after the browser
  // has dispatched any native click, including keyboard activation.
  const releaseAfterClick = () => {
    const button = heldButton;
    if (button) setTimeout(() => { if (heldButton === button) releaseButton(); }, 0);
  };
  document.addEventListener('pointerup', releaseAfterClick);
  document.addEventListener('keyup', event => { if (event.code === 'Space') releaseAfterClick(); });
  document.addEventListener('pointercancel', releaseButton);
  window.addEventListener('blur', releaseButton);
  document.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    heldButton = null;
    if (target?.dataset.page) go(target.dataset.page);
    if (target?.dataset.action) run(() => act(target));
    if (event.target === dialog) dialog.close();
    if (listNeedsRender) queueMicrotask(releaseButton);
  });
  document.addEventListener('error', (event) => {
    if (event.target.tagName === 'IMG') event.target.remove();
  }, true);
  $('#finder').onsubmit = (event) => {
    event.preventDefault();
    if (query()) run(searchOnline);
  };
  search.oninput = () => {
    remote = null;
    main.scrollTop = 0;
    render();
  };
  $('#expand').onclick = () => {
    const url = new URL('popup.html?full=1#' + pageHash(), location.href);
    if (query()) url.hash += '/q/' + encodeURIComponent(query());
    if (inExtension) chrome.tabs.create({ url: url.href });
    else window.open(url.href);
  };
  $('#current').onclick = () => run(async () => {
    const track = (await send('GET_CURRENT_TAB_TRACK')).track;
    const result = await update('addToQueue', matchingSource(track.url) || track);
    notify(result.addedCount ? '当前视频已加入队列' : '已在播放队列');
  });
  $('#backup').onclick = openBackup;
  $('#refresh').onclick = () => run(async () => {
    $('#refresh').disabled = true;
    try {
      catalog = await refreshCatalog(seed);
      discovery = null;
      render();
      notify(catalog.cacheFailed ? '已更新，未能写入缓存' : '曲库已更新 · ' + catalog.tracks.length + ' 首');
    } catch {
      notify('无法更新曲库，继续使用本地曲库');
    } finally {
      $('#refresh').disabled = false;
    }
  });
  $('#discover').onclick = () => showSimilar(current);
  $('#like').onclick = () => run(() => update('favoriteTrack', current));
  $('#toggle').onclick = () => run(togglePlayback);
  $('#prev').onclick = () => run(() => play('PLAYER_COMMAND', { command: 'previous-track' }));
  $('#next').onclick = () => run(() => play('PLAYER_COMMAND', { command: 'next-track' }));
  $('#showQueue').onclick = () => go('queue');
  $('#mode').onclick = () => run(async () => {
    const order = Object.keys(modes);
    const mode = order[(order.indexOf(state.playMode) + 1) % order.length];
    await update('setPlayMode', mode);
    notify(modes[mode]);
  });
  $('#mute').onclick = () => run(() => {
    if (state.volume) lastVolume = state.volume;
    return send('SET_VOLUME', { volume: state.volume ? 0 : lastVolume });
  });
  const volume = $('#volume');
  volume.oninput = () => range(volume, volume.value);
  volume.onchange = () => run(() => send('SET_VOLUME', { volume: Number(volume.value) }));
  const progress = $('#progress');
  progress.oninput = () => {
    seeking ||= status?.playbackId;
    range(progress, progress.value / progress.max);
    $('#elapsed').textContent = time(Number(progress.value));
  };
  progress.onchange = () => run(async () => {
    try {
      await send('SEEK_PLAYBACK', { playbackId: seeking, currentTime: Number(progress.value) });
    } finally {
      seeking = false;
      renderTime();
    }
  });
  progress.onpointercancel = () => { seeking = false; renderTime(); };
  document.onkeydown = (event) => {
    if (dialog.open || event.altKey || event.ctrlKey || event.metaKey || event.target.matches('input,textarea')) return;
    if (event.key === '/') {
      event.preventDefault();
      search.focus();
    } else if (event.code === 'Space' && !event.target.closest('button')) {
      event.preventDefault();
      run(togglePlayback);
    } else if (event.key === 'Escape' && opened && !query()) back();
  };
}

function onPlayerState(next, positionOnly) {
  // Checkpoints must not rebuild the song list under a keyboard user or an open menu.
  if (positionOnly && next.playbackId === state.playbackId && next.selectedTrackId === state.selectedTrackId) {
    state.playbackPosition = next.playbackPosition;
    return;
  }
  const newError = next.error && next.error !== state.error;
  state = hydrateState(next);
  discovery = null;
  render();
  if (newError) notify(state.error, 5000);
}

async function init() {
  const storage = globalThis.chrome?.storage;
  const [data, saved, cache] = await Promise.all([
    fetch(new URL('./data/catalog.json', import.meta.url)).then((res) => res.json()),
    loadState(createInitialState()), storage?.local.get(cacheKey).catch(() => ({}))
  ]);
  seed = data;
  try { catalog = buildCatalog(cache?.[cacheKey] ?? seed); }
  catch { catalog = buildCatalog(seed); }
  state = hydrateState(saved);
  bindControls();
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', restorePage);
  restorePage();
  if (!inExtension) return;
  if (state.error && !state.isPlaying) notify(state.error, 5000);
  subscribeState(onPlayerState);
  // Unpacked installs can load new popup files while the old worker is still running.
  const runningVersion = chrome.runtime.getManifest().version;
  fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then(res => res.json()).then(files => {
    if (files.version && files.version !== runningVersion) {
      notify('当前仍在运行 v' + runningVersion + '，请到 chrome://extensions 重新加载 GingerPlayer', 10000);
    }
  }).catch(() => {});
  storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[cacheKey]?.newValue) {
      catalog = buildCatalog(changes[cacheKey].newValue);
      discovery = null;
      render();
    }
  });
  if (!full) send('GET_CURRENT_TAB_TRACK').then(() => $('#current').hidden = false).catch(() => {});
  let polling = false;
  async function poll() {
    if (document.hidden || polling || pendingPlay) return;
    polling = true;
    try { await send('GET_PLAYBACK_STATUS'); }
    catch { notify('播放器已断开，请重新打开'); clearInterval(timer); }
    finally { polling = false; }
  }
  const timer = setInterval(poll, 1000);
  document.addEventListener('visibilitychange', poll);
  await poll();
}

init().catch((error) => {
  console.error(error);
  content.textContent = '加载失败，请重新打开 GingerPlayer。';
});
