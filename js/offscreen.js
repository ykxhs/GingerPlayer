/**
 * GingerPlayer 离屏音频播放器
 * 负责实际的音频播放和状态报告
 */

// 音频播放器状态
const PlayerState = {
  audioPlayer: document.getElementById('audioPlayer'),
  songStartTime: 0,
  songEndTime: 0,
  isPlaying: false,
  updateTimer: null,
  heartbeatTimer: null,
  retryCount: 0,
  maxRetries: 3,
  
  init() {
    // 初始化音频播放器
    this.audioPlayer.volume = 0.7; // 默认音量
    this.setupEventListeners();
    this.updateTimer = setInterval(() => this.saveStatus(), 1000);
    
    // 添加心跳检测，每60秒向background发送一次心跳
    this.heartbeatTimer = setInterval(() => {
      chrome.runtime.sendMessage({
        target: "background",
        action: "heartbeat",
        status: this.getStatus()
      }).catch(err => {
        console.warn("心跳发送失败，可能是background服务已经停止");
      });
    }, 60000);
    
    console.log("离屏播放器初始化完成");
    return this;
  },
  
  setupEventListeners() {
    // 错误处理
    this.audioPlayer.addEventListener('error', this.handleError.bind(this));
    
    // 播放结束处理
    this.audioPlayer.addEventListener('ended', this.handlePlaybackEnded.bind(this));
    
    // 添加加载错误处理
    this.audioPlayer.addEventListener('stalled', this.handlePlaybackStalled.bind(this));
    this.audioPlayer.addEventListener('suspend', this.handlePlaybackSuspend.bind(this));
    this.audioPlayer.addEventListener('waiting', this.handlePlaybackWaiting.bind(this));
    
    // 开始预加载
    this.audioPlayer.load();
  },
  
  // 错误处理函数
  handleError(e) {
    const errorMsg = this.audioPlayer.error ? this.audioPlayer.error.message : '未知错误';
    console.error(`音频播放错误: ${errorMsg}`, this.audioPlayer.error);
    
    // 通知后台错误情况
    chrome.runtime.sendMessage({
      target: "background",
      action: "status_update",
      error: errorMsg,
      isPlaying: false
    });
    
    // 如果有URL，尝试重试几次
    if (this.audioPlayer.src && this.retryCount < this.maxRetries) {
      console.log(`尝试重新加载音频 (${++this.retryCount}/${this.maxRetries})`);
      setTimeout(() => {
        // 重置并重新加载
        const currentSrc = this.audioPlayer.src;
        const currentTime = this.audioPlayer.currentTime;
        this.audioPlayer.src = '';
        this.audioPlayer.load();
        this.audioPlayer.src = currentSrc;
        this.audioPlayer.load();
        this.audioPlayer.currentTime = currentTime;
        this.audioPlayer.play().catch(e => console.error("重试播放失败:", e));
      }, 3000); // 3秒后重试
    } else {
      // 重试次数用完或无法重试
      this.retryCount = 0;
    }
  },
  
  // 播放停滞处理
  handlePlaybackStalled() {
    console.warn("播放停滞，可能是网络问题");
    // 通知状态但不执行操作，播放器会自动重试
  },
  
  // 播放暂停处理
  handlePlaybackSuspend() {
    console.log("播放器暂停加载更多数据，这通常是正常的");
    // 这是正常情况，不需要特别处理
  },
  
  // 播放等待处理
  handlePlaybackWaiting() {
    console.log("播放器正在等待更多数据");
    // 通知进度但不执行操作，播放器会自动继续
  },
  
  // 播放结束处理函数
  handlePlaybackEnded() {
    console.log("音频播放自然结束");
    this.pauseAudio();
    this.retryCount = 0; // 重置重试计数器
    
    // 通知后台进行下一首播放
    chrome.runtime.sendMessage({
      action: "songEnded"
    });
  },
  
  // 播放音频
  playAudio(playSongInfo, currentTime) {
    console.log("播放:", playSongInfo.songUrl);
    this.retryCount = 0; // 重置重试计数
    
    this.audioPlayer.src = playSongInfo.songUrl;
    this.songStartTime = playSongInfo.startTime || 0;
    this.songEndTime = playSongInfo.endTime || 0;

    const adjustedCurrentTime = currentTime || 0;
    this.audioPlayer.currentTime = adjustedCurrentTime;
    this.audioPlayer.crossOrigin = "anonymous";

    this.audioPlayer.play().then(() => {
      this.isPlaying = true;
      this.saveStatus();
    }).catch(error => {
      console.error(`播放失败: ${error.message}`);
      this.isPlaying = false;
      this.saveStatus();
      
      // 如果是用户交互问题，尝试自动重试
      if (error.name === "NotAllowedError") {
        console.log("尝试静默恢复播放...");
        setTimeout(() => {
          this.audioPlayer.play().catch(e => 
            console.error("静默恢复播放失败:", e)
          );
        }, 1000);
      }
    });
  },
  
  // 暂停音频
  pauseAudio() {
    console.log("请求暂停音频");
    this.audioPlayer.pause();
    this.isPlaying = false;
    this.saveStatus();
  },
  
  // 跳转到指定时间
  seekTo(timeSeconds) {
    const seekTime = Math.max(0, Math.min(this.songEndTime - this.songStartTime, parseFloat(timeSeconds)));
    console.log(`跳转到 ${seekTime}s`);
    this.audioPlayer.currentTime = seekTime;
    this.saveStatus();
  },
  
  // 设置音量
  setVolume(volume) {
    const vol = Math.max(0, Math.min(1, parseFloat(volume)));
    console.log(`设置音量为 ${vol}`);
    this.audioPlayer.volume = vol;
    this.saveStatus();
  },
  
  // 保存并发送播放状态
  saveStatus() {
    // 检查是否到达结束时间
    if (this.isPlaying && this.audioPlayer.currentTime >= this.songEndTime - this.songStartTime) {
      this.pauseAudio();
      // 通知后台进行下一首播放
      chrome.runtime.sendMessage({
        action: "songEnded"
      });
      return;
    }
    
    // 构建状态对象
    const status = {
      isPlaying: this.isPlaying,
      currentTime: this.audioPlayer.currentTime,
      duration: this.songEndTime - this.songStartTime,
      volume: this.audioPlayer.volume,
      // 添加格式化时间供UI显示
      formattedCurrentTime: secondsToTime(this.audioPlayer.currentTime),
      formattedDuration: secondsToTime(this.songEndTime - this.songStartTime)
    };
    
    // 发送到后台
    chrome.runtime.sendMessage({
      target: "background",
      action: "saveStatus",
      ...status
    }).catch(err => {
      console.warn("状态发送失败，可能是background服务已经停止");
    });
    
    // 同时发送给popup
    chrome.runtime.sendMessage({
      target: "background",
      action: "status_update",
      ...status
    }).catch(err => {
      // 忽略这个错误，因为popup可能已关闭
    });
  },
  
  // 获取当前状态
  getStatus() {
    return {
      success: true,
      currentTime: this.audioPlayer.currentTime,
      duration: this.songEndTime - this.songStartTime,
      volume: this.audioPlayer.volume,
      isPlaying: this.isPlaying,
      formattedCurrentTime: secondsToTime(this.audioPlayer.currentTime),
      formattedDuration: secondsToTime(this.songEndTime - this.songStartTime)
    };
  },
  
  // 清理资源
  cleanup() {
    if (this.updateTimer) {
      clearInterval(this.updateTimer);
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }
    if (this.audioPlayer) {
      this.audioPlayer.pause();
      this.audioPlayer.src = '';
      this.audioPlayer.load();
    }
    console.log("离屏播放器资源已清理");
  }
};

// 初始化播放器
const player = PlayerState.init();

// 监听页面卸载事件
window.addEventListener('beforeunload', () => {
  player.cleanup();
});

// 消息监听处理
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== "offscreen") return false;

  console.log("离屏文档收到消息:", message);

  switch (message.action) {
    case "play":
      player.playAudio(message.playSongInfo, message.currentTime);
      sendResponse({ success: true, status: "playing", volume: player.audioPlayer.volume });
      break;

    case "pause":
      player.pauseAudio();
      sendResponse({ success: true, status: "paused" });
      break;

    case "seekTo":
      player.seekTo(message.time);
      sendResponse({ success: true });
      break;

    case "setVolume":
      player.setVolume(message.volume);
      sendResponse({ success: true });
      break;

    case "getStatus":
      sendResponse(player.getStatus());
      break;
      
    case "ping":
      // 添加心跳检测响应
      sendResponse({ success: true, timestamp: Date.now() });
      break;
      
    default:
      sendResponse({ success: false, error: "未知操作" });
      break;
  }

  return true;
});

console.log("离屏音频播放器已初始化");