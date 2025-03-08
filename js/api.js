/**
 * GingerPlayer API模块
 * 封装B站API调用
 */

// B站API基本URL
const BASE_API_URL = 'https://api.bilibili.com';

/**
 * API请求辅助类
 */
class BilibiliAPI {
  /**
   * 获取视频详细信息
   * @param {string} bvid - 视频BVID
   * @returns {Promise<Object>} 视频信息
   */
  static async getVideoInfo(bvid) {
    try {
      const url = `${BASE_API_URL}/x/web-interface/view?bvid=${bvid}`;
      
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
          'Referer': 'https://www.bilibili.com'
        }
      });

      const data = await response.json();
      
      if (data.code !== 0) {
        throw new Error(`获取视频信息失败: ${data.message}`);
      }

      return data.data;
    } catch (error) {
      console.error(`API错误: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * 获取视频播放地址
   * @param {string} bvid - 视频BVID
   * @param {number} cid - 视频CID
   * @returns {Promise<string>} 音频URL
   */
  static async getVideoPlayUrl(bvid, cid) {
    try {
      const url = `${BASE_API_URL}/x/player/playurl?bvid=${bvid}&cid=${cid}&qn=0&fnval=80&fourk=1`;

      const response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
          'Referer': 'https://www.bilibili.com/video/' + bvid
        }
      });

      const data = await response.json();
      
      if (data.code !== 0) {
        throw new Error(`获取视频播放地址失败: ${data.message}`);
      }

      // 确保可以访问音频流
      if (!data.data || !data.data.dash || !data.data.dash.audio || data.data.dash.audio.length === 0) {
        throw new Error('未找到可用的音频流');
      }

      // 返回音频URL
      return data.data.dash.audio[0].baseUrl;
    } catch (error) {
      console.error(`API错误: ${error.message}`);
      throw error;
    }
  }
  
  /**
   * 获取用户信息
   * @param {number} uid - 用户UID
   * @returns {Promise<Object>} 用户信息
   */
  static async getUserInfo(uid) {
    try {
      const url = `${BASE_API_URL}/x/space/acc/info?mid=${uid}`;
      
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
          'Referer': 'https://www.bilibili.com'
        }
      });

      const data = await response.json();
      
      if (data.code !== 0) {
        throw new Error(`获取用户信息失败: ${data.message}`);
      }

      return data.data;
    } catch (error) {
      console.error(`API错误: ${error.message}`);
      throw error;
    }
  }
}

// 如果在浏览器扩展环境中，添加到全局空间
if (typeof window !== 'undefined') {
  window.BilibiliAPI = BilibiliAPI;
}

// 如果在模块环境中，导出类
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { BilibiliAPI };
}
