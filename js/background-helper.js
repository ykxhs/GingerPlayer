/**
 * GingerPlayer 数据库操作辅助模块
 * 提供IndexedDB数据库操作的封装函数
 */

const dbName = "GingerPlayerDB";
const dbVersion = 1.0;

/**
 * 创建或升级数据库
 */
function createDB() {
    const request = indexedDB.open(dbName, dbVersion);

    request.onupgradeneeded = function (event) {
        const db = event.target.result;
        
        // 创建歌曲信息存储
        if (!db.objectStoreNames.contains('songInfo')) {
            const objectStore = db.createObjectStore('songInfo', { keyPath: 'songId', autoIncrement: true });
            // 定义字段
            objectStore.createIndex('songName', 'songName', { unique: false });
            objectStore.createIndex('singer', 'singer', { unique: false });
            objectStore.createIndex('bvid', 'bvid', { unique: false });
            objectStore.createIndex('cvid', 'cvid', { unique: false });
            objectStore.createIndex('songStatus', 'songStatus', { unique: false });
        }
        
        // 创建歌单存储
        if (!db.objectStoreNames.contains("playlists")) {
            const playlistsStore = db.createObjectStore("playlists", { keyPath: "playlistId", autoIncrement: true });
            playlistsStore.createIndex("playlistName", "playlistName", { unique: true });
        }
        
        // 创建歌单歌曲关联存储
        if (!db.objectStoreNames.contains("playlistSongs")) {
            const playlistSongStore = db.createObjectStore("playlistSongs", { keyPath: "id", autoIncrement: true });
            playlistSongStore.createIndex("playlistId_index", "playlistId", { unique: false });
            playlistSongStore.createIndex("songId_index", "songId", { unique: false });
        }

        console.log('数据库创建完成！');
    };

    request.onsuccess = function (event) {
        if (event.oldVersion < dbVersion) {
            console.log('数据库升级完成！');
        } else {
            console.log('数据库已存在！');
        }
    };

    request.onerror = function (event) {
        console.error('数据库错误:', event.target.errorCode);
    };
}

/**
 * 打开数据库连接
 * @param {string} dbName - 数据库名称
 * @param {number} version - 数据库版本
 * @returns {Promise<IDBDatabase>} 数据库连接实例
 */
function openDatabase(dbName, version) {
    return new Promise((resolve, reject) => {
        const openRequest = indexedDB.open(dbName, version);

        openRequest.onsuccess = (event) => {
            resolve(event.target.result);
        };

        openRequest.onerror = (event) => {
            reject(new Error("数据库打开失败：" + event.target.error));
        };
    });
}

/**
 * 添加歌曲
 * @param {Object} song - 歌曲信息对象
 * @returns {Promise<number>} 新添加歌曲的ID
 */
function addSong(song) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['songInfo'], 'readwrite');
            const store = transaction.objectStore('songInfo');

            const request = store.add(song);
            request.onsuccess = () => resolve(request.result);
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 添加歌单
 * @param {Object} playlist - 歌单信息对象
 * @returns {Promise<number>} 新添加歌单的ID
 */
function addPlaylist(playlist) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlists'], 'readwrite');
            const store = transaction.objectStore('playlists');

            const request = store.add(playlist);
            request.onsuccess = () => resolve(request.result);
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 将歌曲添加到歌单
 * @param {number} playlistId - 歌单ID
 * @param {number} songId - 歌曲ID
 * @returns {Promise<number>} 新添加关联的ID
 */
function addPlaylistSong(playlistId, songId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlistSongs'], 'readwrite');
            const store = transaction.objectStore('playlistSongs');
            const request = store.add({playlistId: playlistId, songId: songId});
            request.onsuccess = () => resolve(request.result);
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 获取所有歌单
 * @returns {Promise<Array>} 所有歌单的数组
 */
function getAllPlaylists() {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlists'], 'readonly');
            const store = transaction.objectStore('playlists');
            const request = store.getAll();
            request.onsuccess = () => { resolve(request.result); };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 获取所有歌曲
 * @returns {Promise<Array>} 所有歌曲的数组
 */
function getAllSongs() {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['songInfo'], 'readonly');
            const store = transaction.objectStore('songInfo');
            const request = store.getAll();

            request.onsuccess = () => { resolve(request.result); };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 获取所有歌单歌曲关联
 * @returns {Promise<Array>} 所有歌单歌曲关联的数组
 */
function getAllPlaylistSongs() {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlistSongs'], 'readonly');
            const store = transaction.objectStore('playlistSongs');
            const request = store.getAll();

            request.onsuccess = () => { resolve(request.result); };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 根据ID获取歌单
 * @param {number} playlistId - 歌单ID
 * @returns {Promise<Object>} 歌单信息对象
 */
function getPlaylistById(playlistId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlists'], 'readonly');
            const store = transaction.objectStore('playlists');

            const request = store.get(playlistId);
            request.onsuccess = () => {
                if (request.result) {
                    resolve(request.result);
                } else {
                    reject(`找不到ID为 ${playlistId} 的歌单`);
                }
            };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 根据歌单名称查询歌单
 * @param {string} playlistName - 歌单名称
 * @returns {Promise<Object|null>} 歌单信息对象，如果不存在则返回null
 */
function getPlaylistByName(playlistName) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlists'], 'readonly');
            const store = transaction.objectStore('playlists');
            const index = store.index('playlistName');

            const request = index.get(playlistName);
            request.onsuccess = () => {
                resolve(request.result || null);
            };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 根据ID获取歌曲
 * @param {number} songId - 歌曲ID
 * @returns {Promise<Object>} 歌曲信息对象
 */
function getSongById(songId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['songInfo'], 'readonly');
            const store = transaction.objectStore('songInfo');

            const request = store.get(songId);
            request.onsuccess = () => {
                if (request.result) {
                    resolve(request.result);
                } else {
                    reject(`找不到ID为 ${songId} 的歌曲`);
                }
            };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 获取歌单中的所有歌曲
 * @param {number} playlistId - 歌单ID
 * @returns {Promise<Array>} 歌单中的歌曲数组
 */
function getSongsByPlaylistId(playlistId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlistSongs', 'songInfo', 'playlists'], 'readonly');
            const playlistSongStore = transaction.objectStore('playlistSongs');
            const songStore = transaction.objectStore('songInfo');
            const playlistStore = transaction.objectStore('playlists');
            
            // 首先检查播放列表是否存在
            const checkRequest = playlistStore.get(playlistId);
            checkRequest.onsuccess = function (event) {
                if (!event.target.result) {
                    reject('找不到该歌单');
                    return;
                }
                // 获取与播放列表相关的歌曲
                const index = playlistSongStore.index('playlistId_index');
                const request = index.openCursor(IDBKeyRange.only(playlistId));

                const songs = [];
                request.onsuccess = (event) => {
                    const cursor = event.target.result;

                    if (cursor) {
                        const songId = cursor.value.songId;
                        const songRequest = songStore.get(songId);
                        songRequest.onsuccess = () => {
                            if (songRequest.result) {
                                songs.push(songRequest.result);
                            }
                            cursor.continue();
                        };
                        songRequest.onerror = (error) => reject(error);
                    } else {
                        resolve(songs);  // 当游标遍历完时，返回歌曲列表
                    }
                };
                request.onerror = (event) => reject(event.target.error);
            };
            checkRequest.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 更新歌曲信息
 * @param {Object} song - 含有songId的歌曲信息对象
 * @returns {Promise<number>} 更新的歌曲ID
 */
function updateSong(song) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['songInfo'], 'readwrite');
            const store = transaction.objectStore('songInfo');

            const request = store.put(song);
            request.onsuccess = () => resolve(request.result);
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 更新歌单信息
 * @param {Object} playlist - 含有playlistId的歌单信息对象
 * @returns {Promise<number>} 更新的歌单ID
 */
function updatePlaylist(playlist) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlists'], 'readwrite');
            const store = transaction.objectStore('playlists');

            const request = store.put(playlist);
            request.onsuccess = () => resolve(request.result);
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 删除歌曲及其关联
 * @param {number} songId - 要删除的歌曲ID
 * @returns {Promise<string>} 成功消息
 */
function deleteSong(songId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['songInfo', 'playlistSongs'], 'readwrite');
            const songStore = transaction.objectStore('songInfo');
            const playlistSongsStore = transaction.objectStore('playlistSongs');

            // 删除歌曲
            const request = songStore.delete(songId);
            request.onsuccess = () => {
                // 删除相关的歌单和歌曲的关联
                const playlistRequest = playlistSongsStore.index('songId_index').openCursor(IDBKeyRange.only(songId));
                playlistRequest.onsuccess = (event) => {
                    const cursor = event.target.result;
                    if (cursor) {
                        cursor.delete();
                        cursor.continue();
                    }
                };
                resolve('歌曲删除成功');
            };
            request.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 删除歌单及其所有关联
 * @param {number} playlistId - 要删除的歌单ID
 * @returns {Promise<string>} 成功消息
 */
function deletePlaylist(playlistId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlists', 'playlistSongs'], 'readwrite');
            const playlistStore = transaction.objectStore('playlists');
            const playlistSongsStore = transaction.objectStore('playlistSongs');

            // 删除歌单
            const playlistRequest = playlistStore.delete(playlistId);
            playlistRequest.onsuccess = () => {
                // 删除相关的歌单和歌曲的关联
                const playlistSongsRequest = playlistSongsStore.index('playlistId_index').openCursor(IDBKeyRange.only(playlistId));
                playlistSongsRequest.onsuccess = (event) => {
                    const cursor = event.target.result;
                    if (cursor) {
                        cursor.delete();
                        cursor.continue();
                    }
                };
                resolve('歌单删除成功');
            };
            playlistRequest.onerror = (event) => reject(event.target.error);
            
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 从歌单中删除特定歌曲
 * @param {number} playlistId - 歌单ID
 * @param {number} songId - 歌曲ID
 * @returns {Promise<string>} 成功消息
 */
function deletePlaylistSong(playlistId, songId) {
    return new Promise((resolve, reject) => {
        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlistSongs'], 'readwrite');
            const playlistSongsStore = transaction.objectStore('playlistSongs');

            // 查找并删除匹配的记录
            const index = playlistSongsStore.index('playlistId_index');
            const request = index.openCursor(IDBKeyRange.only(playlistId));
            
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    if (cursor.value.songId === songId) {
                        cursor.delete();
                        resolve('歌单歌曲关联删除成功');
                        return;
                    }
                    cursor.continue();
                } else {
                    reject('找不到指定的歌单歌曲关联');
                }
            };
            
            request.onerror = (event) => reject(event.target.error);
            transaction.oncomplete = () => db.close();
        }).catch(reject);
    });
}

/**
 * 删除数据库
 * @param {string} dbName - 数据库名称
 * @returns {Promise<void>}
 */
function deleteDatabase(dbName) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(dbName);

        request.onsuccess = () => {
            console.log(`数据库 ${dbName} 删除成功！`);
            resolve();
        };

        request.onerror = (event) => {
            console.error(`删除数据库 ${dbName} 失败：`, event.target.error);
            reject(event.target.error);
        };

        request.onblocked = () => {
            console.warn(`数据库 ${dbName} 被阻塞，无法删除。`);
        };
    });
}
