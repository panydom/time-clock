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
        // 可选：GitHub Token，认证后速率限制从 60/h 提升至 5000/h
        this.token = options.token || null;

        // 简易内存缓存：避免短时间内重复请求同一端点
        // { path: { data, timestamp } }
        this._cache = new Map();
        this._cacheTTL = options.cacheTTL || 5 * 60 * 1000; // 默认 5 分钟
    }

    /**
     * 发送 HTTP 请求
     * @private
     */
    request(path, options = {}) {
        return new Promise((resolve, reject) => {
            // 检查缓存
            const cacheKey = path;
            const cached = this._cache.get(cacheKey);
            if (cached && Date.now() - cached.timestamp < this._cacheTTL) {
                logger.debug('GitHub API 使用缓存', { path, cachedAt: new Date(cached.timestamp) });
                return resolve(cached.data);
            }

            const url = `${this.baseUrl}${path}`;
            const headers = {
                'User-Agent': this.userAgent,
                'Accept': 'application/vnd.github.v3+json',
                ...options.headers
            };
            // 添加认证 Token（如果有）
            if (this.token) {
                headers['Authorization'] = `token ${this.token}`;
            }

            const requestOptions = {
                hostname: 'api.github.com',
                path,
                method: options.method || 'GET',
                headers,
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
                            // 缓存成功响应
                            this._cache.set(cacheKey, { data: result, timestamp: Date.now() });
                            resolve(result);
                        } catch (error) {
                            reject(new Error(`解析响应失败: ${error.message}`));
                        }
                    } else {
                        // 识别速率限制错误
                        const isRateLimit = res.statusCode === 403 || res.statusCode === 429;
                        if (isRateLimit) {
                            try {
                                const errorData = JSON.parse(data);
                                const remaining = res.headers['x-ratelimit-remaining'];
                                const reset = res.headers['x-ratelimit-reset'];
                                const resetTime = reset ? new Date(parseInt(reset, 10) * 1000).toLocaleString('zh-CN') : '未知';
                                logger.warn('GitHub API 速率限制', {
                                    remaining,
                                    resetTime,
                                    message: errorData.message
                                });
                                reject(new Error(`API 速率限制: 剩余 ${remaining} 次, 重置时间 ${resetTime}`));
                                return;
                            } catch {
                                // JSON 解析失败，走通用逻辑
                            }
                        }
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
            // 使用 /releases/latest 端点直接获取最新版本，避免获取全部列表
            const release = await this.request(`/repos/${this.repo}/releases/latest`);

            // 如果最新版本是预发布版本，则获取全部列表寻找最新的稳定版本
            if (release.prerelease) {
                logger.info('最新版本为预发布版本，查找最新稳定版本');
                const releases = await this.request(`/repos/${this.repo}/releases`);
                if (!Array.isArray(releases) || releases.length === 0) {
                    return null;
                }
                const stableReleases = releases.filter(r => !r.prerelease);
                if (stableReleases.length === 0) {
                    return null;
                }
                return stableReleases[0];
            }

            return release;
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