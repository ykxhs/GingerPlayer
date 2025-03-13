importScripts('./background-helper.js');
importScripts('./utils.js');
importScripts('./api.js');

/**
 * GingerPlayer 背景脚本
 * 负责管理音频播放、数据库操作和状态管理
 */

// 状态管理
const PlayerState = {
  offscreen: {
    hasDocument: false
  },
  player: {
    currentSongInfo: {},
    currentPlaylist: [],
    currentSongIndex: -1,
    playMode: 'sequence' // 'sequence', 'random', 'single'
  },
  init() {
    // 初始化播放模式
    chrome.storage.local.get('playMode', result => {
      this.player.playMode = result.playMode || 'sequence';
      chrome.storage.local.set({playMode: this.player.playMode});
    });
    
    return this;
  }
};

// 播放器控制器
const PlayerController = {
  // 播放歌曲
  async playSong(songId, currentTime = 0) {
    try {
      const song = await getSongById(songId);
      
      // 更新当前播放歌曲索引
      PlayerState.player.currentSongInfo = song;
      PlayerState.player.currentSongIndex = PlayerState.player.currentPlaylist.findIndex(
        s => s.songId === song.songId
      );
      
      Logger.info(`播放歌曲: ${song.songName} - ${song.singer}`);
      
      const url = await this.fetchSongStream(song.bvid, song.cid);
      // 保存音频URL以便重新播放
      PlayerState.player.currentSongInfo.audioUrl = url;
      Logger.info(`开始播放歌曲: ${url}`);
      const response = await OffscreenManager.sendMessage({
        action: "play",
        playSongInfo: {
          songUrl: url,
          startTime: song.startTime || 0,
          endTime: song.endTime
        },
        currentTime: currentTime || 0
      });
      
      // 更新播放状态
      const playerStatus = {
        isPlaying: true,
        currentTime: currentTime || 0,
        volume: response.volume || 1.0
      };
      
      // 同时更新当前歌曲信息和播放状态
      await chrome.storage.local.set({
        currentSongInfo: PlayerState.player.currentSongInfo,
        playerStatus: playerStatus
      });
      
      return { success: true, data: response };
    } catch (error) {
      Logger.error(`播放歌曲失败: ${error.message}`);
      return { success: false, error: error.message };
    }
  },
  
  // 暂停播放
  async pauseAudio() {
    return await OffscreenManager.sendMessage({ action: "pause" });
  },
  
  // 恢复播放
  async resumeAudio(currentTime) {
    const songInfo = PlayerState.player.currentSongInfo;
    if (!songInfo.audioUrl) {
      return { success: false, error: "没有可播放的音频" };
    }
    
    return await OffscreenManager.sendMessage({
      action: "play",
      playSongInfo: {
        songUrl: songInfo.audioUrl,
        startTime: songInfo.startTime,
        endTime: songInfo.endTime
      },
      currentTime: currentTime
    });
  },
  
  // 切换播放/暂停
  async togglePlay() {
    if (!PlayerState.player.currentSongInfo.songId) {
      return { success: false, error: "没有正在播放的歌曲" };
    }
    
    const result = await chrome.storage.local.get('playerStatus');
    const isPlaying = result.playerStatus && result.playerStatus.isPlaying;
    
    if (isPlaying) {
      const response = await this.pauseAudio();
      const updatedStatus = {...(result.playerStatus || {}), isPlaying: false};
      await chrome.storage.local.set({"playerStatus": updatedStatus});
      return { success: true, status: "paused" };
    } else {
      const response = await this.resumeAudio(result.playerStatus ? result.playerStatus.currentTime : 0);
      const updatedStatus = {...(result.playerStatus || {}), isPlaying: true};
      await chrome.storage.local.set({"playerStatus": updatedStatus});
      return { success: true, status: "playing" };
    }
  },
  
  // 播放上一首歌
  async playPreviousSong() {
    const playlist = PlayerState.player.currentPlaylist;
    const currentIndex = PlayerState.player.currentSongIndex;
    const playMode = PlayerState.player.playMode;
    
    if (playlist.length === 0) {
      return { success: false, error: "播放列表为空" };
    }
    
    let nextIndex;
    
    switch (playMode) {
      case 'single':
        // 单曲循环模式下，重新播放当前歌曲
        nextIndex = currentIndex;
        break;
      case 'random':
        // 随机模式，随机选择一首（排除当前歌曲）
        if (playlist.length > 1) {
          let randomIndex;
          do {
            randomIndex = Math.floor(Math.random() * playlist.length);
          } while (randomIndex === currentIndex && playlist.length > 1);
          nextIndex = randomIndex;
        } else {
          nextIndex = 0;
        }
        break;
      case 'sequence':
      default:
        // 顺序模式，播放上一首
        nextIndex = (currentIndex - 1 + playlist.length) % playlist.length;
        break;
    }
    
    const nextSong = playlist[nextIndex];
    if (!nextSong) {
      return { success: false, error: "找不到上一首歌曲" };
    }
    
    return await this.playSong(nextSong.songId, 0);
  },
  
  // 播放下一首歌
  async playNextSong() {
    const playlist = PlayerState.player.currentPlaylist;
    const currentIndex = PlayerState.player.currentSongIndex;
    const playMode = PlayerState.player.playMode;
    
    if (playlist.length === 0) {
      return { success: false, error: "播放列表为空" };
    }
    
    let nextIndex;
    
    switch (playMode) {
      case 'single':
        // 单曲循环模式下，重新播放当前歌曲
        nextIndex = currentIndex;
        break;
      case 'random':
        // 随机模式，随机选择一首（排除当前歌曲）
        if (playlist.length > 1) {
          let randomIndex;
          do {
            randomIndex = Math.floor(Math.random() * playlist.length);
          } while (randomIndex === currentIndex && playlist.length > 1);
          nextIndex = randomIndex;
        } else {
          nextIndex = 0;
        }
        break;
      case 'sequence':
      default:
        // 顺序模式，播放下一首
        nextIndex = (currentIndex + 1) % playlist.length;
        break;
    }
    
    const nextSong = playlist[nextIndex];
    if (!nextSong) {
      return { success: false, error: "找不到下一首歌曲" };
    }
    
    return await this.playSong(nextSong.songId, 0);
  },
  
  // 设置播放模式
  setPlayMode(mode) {
    if (['sequence', 'random', 'single'].includes(mode)) {
      PlayerState.player.playMode = mode;
      chrome.storage.local.set({playMode: mode});
      return { success: true, mode: mode };
    }
    return { success: false, error: "无效的播放模式" };
  },
  
  // 获取视频信息
  async fetchVideoInfo(bvid) {
    try {
      return await BilibiliAPI.getVideoInfo(bvid);
    } catch (error) {
      Logger.error(`获取视频信息失败: ${error.message}`);
      throw error;
    }
  },
  
  // 获取音频流
  async fetchSongStream(bvid, cid) {
    try {
      return await BilibiliAPI.getVideoPlayUrl(bvid, cid);
    } catch (error) {
      Logger.error(`获取音频流失败: ${error.message}`);
      throw error;
    }
  },
  

  // 添加到 PlayerController 对象中
  async getPlaylistsForSong(songId) {
    try {
      // 获取所有歌单歌曲关联
      const allPlaylistSongs = await getAllPlaylistSongs();
      
      // 找出包含指定歌曲的所有关联
      const relevantAssociations = allPlaylistSongs.filter(ps => ps.songId === parseInt(songId));
      
      // 如果没有关联，直接返回空数组
      if (relevantAssociations.length === 0) {
        return { success: true, playlists: [] };
      }
      
      // 获取所有歌单
      const allPlaylists = await getAllPlaylists();
      
      // 筛选出包含该歌曲的歌单
      const songPlaylists = allPlaylists.filter(playlist => 
        relevantAssociations.some(assoc => assoc.playlistId === playlist.playlistId)
      );
      
      return { success: true, playlists: songPlaylists };
    } catch (error) {
      Logger.error(`获取歌曲所属歌单失败: ${error.message}`);
      return { success: false, error: error.message };
    }
  },

  // 添加到 PlayerController 对象中
  async updateSongPlaylists(songId, playlistIds) {
    try {
      songId = parseInt(songId);
      // 首先获取歌曲当前所属的所有歌单关联
      const allPlaylistSongs = await getAllPlaylistSongs();
      const currentAssociations = allPlaylistSongs.filter(ps => ps.songId === songId);
      
      // 找出需要新增的关联
      const toAdd = playlistIds.filter(playlistId => 
        !currentAssociations.some(assoc => assoc.playlistId === playlistId)
      );
      
      // 找出需要删除的关联
      const toRemove = currentAssociations.filter(assoc => 
        !playlistIds.includes(assoc.playlistId)
      );
      
      // 执行删除操作
      for (const assoc of toRemove) {
        await deletePlaylistSong(assoc.playlistId, songId);
      }
      
      // 执行添加操作
      for (const playlistId of toAdd) {
        await addPlaylistSong(playlistId, songId);
      }
      
      return { success: true };
    } catch (error) {
      Logger.error(`更新歌曲所属歌单失败: ${error.message}`);
      return { success: false, error: error.message };
    }
  }
};

// 离屏文档管理器
const OffscreenManager = {
  // 创建离屏文档
  async setup() {
    if (PlayerState.offscreen.hasDocument) {
      // 如果已存在，则检查是否仍然有效
      try {
        const response = await this.sendMessage({ action: "ping" }, false);
        if (response && response.success) {
          Logger.info("复用已存在的离屏文档");
          return; // 已存在并且有效，直接返回
        }
      } catch (e) {
        // 无响应，需要重建
        Logger.warn("离屏文档未响应，尝试重建");
        PlayerState.offscreen.hasDocument = false;
      }
    }

    try {
      // 如果存在旧的文档，先关闭它
      try {
        await chrome.offscreen.closeDocument();
        Logger.info("关闭了已有的离屏文档");
      } catch (error) {
        // 忽略关闭错误
      }

      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: '用于后台播放B站音频，保持播放直到浏览器关闭'
      });
      PlayerState.offscreen.hasDocument = true;
      Logger.info("成功创建离屏文档");
      
      // 初始化离屏文档状态
      await this.initOffscreenState();
    } catch (error) {
      Logger.error(`创建离屏文档失败: ${error.message}`);
      PlayerState.offscreen.hasDocument = false;
      throw error;
    }
  },
  
  // 初始化离屏文档状态
  async initOffscreenState() {
    // 恢复音量和播放状态
    const result = await chrome.storage.local.get(['playerStatus', 'currentSongInfo']);
    if (result.playerStatus && result.playerStatus.volume) {
      this.sendMessage({
        action: "setVolume",
        volume: result.playerStatus.volume
      });
    }
    
    // 如果之前有正在播放的歌曲，并且状态是播放中，则恢复播放
    if (result.currentSongInfo && 
        result.currentSongInfo.songId && 
        result.playerStatus && 
        result.playerStatus.isPlaying) {
      Logger.info("恢复播放上次播放的歌曲");
      PlayerController.playSong(
        result.currentSongInfo.songId, 
        result.playerStatus.currentTime || 0
      );
    }
  },
  
  // 发送消息到离屏文档
  async sendMessage(message, setupIfNeeded = true) {
    if (setupIfNeeded && !PlayerState.offscreen.hasDocument) {
      await this.setup();
    }
    
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        ...message,
        target: "offscreen"
      }, (response) => {
        if (chrome.runtime.lastError) {
          if (setupIfNeeded) {
            // 文档可能丢失，尝试重建
            PlayerState.offscreen.hasDocument = false;
            this.setup()
              .then(() => this.sendMessage(message))
              .then(resolve)
              .catch(reject);
          } else {
            reject(new Error(chrome.runtime.lastError.message));
          }
        } else {
          resolve(response);
        }
      });
    });
  },
  
  // 检查离屏文档状态
  async checkStatus() {
    if (!PlayerState.offscreen.hasDocument) return false;
    
    try {
      const response = await this.sendMessage({ action: "ping" }, false);
      return response && response.success;
    } catch (e) {
      Logger.warn("离屏文档状态检查失败: " + e.message);
      PlayerState.offscreen.hasDocument = false;
      return false;
    }
  }
};

// 日志管理
const Logger = {
  log(message, level = "INFO") {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[${timestamp}] [${level}] ${message}`);
    return {
      source: "background.js",
      logLevel: level,
      timestamp: timestamp,
      log: message
    };
  },
  
  info(message) {
    return this.log(message, "INFO");
  },
  
  error(message) {
    return this.log(message, "ERROR");
  },
  
  warn(message) {
    return this.log(message, "WARNING");
  }
};

// 数据库操作封装
const DatabaseManager = {
  // 保存歌曲
  async saveSong(songInfo, playlistId) {
    try {
      Logger.info(`开始保存歌曲 "${songInfo.songName}" 到歌单 ${playlistId}`);
      const songId = await addSong(songInfo);
      await addPlaylistSong(playlistId, songId);
      Logger.info(`歌曲保存成功，ID: ${songId}`);
      return { success: true, songId };
    } catch (error) {
      Logger.error(`保存歌曲失败: ${error.message}`);
      return { success: false, error: error.message };
    }
  },
  
  // 删除歌曲
  async deleteSong(songId) {
    try {
      await deleteSong(songId);
      return { success: true };
    } catch (error) {
      Logger.error(`删除歌曲失败: ${error.message}`);
      return { success: false, error: error.message };
    }
  }
};

// 初始化
chrome.runtime.onStartup.addListener(() => {
  Logger.info("扩展已启动！");
  // 启动时创建离屏文档
  OffscreenManager.setup().catch(err => {
    Logger.error("启动时创建离屏文档失败: " + err.message);
  });
});

// 设置周期性检查 (每10分钟检查一次离屏文档状态)
setInterval(() => {
  OffscreenManager.checkStatus().then(isAlive => {
    if (!isAlive) {
      Logger.warn("离屏文档已失效，尝试重新创建");
      OffscreenManager.setup().catch(e => {
        Logger.error("重新创建离屏文档失败: " + e.message);
      });
    }
  });
}, 10 * 60 * 1000); // 10分钟

chrome.runtime.onInstalled.addListener(() => {
  // 初始化数据库
  createDB();
  Logger.info("数据库初始化完成！");
  
  // 初始化播放器状态
  PlayerState.init();
  
  // 查看数据库内容
  Promise.all([
    getAllSongs(),
    getAllPlaylists(),
    getAllPlaylistSongs()
  ]).then(([songs, playlists, playlistSongs]) => {
    Logger.info(`数据库状态: ${songs.length} 歌曲, ${playlists.length} 歌单`);
    
    // 添加默认歌单
    createDefaultPlaylists();
  }).catch(error => {
    Logger.error(`数据库查询失败: ${error.message}`);
  });
  
  // 安装后创建离屏文档
  setTimeout(() => {
    OffscreenManager.setup().catch(err => {
      Logger.error("安装后创建离屏文档失败: " + err.message);
    });
  }, 1000); // 延迟1秒，确保其他组件已初始化
});

/**
 * 创建默认歌单
 */
async function createDefaultPlaylists() {
  try {
    // 检查"我喜欢的音乐"歌单是否已存在
    const favoritePlaylist = await getPlaylistByName("我喜欢的音乐");
    
    // 如果不存在，则创建
    if (!favoritePlaylist) {
      const favoriteId = await addPlaylist({
        playlistName: "我喜欢的音乐",
        createTime: new Date().toISOString(),
        description: "我的收藏歌曲"
      });
      Logger.info(`成功创建默认歌单"我喜欢的音乐", ID: ${favoriteId}`);
    }
    
    // 还可以添加更多默认歌单，例如"推荐歌曲"等
  } catch (error) {
    Logger.error(`创建默认歌单失败: ${error.message}`);
  }
}

// 消息处理
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // 日志处理
  if (message.action === "Log") {
    const logData = message.data;
    console.log(`[${logData.timestamp}] [${logData.source}] [${logData.logLevel}]: ${logData.log}`);
    return false;
  }
  
  // 初始化离屏文档
  if (message.action === "popupOpened") {
    OffscreenManager.setup()
      .then(() => sendResponse({ success: true }))
      .catch(() => sendResponse({ success: false }));
    return true;
  }
  
  // 播放控制
  if (message.action === "togglePlay") {
    PlayerController.togglePlay()
      .then(response => sendResponse(response));
    return true;
  }
  
  if (message.action === "prevSong") {
    PlayerController.playPreviousSong()
      .then(response => sendResponse(response));
    return true;
  }
  
  if (message.action === "nextSong") {
    PlayerController.playNextSong()
      .then(response => sendResponse(response));
    return true;
  }
  
  // 播放模式
  if (message.action === "setPlayMode") {
    const result = PlayerController.setPlayMode(message.mode);
    sendResponse(result);
    return false;
  }
  
  if (message.action === "getPlayMode") {
    sendResponse({ success: true, mode: PlayerState.player.playMode });
    return false;
  }
  
  // 歌曲管理
  if (message.action === "saveSong") {
    DatabaseManager.saveSong(message.songInfo, message.playlistId)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (message.action === "getSongsByPlaylistId") {
    getSongsByPlaylistId(message.playlistId)
      .then(songs => sendResponse({ success: true, songs: songs }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  if (message.action === "getPlaylistById") {
    getPlaylistById(message.playlistId)
      .then(playlist => sendResponse({ success: true, playlist: playlist }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (message.action === "getAllPlaylists") {
    getAllPlaylists()
      .then(playlists => sendResponse({ success: true, playlists: playlists }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.action === "deletePlaylist") {
    deletePlaylist(message.playlistId)
      .then(response => sendResponse({ success: true, response: response }))
      .catch(error => {
        console.error("Error deleting playlist:", error);
        sendResponse({ success: false, error: error.message || "删除歌单失败" });
      });
    
    return true;
  }
  
  if (message.action === "getVideoInfo") {
    PlayerController.fetchVideoInfo(message.bvid)
      .then(data => sendResponse({ success: true, data: data }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (message.action === "playSong") {
    PlayerController.playSong(message.songId, message.currentTime)
      .then(response => sendResponse(response))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.action === "getSongById") {
    Logger.info(`获取歌曲信息: ${message.songId}`);
    getSongById(message.songId)
      .then(song => sendResponse({ success: true, song: song }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // 状态管理
  if (message.action === "saveStatus"){
    const playerStatus = {
      volume: message.volume,
      currentTime: message.currentTime,
      isPlaying: message.isPlaying
    };
    chrome.storage.local.set({ playerStatus });
    return false;
  }
  
  // 音频控制
  if (message.action === "seekTo") {
    OffscreenManager.sendMessage({
      action: "seekTo",
      time: message.time
    }).then(response => sendResponse(response));
    return true;
  }
  
  if (message.action === "setVolume") {
    OffscreenManager.sendMessage({
      action: "setVolume",
      volume: message.volume
    }).then(response => sendResponse(response));
    return true;
  }
  
  if (message.action === "getPlayerStatus") {
    OffscreenManager.sendMessage({
      action: "getStatus"
    }).then(response => sendResponse(response));
    return true;
  }
  
  if (message.action === "deleteSong") {
    DatabaseManager.deleteSong(message.songId)
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // 添加检查离屏文档状态的消息处理
  if (message.action === "checkOffscreenStatus") {
    OffscreenManager.checkStatus()
      .then(isAlive => sendResponse({ success: true, isAlive }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // 处理状态更新消息
  if (message.target === "background" && message.action === "status_update") {
    // 将状态转发给popup
    chrome.runtime.sendMessage({
      target: "popup",
      action: "status_update",
      ...message
    });
    return true;
  }
  
  // 处理播放结束
  if (message.action === "songEnded") {
    PlayerController.playNextSong()
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // 获取所有歌曲
  if (message.action === "getAllSongs") {
    getAllSongs()
      .then(songs => sendResponse({ success: true, songs: songs }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // 添加歌曲到歌单
  if (message.action === "addSongToPlaylist") {
    addPlaylistSong(message.playlistId, message.songId)
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  // 歌单
  if (message.action === "addPlaylist") {
    console.log(message.playlist);
    addPlaylist(message.playlist)
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // 设置当前播放列表
  if (message.action === "setCurrentPlaylist") {
    getSongsByPlaylistId(message.playlistId)
      .then(songs => {
        PlayerState.player.currentPlaylist = songs;
        sendResponse({ success: true });
      })
      .catch(error => {
        Logger.error(`设置当前播放列表失败: ${error.message}`);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }
  
  // 获取当前播放列表
  if (message.action === "getCurrentPlaylist") {
    sendResponse({ 
      success: true, 
      playlist: PlayerState.player.currentPlaylist 
    });
    return false;
  }
  
  // 从播放列表中移除歌曲
  if (message.action === "removeFromPlaylist") {
    const songId = message.songId;
    const index = message.index;
    
    // 检查索引是否有效
    if (index >= 0 && index < PlayerState.player.currentPlaylist.length) {
      // 移除指定位置的歌曲
      PlayerState.player.currentPlaylist.splice(index, 1);
      
      // 如果移除的是当前播放的歌曲之前的歌曲，需要更新当前索引
      if (index < PlayerState.player.currentSongIndex) {
        PlayerState.player.currentSongIndex--;
      }
      
      // 如果移除后播放列表为空
      if (PlayerState.player.currentPlaylist.length === 0) {
        PlayerState.player.currentSongIndex = -1;
      }
      
      // 如果当前索引超出范围，重置
      if (PlayerState.player.currentSongIndex >= PlayerState.player.currentPlaylist.length) {
        PlayerState.player.currentSongIndex = PlayerState.player.currentPlaylist.length > 0 ? 0 : -1;
      }
      
      Logger.info(`从播放列表移除歌曲 ID: ${songId}, 索引: ${index}`);
      sendResponse({ success: true });
    } else {
      Logger.error(`从播放列表移除歌曲失败: 无效的索引 ${index}`);
      sendResponse({ success: false, error: "无效的索引" });
    }
    return false;
  }
  
  // 添加歌曲到当前播放列表
  if (message.action === "addToCurrentPlaylist") {
    try {
      const songInfo = message.songInfo;
      
      if (!songInfo || !songInfo.songId) {
        sendResponse({ success: false, error: "无效的歌曲数据" });
        return false;
      }
      
      // 检查是否已存在于播放列表中，避免重复添加
      const exists = PlayerState.player.currentPlaylist.some(song => song.songId === songInfo.songId);
      
      if (exists) {
        Logger.info(`歌曲(ID:${songInfo.songId})已在播放列表中，无需重复添加`);
        sendResponse({ success: true, message: "歌曲已在播放列表中" });
        return false;
      }
      
      // 添加到当前播放列表
      PlayerState.player.currentPlaylist.push(songInfo);
      
      Logger.info(`成功添加歌曲到播放列表: ${songInfo.songName} (ID: ${songInfo.songId})`);
      sendResponse({ success: true });
    } catch (error) {
      Logger.error(`添加歌曲到当前播放列表失败: ${error.message}`);
      sendResponse({ success: false, error: error.message });
    }
    return false;
  }

  if (message.action === "getPlaylistsForSong") {
    if (!message.songId) {
      sendResponse({ success: false, error: "未提供歌曲ID" });
      return true;
    }
    
    PlayerController.getPlaylistsForSong(message.songId)
      .then(response => sendResponse(response))
      .catch(error => {
        console.error("Error getting playlists for song:", error);
        sendResponse({ success: false, error: error.message || "获取歌曲所属歌单失败" });
      });
    
    return true;
  }
  
  if (message.action === "updateSongPlaylists") {
    if (!message.songId || !Array.isArray(message.playlistIds)) {
      sendResponse({ success: false, error: "参数无效" });
      return true;
    }
    
    PlayerController.updateSongPlaylists(message.songId, message.playlistIds)
      .then(response => sendResponse(response))
      .catch(error => {
        console.error("Error updating song playlists:", error);
        sendResponse({ success: false, error: error.message || "更新歌曲所属歌单失败" });
      });
    
    return true;
  }
  
  return false;
});