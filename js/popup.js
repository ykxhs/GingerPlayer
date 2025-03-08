/**
 * GingerPlayer 弹出窗口交互脚本
 * 处理用户界面交互和播放控制
 */

document.addEventListener('DOMContentLoaded', function () {
    /**
     * UI元素集合 - 统一管理所有DOM元素引用
     */
    const UI = {
        // 当前播放信息
        currentSongName: document.getElementById('currentSongName'),
        currentSinger: document.getElementById('currentSinger'),
        
        // 视频信息
        videoTitle: document.getElementById('videoTitle'),
        videoAuthor: document.getElementById('videoAuthor').querySelector('span'),
        videoInfoSection: document.getElementById('videoInfo'),
        
        // 表单输入
        saveSongBtn: document.getElementById('saveSongBtn'),
        startTimeInput: document.getElementById('startTime'),
        endTimeInput: document.getElementById('endTime'),
        singerInput: document.getElementById('singer'),
        songNameInput: document.getElementById('songName'),
        
        // 歌单相关
        playlistSelect: document.getElementById('playlistSelect'),
        playlistSearch: document.getElementById('playlistSearch'),
        songDisplay: document.getElementById('songDisplay'),
        
        // 播放控制
        playBtn: document.getElementById('playBtn'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn'),
        progressBar: document.getElementById('progressBar'),
        progressContainer: document.getElementById('progressContainer'),
        currentTimeDisplay: document.getElementById('currentTime'),
        totalTimeDisplay: document.getElementById('totalTime'),
        volumeSlider: document.getElementById('volumeSlider'),
    };
    
    /**
     * 应用状态管理对象
     */
    const State = {
        currentPlaylist: [],
        currentSongInfo: null,
        updateTimer: null,
        videoData: null,
        songTotalTime: 0,
        isDragging: false,
        searchQuery: ''
    };
    
    /**
     * 日志模块 - 发送日志到后台
     */
    const Logger = {
        log(message, logLevel = "INFO") {
            const timestamp = new Date().toLocaleTimeString();
            const logData = {
                source: "popup.js",
                logLevel: logLevel,
                timestamp: timestamp,
                log: message,
            };
            chrome.runtime.sendMessage({ action: "Log", data: logData });
            
            // 在控制台也显示日志
            console.log(`[${timestamp}] [${logLevel}] ${message}`);
            
            return logData;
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
    
    /**
     * 错误处理模块
     */
    const ErrorHandler = {
        // 处理API响应错误
        handleResponseError(response, defaultMessage) {
            if (!response) {
                Logger.error(`${defaultMessage}: 没有收到响应`);
                return defaultMessage;
            }
            
            if (!response.success) {
                const errorMsg = response.error || '未知错误';
                Logger.error(`${defaultMessage}: ${errorMsg}`);
                return `${defaultMessage}: ${errorMsg}`;
            }
            
            return null; // 没有错误
        },
        
        // 显示错误提示
        showErrorToast(message) {
            // 创建toast元素
            const toast = document.createElement('div');
            toast.className = 'error-toast';
            toast.textContent = message;
            
            document.body.appendChild(toast);
            
            // 淡出效果
            setTimeout(() => {
                toast.classList.add('show');
                
                // 3秒后移除
                setTimeout(() => {
                    toast.classList.remove('show');
                    setTimeout(() => {
                        document.body.removeChild(toast);
                    }, 300);
                }, 3000);
            }, 10);
        },
        
        // 显示成功提示
        showSuccessToast(message) {
            // 创建toast元素
            const toast = document.createElement('div');
            toast.className = 'success-toast';
            toast.textContent = message;
            
            document.body.appendChild(toast);
            
            // 淡出效果
            setTimeout(() => {
                toast.classList.add('show');
                
                // 2秒后移除
                setTimeout(() => {
                    toast.classList.remove('show');
                    setTimeout(() => {
                        document.body.removeChild(toast);
                    }, 300);
                }, 2000);
            }, 10);
        }
    };

    /**
     * 播放器控制模块
     */
    const PlayerController = {
        // 初始化播放器
        init() {
            this.setupEventListeners();
            this.setupPlayModeButton();
            this.requestInitialState();
        },
        
        // 设置播放模式按钮
        setupPlayModeButton() {
            const playModeBtn = document.createElement('button');
            playModeBtn.id = 'playModeBtn';
            playModeBtn.className = 'control-btn';
            playModeBtn.innerHTML = '<i class="fa-solid fa-repeat"></i>';
            playModeBtn.title = '播放模式：顺序播放';
            
            // 将播放模式按钮插入到控制按钮区域
            const controlsButtons = document.querySelector('.controls-buttons');
            controlsButtons.insertBefore(playModeBtn, controlsButtons.children[3]);
            
            // 添加播放模式切换事件
            playModeBtn.addEventListener('click', () => this.togglePlayMode(playModeBtn));
        },
        
        // 设置事件监听器
        setupEventListeners() {
            // 播放控制事件
            UI.playBtn.addEventListener('click', () => this.togglePlay());
            UI.prevBtn.addEventListener('click', () => this.playPrevious());
            UI.nextBtn.addEventListener('click', () => this.playNext());
            UI.volumeSlider.addEventListener('input', e => this.setVolume(parseFloat(e.target.value)));
            
            // 进度条控制
            UI.progressContainer.addEventListener('mousedown', e => this.startDragging(e));
            document.addEventListener('mousemove', e => this.handleDrag(e));
            document.addEventListener('mouseup', e => this.stopDragging(e));
            
            // 保存歌曲按钮
            UI.saveSongBtn.addEventListener('click', () => this.saveSong());
            
            // 歌单选择器
            UI.playlistSelect.addEventListener('change', () => {
                const selectedPlaylistId = parseInt(UI.playlistSelect.value, 10);
                this.loadSongsFromPlaylist(selectedPlaylistId);
            });
            
            // 搜索功能
            UI.playlistSearch.addEventListener('input', e => this.searchSongs(e.target.value));
            
            // 监听后台状态更新
            chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
                if (message.target === "popup" && message.action === "status_update") {
                    this.updatePlayerWithStatus(message);
                }
            });
        },
        
        // 请求初始状态
        requestInitialState() {
            chrome.runtime.sendMessage({ action: "popupOpened" }, (response) => {
                this.updatePages();
                State.updateTimer = setInterval(() => this.updatePlayerDynamicStatus(), 1000);
            });
            
            // 检查当前标签是否是B站视频页面
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0] && tabs[0].url.includes('bilibili.com/video/')) {
                    const match = tabs[0].url.match(/\/video\/([a-zA-Z0-9]+)/);
                    if (match && match[1]) {
                        this.fetchVideoInfoAndInit(match[1]);
                    }
                }
            });
        },
        
        // 更新所有页面元素
        updatePages() {
            chrome.storage.local.get('currentSongInfo', result => {
                State.currentSongInfo = result.currentSongInfo;
                if (State.currentSongInfo) {
                    // 添加日志以便调试
                    Logger.info(`更新当前歌曲信息: ${State.currentSongInfo.songName} - ${State.currentSongInfo.singer}`);
                    
                    UI.currentSongName.textContent = State.currentSongInfo.songName || "未知歌曲";
                    UI.currentSinger.textContent = State.currentSongInfo.singer || "未知歌手";
                    this.updatePlayerDynamicStatus();
                    this.updatePlayerStaticStatus();
                    State.songTotalTime = (State.currentSongInfo.endTime || 0) - (State.currentSongInfo.startTime || 0);
                    UI.totalTimeDisplay.textContent = Utils.secondsToTime(State.songTotalTime);
                }
            });
            
            // 获取所有歌单并初始化界面
            chrome.runtime.sendMessage({ action: "getAllPlaylists" }, response => {
                if (response.success && response.data.length > 0) {
                    const playlists = response.data;
                    this.populatePlaylists(playlists);
                    // 默认渲染第一个歌单
                    this.loadSongsFromPlaylist(playlists[0].playlistId);
                } else {
                    Logger.error('获取歌单失败:' + (response.error || '没有可用歌单'));
                }
            });
            
            // 初始化播放模式按钮
            chrome.runtime.sendMessage({ action: "getPlayMode" }, response => {
                if (response && response.success) {
                    this.updatePlayModeButton(document.getElementById('playModeBtn'), response.mode);
                }
            });
        },
        
        // 切换播放/暂停
        togglePlay() {
            chrome.runtime.sendMessage({ action: "togglePlay" }, response => {
                const error = ErrorHandler.handleResponseError(response, "播放操作失败");
                
                if (!error) {
                    this.updatePlayerStaticStatus();
                } else {
                    ErrorHandler.showErrorToast(error);
                }
            });
        },
        
        // 播放上一首
        playPrevious() {
            chrome.runtime.sendMessage({ action: "prevSong" }, response => {
                const error = ErrorHandler.handleResponseError(response, "上一首播放失败");
                
                if (!error) {
                    Logger.info("播放上一首");
                    // 添加更新界面的调用
                    this.updatePages();
                } else {
                    ErrorHandler.showErrorToast(error);
                }
            });
        },
        
        // 播放下一首
        playNext() {
            chrome.runtime.sendMessage({ action: "nextSong" }, response => {
                const error = ErrorHandler.handleResponseError(response, "下一首播放失败");
                
                if (!error) {
                    Logger.info("播放下一首");
                    // 添加更新界面的调用
                    this.updatePages();
                } else {
                    ErrorHandler.showErrorToast(error);
                }
            });
        },
        
        // 设置音量
        setVolume(volume) {
            chrome.runtime.sendMessage({ 
                action: "setVolume", 
                volume: volume 
            }, response => {
                if (!response || !response.success) {
                    Logger.error(`音量设置失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 开始拖动进度条
        startDragging(e) {
            State.isDragging = true;
            this.updateSeekPosition(e);
        },
        
        // 拖动进度条时更新位置
        handleDrag(e) {
            if (State.isDragging) {
                this.updateSeekPosition(e);
            }
        },
        
        // 停止拖动并设置新的播放位置
        stopDragging(e) {
            if (State.isDragging) {
                State.isDragging = false;
                
                // 计算最终位置
                const rect = UI.progressContainer.getBoundingClientRect();
                const position = (e.clientX - rect.left) / rect.width;
                const seekTime = Math.max(0, Math.min(State.songTotalTime, position * State.songTotalTime));
                
                // 发送到后台
                chrome.runtime.sendMessage({
                    action: "seekTo",
                    time: seekTime
                }, response => {
                    if (!response || !response.success) {
                        Logger.error(`进度条拖动失败: ${response ? response.error : '未知错误'}`);
                    }
                });
            }
        },
        
        // 更新拖动位置
        updateSeekPosition(e) {
            if (!State.songTotalTime) return;
            
            const rect = UI.progressContainer.getBoundingClientRect();
            const position = (e.clientX - rect.left) / rect.width;
            const seekTime = Math.max(0, Math.min(State.songTotalTime, position * State.songTotalTime));
            
            // 更新进度条显示
            const percentage = (seekTime / State.songTotalTime) * 100;
            UI.progressBar.style.width = `${percentage}%`;
            UI.currentTimeDisplay.textContent = Utils.secondsToTime(seekTime);
        },
        
        // 切换播放模式
        togglePlayMode(playModeBtn) {
            chrome.runtime.sendMessage({ action: "getPlayMode" }, response => {
                if (response && response.success) {
                    let nextMode;
                    switch(response.mode) {
                        case 'sequence': nextMode = 'random'; break;
                        case 'random': nextMode = 'single'; break;
                        default: nextMode = 'sequence'; break;
                    }
                    
                    chrome.runtime.sendMessage({ 
                        action: "setPlayMode", 
                        mode: nextMode 
                    }, modeResponse => {
                        if (modeResponse && modeResponse.success) {
                            this.updatePlayModeButton(playModeBtn, nextMode);
                        }
                    });
                }
            });
        },
        
        // 更新播放模式按钮
        updatePlayModeButton(playModeBtn, mode) {
            switch(mode) {
                case 'sequence':
                    playModeBtn.innerHTML = '<i class="fa-solid fa-repeat"></i>';
                    playModeBtn.title = '播放模式：顺序播放';
                    break;
                case 'random':
                    playModeBtn.innerHTML = '<i class="fa-solid fa-random"></i>';
                    playModeBtn.title = '播放模式：随机播放';
                    break;
                case 'single':
                    playModeBtn.innerHTML = '<i class="fa-solid fa-repeat-1"></i>';
                    playModeBtn.title = '播放模式：单曲循环';
                    break;
            }
        },
        
        // 动态更新播放状态（进度条等）
        updatePlayerDynamicStatus() {
            chrome.storage.local.get('playerStatus', result => {
                if (result.playerStatus) {
                    const current = result.playerStatus.currentTime || 0;
                    const percentage = State.songTotalTime ? (current / State.songTotalTime) * 100 : 0;
                    
                    // 如果不在拖动中才更新进度条
                    if (!State.isDragging) {
                        UI.progressBar.style.width = `${percentage}%`;
                        UI.currentTimeDisplay.textContent = Utils.secondsToTime(current);
                    }
                }
            });
        },
        
        // 更新播放器静态状态（播放/暂停按钮等）
        updatePlayerStaticStatus() {
            chrome.storage.local.get('playerStatus', result => {
                if (result.playerStatus) {
                    const isPlaying = result.playerStatus.isPlaying;
                    Logger.info(`播放状态: ${isPlaying ? '播放中' : '已暂停'}`);
                    
                    if (isPlaying) {
                        UI.playBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
                        UI.playBtn.setAttribute('title', '暂停');
                    } else {
                        UI.playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
                        UI.playBtn.setAttribute('title', '播放');
                    }
                    
                    UI.volumeSlider.value = result.playerStatus.volume || 0.7;
                }
            });
        },
        
        // 更新播放器状态显示
        updatePlayerWithStatus(status) {
            if (!status) return;
            
            // 更新进度条和时间显示
            if (status.duration) {
                State.songTotalTime = status.duration;
                UI.totalTimeDisplay.textContent = Utils.secondsToTime(State.songTotalTime);
                
                const percentage = (status.currentTime / State.songTotalTime) * 100;
                UI.progressBar.style.width = `${percentage}%`;
                UI.currentTimeDisplay.textContent = Utils.secondsToTime(status.currentTime);
            }
            
            // 更新播放/暂停按钮
            if (status.isPlaying !== undefined) {
                if (status.isPlaying) {
                    UI.playBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
                    UI.playBtn.setAttribute('title', '暂停');
                } else {
                    UI.playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
                    UI.playBtn.setAttribute('title', '播放');
                }
            }
            
            // 更新音量滑块
            if (status.volume !== undefined) {
                UI.volumeSlider.value = status.volume;
            }
        },
        
        // 加载特定播放列表的歌曲
        loadSongsFromPlaylist(playlistId) {
            chrome.runtime.sendMessage({ 
                action: "getSongsByPlaylistId", 
                playlistId: playlistId 
            }, response => {
                if (response.success) {
                    State.currentPlaylist = response.songs;
                    this.updateSongDisplay(response.songs);
                } else {
                    Logger.error(`获取歌单中的歌曲失败: ${response.error || '未知错误'}`);
                    this.updateSongDisplay([]);
                }
            });
        },
        
        // 获取并初始化视频信息
        async fetchVideoInfoAndInit(bvid) {
            try {
                Logger.info(`正在获取视频信息: ${bvid}`);
                State.videoData = await VideoAPI.fetchVideoInfo(bvid);
                
                // 更新界面
                UI.videoTitle.textContent = State.videoData.title;
                UI.videoAuthor.textContent = State.videoData.owner.name;
                UI.videoInfoSection.classList.remove('hidden');
                
                Logger.info(`获取视频信息成功!`);
                if (!UI.startTimeInput.value) {
                    UI.startTimeInput.value = Utils.secondsToTime(0);
                }
                if (!UI.endTimeInput.value) {
                    UI.endTimeInput.value = Utils.secondsToTime(State.videoData.duration);
                }
                // 填充默认的歌曲名和歌手信息
                if (!UI.songNameInput.value) {
                    UI.songNameInput.value = State.videoData.title;
                }
                if (!UI.singerInput.value) {
                    UI.singerInput.value = State.videoData.owner.name;
                }
            } catch (error) {
                Logger.error(`获取视频信息失败: ${error.message}`);
                ErrorHandler.showErrorToast(`获取视频信息失败: ${error.message}`);
            }
        },
        
        // 保存歌曲
        saveSong() {
            if (!State.videoData) {
                ErrorHandler.showErrorToast("没有视频信息，无法保存歌曲");
                return;
            }
            
            const songName = UI.songNameInput.value || State.videoData.title;
            const singer = UI.singerInput.value || State.videoData.owner.name;
            const playlistId = parseInt(UI.playlistSelect.value, 10);
            
            // 验证开始和结束时间
            const startTime = Utils.timeToSeconds(UI.startTimeInput.value);
            const endTime = Utils.timeToSeconds(UI.endTimeInput.value);
            
            if (isNaN(startTime) || isNaN(endTime)) {
                ErrorHandler.showErrorToast("时间格式错误，请使用 mm:ss 格式");
                return;
            }
            
            if (endTime <= startTime) {
                ErrorHandler.showErrorToast("结束时间必须大于开始时间");
                return;
            }
            
            if (endTime > State.videoData.duration) {
                ErrorHandler.showErrorToast(`结束时间不能超过视频总时长 ${Utils.secondsToTime(State.videoData.duration)}`);
                return;
            }
            
            Logger.info(`保存歌曲: ${songName} - ${singer} 到歌单ID: ${playlistId}`);
            
            chrome.runtime.sendMessage({
                action: "saveSong",
                songInfo: {
                    songName: songName,
                    bvid: State.videoData.bvid,
                    cid: State.videoData.cid,
                    singer: singer,
                    startTime: startTime,
                    endTime: endTime,
                    songStatus: 1
                },
                playlistId: playlistId
            }, response => {
                const error = ErrorHandler.handleResponseError(response, "歌曲保存失败");
                
                if (!error) {
                    ErrorHandler.showSuccessToast("歌曲已保存到歌单！");
                    this.loadSongsFromPlaylist(playlistId);
                    
                    // 清空表单，为下一次添加做准备
                    if (!State.videoData) return;  // 确保有视频数据
                    UI.startTimeInput.value = Utils.secondsToTime(0);
                    UI.endTimeInput.value = Utils.secondsToTime(State.videoData.duration);
                    UI.songNameInput.value = State.videoData.title;
                    UI.singerInput.value = State.videoData.owner.name;
                } else {
                    ErrorHandler.showErrorToast(error);
                }
            });
        },
        
        // 填充歌单下拉框
        populatePlaylists(playlists) {
            UI.playlistSelect.innerHTML = '';  // 清空现有选项
            playlists.forEach(playlist => {
                const option = document.createElement('option');
                option.value = playlist.playlistId;
                option.textContent = playlist.playlistName;
                UI.playlistSelect.appendChild(option);
            });
        },
        
        // 更新歌曲显示列表
        updateSongDisplay(songs) {
            const tbody = UI.songDisplay.querySelector('tbody') || UI.songDisplay;
            tbody.innerHTML = '';
            
            // 如果有搜索查询，过滤歌曲
            if (State.searchQuery) {
                const query = State.searchQuery.toLowerCase();
                songs = songs.filter(song => 
                    song.songName.toLowerCase().includes(query) ||
                    song.singer.toLowerCase().includes(query)
                );
            }
            
            // 显示无歌曲提示
            if (songs.length === 0) {
                const row = document.createElement('tr');
                row.innerHTML = '<td colspan="5" style="text-align:center;">' +
                    (State.searchQuery ? '没有找到匹配的歌曲' : '歌单中没有歌曲') + 
                    '</td>';
                tbody.appendChild(row);
                return;
            }
            
            // 添加歌曲行
            songs.forEach(song => {
                const row = this.createSongRow(song);
                tbody.appendChild(row);
            });
        },
        
        // 创建单个歌曲行
        createSongRow(song) {
            const row = document.createElement('tr');
            const duration = Utils.secondsToTime((song.endTime || 0) - (song.startTime || 0));
            
            let statusText = '可播放';
            if (song.songStatus === 2) statusText = '已下载';
            else if (song.songStatus === 0) statusText = '不可用';
            
            row.innerHTML = `
                <td title="${song.songName}">${song.songName}</td>
                <td title="${song.singer}">${song.singer}</td>
                <td>${duration}</td>
                <td class="status">${statusText}</td>
                <td>
                    <div class="song-actions">
                        <button class="action-btn play" title="播放" data-song-id="${song.songId}">
                            <i class="fa-solid fa-play"></i>
                        </button>
                        <button class="action-btn delete" title="删除" data-song-id="${song.songId}">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </td>
            `;
            
            // 为播放按钮添加点击事件
            const playBtn = row.querySelector('.play');
            playBtn.addEventListener('click', () => this.playSong(parseInt(playBtn.getAttribute('data-song-id'), 10)));
            
            // 为删除按钮添加点击事件
            const deleteBtn = row.querySelector('.delete');
            deleteBtn.addEventListener('click', () => this.deleteSong(parseInt(deleteBtn.getAttribute('data-song-id'), 10)));
            
            return row;
        },
        
        // 播放歌曲
        playSong(songId) {
            chrome.runtime.sendMessage({ 
                action: "playSong", 
                songId: songId,
                currentTime: 0
            }, response => {
                if (response && response.success) {
                    Logger.info(`开始播放歌曲`);
                    this.updatePages();
                } else {
                    Logger.error(`播放歌曲失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 删除歌曲
        deleteSong(songId) {
            if (!confirm('确定要删除这首歌曲吗？')) return;
            
            chrome.runtime.sendMessage({ 
                action: "deleteSong", 
                songId: songId 
            }, response => {
                if (response && response.success) {
                    Logger.info(`歌曲已删除`);
                    // 刷新当前歌单
                    this.loadSongsFromPlaylist(parseInt(UI.playlistSelect.value, 10));
                } else {
                    Logger.error(`删除歌曲失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 搜索歌曲
        searchSongs(query) {
            State.searchQuery = query.trim();
            this.updateSongDisplay(State.currentPlaylist);
        }
    };
    
    /**
     * 视频API操作模块
     */
    const VideoAPI = {
        // 获取视频信息
        async fetchVideoInfo(bvid) {
            return new Promise((resolve, reject) => {
                chrome.runtime.sendMessage(
                    { action: "getVideoInfo", bvid: bvid },
                    response => {
                        if (response && response.success) {
                            resolve(response.data);
                        } else {
                            reject(new Error(response ? response.error : "获取视频信息失败"));
                        }
                    }
                );
            });
        }
    };
    
    /**
     * 工具函数集
     */
    const Utils = {
        // 时间格式转换为秒
        timeToSeconds(timeStr) {
            if (!timeStr) return 0;
            
            const parts = timeStr.split(':');
            if (parts.length === 2) {
                return parseInt(parts[0]) * 60 + parseFloat(parts[1]);
            } else if (parts.length === 3) {
                return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
            }
            
            return parseFloat(timeStr);
        },
        
        // 秒转换为时间格式
        secondsToTime(seconds) {
            seconds = Math.floor(seconds);
            const minutes = Math.floor(seconds / 60);
            seconds = seconds % 60;
            return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        }
    };
    
    // 初始化播放器控制
    PlayerController.init();
    
    // 选项卡切换功能
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');
    
    // 为每个选项卡按钮添加点击事件
    tabButtons.forEach(button => {
        button.addEventListener('click', function() {
            // 移除所有活动类
            tabButtons.forEach(btn => btn.classList.remove('active'));
            tabPanes.forEach(pane => pane.classList.remove('active'));
            
            // 为当前点击的按钮和对应的面板添加活动类
            button.classList.add('active');
            const tabId = button.getAttribute('data-tab');
            document.getElementById(tabId).classList.add('active');
        });
    });
    
    // 当点击播放列表按钮时切换到歌单选项卡
    const playlistBtn = document.getElementById('playlistBtn');
    if (playlistBtn) {
        playlistBtn.addEventListener('click', function() {
            // 找到歌单选项卡按钮并触发点击
            const playlistTabBtn = document.querySelector('[data-tab="playlist-tab"]');
            if (playlistTabBtn) {
                playlistTabBtn.click();
            }
        });
    }
});

