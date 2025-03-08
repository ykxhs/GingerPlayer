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
        playlistSelect: document.getElementById('playlistSelect'), // 添加歌单选择器
        
        // 播放控制
        playBtn: document.getElementById('playBtn'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn'),
        progressBar: document.getElementById('progressBar'),
        progressContainer: document.getElementById('progressContainer'),
        currentTimeDisplay: document.getElementById('currentTime'),
        totalTimeDisplay: document.getElementById('totalTime'),
        volumeSlider: document.getElementById('volumeSlider'),
        
        // 播放列表相关
        playlistBtn: document.getElementById('playlistBtn'),
        currentPlaylistPanel: document.getElementById('currentPlaylistPanel'),
        closePlaylistBtn: document.getElementById('closePlaylistBtn'),
        currentPlaylistItems: document.getElementById('currentPlaylistItems'),
        playlistEmptyMsg: document.getElementById('playlistEmptyMsg'),
        
        // 选项卡导航
        tabButtons: document.querySelectorAll('.tab-btn'),
        tabPanes: document.querySelectorAll('.tab-pane'),

        // 搜索相关
        searchInput: document.getElementById('searchInput'),
        searchBtn: document.getElementById('searchBtn'),
        searchResults: document.getElementById('searchResults'),
        resultsList: document.getElementById('resultsList'),
        searchTypeSelect: document.getElementById('searchTypeSelect'), // 新增：搜索类型选择器
        songSearchResults: document.getElementById('songSearchResults'), // 新增：歌曲搜索结果容器
        playlistSearchResults: document.getElementById('playlistSearchResults'), // 新增：歌单搜索结果容器
        playlistResultsList: document.getElementById('playlistResultsList'), // 新增：歌单搜索结果列表
        searchPanel: document.getElementById('searchPanel'), // 搜索面板
        closeSearchBtn: document.getElementById('closeSearchBtn'), // 关闭搜索面板按钮
        performSearchBtn: document.getElementById('performSearchBtn') // 执行搜索按钮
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
        searchResults: [],
        allSongs: [],
        allPlaylists: [], // 新增：所有歌单
        playlistVisible: false, // 新增：控制播放列表面板显示状态
        searchPanelVisible: false // 控制搜索面板显示状态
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
            this.setupTabNavigation();
            this.setupSearchFunction();
            this.setupPlaylistPanel(); // 添加播放列表面板初始化
            this.setupSearchPanel(); // 添加搜索面板初始化
            this.requestInitialState();
            this.loadPlaylists();
            this.loadAllSongs();
            // this.loadAllPlaylists(); // 新增：加载所有歌单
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
            
            // 监听后台状态更新
            chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
                if (message.target === "popup" && message.action === "status_update") {
                    this.updatePlayerWithStatus(message);
                }
            });
        },
        
        // 设置选项卡导航
        setupTabNavigation() {
            // 为所有的选项卡按钮添加点击事件
            UI.tabButtons.forEach(button => {
                button.addEventListener('click', () => {
                    const tabId = button.getAttribute('data-tab');
                    this.switchTab(tabId);
                });
            });
            
            // 初始化默认选项卡
            const activeTab = document.querySelector('.tab-btn.active');
            if (activeTab) {
                const tabId = activeTab.getAttribute('data-tab');
                this.switchTab(tabId);
            }
        },
        
        // 切换选项卡
        switchTab(tabId) {
            Logger.info(`切换到选项卡: ${tabId}`);
            
            // 更新按钮状态
            UI.tabButtons.forEach(btn => {
                if (btn.getAttribute('data-tab') === tabId) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            });
            
            // 更新内容区域
            UI.tabPanes.forEach(pane => {
                if (pane.id === tabId) {
                    pane.classList.add('active');
                } else {
                    pane.classList.remove('active');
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
                    UI.totalTimeDisplay.textContent = secondsToTime(State.songTotalTime);
                    
                    // 如果播放列表面板可见，更新播放列表高亮
                    if (State.playlistVisible) {
                        this.renderCurrentPlaylist();
                    }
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
            UI.currentTimeDisplay.textContent = secondsToTime(seekTime);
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
                    // 使用 "fa-rotate-right" 图标，并在其后添加数字 "1" 来表示单曲循环
                    playModeBtn.innerHTML = '<i class="fa-solid fa-repeat"></i><span style="font-size: 8px; position: absolute;">1</span>';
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
                        UI.currentTimeDisplay.textContent = secondsToTime(current);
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
                UI.totalTimeDisplay.textContent = secondsToTime(State.songTotalTime);
                
                const percentage = (status.currentTime / State.songTotalTime) * 100;
                UI.progressBar.style.width = `${percentage}%`;
                UI.currentTimeDisplay.textContent = secondsToTime(status.currentTime);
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
        
        // 获取并初始化视频信息
        async fetchVideoInfoAndInit(bvid) {
            try {
                Logger.info(`正在获取视频信息: ${bvid}`);
                State.videoData = await BilibiliAPI.getVideoInfo(bvid);
                
                // 更新界面
                UI.videoTitle.textContent = State.videoData.title;
                UI.videoAuthor.textContent = State.videoData.owner.name;
                UI.videoInfoSection.classList.remove('hidden');
                
                Logger.info(`获取视频信息成功!`);
                if (!UI.startTimeInput.value) {
                    UI.startTimeInput.value = secondsToTime(0);
                }
                if (!UI.endTimeInput.value) {
                    UI.endTimeInput.value = secondsToTime(State.videoData.duration);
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
            const startTime = timeToSeconds(UI.startTimeInput.value);
            const endTime = timeToSeconds(UI.endTimeInput.value);
            
            if (isNaN(startTime) || isNaN(endTime)) {
                ErrorHandler.showErrorToast("时间格式错误，请使用 mm:ss 格式");
                return;
            }
            
            if (endTime <= startTime) {
                ErrorHandler.showErrorToast("结束时间必须大于开始时间");
                return;
            }
            
            if (endTime > State.videoData.duration) {
                ErrorHandler.showErrorToast(`结束时间不能超过视频总时长 ${secondsToTime(State.videoData.duration)}`);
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
                    
                    // 清空表单，为下一次添加做准备
                    if (!State.videoData) return;  // 确保有视频数据
                    UI.startTimeInput.value = secondsToTime(0);
                    UI.endTimeInput.value = secondsToTime(State.videoData.duration);
                    UI.songNameInput.value = State.videoData.title;
                    UI.singerInput.value = State.videoData.owner.name;
                } else {
                    ErrorHandler.showErrorToast(error);
                }
            });
        },
        
        // 加载所有歌单
        loadPlaylists() {
            chrome.runtime.sendMessage({ action: "getAllPlaylists" }, response => {
                if (response && response.success && response.playlists) {
                    Logger.info(`成功加载${response.playlists.length}个歌单`);
                    this.populatePlaylists(response.playlists);  // 确保调用此函数填充歌单下拉框
                } else {
                    Logger.error(`加载歌单失败: ${response ? response.error : '未知错误'}`);
                    ErrorHandler.showErrorToast("无法加载歌单列表");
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
        
        // 加载特定播放列表的歌曲
        loadSongsFromPlaylist(playlistId) {
            chrome.runtime.sendMessage({ 
                action: "getSongsByPlaylistId", 
                playlistId: playlistId 
            }, response => {
                if (response.success) {
                    State.currentPlaylist = response.songs;
                } else {
                    Logger.error(`获取歌单中的歌曲失败: ${response.error || '未知错误'}`);
                }
            });
        },

        // 设置搜索功能
        setupSearchFunction() {
            // 监听搜索类型改变
            UI.searchTypeSelect.addEventListener('change', () => {
                const searchType = UI.searchTypeSelect.value;
                
                // 更新搜索提示文字
                if (searchType === 'song') {
                    UI.searchInput.placeholder = '搜索歌曲名或歌手...';
                } else {
                    UI.searchInput.placeholder = '搜索歌单名称...';
                }
                
                // 如果有已显示的搜索结果，切换显示相应类型的结果
                if (UI.searchResults.classList.contains('active')) {
                    this.switchSearchResultsView(searchType);
                }
            });
            
            Logger.info("搜索功能已设置");
        },
        
        // 切换搜索结果视图类型（歌曲或歌单）
        switchSearchResultsView(searchType) {
            // 根据搜索类型切换显示相应的结果容器
            if (searchType === 'song') {
                // 显示歌曲搜索结果，隐藏歌单搜索结果
                UI.songSearchResults.style.display = 'block';
                UI.playlistSearchResults.style.display = 'none';
                Logger.info("切换到歌曲搜索结果视图");
            } else {
                // 显示歌单搜索结果，隐藏歌曲搜索结果
                UI.songSearchResults.style.display = 'none';
                UI.playlistSearchResults.style.display = 'block';
                Logger.info("切换到歌单搜索结果视图");
            }
        },
        
        // 设置搜索面板
        setupSearchPanel() {
            // 绑定搜索按钮点击事件
            UI.searchBtn.addEventListener('click', () => this.toggleSearchPanel());
            
            // 绑定关闭搜索面板按钮点击事件
            UI.closeSearchBtn.addEventListener('click', () => this.hideSearchPanel());
            
            // 执行搜索按钮事件
            UI.performSearchBtn.addEventListener('click', () => this.performSearch());
            
            // 搜索输入框回车事件
            UI.searchInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    this.performSearch();
                }
            });
            
            Logger.info("搜索面板已设置");
        },
        
        // 切换搜索面板显示/隐藏
        toggleSearchPanel() {
            if (State.searchPanelVisible) {
                this.hideSearchPanel();
            } else {
                this.showSearchPanel();
            }
        },
        
        // 显示搜索面板
        showSearchPanel() {
            // 如果播放列表面板可见，先隐藏它
            if (State.playlistVisible) {
                this.hidePlaylistPanel();
            }
            
            // 显示搜索面板
            UI.searchPanel.classList.add('active');
            State.searchPanelVisible = true;
            
            // 聚焦到搜索输入框
            setTimeout(() => UI.searchInput.focus(), 300);
        },
        
        // 隐藏搜索面板
        hideSearchPanel() {
            UI.searchPanel.classList.remove('active');
            State.searchPanelVisible = false;
        },
        
        // 执行搜索
        performSearch() {
            const searchText = UI.searchInput.value.trim();
            const searchType = UI.searchTypeSelect.value; // 获取搜索类型
            
            if (!searchText) {
                // 清空搜索结果
                UI.searchResults.classList.remove('active');
                UI.resultsList.innerHTML = '';
                UI.playlistResultsList.innerHTML = '';
                return;
            }
            
            // 根据选择的类型执行不同的搜索
            if (searchType === 'song') {
                this.searchSongs(searchText);
            } else {
                this.searchPlaylists(searchText);
            }
        },
        
        // 搜索歌曲
        searchSongs(searchText) {
            chrome.runtime.sendMessage({ action: "getAllSongs" }, response => {
                if (response && response.success) {
                    this.filterAndDisplaySongResults(response.songs, searchText);
                } else {
                    Logger.error(`获取所有歌曲失败: ${response ? response.error : '未知错误'}`);
                    ErrorHandler.showErrorToast('获取歌曲数据失败');
                }
            });
        },
        
        // 搜索歌单
        searchPlaylists(searchText) {
            chrome.runtime.sendMessage({ action: "getAllPlaylists" }, response => {
                if (response && response.success) {
                    this.filterAndDisplayPlaylistResults(response.playlists, searchText);
                } else {
                    Logger.error(`获取所有歌单失败: ${response ? response.error : '未知错误'}`);
                    ErrorHandler.showErrorToast('获取歌单数据失败');
                }
            });
        },
        
        // 过滤并显示歌曲搜索结果
        filterAndDisplaySongResults(songs, searchText) {
            // 转换为小写以进行不区分大小写的搜索
            const searchLower = searchText.toLowerCase();
            
            // 过滤匹配的歌曲
            const results = songs.filter(song => 
                (song.songName && song.songName.toLowerCase().includes(searchLower)) || 
                (song.singer && song.singer.toLowerCase().includes(searchLower))
            );
            
            // 更新结果状态
            State.searchResults = results;
            
            // 显示结果
            this.renderSongSearchResults(results);
            
            // 确保切换到歌曲结果视图
            this.switchSearchResultsView('song');
            
            // 显示搜索结果容器
            UI.searchResults.classList.add('active');
        },
        
        // 过滤并显示歌单搜索结果
        filterAndDisplayPlaylistResults(playlists, searchText) {
            // 转换为小写以进行不区分大小写的搜索
            const searchLower = searchText.toLowerCase();
            
            // 过滤匹配的歌单
            const results = playlists.filter(playlist => 
                playlist.playlistName && playlist.playlistName.toLowerCase().includes(searchLower)
            );
            
            // 显示歌单结果
            this.renderPlaylistSearchResults(results);
            
            // 确保切换到歌单结果视图
            this.switchSearchResultsView('playlist');
            
            // 显示搜索结果容器
            UI.searchResults.classList.add('active');
        },
        
        // 渲染歌曲搜索结果
        renderSongSearchResults(results) {
            UI.resultsList.innerHTML = '';
            
            if (results.length === 0) {
                UI.resultsList.innerHTML = '<div class="no-results">没有找到匹配的歌曲</div>';
                return;
            }
            
            results.forEach(song => {
                const resultItem = document.createElement('div');
                resultItem.className = 'result-item';
                
                resultItem.innerHTML = `
                    <div class="result-song" title="${song.songName || '未命名'}">${truncateText(song.songName || '未命名', 25)}</div>
                    <div class="result-singer" title="${song.singer || '未知歌手'}">${truncateText(song.singer || '未知歌手', 15)}</div>
                    <div class="result-actions">
                        <button class="result-btn play-btn" title="播放"><i class="fa-solid fa-play"></i></button>
                        <button class="result-btn add-btn" title="添加到当前播放列表"><i class="fa-solid fa-plus"></i></button>
                    </div>
                `;
                
                // 添加播放按钮事件
                const playBtn = resultItem.querySelector('.play-btn');
                playBtn.addEventListener('click', () => {
                    this.playSongFromSearch(song);
                });
                
                // 添加到当前播放列表
                const addBtn = resultItem.querySelector('.add-btn');
                addBtn.addEventListener('click', () => {
                    this.addToCurrentPlaylist(song);
                });
                
                UI.resultsList.appendChild(resultItem);
            });
        },
        
        // 播放搜索结果中的歌曲
        playSongFromSearch(song) {
            if (!song || !song.songId) {
                ErrorHandler.showErrorToast('无效的歌曲数据');
                return;
            }
            
            Logger.info(`从搜索结果播放歌曲: ${song.songName} (ID: ${song.songId})`);
            
            chrome.runtime.sendMessage({
                action: "playSong",
                songId: song.songId
            }, response => {
                if (response && response.success) {
                    // 更新界面
                    this.updatePages();
                    ErrorHandler.showSuccessToast(`正在播放: ${song.songName}`);
                } else {
                    ErrorHandler.showErrorToast(`播放失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 添加歌曲到当前播放列表
        addToCurrentPlaylist(song) {
            if (!song || !song.songId) {
                ErrorHandler.showErrorToast('无效的歌曲数据');
                return;
            }
            
            Logger.info(`添加歌曲到当前播放列表: ${song.songName} (ID: ${song.songId})`);
            
            chrome.runtime.sendMessage({
                action: "addToCurrentPlaylist",
                songInfo: song
            }, response => {
                if (response && response.success) {
                    ErrorHandler.showSuccessToast(`已添加到播放列表: ${song.songName}`);
                    
                    // 如果播放列表面板当前可见，则刷新列表
                    if (State.playlistVisible) {
                        this.loadCurrentPlaylist();
                    }
                } else {
                    ErrorHandler.showErrorToast(`添加失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 渲染歌单搜索结果
        renderPlaylistSearchResults(results) {
            UI.playlistResultsList.innerHTML = '';
            
            if (results.length === 0) {
                UI.playlistResultsList.innerHTML = '<div class="no-results">没有找到匹配的歌单</div>';
                return;
            }
            
            // 获取每个歌单的歌曲数量
            results.forEach(playlist => {
                // 创建歌单结果项
                const resultItem = document.createElement('div');
                resultItem.className = 'playlist-result-item';
                
                // 先添加基本信息
                resultItem.innerHTML = `
                    <div class="playlist-name" title="${playlist.playlistName || '未命名'}">${truncateText(playlist.playlistName || '未命名', 25)}</div>
                    <div class="song-count">加载中...</div>
                    <div class="playlist-actions">
                        <button class="result-btn play-btn" title="播放歌单"><i class="fa-solid fa-play"></i></button>
                        <button class="result-btn view-btn" title="查看歌单"><i class="fa-solid fa-list"></i></button>
                    </div>
                `;
                
                // 添加到结果列表
                UI.playlistResultsList.appendChild(resultItem);
                
                // 获取歌单中的歌曲数量
                chrome.runtime.sendMessage({
                    action: "getSongsByPlaylistId",
                    playlistId: playlist.playlistId
                }, response => {
                    const songCountElement = resultItem.querySelector('.song-count');
                    
                    if (response && response.success) {
                        songCountElement.textContent = `${response.songs.length} 首歌曲`;
                        
                        // 添加播放按钮事件
                        const playBtn = resultItem.querySelector('.play-btn');
                        playBtn.addEventListener('click', () => {
                            this.playPlaylist(playlist.playlistId, response.songs);
                        });
                        
                        // 添加查看按钮事件 (切换到歌单选项卡并显示该歌单)
                        const viewBtn = resultItem.querySelector('.view-btn');
                        viewBtn.addEventListener('click', () => {
                            this.viewPlaylist(playlist.playlistId);
                        });
                    } else {
                        songCountElement.textContent = '加载失败';
                    }
                });
            });
        },
        
        // 播放歌单
        playPlaylist(playlistId, songs) {
            if (!songs || songs.length === 0) {
                ErrorHandler.showErrorToast('歌单为空，无法播放');
                return;
            }
            
            // 设置当前播放列表
            chrome.runtime.sendMessage({
                action: "setCurrentPlaylist",
                playlistId: playlistId
            }, response => {
                if (response && response.success) {
                    // 播放第一首歌
                    this.playSongFromSearch(songs[0]);
                    ErrorHandler.showSuccessToast(`正在播放歌单: ${songs.length} 首歌曲`);
                } else {
                    ErrorHandler.showErrorToast('设置播放列表失败');
                }
            });
        },
        
        // 查看歌单
        viewPlaylist(playlistId) {
            // 切换到歌单选项卡
            this.switchTab('playlist-tab');
            
            // TODO: 实现歌单详情展示页面
            // 这部分功能需要在歌单选项卡中添加代码，这里先用提示代替
            ErrorHandler.showSuccessToast('歌单详情功能即将上线');
        },
        
        // 加载所有歌曲
        loadAllSongs() {
            chrome.runtime.sendMessage({ action: "getAllSongs" }, response => {
                if (response && response.success) {
                    State.allSongs = response.songs;
                    Logger.info(`加载了 ${State.allSongs.length} 首歌曲`);
                } else {
                    Logger.error(`加载所有歌曲失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 设置播放列表面板
        setupPlaylistPanel() {
            // 绑定播放列表按钮点击事件
            UI.playlistBtn.addEventListener('click', () => this.togglePlaylistPanel());
            
            // 绑定关闭按钮点击事件
            UI.closePlaylistBtn.addEventListener('click', () => this.hidePlaylistPanel());
            
            // 初始载入播放列表
            this.loadCurrentPlaylist();
        },
        
        // 加载当前播放列表
        loadCurrentPlaylist() {
            chrome.runtime.sendMessage({ action: "getCurrentPlaylist" }, response => {
                if (response && response.success) {
                    // 更新当前播放列表状态
                    State.currentPlaylist = response.playlist;
                    
                    // 渲染播放列表
                    this.renderCurrentPlaylist();
                    
                    Logger.info(`已加载播放列表，共${State.currentPlaylist.length}首歌曲`);
                } else {
                    Logger.error(`加载当前播放列表失败: ${response ? response.error : '未知错误'}`);
                    State.currentPlaylist = [];
                    this.renderCurrentPlaylist();
                }
            });
        },
        
        // 切换播放列表面板显示/隐藏
        togglePlaylistPanel() {
            if (State.playlistVisible) {
                this.hidePlaylistPanel();
            } else {
                this.showPlaylistPanel();
            }
        },
        
        // 显示播放列表面板
        showPlaylistPanel() {
            // 如果搜索面板可见，先隐藏它
            if (State.searchPanelVisible) {
                this.hideSearchPanel();
            }
            
            // 刷新播放列表数据
            this.loadCurrentPlaylist();
            
            // 显示面板
            UI.currentPlaylistPanel.classList.add('active');
            State.playlistVisible = true;
        },
        
        // 隐藏播放列表面板
        hidePlaylistPanel() {
            UI.currentPlaylistPanel.classList.remove('active');
            State.playlistVisible = false;
        },
        
        // 渲染当前播放列表
        renderCurrentPlaylist() {
            // 清空现有列表
            UI.currentPlaylistItems.innerHTML = '';
            
            // 判断播放列表是否为空
            if (!State.currentPlaylist || State.currentPlaylist.length === 0) {
                UI.playlistEmptyMsg.style.display = 'block';
                return;
            }
            
            // 隐藏空列表提示
            UI.playlistEmptyMsg.style.display = 'none';
            
            // 获取当前播放歌曲ID
            const currentSongId = State.currentSongInfo ? State.currentSongInfo.songId : null;
            
            // 添加播放列表项
            State.currentPlaylist.forEach((song, index) => {
                const listItem = document.createElement('li');
                listItem.className = 'playlist-item';
                
                // 如果是当前播放的歌曲，添加active类
                if (song.songId === currentSongId) {
                    listItem.classList.add('active');
                }
                
                // 设置播放列表项内容
                listItem.innerHTML = `
                    <div class="playlist-item-number">${index + 1}</div>
                    <div class="playlist-item-song" title="${song.songName || '未命名'}">${song.songName || '未命名'}</div>
                    <div class="playlist-item-singer" title="${song.singer || '未知歌手'}">${song.singer || '未知歌手'}</div>
                    <div class="playlist-item-actions">
                        <button class="playlist-item-btn play" title="播放"><i class="fa-solid fa-play"></i></button>
                        <button class="playlist-item-btn remove" title="从播放列表中移除"><i class="fa-solid fa-times"></i></button>
                    </div>
                `;
                
                // 添加播放按钮事件
                const playBtn = listItem.querySelector('.play');
                playBtn.addEventListener('click', () => {
                    this.playSongFromPlaylist(song.songId);
                });
                
                // 添加移除按钮事件
                const removeBtn = listItem.querySelector('.remove');
                removeBtn.addEventListener('click', () => {
                    this.removeFromPlaylist(song.songId, index);
                });
                
                // 添加双击播放事件
                listItem.addEventListener('dblclick', () => {
                    this.playSongFromPlaylist(song.songId);
                });
                
                UI.currentPlaylistItems.appendChild(listItem);
            });
        },
        
        // 从播放列表中播放歌曲
        playSongFromPlaylist(songId) {
            chrome.runtime.sendMessage({
                action: "playSong",
                songId: songId
            }, response => {
                if (response && response.success) {
                    Logger.info(`从播放列表播放歌曲: ${songId}`);
                    // 更新界面
                    this.updatePages();
                    
                    // 保持播放列表可见
                    this.renderCurrentPlaylist();
                } else {
                    ErrorHandler.showErrorToast(`播放失败: ${response ? response.error : '未知错误'}`);
                }
            });
        },
        
        // 从播放列表中移除歌曲
        removeFromPlaylist(songId, index) {
            chrome.runtime.sendMessage({
                action: "removeFromPlaylist",
                songId: songId,
                index: index
            }, response => {
                if (response && response.success) {
                    Logger.info(`从播放列表移除歌曲: ${songId}`);
                    
                    // 更新本地状态
                    State.currentPlaylist = State.currentPlaylist.filter(song => song.songId !== songId);
                    
                    // 重新渲染播放列表
                    this.renderCurrentPlaylist();
                    
                    ErrorHandler.showSuccessToast("已从播放列表中移除");
                } else {
                    ErrorHandler.showErrorToast(`移除失败: ${response ? response.error : '未知错误'}`);
                }
            });
        }
    };

    PlayerController.init();
});

