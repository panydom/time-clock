/**
 * GitHub API 封装
 * 用于获取 Release 信息和下载安装包
 */

const https = require('https');
const { logger } = require('../../logger');

class GitHubApi {
    constructor(repo, options = {}) {
        this.repo = repo; // 'panydom/time-clock'
        this.baseUrl = 'https://api.github.com';
        this.timeout = options.timeout || 10000;
        this.userAgent = options.userAgent || 'TimeClock-Updater';
    }

    /**
     * 发送 HTTP 请求
     * @private
     */
    request(path, options = {}) {
        return new Promise((resolve, reject) => {
            const url = `${this.baseUrl}${path}`;
            const requestOptions = {
                hostname: 'api.github.com',
                path,
                method: options.method || 'GET',
                headers: {
                    'User-Agent': this.userAgent,
                    'Accept': 'application/vnd.github.v3+json',
                    ...options.headers
                },
                timeout: this.timeout
            };

            logger.debug('GitHub API 请求', { url, method: requestOptions.method });

            const req = https.request(requestOptions, (res) => {
                let data = '';
                
                res.on('data', (chunk) => {
                    data += chunk;
                });
                
                res.on('end', () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        try {
                            const result = JSON.parse(data);
                            resolve(result);
                        } catch (error) {
                            reject(new Error(`解析响应失败: ${error.message}`));
                        }
                    } else {
                        reject(new Error(`请求失败: ${res.statusCode} - ${data}`));
                    }
                });
            });

            req.on('error', (error) => {
                logger.error('GitHub API 请求错误', { error: error.message });
                reject(error);
            });

            req.on('timeout', () => {
                req.destroy();
                reject(new Error('请求超时'));
            });

            req.end();
        });
    }

    /**
     * 获取最新的 Release
     * @returns {Promise<Object|null>} Release 信息或 null
     */
    async getLatestRelease() {
        try {
            const releases = await this.request(`/repos/${this.repo}/releases`);
            
            if (!Array.isArray(releases) || releases.length === 0) {
                logger.warn('未找到任何 Release');
                return null;
            }

            // 过滤掉预发布版本，返回最新的稳定版本
            const stableReleases = releases.filter(release => !release.prerelease);
            
            if (stableReleases.length === 0) {
                logger.warn('未找到稳定版本 Release');
                return null;
            }

            return stableReleases[0];
        } catch (error) {
            logger.error('获取最新 Release 失败', { error: error.message });
            throw error;
        }
    }

    /**
     * 获取指定标签的 Release
     * @param {string} tag - 版本标签，如 'v1.0.0'
     * @returns {Promise<Object|null>} Release 信息或 null
     */
    async getReleaseByTag(tag) {
        try {
            const release = await this.request(`/repos/${this.repo}/releases/tags/${tag}`);
            return release;
        } catch (error) {
            if (error.message.includes('404')) {
                return null;
            }
            throw error;
        }
    }

    /**
     * 获取所有 Release
     * @param {Object} options - 选项
     * @param {boolean} options.includePreRelease - 是否包含预发布版本
     * @returns {Promise<Array>} Release 列表
     */
    async getAllReleases(options = {}) {
        try {
            const releases = await this.request(`/repos/${this.repo}/releases`);
            
            if (!Array.isArray(releases)) {
                return [];
            }

            if (!options.includePreRelease) {
                return releases.filter(release => !release.prerelease);
            }

            return releases;
        } catch (error) {
            logger.error('获取所有 Release 失败', { error: error.message });
            throw error;
        }
    }

    /**
     * 解析 Release 信息为应用可用的格式
     * @param {Object} release - GitHub Release 对象
     * @returns {Object} 解析后的更新信息
     */
    parseReleaseInfo(release) {
        if (!release) {
            return null;
        }

        const assets = release.assets || [];
        const installerAsset = assets.find(asset => 
            asset.name.endsWith('.exe') && asset.name.includes('Setup')
        );

        const blockmapAsset = assets.find(asset => 
            asset.name.endsWith('.blockmap')
        );

        return {
            version: release.tag_name.replace(/^v/, ''),
            tagName: release.tag_name,
            name: release.name,
            body: release.body,
            prerelease: release.prerelease,
            publishedAt: release.published_at,
            downloadUrl: installerAsset ? installerAsset.browser_download_url : null,
            downloadSize: installerAsset ? installerAsset.size : 0,
            blockmapUrl: blockmapAsset ? blockmapAsset.browser_download_url : null,
            isNewer: false, // 将在服务层设置
            updateType: 'none' // 将在服务层设置
        };
    }

    /**
     * 检查 API 限制
     * @returns {Promise<Object>} 剩余 API 调用次数信息
     */
    async checkRateLimit() {
        try {
            const rateLimit = await this.request('/rate_limit');
            return {
                remaining: rateLimit.resources.core.remaining,
                reset: new Date(rateLimit.resources.core.reset * 1000),
                limit: rateLimit.resources.core.limit
            };
        } catch (error) {
            logger.warn('检查 API 限制失败', { error: error.message });
            return null;
        }
    }
}

module.exports = GitHubApi;