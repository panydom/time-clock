/**
 * 版本比较工具
 * 支持语义化版本号比较 (major.minor.patch)
 */

/**
 * 解析版本号字符串为可比较的数字数组
 * @param {string} version - 版本号字符串，如 "1.2.3"
 * @returns {number[]} 版本号数组，如 [1, 2, 3]
 */
function parseVersion(version) {
    if (!version) return [0, 0, 0];
    
    // 移除 'v' 前缀和预发布标识
    const cleanVersion = version.replace(/^v/, '').split('-')[0];
    const parts = cleanVersion.split('.').map(part => {
        const num = parseInt(part, 10);
        return isNaN(num) ? 0 : num;
    });
    
    // 确保至少有3个部分
    while (parts.length < 3) {
        parts.push(0);
    }
    
    return parts;
}

/**
 * 比较两个版本号
 * @param {string} versionA - 版本号A
 * @param {string} versionB - 版本号B
 * @returns {number} -1: A < B, 0: A = B, 1: A > B
 */
function compareVersions(versionA, versionB) {
    const v1 = parseVersion(versionA);
    const v2 = parseVersion(versionB);
    
    for (let i = 0; i < Math.max(v1.length, v2.length); i++) {
        const num1 = v1[i] || 0;
        const num2 = v2[i] || 0;
        
        if (num1 < num2) return -1;
        if (num1 > num2) return 1;
    }
    
    return 0;
}

/**
 * 检查是否为预发布版本
 * @param {string} version - 版本号
 * @returns {boolean} 是否为预发布版本
 */
function isPreRelease(version) {
    if (!version) return false;
    return /(alpha|beta|rc|pre)/i.test(version);
}

/**
 * 检查是否有新版本可用
 * @param {string} currentVersion - 当前版本
 * @param {string} latestVersion - 最新版本
 * @param {boolean} includePreRelease - 是否包含预发布版本
 * @returns {boolean} 是否有更新
 */
function hasUpdate(currentVersion, latestVersion, includePreRelease = false) {
    if (!latestVersion) return false;
    
    // 如果不包含预发布版本且最新版本是预发布，则忽略
    if (!includePreRelease && isPreRelease(latestVersion)) {
        return false;
    }
    
    return compareVersions(latestVersion, currentVersion) > 0;
}

/**
 * 获取版本更新类型
 * @param {string} currentVersion - 当前版本
 * @param {string} newVersion - 新版本
 * @returns {string} 'major' | 'minor' | 'patch' | 'none'
 */
function getUpdateType(currentVersion, newVersion) {
    const current = parseVersion(currentVersion);
    const latest = parseVersion(newVersion);
    
    if (compareVersions(newVersion, currentVersion) <= 0) {
        return 'none';
    }
    
    if (latest[0] > current[0]) return 'major';
    if (latest[1] > current[1]) return 'minor';
    if (latest[2] > current[2]) return 'patch';
    
    return 'patch';
}

module.exports = {
    parseVersion,
    compareVersions,
    isPreRelease,
    hasUpdate,
    getUpdateType
};