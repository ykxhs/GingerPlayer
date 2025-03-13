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
 * 获取包含指定歌曲的所有歌单
 * @param {number} songId - 歌曲ID
 * @returns {Promise<Array>} 包含该歌曲的所有歌单数组
 */
function getPlaylistsForSong(songId) {
    return new Promise((resolve, reject) => {
        if (!songId || isNaN(songId)) {
            reject(new Error("无效的歌曲ID"));
            return;
        }

        openDatabase(dbName, dbVersion).then(db => {
            const transaction = db.transaction(['playlistSongs', 'playlists'], 'readonly');
            const playlistSongsStore = transaction.objectStore('playlistSongs');
            const playlistsStore = transaction.objectStore('playlists');
            
            // 查找包含该歌曲的所有歌单关联
            const songIndex = playlistSongsStore.index('songId_index');
            const request = songIndex.getAll(parseInt(songId));
            
            request.onsuccess = () => {
                const associations = request.result;
                if (!associations || associations.length === 0) {
                    // 没有找到关联的歌单
                    resolve([]);
                    return;
                }
                
                // 获取歌单ID列表
                const playlistIds = associations.map(assoc => assoc.playlistId);
                
                // 获取所有歌单详情
                const playlists = [];
                let loadedCount = 0;
                
                playlistIds.forEach(playlistId => {
                    const playlistRequest = playlistsStore.get(playlistId);
                    
                    playlistRequest.onsuccess = () => {
                        if (playlistRequest.result) {
                            playlists.push(playlistRequest.result);
                        }
                        
                        loadedCount++;
                        
                        // 当所有歌单都加载完成后，返回结果
                        if (loadedCount === playlistIds.length) {
                            resolve(playlists);
                        }
                    };
                    
                    playlistRequest.onerror = (event) => {
                        reject(new Error("获取歌单详情失败: " + event.target.error));
                    };
                });
            };
            
            request.onerror = (event) => {
                reject(new Error("查询歌曲关联失败: " + event.target.error));
            };
            
            transaction.oncomplete = () => db.close();
        }).catch(error => {
            reject(new Error("数据库操作失败: " + error.message));
        });
    });
}

/**
 * 更新歌曲所属的歌单
 * @param {number} songId - 歌曲ID
 * @param {Array<number>} playlistIds - 要关联的歌单ID数组
 * @returns {Promise<string>} 成功消息
 */
function updateSongPlaylists(songId, playlistIds) {
    return new Promise(async (resolve, reject) => {
        if (!songId || isNaN(songId)) {
            reject(new Error("无效的歌曲ID"));
            return;
        }
        
        if (!Array.isArray(playlistIds)) {
            reject(new Error("歌单ID列表必须是数组"));
            return;
        }
        
        try {
            // 首先检查歌曲是否存在
            const song = await getSongById(parseInt(songId));
            
            // 获取歌曲当前所属的所有歌单关联
            const db = await openDatabase(dbName, dbVersion);
            const transaction = db.transaction(['playlistSongs'], 'readwrite');
            const playlistSongsStore = transaction.objectStore('playlistSongs');
            
            // 获取当前歌曲的所有歌单关联
            const songIndex = playlistSongsStore.index('songId_index');
            const currentAssociationsRequest = songIndex.getAll(parseInt(songId));
            
            currentAssociationsRequest.onsuccess = async () => {
                const currentAssociations = currentAssociationsRequest.result || [];
                
                // 找出需要删除的关联
                const currentPlaylistIds = currentAssociations.map(assoc => assoc.playlistId);
                const toRemove = currentPlaylistIds.filter(id => !playlistIds.includes(id));
                
                // 找出需要添加的关联
                const toAdd = playlistIds.filter(id => !currentPlaylistIds.includes(id));
                
                // 执行删除操作
                for (const playlistId of toRemove) {
                    try {
                        // 查找并删除特定关联
                        const index = playlistSongsStore.index('playlistId_index');
                        const request = index.openCursor(IDBKeyRange.only(playlistId));
                        
                        request.onsuccess = (event) => {
                            const cursor = event.target.result;
                            if (cursor) {
                                if (cursor.value.songId === parseInt(songId)) {
                                    cursor.delete();
                                }
                                cursor.continue();
                            }
                        };
                    } catch (error) {
                        console.error("删除歌单关联失败:", error);
                    }
                }
                
                // 执行添加操作
                for (const playlistId of toAdd) {
                    const addRequest = playlistSongsStore.add({
                        playlistId: parseInt(playlistId),
                        songId: parseInt(songId)
                    });
                    
                    addRequest.onerror = (event) => {
                        console.error("添加歌单关联失败:", event.target.error);
                    };
                }
                
                transaction.oncomplete = () => {
                    db.close();
                    resolve("歌曲歌单关联更新成功");
                };
                
                transaction.onerror = (event) => {
                    db.close();
                    reject(new Error("更新歌单关联事务失败: " + event.target.error));
                };
            };
            
            currentAssociationsRequest.onerror = (event) => {
                db.close();
                reject(new Error("获取当前歌单关联失败: " + event.target.error));
            };
            
        } catch (error) {
            reject(new Error("更新歌曲歌单关联失败: " + error.message));
        }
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
   * 从歌单中移除歌曲
   * @param {number} playlistId - 歌单ID
   * @param {number} songId - 歌曲ID
   * @returns {Promise<string>} 成功消息
   */
  function removeSongFromPlaylist(playlistId, songId) {
    return new Promise((resolve, reject) => {
      if (!playlistId || isNaN(playlistId) || !songId || isNaN(songId)) {
        reject(new Error("无效的歌单ID或歌曲ID"));
        return;
      }
  
      openDatabase(dbName, dbVersion).then(db => {
        const transaction = db.transaction(['playlistSongs'], 'readwrite');
        const store = transaction.objectStore('playlistSongs');
        
        // 查找特定的关联记录
        const index = store.index('composite_index');
        const request = index.openCursor(IDBKeyRange.only([parseInt(playlistId), parseInt(songId)]));
        
        request.onsuccess = event => {
          const cursor = event.target.result;
          if (cursor) {
            cursor.delete();
          } else {
            // 没有找到匹配的记录
            console.warn(`未找到歌单${playlistId}和歌曲${songId}的关联`);
          }
        };
        
        request.onerror = event => {
          reject(new Error(`查找关联失败: ${event.target.error}`));
        };
        
        transaction.oncomplete = () => {
          db.close();
          resolve("歌曲已从歌单中移除");
        };
        
        transaction.onerror = event => {
          db.close();
          reject(new Error(`移除歌曲事务失败: ${event.target.error}`));
        };
        
      }).catch(error => {
        reject(new Error(`数据库操作失败: ${error.message}`));
      });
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
