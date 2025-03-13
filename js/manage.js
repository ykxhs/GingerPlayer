document.addEventListener('DOMContentLoaded', () => {
  // 获取URL参数，决定默认显示哪个管理页面
  const params = new URLSearchParams(window.location.search);
  const type = params.get('type') || 'songs';  // 默认为歌曲管理

  // 基本元素
  const songsNavBtn = document.getElementById('songsNavBtn');
  const playlistsNavBtn = document.getElementById('playlistsNavBtn');
  const songsManagement = document.getElementById('songsManagement');
  const playlistsManagement = document.getElementById('playlistsManagement');

  // 歌曲管理相关元素
  const songSearchInput = document.getElementById('songSearchInput');
  const songSearchBtn = document.getElementById('songSearchBtn');
  const playlistFilter = document.getElementById('playlistFilter');
  const songsTableBody = document.getElementById('songsTableBody');
  const songsPagination = document.getElementById('songsPagination');

  // 歌单管理相关元素
  const playlistSearchInput = document.getElementById('playlistSearchInput');
  const playlistSearchBtn = document.getElementById('playlistSearchBtn');
  const createPlaylistBtn = document.getElementById('createPlaylistBtn');
  const playlistGrid = document.getElementById('playlistGrid');
  const playlistsPagination = document.getElementById('playlistsPagination');

  // 歌曲编辑相关元素
  const songEditModal = document.getElementById('songEditModal');
  const closeSongModal = document.getElementById('closeSongModal');
  const editSongId = document.getElementById('editSongId');
  const editSongName = document.getElementById('editSongName');
  const editSinger = document.getElementById('editSinger');
  const editStartTime = document.getElementById('editStartTime');
  const editEndTime = document.getElementById('editEndTime');
  const editPlaylist = document.getElementById('editPlaylist');
  const saveSongEdit = document.getElementById('saveSongEdit');
  const cancelSongEdit = document.getElementById('cancelSongEdit');

  // 歌单编辑相关元素
  const playlistEditModal = document.getElementById('playlistEditModal');
  const closePlaylistModal = document.getElementById('closePlaylistModal');
  const playlistModalTitle = document.getElementById('playlistModalTitle');
  const editPlaylistId = document.getElementById('editPlaylistId');
  const editPlaylistName = document.getElementById('editPlaylistName');
  const editPlaylistDescription = document.getElementById('editPlaylistDescription');
  const savePlaylistEdit = document.getElementById('savePlaylistEdit');
  const cancelPlaylistEdit = document.getElementById('cancelPlaylistEdit');

  // 删除确认相关元素
  const deleteConfirmModal = document.getElementById('deleteConfirmModal');
  const closeDeleteModal = document.getElementById('closeDeleteModal');
  const deleteItemName = document.getElementById('deleteItemName');
  const confirmDelete = document.getElementById('confirmDelete');
  const cancelDelete = document.getElementById('cancelDelete');

  // 歌单详情相关元素
  const playlistDetailModal = document.getElementById('playlistDetailModal');
  const closePlaylistDetailModal = document.getElementById('closePlaylistDetailModal');
  const detailPlaylistName = document.getElementById('detailPlaylistName');
  const detailPlaylistDescription = document.getElementById('detailPlaylistDescription');
  const detailPlaylistCreated = document.getElementById('detailPlaylistCreated');
  const detailPlaylistCount = document.getElementById('detailPlaylistCount');
  const playlistSongsTableBody = document.getElementById('playlistSongsTableBody');
  const closePlaylistDetail = document.getElementById('closePlaylistDetail');
  const playEntirePlaylist = document.getElementById('playEntirePlaylist');

  // 状态管理
  const state = {
    songs: [],
    playlists: [],
    currentPlaylistId: null,
    currentSongId: null,
    currentPage: 1,
    itemsPerPage: 10,
    totalPages: 1,
    deleteType: '', // 'song' 或 'playlist'
    deleteId: null,
    filteredSongs: [],
    filteredPlaylists: [],
    activeDetailPlaylistId: null,
    activeDetailPlaylistSongs: []
  };

  // 初始化页面
  initPage();

  // 导航按钮事件
  songsNavBtn.addEventListener('click', () => switchTab('songs'));
  playlistsNavBtn.addEventListener('click', () => switchTab('playlists'));

  // 搜索和筛选事件
  songSearchBtn.addEventListener('click', searchSongs);
  playlistFilter.addEventListener('change', filterSongs);
  playlistSearchBtn.addEventListener('click', searchPlaylists);
  createPlaylistBtn.addEventListener('click', openCreatePlaylistModal);

  // 编辑和删除歌曲
  songsTableBody.addEventListener('click', handleSongTableClick);

  // 编辑和删除歌单
  playlistGrid.addEventListener('click', handlePlaylistGridClick);

  // 模态框关闭按钮
  closeSongModal.addEventListener('click', () => songEditModal.style.display = 'none');
  closePlaylistModal.addEventListener('click', () => playlistEditModal.style.display = 'none');
  closeDeleteModal.addEventListener('click', () => deleteConfirmModal.style.display = 'none');
  closePlaylistDetailModal.addEventListener('click', () => playlistDetailModal.style.display = 'none');
  closePlaylistDetail.addEventListener('click', () => playlistDetailModal.style.display = 'none');

  // 取消按钮
  cancelSongEdit.addEventListener('click', () => songEditModal.style.display = 'none');
  cancelPlaylistEdit.addEventListener('click', () => playlistEditModal.style.display = 'none');
  cancelDelete.addEventListener('click', () => deleteConfirmModal.style.display = 'none');

  // 保存按钮
  saveSongEdit.addEventListener('click', saveSongChanges);
  savePlaylistEdit.addEventListener('click', savePlaylistChanges);
  confirmDelete.addEventListener('click', confirmDeleteItem);

  // 播放整个歌单
  playEntirePlaylist.addEventListener('click', playCurrentDetailPlaylist);

  // 点击空白区域关闭模态框
  // 点击空白区域关闭模态框
window.addEventListener('click', (event) => {
    if (event.target === songEditModal) songEditModal.style.display = 'none';
    if (event.target === playlistEditModal) playlistEditModal.style.display = 'none';
    if (event.target === deleteConfirmModal) deleteConfirmModal.style.display = 'none';
    if (event.target === playlistDetailModal) playlistDetailModal.style.display = 'none';
    
    // 检查动态创建的管理歌曲所属歌单模态框
    const managePlaylistsModal = document.getElementById('managePlaylistsModal');
    if (managePlaylistsModal && event.target === managePlaylistsModal) {
      managePlaylistsModal.style.display = 'none';
    }
  });

  function initPage() {
    // 根据URL参数决定显示哪个管理页面
    if (type === 'songs') {
      switchTab('songs');
    } else if (type === 'playlists') {
      switchTab('playlists');
    }

    // 加载所有歌单到过滤器
    loadPlaylistsFilter();
    
    // 加载歌曲和歌单数据
    loadSongs();
    loadPlaylists();
  }

  function switchTab(tabName) {
    // 切换导航按钮样式
    if (tabName === 'songs') {
      songsNavBtn.classList.add('active');
      playlistsNavBtn.classList.remove('active');
      songsManagement.style.display = 'block';
      playlistsManagement.style.display = 'none';
    } else {
      songsNavBtn.classList.remove('active');
      playlistsNavBtn.classList.add('active');
      songsManagement.style.display = 'none';
      playlistsManagement.style.display = 'block';
    }
  }

  function loadSongs() {
    chrome.runtime.sendMessage({ action: "getAllSongs" }, response => {
      if (response && response.success) {
        state.songs = response.songs;
        state.filteredSongs = [...state.songs];
        renderSongs(state.filteredSongs);
      } else {
        console.error("Failed to load songs:", response ? response.error : "Unknown error");
        showToast('加载歌曲失败', 'error');
      }
    });
  }

  function loadPlaylists() {
    chrome.runtime.sendMessage({ action: "getAllPlaylists" }, response => {
      if (response && response.success) {
        state.playlists = response.playlists;
        state.filteredPlaylists = [...state.playlists];
        renderPlaylists(state.filteredPlaylists);
      } else {
        console.error("Failed to load playlists:", response ? response.error : "Unknown error");
        showToast('加载歌单失败', 'error');
      }
    });
  }

  function loadPlaylistsFilter() {
    chrome.runtime.sendMessage({ action: "getAllPlaylists" }, response => {
      if (response && response.success) {
        // 清空当前选项
        playlistFilter.innerHTML = '';
        
        // 添加"所有歌曲"选项
        const allOption = document.createElement('option');
        allOption.value = -1;
        allOption.textContent = '所有歌曲';
        playlistFilter.appendChild(allOption);
        
        // 添加歌单选项
        response.playlists.forEach(playlist => {
          const option = document.createElement('option');
          option.value = playlist.playlistId;
          option.textContent = playlist.playlistName || '未命名歌单';
          playlistFilter.appendChild(option);
        });
      } else {
        console.error("Failed to load playlists for filter:", response ? response.error : "Unknown error");
      }
    });
  }

  function populatePlaylistSelect(selectElement, playlists) {
    // 清空当前选项
    selectElement.innerHTML = '';
    
    // 添加歌单选项
    playlists.forEach(playlist => {
      const option = document.createElement('option');
      option.value = playlist.playlistId;
      option.textContent = playlist.playlistName;
      selectElement.appendChild(option);
    });
  }

  function searchSongs() {
    const query = songSearchInput.value.trim().toLowerCase();
    if (!query) {
      state.filteredSongs = [...state.songs];
    } else {
      state.filteredSongs = state.songs.filter(song => 
        (song.songName && song.songName.toLowerCase().includes(query)) ||
        (song.singer && song.singer.toLowerCase().includes(query))
      );
    }
    renderSongs(state.filteredSongs);
  }

  function filterSongs() {
    const playlistId = parseInt(playlistFilter.value);
    if (playlistId === 'all' || isNaN(playlistId)) {
      // 显示所有歌曲
      state.filteredSongs = [...state.songs];
      renderSongs(state.filteredSongs);
    } else {
      // 获取指定歌单的歌曲
      chrome.runtime.sendMessage({ 
        action: "getSongsByPlaylistId", 
        playlistId: playlistId 
      }, response => {
        if (response && response.success) {
          state.filteredSongs = response.songs;
          renderSongs(state.filteredSongs);
        } else {
          console.error("Failed to get songs by playlist:", response ? response.error : "Unknown error");
          showToast('获取歌单歌曲失败', 'error');
        }
      });
    }
  }

  function searchPlaylists() {
    const query = playlistSearchInput.value.trim().toLowerCase();
    if (!query) {
      state.filteredPlaylists = [...state.playlists];
    } else {
      state.filteredPlaylists = state.playlists.filter(playlist => 
        playlist.playlistName && playlist.playlistName.toLowerCase().includes(query)
      );
    }
    renderPlaylists(state.filteredPlaylists);
  }

  function renderSongs(songs) {
    songsTableBody.innerHTML = '';
    
    if (songs.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.innerHTML = '<td colspan="4" class="empty-message">没有找到歌曲</td>'; // 修改列数为4
      songsTableBody.appendChild(emptyRow);
      return;
    }
  
    songs.forEach(song => {
      console.log(song);
      // 不再需要获取歌曲所属的歌单
      const duration = typeof song.startTime === 'number' && typeof song.endTime === 'number'
        ? formatDuration(song.endTime - song.startTime) 
        : '--:--';
  
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>${song.songName || '未命名'}</td>
        <td>${song.singer || '未知歌手'}</td>
        <td>${duration}</td>
        <td>${song.upName || '未知UP'}</td>
        <td>
          <button class="play-song" data-song-id="${song.songId}" title="播放"><i class="fa-solid fa-play"></i></button>
          <button class="edit-song" data-song-id="${song.songId}" title="编辑"><i class="fa-solid fa-edit"></i></button>
          <button class="delete-song" data-song-id="${song.songId}" title="删除"><i class="fa-solid fa-trash"></i></button>
          <button class="manage-playlists" data-song-id="${song.songId}" title="管理歌单"><i class="fa-solid fa-list"></i></button>
        </td>
      `;
      songsTableBody.appendChild(row);
    });
  
    // 分页功能
    renderPagination(songs.length, state.currentPage, state.itemsPerPage, songsPagination);
  }

  async function getPlaylistsForSong(songId) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "getPlaylistsForSong", songId: songId }, response => {
        if (response && response.success) {
          const playlistNames = response.playlists.map(p => p.playlistName).join(', ');
          resolve(playlistNames || '无歌单');
        } else {
          resolve('获取失败');
        }
      });
    });
  }

  function renderPlaylists(playlists) {
    playlistGrid.innerHTML = '';
    
    if (playlists.length === 0) {
      const emptyMessage = document.createElement('div');
      emptyMessage.className = 'empty-message';
      emptyMessage.textContent = '没有找到歌单';
      playlistGrid.appendChild(emptyMessage);
      return;
    }

    playlists.forEach(playlist => {
      console.log(playlist);
      // 获取歌单中的歌曲数量
      getSongCountForPlaylist(playlist.playlistId).then(songCount => {
        const item = document.createElement('div');
        item.className = 'playlist-item';
        
        // 格式化创建时间
        const createdDate = playlist.createTime ? new Date(playlist.createTime).toLocaleDateString() : '未知';
        
        item.innerHTML = `
          <div class="playlist-icon"><i class="fa-solid fa-music"></i></div>
          <h3>${playlist.playlistName || '未命名歌单'}</h3>
          <p>${playlist.description || '无描述'}</p>
          <p class="playlist-meta">${songCount} 首歌曲 | 创建于: ${createdDate}</p>
          <div class="playlist-actions">
  <button class="view-playlist" data-playlist-id="${playlist.playlistId}" title="查看详情">
    <i class="fa-solid fa-eye"></i>
  </button>
  <button class="play-playlist" data-playlist-id="${playlist.playlistId}" title="播放歌单">
    <i class="fa-solid fa-play"></i>
  </button>
  <button class="edit-playlist" data-playlist-id="${playlist.playlistId}" title="编辑歌单">
    <i class="fa-solid fa-edit"></i>
  </button>
  <button class="delete-playlist" data-playlist-id="${playlist.playlistId}" title="删除歌单">
    <i class="fa-solid fa-trash"></i>
  </button>
</div>
        `;
        playlistGrid.appendChild(item);

        // 添加事件监听
        item.querySelector('.view-playlist').addEventListener('click', () => openPlaylistDetail(playlist.playlistId));
        item.querySelector('.play-playlist').addEventListener('click', () => playPlaylist(playlist.playlistId));
        item.querySelector('.edit-playlist').addEventListener('click', () => openEditPlaylistModal(playlist.playlistId));
        item.querySelector('.delete-playlist').addEventListener('click', () => openDeletePlaylistModal(playlist.playlistId));
      });
    });

    // TODO: 实现分页功能
    renderPagination(playlists.length, state.currentPage, state.itemsPerPage, playlistsPagination);
  }

  async function getSongCountForPlaylist(playlistId) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "getSongsByPlaylistId", playlistId: playlistId }, response => {
        if (response && response.success) {
          resolve(response.songs.length);
        } else {
          resolve(0);
        }
      });
    });
  }

  function renderPagination(totalItems, currentPage, itemsPerPage, container) {
    container.innerHTML = '';
    
    if (totalItems <= itemsPerPage) return; // 不需要分页
    
    const totalPages = Math.ceil(totalItems / itemsPerPage);
    state.totalPages = totalPages;
    
    // TODO: 实现分页按钮和逻辑
    // 这里是简化版的分页，实际项目中可以扩展更多功能
    const pagination = document.createElement('div');
    pagination.innerHTML = `第 ${currentPage} 页，共 ${totalPages} 页`;
    container.appendChild(pagination);
  }

  function handleSongTableClick(event) {
    const target = event.target.closest('button'); // 使用closest来确保即使点击了图标也能找到按钮
    if (!target) return;
    
    const songId = parseInt(target.dataset.songId);
    
    if (target.classList.contains('edit-song')) {
      openEditSongModal(songId);
    } else if (target.classList.contains('delete-song')) {
      openDeleteSongModal(songId);
    } else if (target.classList.contains('play-song')) {
      playSong(songId);
    } else if (target.classList.contains('manage-playlists')) {
      openManagePlaylistsModal(songId);
    }
  }

  function handlePlaylistGridClick(event) {
    const target = event.target;
    
    // 处理图标按钮点击
    const button = target.closest('button');
    if (!button) return;
    
    const playlistId = parseInt(button.dataset.playlistId);
    
    if (button.classList.contains('edit-playlist')) {
      openEditPlaylistModal(playlistId);
    } else if (button.classList.contains('delete-playlist')) {
      openDeletePlaylistModal(playlistId);
    } else if (button.classList.contains('view-playlist')) {
      openPlaylistDetail(playlistId);
    } else if (button.classList.contains('play-playlist')) {
      playPlaylist(playlistId);
    }
  }

  function openEditSongModal(songId) {
    state.currentSongId = songId;
    
    // 获取歌曲信息
    chrome.runtime.sendMessage({ action: "getSongById", songId: songId }, response => {
      if (response && response.success) {
        const song = response.song;
        
        // 填充表单
        editSongId.value = song.songId;
        editSongName.value = song.songName || '';
        editSinger.value = song.singer || '';
        editStartTime.value = formatTime(song.startTime || 0);
        editEndTime.value = formatTime(song.endTime || 0);
        
        // 显示模态框
        songEditModal.style.display = 'block';
      } else {
        console.error("Failed to get song details:", response ? response.error : "Unknown error");
        showToast('获取歌曲详情失败', 'error');
      }
    });
  }

  function openDeleteSongModal(songId) {
    state.currentSongId = songId;
    state.deleteType = 'song';
    
    // 获取歌曲信息以显示名称
    chrome.runtime.sendMessage({ action: "getSongById", songId: songId }, response => {
      if (response && response.success) {
        deleteItemName.textContent = `"${response.song.songName || '未命名'}" - ${response.song.singer || '未知歌手'}`;
        deleteConfirmModal.style.display = 'block';
      } else {
        console.error("Failed to get song details for deletion:", response ? response.error : "Unknown error");
        showToast('获取歌曲详情失败', 'error');
      }
    });
  }

  function openCreatePlaylistModal() {
    // 重置表单
    editPlaylistId.value = '';
    editPlaylistName.value = '';
    editPlaylistDescription.value = '';
    
    // 修改标题
    playlistModalTitle.textContent = '新建歌单';
    
    // 显示模态框
    playlistEditModal.style.display = 'block';
  }

  function openEditPlaylistModal(playlistId) {
    state.currentPlaylistId = playlistId;
    
    // 获取歌单信息
    chrome.runtime.sendMessage({ action: "getPlaylistById", playlistId: playlistId }, response => {
      if (response && response.success) {
        const playlist = response.playlist;
        
        // 填充表单
        editPlaylistId.value = playlist.playlistId;
        editPlaylistName.value = playlist.playlistName || '';
        editPlaylistDescription.value = playlist.description || '';
        
        // 修改标题
        playlistModalTitle.textContent = '编辑歌单';
        
        // 显示模态框
        playlistEditModal.style.display = 'block';
      } else {
        console.error("Failed to get playlist details:", response ? response.error : "Unknown error");
        showToast('获取歌单详情失败', 'error');
      }
    });
  }

  function openDeletePlaylistModal(playlistId) {
    state.currentPlaylistId = playlistId;
    state.deleteType = 'playlist';
    
    // 获取歌单信息以显示名称
    chrome.runtime.sendMessage({ action: "getPlaylistById", playlistId: playlistId }, response => {
      if (response && response.success) {
        console.log(response);
        deleteItemName.textContent = `"${response.playlist.playlistName || '未命名歌单'}"`;
        deleteConfirmModal.style.display = 'block';
      } else {
        console.error("Failed to get playlist details for deletion:", response ? response.error : "Unknown error");
        showToast('获取歌单详情失败', 'error');
      }
    });
  }

  function openPlaylistDetail(playlistId) {
    state.activeDetailPlaylistId = playlistId;
    
    // 获取歌单详情
    chrome.runtime.sendMessage({ action: "getPlaylistById", playlistId: playlistId }, response => {
        console.log(response);
      if (response && response.success) {
        const playlist = response.playlist;
        
        // 填充歌单基本信息
        detailPlaylistName.textContent = playlist.playlistName || '未命名歌单';
        detailPlaylistDescription.textContent = playlist.description || '无描述';
        detailPlaylistCreated.textContent = playlist.createTime ? new Date(playlist.createTime).toLocaleDateString() : '未知';
        
        // 获取歌单中的歌曲
        chrome.runtime.sendMessage({ action: "getSongsByPlaylistId", playlistId: playlistId }, songsResponse => {
          if (songsResponse && songsResponse.success) {
            state.activeDetailPlaylistSongs = songsResponse.songs;
            detailPlaylistCount.textContent = `${songsResponse.songs.length} 首歌曲`;
            renderPlaylistDetailSongs(songsResponse.songs);
            
            // 显示模态框
            playlistDetailModal.style.display = 'block';
          } else {
            console.error("Failed to get songs for playlist:", songsResponse ? songsResponse.error : "Unknown error");
            showToast('获取歌单歌曲失败', 'error');
          }
        });
      } else {
        console.error("Failed to get playlist details:", response ? response.error : "Unknown error");
        showToast('获取歌单详情失败', 'error');
      }
    });
  }

  // 渲染歌单详情中的歌曲列表
  function renderPlaylistDetailSongs(songs) {
    playlistSongsTableBody.innerHTML = '';
    
    if (!songs || songs.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.innerHTML = '<td colspan="5" class="empty-message">歌单中没有歌曲</td>';
      playlistSongsTableBody.appendChild(emptyRow);
      return;
    }
    
    songs.forEach((song, index) => {
      const duration = typeof song.startTime === 'number' && typeof song.endTime === 'number'
        ? formatDuration(song.endTime - song.startTime) 
        : '--:--';
      
      const row = document.createElement('tr');
      row.dataset.songId = song.songId;
      
      row.innerHTML = `
        <td>${index + 1}</td>
        <td>${song.songName || '未命名'}</td>
        <td>${song.singer || '未知歌手'}</td>
        <td>${duration}</td>
        <td>
          <button class="detail-play-song" title="播放歌曲">
            <i class="fa-solid fa-play"></i>
          </button>
          <button class="detail-edit-song" title="编辑歌曲">
            <i class="fa-solid fa-edit"></i>
          </button>
          <button class="detail-remove-song" title="从歌单中移除">
            <i class="fa-solid fa-times"></i>
          </button>
        </td>
      `;
      
      playlistSongsTableBody.appendChild(row);
    });
    
    // 为歌曲表格中的按钮添加事件处理
    playlistSongsTableBody.querySelectorAll('tr').forEach((row, index) => {
      const songId = parseInt(row.dataset.songId);
      const song = songs[index];
      
      if (!songId) return;
      
      // 播放歌曲
      row.querySelector('.detail-play-song').addEventListener('click', () => {
        playSong(songId);
      });
      
      // 编辑歌曲
      row.querySelector('.detail-edit-song').addEventListener('click', () => {
        // 隐藏当前模态框
        playlistDetailModal.style.display = 'none';
        // 打开编辑歌曲模态框
        openEditSongModal(songId);
      });
      
      // 从歌单中移除歌曲
      row.querySelector('.detail-remove-song').addEventListener('click', () => {
        removeSongFromPlaylist(state.activeDetailPlaylistId, songId);
      });
    });
  }

  // 从歌单中移除歌曲
  function removeSongFromPlaylist(playlistId, songId) {
    chrome.runtime.sendMessage({ 
      action: "removeSongFromPlaylist", 
      playlistId: playlistId, 
      songId: songId 
    }, response => {
      if (response && response.success) {
        showToast('已从歌单中移除歌曲', 'success');
        
        // 更新歌单详情视图
        state.activeDetailPlaylistSongs = state.activeDetailPlaylistSongs.filter(s => s.songId !== songId);
        detailPlaylistCount.textContent = `${state.activeDetailPlaylistSongs.length} 首歌曲`;
        renderPlaylistDetailSongs(state.activeDetailPlaylistSongs);
        
        // 如果当前在歌曲管理视图，也需要刷新
        if (songsNavBtn.classList.contains('active')) {
          loadSongs();
        }
      } else {
        console.error("Failed to remove song from playlist:", response ? response.error : "Unknown error");
        showToast('从歌单移除歌曲失败', 'error');
      }
    });
  }

  // 播放歌单中的所有歌曲
  function playCurrentDetailPlaylist() {
    if (!state.activeDetailPlaylistId) {
      showToast('无法播放：未选择歌单', 'error');
      return;
    }

    playPlaylist(state.activeDetailPlaylistId);
  }

  // 播放指定歌单
  function playPlaylist(playlistId) {
    chrome.runtime.sendMessage({ 
      action: "setCurrentPlaylist", 
      playlistId: playlistId 
    }, response => {
      if (response && response.success) {
        // 获取歌单中第一首歌曲播放
        chrome.runtime.sendMessage({ 
          action: "getSongsByPlaylistId", 
          playlistId: playlistId 
        }, songsResponse => {
          if (songsResponse && songsResponse.success && songsResponse.songs.length > 0) {
            const firstSong = songsResponse.songs[0];
            
            chrome.runtime.sendMessage({
              action: "playSong",
              songId: firstSong.songId
            }, playResponse => {
              if (playResponse && playResponse.success) {
                showToast('开始播放歌单', 'success');
              } else {
                showToast('播放歌曲失败', 'error');
              }
            });
          } else {
            showToast('歌单中没有歌曲', 'error');
          }
        });
      } else {
        showToast('设置当前播放列表失败', 'error');
      }
    });
  }

  // 播放单首歌曲
  function playSong(songId) {
    chrome.runtime.sendMessage({ 
      action: "playSong", 
      songId: songId 
    }, response => {
      if (response && response.success) {
        showToast('开始播放歌曲', 'success');
      } else {
        console.error("Failed to play song:", response ? response.error : "Unknown error");
        showToast('播放歌曲失败', 'error');
      }
    });
  }

  function saveSongChanges() {
    const songId = parseInt(editSongId.value);
    const playlistId = parseInt(editPlaylist.value);
    
    // 验证输入
    if (!editSongName.value.trim()) {
      showToast('歌曲名称不能为空', 'error');
      return;
    }
    
    // 解析时间
    const startTime = parseTime(editStartTime.value);
    const endTime = parseTime(editEndTime.value);
    
    if (isNaN(startTime) || isNaN(endTime)) {
      showToast('时间格式错误，请使用 mm:ss 格式', 'error');
      return;
    }
    
    if (endTime <= startTime) {
      showToast('结束时间必须大于开始时间', 'error');
      return;
    }
    
    // 获取歌曲当前完整信息
    chrome.runtime.sendMessage({ action: "getSongById", songId: songId }, response => {
      if (response && response.success) {
        const updatedSong = {
          ...response.song,
          songName: editSongName.value.trim(),
          singer: editSinger.value.trim(),
          startTime: startTime,
          endTime: endTime
        };
        
        // 更新歌曲信息
        chrome.runtime.sendMessage({ 
          action: "updateSong", 
          song: updatedSong,
          newPlaylistId: playlistId
        }, updateResponse => {
          if (updateResponse && updateResponse.success) {
            showToast('歌曲更新成功', 'success');
            songEditModal.style.display = 'none';
            
            // 重新加载歌曲列表
            loadSongs();
          } else {
            console.error("Failed to update song:", updateResponse ? updateResponse.error : "Unknown error");
            showToast('更新歌曲失败', 'error');
          }
        });
      } else {
        console.error("Failed to get song details for update:", response ? response.error : "Unknown error");
        showToast('获取歌曲详情失败', 'error');
      }
    });
  }

  function savePlaylistChanges() {
    // 验证输入
    if (!editPlaylistName.value.trim()) {
      showToast('歌单名称不能为空', 'error');
      return;
    }
    
    // 准备歌单数据
    const playlist = {
      playlistName: editPlaylistName.value.trim(),
      description: editPlaylistDescription.value.trim()
    };
    
    // 判断是创建还是更新
    if (editPlaylistId.value) {
      // 更新现有歌单
      playlist.playlistId = parseInt(editPlaylistId.value);
      
      chrome.runtime.sendMessage({ 
        action: "updatePlaylist", 
        playlist: playlist 
      }, response => {
        if (response && response.success) {
          showToast('歌单更新成功', 'success');
          playlistEditModal.style.display = 'none';
          
          // 重新加载歌单列表
          loadPlaylists();
        } else {
          console.error("Failed to update playlist:", response ? response.error : "Unknown error");
          showToast('更新歌单失败', 'error');
        }
      });
    } else {
      // 创建新歌单
      playlist.createTime = new Date().toISOString();
      
      chrome.runtime.sendMessage({ 
        action: "addPlaylist", 
        playlist: playlist 
      }, response => {
        if (response && response.success) {
          showToast('歌单创建成功', 'success');
          playlistEditModal.style.display = 'none';
          
          // 重新加载歌单列表
          loadPlaylists();
        } else {
          console.error("Failed to create playlist:", response ? response.error : "Unknown error");
          showToast('创建歌单失败', 'error');
        }
      });
    }
  }

  function confirmDeleteItem() {
    if (state.deleteType === 'song') {
      deleteSong(state.currentSongId);
    } else if (state.deleteType === 'playlist') {
      deletePlaylist(state.currentPlaylistId);
    }
    
    // 隐藏确认模态框
    deleteConfirmModal.style.display = 'none';
  }

  function deleteSong(songId) {
    chrome.runtime.sendMessage({ action: "deleteSong", songId: songId }, response => {
      if (response && response.success) {
        showToast('歌曲删除成功', 'success');
        deleteConfirmModal.style.display = 'none';
        
        // 重新加载歌曲列表
        loadSongs();
      } else {
        console.error("Failed to delete song:", response ? response.error : "Unknown error");
        showToast('删除歌曲失败', 'error');
      }
    });
  }

  function deletePlaylist(playlistId) {
    if (!playlistId) {
      showToast('歌单ID无效', 'error');
      return;
    }
    
    // 首先获取歌单中的歌曲，以决定是否需要额外处理
    chrome.runtime.sendMessage({ 
      action: "getSongsByPlaylistId", 
      playlistId: playlistId 
    }, songsResponse => {
      const hasSongs = songsResponse && songsResponse.success && songsResponse.songs.length > 0;
      
      // 发送删除歌单请求
      chrome.runtime.sendMessage({ 
        action: "deletePlaylist", 
        playlistId: playlistId
      }, response => {
        if (response && response.success) {
          // 显示成功消息，根据歌单是否包含歌曲定制消息
          showToast('删除歌单成功！', 'success');
          
          // 刷新数据
          loadPlaylists();
          loadPlaylistsFilter();
          
          // 如果当前正在查看歌曲列表，也需要刷新
          if (songsNavBtn.classList.contains('active')) {
            loadSongs();
          }
        } else {
          const errorMsg = response?.error || '未知错误';
          console.error(`删除歌单失败: ${errorMsg}`);
          showToast(`删除歌单失败: ${errorMsg}`, 'error');
        }
      });
    });
  }

  function playCurrentDetailPlaylist() {
    if (state.activeDetailPlaylistSongs.length > 0) {
      playPlaylist(state.activeDetailPlaylistId);
    } else {
      showToast('歌单中没有歌曲', 'error');
    }
  }

  function playPlaylist(playlistId) {
    // 设置当前播放列表
    chrome.runtime.sendMessage({ action: "setCurrentPlaylist", playlistId: playlistId }, response => {
      if (response && response.success) {
        showToast('开始播放歌单', 'success');///
        //////////////////////////////
      } else {
        console.error("Failed to play playlist:", response ? response.error : "Unknown error");
        showToast('播放歌单失败', 'error');
      }
    });
  }

  function playSong(songId) {
    chrome.runtime.sendMessage({ action: "playSong", songId: songId }, response => {
      if (response && response.success) {
        showToast('开始播放歌曲', 'success');
      } else {
        console.error("Failed to play song:", response ? response.error : "Unknown error");
        showToast('播放歌曲失败', 'error');
      }
    });
  }

  function removeSongFromPlaylist(playlistId, songId) {
    chrome.runtime.sendMessage({ action: "removeSongFromPlaylist", playlistId: playlistId, songId: songId }, response => {
      if (response && response.success) {
        showToast('歌曲已从歌单中移除', 'success');
        
        // 重新加载歌单详情
        openPlaylistDetail(playlistId);
      } else {
        console.error("Failed to remove song from playlist:", response ? response.error : "Unknown error");
        showToast('移除歌曲失败', 'error');
      }
    });
  }

  function formatDuration(duration) {
    const minutes = Math.floor(duration / 60);
    const seconds = duration % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  function formatTime(time) {
    const minutes = Math.floor(time / 60);
    const seconds = time % 60;
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }

  function parseTime(timeString) {
    const [minutes, seconds] = timeString.split(':').map(Number);
    return minutes * 60 + seconds;
  }

  function showToast(message, type) {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }

  function openManagePlaylistsModal(songId) {
    // 首先获取歌曲信息
    chrome.runtime.sendMessage({ action: "getSongById", songId: songId }, response => {
      if (response && response.success) {
        const song = response.song;
        
        // 创建一个临时的模态框（如果HTML中没有预先定义）
        let managePlaylistsModal = document.getElementById('managePlaylistsModal');
        
        // 如果模态框不存在，动态创建一个
        if (!managePlaylistsModal) {
          managePlaylistsModal = document.createElement('div');
          managePlaylistsModal.id = 'managePlaylistsModal';
          managePlaylistsModal.className = 'modal';
          
          const modalContent = `
            <div class="modal-content">
              <div class="modal-header">
                <h3>管理歌曲所属歌单</h3>
                <span class="close-modal" id="closeManagePlaylistsModal">&times;</span>
              </div>
              <div class="modal-body">
                <p>为歌曲 "<span id="manageSongName"></span>" 选择歌单：</p>
                <div id="playlistCheckboxes" class="checkbox-list">
                  <!-- 将由JS动态填充 -->
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn cancel-btn" id="cancelManagePlaylists">取消</button>
                <button type="button" class="btn primary-btn" id="saveManagePlaylists">保存</button>
              </div>
            </div>
          `;
          
          managePlaylistsModal.innerHTML = modalContent;
          document.body.appendChild(managePlaylistsModal);
          
          // 为新创建的按钮添加事件
          document.getElementById('closeManagePlaylistsModal').addEventListener('click', () => {
            managePlaylistsModal.style.display = 'none';
          });
          
          document.getElementById('cancelManagePlaylists').addEventListener('click', () => {
            managePlaylistsModal.style.display = 'none';
          });
          
          document.getElementById('saveManagePlaylists').addEventListener('click', () => {
            saveManagePlaylistsChanges(songId);
          });
        }
        
        // 设置歌曲名称
        document.getElementById('manageSongName').textContent = song.songName || '未命名歌曲';
        
        // 获取所有歌单
        chrome.runtime.sendMessage({ action: "getAllPlaylists" }, allPlaylistsResponse => {
          if (allPlaylistsResponse && allPlaylistsResponse.success) {
            // 获取歌曲所属的歌单ID列表
            chrome.runtime.sendMessage({ action: "getPlaylistsForSong", songId: songId }, songPlaylistsResponse => {
              if (songPlaylistsResponse && songPlaylistsResponse.success) {
                const playlistCheckboxes = document.getElementById('playlistCheckboxes');
                playlistCheckboxes.innerHTML = '';
                
                // 创建歌单ID集合，方便后续检查
                const songPlaylistIds = songPlaylistsResponse.playlists.map(pl => pl.playlistId);
                
                allPlaylistsResponse.playlists.forEach(playlist => {
                  // 检查歌曲是否属于当前歌单
                  const isChecked = songPlaylistIds.includes(playlist.playlistId);
                  
                  const checkboxItem = document.createElement('div');
                  checkboxItem.className = 'checkbox-item';
                  checkboxItem.innerHTML = `
                    <input type="checkbox" id="playlist-${playlist.playlistId}" 
                           data-playlist-id="${playlist.playlistId}" 
                           ${isChecked ? 'checked' : ''}>
                    <label for="playlist-${playlist.playlistId}">${playlist.playlistName || '未命名歌单'}</label>
                  `;
                  
                  playlistCheckboxes.appendChild(checkboxItem);
                });
                
                // 显示模态框
                managePlaylistsModal.style.display = 'block';
              } else {
                showToast('获取歌曲所属歌单失败', 'error');
              }
            });
          } else {
            showToast('获取歌单列表失败', 'error');
          }
        });
      } else {
        showToast('获取歌曲信息失败', 'error');
      }
    });
  }

  function saveManagePlaylistsChanges(songId) {
    const checkboxes = document.querySelectorAll('#playlistCheckboxes input[type="checkbox"]');
    const selectedPlaylistIds = [];
    
    checkboxes.forEach(checkbox => {
      if (checkbox.checked) {
        selectedPlaylistIds.push(parseInt(checkbox.dataset.playlistId));
      }
    });
    
    // 发送请求更新歌曲所属歌单
    chrome.runtime.sendMessage({
      action: "updateSongPlaylists",
      songId: songId,
      playlistIds: selectedPlaylistIds
    }, response => {
      if (response && response.success) {
        showToast('歌曲所属歌单已更新', 'success');
        document.getElementById('managePlaylistsModal').style.display = 'none';
        
        // 刷新歌曲列表（如果需要）
        loadSongs();
      } else {
        showToast('更新歌曲所属歌单失败', 'error');
      }
    });
  }

  playlistFilter.addEventListener('change', function() {
    const playlistId = parseInt(this.value);
    
    if (isNaN(playlistId) || playlistId === -1) {
      // 显示所有歌曲
      state.filteredSongs = [...state.songs];
      renderSongs(state.filteredSongs);
    } else {
      // 获取指定歌单的歌曲
      chrome.runtime.sendMessage({ 
        action: "getSongsByPlaylistId", 
        playlistId: playlistId 
      }, response => {
        if (response && response.success) {
          state.filteredSongs = response.songs;
          renderSongs(state.filteredSongs);
        } else {
          console.error("Failed to get songs for playlist:", response ? response.error : "Unknown error");
          showToast('获取歌单歌曲失败', 'error');
          
          // 出错时显示所有歌曲
          state.filteredSongs = [...state.songs];
          renderSongs(state.filteredSongs);
        }
      });
    }
  });
});
