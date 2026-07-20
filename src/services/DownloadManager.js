/**
 * 下载管理器
 * 负责处理文件下载，支持进度监控和断点续传
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { logger } = require('../../logger');

// 镜像服务器列表 - 按优先级排序
const MIRRORS = [
    "https://gh.llkk.cc",
    "https://gh-proxy.com",
    "https://ghproxy.cn", 
    "https://ghproxy.net",
    "https://gh.927223.xyz",
    "https://gitproxy.click",
    "https://github.tbedu.top",
    "https://github.moeyy.xyz",
    "https://ghfile.geekertao.top",
    "https://github.dpik.top",
    "https://gh.meali.top",
    "https://gh.acmsz.top",
    "https://cfgh.ikgy.top",
    "https://gh.07150721.xyz",
    "https://gh.bugdey.us.kg",
];

class DownloadManager {
    constructor(options = {}) {
        this.maxRetries = options.maxRetries || 3;
        this.retryDelay = options.retryDelay || 1000;
        this.timeout = options.timeout || 30000;
        this.activeDownloads = new Map();

        logger.info('DownloadManager 初始化完成');
    }

    /**
     * 生成镜像URLs
     * @param {string} originalUrl - 原始下载URL
     * @returns {Array<string>} 包含原始URL和所有镜像URL的数组
     */
    generateMirrorUrls(originalUrl) {
        // 检查是否已经是GitHub相关URL，只有GitHub相关URL才使用镜像
        const isGitHubUrl = originalUrl.includes('github.com') || 
                           originalUrl.includes('githubusercontent.com') ||
                           originalUrl.includes('github.io');
        
        if (!isGitHubUrl) {
            // 如果不是GitHub相关URL，只返回原始URL
            return [originalUrl];
        }

        // 构建镜像URL数组，原始URL放在最后作为fallback
        const mirrorUrls = [];
        
        // 先添加所有镜像URL
        for (const mirror of MIRRORS) {
            try {
                // 移除原始URL的协议部分
                const urlParts = originalUrl.replace(/^https?:\/\//, '');
                const mirrorUrl = `${mirror}/https://${urlParts}`;
                mirrorUrls.push(mirrorUrl);
            } catch (error) {
                logger.warn('构建镜像URL失败', { mirror, originalUrl, error: error.message });
            }
        }
        
        // 最后添加原始URL作为兜底
        mirrorUrls.push(originalUrl);
        
        logger.info('生成镜像URL列表', { originalUrl, mirrorUrls });
        return mirrorUrls;
    }

    /**
     * 尝试从多个URL下载
     * @param {Array<string>} urls - 要尝试的URL数组
     * @param {string} filePath - 保存路径
     * @param {Function} onProgress - 进度回调
     * @param {Function} onError - 错误回调
     * @param {boolean} resume - 是否支持断点续传
     * @returns {Promise<boolean>} 下载是否成功
     */
    async downloadFromMultipleSources(options) {
        const {
            urls,
            filePath,
            onProgress = () => {},
            onError = () => {},
            resume = true
        } = options;

        let lastError = null;
        // 遍历所有URL尝试下载
        for (let i = 0; i < urls.length; i++) {
            const url = urls[i];
            const isLastUrl = i === urls.length - 1;
            
            try {
                logger.info('尝试从URL下载', { url, attempt: i + 1, total: urls.length });
                
                const result = await this._performDownload({
                    url,
                    filePath,
                    onProgress,
                    resume
                });
                
                logger.info('下载成功', { url, filePath });
                return result;
                
            } catch (error) {
                lastError = error;
                logger.warn('从URL下载失败', { 
                    url, 
                    error: error.message,
                    remainingAttempts: urls.length - i - 1
                });
                
                onError(error);
                
                // 如果是最后一个URL，直接抛出错误
                if (isLastUrl) {
                    logger.error('所有下载源都失败了', { urls, lastError: error.message });
                    throw error;
                }
                
                // 短暂延迟后尝试下一个URL
                await this._delay(500);
            }
        }
    }

    /**
     * 下载文件
     * @param {Object} options - 下载选项
     * @param {string} options.url - 下载链接
     * @param {string} options.filePath - 保存路径
     * @param {Function} options.onProgress - 进度回调
     * @param {Function} options.onError - 错误回调
     * @param {boolean} options.resume - 是否支持断点续传
     * @returns {Promise<boolean>} 下载是否成功
     */
    async downloadFile(options) {
        const {
            url,
            filePath,
            onProgress = () => {},
            onError = () => {},
            resume = true
        } = options;

        const downloadId = `${url}_${filePath}`;
        
        if (this.activeDownloads.has(downloadId)) {
            throw new Error('该文件正在下载中');
        }

        let retryCount = 0;
        let lastError = null;

        while (retryCount <= this.maxRetries) {
            try {
                logger.info('开始下载文件', { url, filePath, attempt: retryCount + 1 });
                
                // 生成镜像URL列表
                const downloadUrls = this.generateMirrorUrls(url);
                
                const result = await this.downloadFromMultipleSources({
                    urls: downloadUrls,
                    filePath,
                    onProgress,
                    onError,
                    resume
                });
                
                this.activeDownloads.delete(downloadId);
                logger.info('文件下载成功', { url, filePath });
                return result;
                
            } catch (error) {
                lastError = error;
                retryCount++;
                
                logger.warn('下载失败，准备重试', { 
                    url, 
                    error: error.message, 
                    retryCount,
                    maxRetries: this.maxRetries 
                });
                
                if (retryCount <= this.maxRetries) {
                    onError(error);
                    await this._delay(this.retryDelay * retryCount); // 指数退避
                }
            }
        }

        this.activeDownloads.delete(downloadId);
        logger.error('下载失败，已达到最大重试次数', { url, error: lastError.message });
        throw lastError;
    }

    /**
     * 执行实际下载
     * 支持手动重定向跟随、两层超时（总超时 + 数据停滞超时）、下载完整性校验
     * @private
     * @param {Object} options - 下载选项
     * @param {string} options.url - 下载链接
     * @param {string} options.filePath - 保存路径
     * @param {Function} options.onProgress - 进度回调
     * @param {boolean} options.resume - 是否支持断点续传
     * @returns {Promise<boolean>} 下载是否成功
     */
    _performDownload(options) {
        const { url, filePath, onProgress, resume } = options;
        const MAX_REDIRECTS = 5;

        return new Promise((resolve, reject) => {
            const downloadId = `${url}_${filePath}`;
            this.activeDownloads.set(downloadId, true);

            const tempFilePath = `${filePath}.tmp`;
            let startByte = 0;

            // 检查是否支持断点续传
            if (resume && fs.existsSync(tempFilePath)) {
                try {
                    startByte = fs.statSync(tempFilePath).size;
                    logger.debug('发现未完成的下载，支持断点续传', { tempFilePath, startByte });
                } catch (err) {
                    logger.warn('读取临时文件大小失败，从头开始下载', { tempFilePath, error: err.message });
                    startByte = 0;
                }
            }

            // 运行时状态
            let fileStream = null;
            let currentReq = null;
            let currentRes = null;
            let downloadedBytes = startByte;
            let totalSize = 0; // 0 表示未知（无 Content-Length 且无 Content-Range）
            let lastProgress = 0;
            let settled = false; // 防止重复 resolve/reject

            // 两层超时定时器
            let overallTimer = null; // 总超时：从请求开始计时，到点必触发
            let stallTimer = null;   // 数据停滞超时：每次收到数据重置

            // 清除所有定时器（在 resolve/reject 后调用，避免内存泄漏与误触发）
            const clearTimers = () => {
                if (overallTimer) {
                    clearTimeout(overallTimer);
                    overallTimer = null;
                }
                if (stallTimer) {
                    clearTimeout(stallTimer);
                    stallTimer = null;
                }
            };

            // 重置数据停滞超时（每次收到数据调用，无数据流动超过 timeout 则判定卡住）
            const resetStallTimer = () => {
                if (settled) return;
                if (stallTimer) {
                    clearTimeout(stallTimer);
                }
                stallTimer = setTimeout(() => {
                    if (settled) return;
                    logger.warn('下载停滞超时（无数据流动）', { url, timeout: this.timeout });
                    failDownload(new Error(`下载停滞超时 (${this.timeout}ms)，无数据流动`), true);
                }, this.timeout);
            };

            // 统一的失败处理：清除定时器 → 销毁资源 → 清理临时文件 → reject
            const failDownload = (error, keepForResume) => {
                if (settled) return;
                settled = true;
                clearTimers();

                // 销毁响应流与请求
                if (currentRes) {
                    try { currentRes.destroy(); } catch (e) { /* ignore */ }
                    currentRes = null;
                }
                if (currentReq) {
                    try { currentReq.destroy(); } catch (e) { /* ignore */ }
                    currentReq = null;
                }
                // 销毁文件写入流
                if (fileStream) {
                    try { fileStream.destroy(); } catch (e) { /* ignore */ }
                    fileStream = null;
                }

                // 清理临时文件（网络错误保留以支持断点续传，内容错误删除避免脏数据）
                this._cleanupTempFile(tempFilePath, keepForResume);

                this.activeDownloads.delete(downloadId);
                logger.warn('下载失败', { url, error: error.message, keepForResume });
                reject(error);
            };

            // 统一的成功处理
            const succeedDownload = () => {
                if (settled) return;
                settled = true;
                clearTimers();
                this.activeDownloads.delete(downloadId);
                resolve(true);
            };

            // 启动总超时定时器（从请求开始计时，无论 socket 状态如何都会触发）
            overallTimer = setTimeout(() => {
                if (settled) return;
                logger.warn('下载总超时', { url, timeout: this.timeout });
                failDownload(new Error(`下载总超时 (${this.timeout}ms)`), true);
            }, this.timeout);

            /**
             * 发起单次 HTTP 请求并处理响应（递归处理重定向）
             * Node.js 原生 https 不自动跟随 301/302/303/307/308，需手动处理
             * @param {string} currentUrl - 当前请求 URL
             * @param {number} redirectCount - 已重定向次数
             */
            const doRequest = (currentUrl, redirectCount) => {
                // 每次请求新建 headers 对象，避免多次重定向间共享引用
                const headers = {
                    'User-Agent': 'TimeClock-Downloader'
                };
                // 保留 Range 头支持断点续传（跨重定向保留）
                if (startByte > 0) {
                    headers['Range'] = `bytes=${startByte}-`;
                }

                const requestOptions = {
                    method: 'GET',
                    headers: headers
                };

                logger.debug('发起下载请求', { url: currentUrl, redirectCount, startByte });

                const req = https.get(currentUrl, requestOptions, (res) => {
                    currentRes = res;
                    const statusCode = res.statusCode;

                    // 处理重定向：检测到 3xx 状态码时从 Location 头取新 URL 重新发起请求
                    if (statusCode === 301 || statusCode === 302 || statusCode === 303 ||
                        statusCode === 307 || statusCode === 308) {
                        // 消费响应体以释放 socket
                        res.resume();

                        if (redirectCount >= MAX_REDIRECTS) {
                            failDownload(new Error(`重定向次数超过限制 (${MAX_REDIRECTS})`), false);
                            return;
                        }

                        const location = res.headers.location;
                        if (!location) {
                            failDownload(new Error(`重定向响应缺少 Location 头 (HTTP ${statusCode})`), false);
                            return;
                        }

                        // 解析重定向 URL（可能是相对路径，需基于当前 URL 解析）
                        let nextUrl;
                        try {
                            nextUrl = new URL(location, currentUrl).href;
                        } catch (err) {
                            failDownload(new Error(`无效的重定向 URL: ${location}`), false);
                            return;
                        }

                        logger.debug('跟随重定向', { from: currentUrl, to: nextUrl, statusCode });
                        doRequest(nextUrl, redirectCount + 1);
                        return;
                    }

                    // 检查最终响应状态
                    if (statusCode !== 200 && statusCode !== 206) {
                        res.resume();
                        failDownload(new Error(`HTTP ${statusCode}: ${res.statusMessage || '未知错误'}`), false);
                        return;
                    }

                    // 获取文件总大小（从 Content-Range 或 Content-Length）
                    const contentRange = res.headers['content-range'];
                    const contentLength = res.headers['content-length'];

                    if (contentRange) {
                        // Content-Range: bytes 1000-1999/5000
                        const match = contentRange.match(/bytes \d+-\d+\/(\d+)/);
                        if (match) {
                            totalSize = parseInt(match[1], 10);
                        }
                    } else if (contentLength) {
                        // 206 响应的 Content-Length 为剩余字节数，需加上已下载的 startByte
                        totalSize = startByte + parseInt(contentLength, 10);
                    }

                    logger.debug('下载响应信息', {
                        statusCode,
                        totalSize,
                        startByte,
                        headers: res.headers
                    });

                    // 创建文件写入流
                    fileStream = fs.createWriteStream(tempFilePath, {
                        flags: startByte > 0 ? 'a' : 'w'
                    });

                    fileStream.on('error', (error) => {
                        if (settled) return;
                        failDownload(new Error(`文件写入错误: ${error.message}`), false);
                    });

                    // 文件流写入完成（res 通过 pipe 触发 fileStream.end → finish）
                    // 在此进行完整性校验与重命名，确保文件已完整落盘
                    fileStream.on('finish', () => {
                        if (settled) return;

                        // === 下载完整性校验（rename 之前，任一失败则 reject 且不 rename） ===
                        // 1. 大小校验：若已知总大小，必须 downloadedBytes === totalSize
                        if (totalSize > 0) {
                            if (downloadedBytes !== totalSize) {
                                failDownload(new Error(`下载不完整: 已下载 ${downloadedBytes} / 总计 ${totalSize} 字节`), false);
                                return;
                            }
                        } else {
                            // 2. totalSize 未知（无 Content-Length 且无 Content-Range），
                            //    设置最小下载阈值 10KB，过小则判定为错误页面
                            const MIN_SIZE = 10240;
                            if (downloadedBytes < MIN_SIZE) {
                                failDownload(new Error(`下载内容过小 (${downloadedBytes} 字节)，可能为错误页面`), false);
                                return;
                            }
                        }

                        // 3. Content-Type 校验：防止镜像返回 200 + text/html 错误页
                        const contentType = res.headers['content-type'] || '';
                        if (contentType.toLowerCase().includes('text/html')) {
                            failDownload(new Error('服务器返回了 HTML 页面而非文件，镜像可能不可用'), false);
                            return;
                        }

                        // 校验通过，下载实质完成，先清除定时器避免 rename 期间误触发
                        clearTimers();

                        // 重命名临时文件为最终文件
                        fs.rename(tempFilePath, filePath, (err) => {
                            if (settled) return;
                            if (err) {
                                failDownload(new Error(`文件重命名失败: ${err.message}`), false);
                                return;
                            }

                            // 最终进度更新（完整性校验通过后才发）
                            onProgress({
                                progress: 100,
                                downloadedBytes,
                                totalBytes: totalSize,
                                speed: 0
                            });

                            succeedDownload();
                        });
                    });

                    // 启动数据停滞超时（等待首个数据块）
                    resetStallTimer();

                    // 监听数据接收
                    res.on('data', (chunk) => {
                        if (settled) return;
                        downloadedBytes += chunk.length;

                        // 每次收到数据重置停滞超时
                        resetStallTimer();

                        // 计算进度（节流，每秒最多更新10次）
                        const progress = totalSize > 0 ? (downloadedBytes / totalSize) * 100 : 0;
                        const now = Date.now();

                        if (now - lastProgress > 100 || progress >= 100) {
                            onProgress({
                                progress: Math.min(progress, 100),
                                downloadedBytes,
                                totalBytes: totalSize,
                                speed: this._calculateSpeed(chunk.length, now)
                            });
                            lastProgress = now;
                        }
                    });

                    // 监听响应流错误（网络中断等，可断点续传）
                    res.on('error', (error) => {
                        if (settled) return;
                        failDownload(new Error(`网络错误: ${error.message}`), true);
                    });

                    // 开始传输（pipe 会在 res 结束时自动调用 fileStream.end()）
                    res.pipe(fileStream);
                });

                currentReq = req;

                // 请求错误处理（DNS 解析失败、连接拒绝等，可断点续传）
                req.on('error', (error) => {
                    if (settled) return;
                    failDownload(new Error(`请求错误: ${error.message}`), true);
                });
            };

            // 启动首次请求
            try {
                doRequest(url, 0);
            } catch (error) {
                failDownload(new Error(`下载处理错误: ${error.message}`), false);
            }
        });
    }

    /**
     * 清理临时文件
     * 网络错误（超时/连接中断）保留临时文件以支持断点续传；
     * 内容错误（HTML/不完整/过小）删除临时文件避免残留脏数据。
     * @private
     * @param {string} tempFilePath - 临时文件路径
     * @param {boolean} keepForResume - 是否保留以支持断点续传
     */
    _cleanupTempFile(tempFilePath, keepForResume) {
        if (keepForResume) {
            logger.debug('保留临时文件用于断点续传', { tempFilePath });
            return;
        }
        if (fs.existsSync(tempFilePath)) {
            try {
                fs.unlinkSync(tempFilePath);
                logger.debug('已删除临时文件', { tempFilePath });
            } catch (error) {
                logger.warn('删除临时文件失败', { tempFilePath, error: error.message });
            }
        }
    }

    /**
     * 计算下载速度
     * @private
     */
    _calculateSpeed(chunkSize, timestamp) {
        if (!this._lastSpeedCalc || !this._lastSpeedTime) {
            this._lastSpeedCalc = chunkSize;
            this._lastSpeedTime = timestamp;
            return 0;
        }

        const timeDiff = timestamp - this._lastSpeedTime;
        if (timeDiff < 100) return 0; // 避免计算过于频繁

        const speed = (chunkSize / timeDiff) * 1000; // bytes per second
        this._lastSpeedCalc = chunkSize;
        this._lastSpeedTime = timestamp;
        
        return speed;
    }

    /**
     * 取消下载
     * @param {string} url - 下载链接
     * @param {string} filePath - 文件路径
     * @returns {boolean} 是否成功取消
     */
    cancelDownload(url, filePath) {
        const downloadId = `${url}_${filePath}`;
        
        if (this.activeDownloads.has(downloadId)) {
            this.activeDownloads.delete(downloadId);
            
            // 删除临时文件
            const tempFilePath = `${filePath}.tmp`;
            if (fs.existsSync(tempFilePath)) {
                try {
                    fs.unlinkSync(tempFilePath);
                } catch (error) {
                    logger.warn('删除临时文件失败', { tempFilePath, error: error.message });
                }
            }
            
            logger.info('已取消下载', { url, filePath });
            return true;
        }
        
        return false;
    }

    /**
     * 清理下载缓存
     * @param {string} downloadDir - 下载目录
     */
    async cleanup(downloadDir) {
        try {
            if (!fs.existsSync(downloadDir)) {
                return;
            }

            const files = fs.readdirSync(downloadDir);
            let deletedCount = 0;
            
            for (const file of files) {
                if (file.endsWith('.tmp')) {
                    try {
                        fs.unlinkSync(path.join(downloadDir, file));
                        deletedCount++;
                    } catch (error) {
                        logger.warn('删除临时文件失败', { file, error: error.message });
                    }
                }
            }

            logger.info('下载缓存清理完成', { downloadDir, deletedCount });
        } catch (error) {
            logger.error('清理下载缓存失败', { error: error.message });
        }
    }

    /**
     * 格式化文件大小
     * @param {number} bytes - 字节数
     * @returns {string} 格式化后的大小
     */
    formatFileSize(bytes) {
        if (bytes === 0) return '0 B';
        
        const units = ['B', 'KB', 'MB', 'GB'];
        const exp = Math.floor(Math.log(bytes) / Math.log(1024));
        const size = bytes / Math.pow(1024, exp);
        
        return `${size.toFixed(1)} ${units[exp]}`;
    }

    /**
     * 格式化下载速度
     * @param {number} bytesPerSecond - 每秒字节数
     * @returns {string} 格式化后的速度
     */
    formatSpeed(bytesPerSecond) {
        return `${this.formatFileSize(bytesPerSecond)}/s`;
    }

    /**
     * 延迟函数
     * @private
     */
    _delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * 获取活跃下载状态
     * @returns {Object} 活跃下载信息
     */
    getActiveDownloads() {
        return Array.from(this.activeDownloads.keys()).map(key => {
            const [url, filePath] = key.split('_');
            return { url, filePath };
        });
    }

    /**
     * 销毁下载管理器
     */
    destroy() {
        // 取消所有活跃下载
        for (const key of this.activeDownloads.keys()) {
            const [url, filePath] = key.split('_');
            this.cancelDownload(url, filePath);
        }
        
        this.activeDownloads.clear();
        logger.info('DownloadManager 已销毁');
    }
}

module.exports = DownloadManager;