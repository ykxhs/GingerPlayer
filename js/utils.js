/**
 * GingerPlayer 通用工具函数
 * 提供在多个组件之间共享的辅助功能
 */

/**
 * 时间格式转换为秒
 * @param {string} timeStr - 时间字符串，例如 "01:30" 或 "01:30:45"
 * @returns {number} 秒数
 */
function timeToSeconds(timeStr) {
    if (!timeStr) return 0;
    
    const parts = timeStr.split(':');
    if (parts.length === 2) {
        return parseInt(parts[0]) * 60 + parseFloat(parts[1]);
    } else if (parts.length === 3) {
        return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
    }
    
    return parseFloat(timeStr);
}

/**
 * 秒转换为时间格式
 * @param {number} seconds - 秒数
 * @returns {string} 格式化的时间字符串 (mm:ss)
 */
function secondsToTime(seconds) {
    seconds = Math.floor(seconds);
    const minutes = Math.floor(seconds / 60);
    seconds = seconds % 60;
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * 格式化较长的时间（包含小时）
 * @param {number} seconds - 秒数
 * @returns {string} 格式化的时间字符串 (hh:mm:ss)
 */
function formatLongDuration(seconds) {
    seconds = Math.floor(seconds);
    const hours = Math.floor(seconds / 3600);
    seconds %= 3600;
    const minutes = Math.floor(seconds / 60);
    seconds %= 60;
    
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    } else {
        return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
}

/**
 * 截断文本并添加省略号
 * @param {string} text - 原始文本
 * @param {number} maxLength - 最大长度
 * @returns {string} 截断后的文本
 */
function truncateText(text, maxLength) {
    if (!text) return '';
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength - 3) + '...';
}

/**
 * 创建一个防抖函数
 * @param {Function} func - 要执行的函数
 * @param {number} wait - 等待时间（毫秒）
 * @returns {Function} 防抖处理后的函数
 */
function debounce(func, wait) {
    let timeout;
    return function(...args) {
        const context = this;
        clearTimeout(timeout);
        timeout = setTimeout(() => {
            func.apply(context, args);
        }, wait);
    };
}

/**
 * 创建一个节流函数
 * @param {Function} func - 要执行的函数
 * @param {number} limit - 执行间隔（毫秒）
 * @returns {Function} 节流处理后的函数
 */
function throttle(func, limit) {
    let inThrottle;
    return function(...args) {
        const context = this;
        if (!inThrottle) {
            func.apply(context, args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
}

/**
 * 生成随机ID
 * @returns {string} 随机ID
 */
function generateId() {
    return Math.random().toString(36).substring(2, 15) + 
           Math.random().toString(36).substring(2, 15);
}

// 如果在扩展环境中，导出这些函数
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        timeToSeconds,
        secondsToTime,
        formatLongDuration,
        truncateText,
        debounce,
        throttle,
        generateId
    };
}
