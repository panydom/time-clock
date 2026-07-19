/**
 * 下载管理器
 * 负责处理文件下载，支持进度监控和断点续传
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { logger } = require('../../logger');

class DownloadManager {
    constructor(options = {}) {
        this.maxRetries = options.maxRetries || 3;
        this.retryDelay = options.retryDelay || 1000;
        this.timeout = options.timeout || 30000;
        this.activeDownloads = new Map();
        
        logger.info('DownloadManager 初始化完成');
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
                
                const result = await this._performDownload({
                    url,
                    filePath,
                    onProgress,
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
     * @private
     */
    _performDownload(options) {
        const { url, filePath, onProgress, resume } = options;
        
        return new Promise((resolve, reject) => {
            const downloadId = `${url}_${filePath}`;
            this.activeDownloads.set(downloadId, true);
            
            const tempFilePath = `${filePath}.tmp`;
            let startByte = 0;
            
            // 检查是否支持断点续传
            if (resume && fs.existsSync(tempFilePath)) {
                startByte = fs.statSync(tempFilePath).size;
                logger.debug('发现未完成的下载，支持断点续传', { tempFilePath, startByte });
            }

            const requestOptions = {
                method: 'GET',
                headers: {
                    'User-Agent': 'TimeClock-Downloader'
                }
            };

            // 添加 Range 头支持断点续传
            if (startByte > 0) {
                requestOptions.headers['Range'] = `bytes=${startByte}-`;
            }

            const req = https.get(url, requestOptions, (res) => {
                try {
                    // 检查响应状态
                    if (res.statusCode !== 200 && res.statusCode !== 206) {
                        reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
                        return;
                    }

                    // 获取文件总大小
                    const contentRange = res.headers['content-range'];
                    const contentLength = res.headers['content-length'];
                    let totalSize = startByte;
                    
                    if (contentRange) {
                        // Content-Range: bytes 1000-1999/5000
                        const match = contentRange.match(/bytes \d+-\d+\/(\d+)/);
                        if (match) {
                            totalSize = parseInt(match[1], 10);
                        }
                    } else if (contentLength) {
                        totalSize = startByte + parseInt(contentLength, 10);
                    }

                    logger.debug('下载响应信息', {
                        statusCode: res.statusCode,
                        totalSize,
                        startByte,
                        headers: res.headers
                    });

                    // 创建文件写入流
                    const fileStream = fs.createWriteStream(tempFilePath, {
                        flags: startByte > 0 ? 'a' : 'w'
                    });

                    let downloadedBytes = startByte;
                    let lastProgress = 0;

                    // 监听数据接收
                    res.on('data', (chunk) => {
                        downloadedBytes += chunk.length;
                        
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

                    // 监听数据传输完成
                    res.on('end', () => {
                        fileStream.end();
                        
                        // 重命名临时文件
                        fs.rename(tempFilePath, filePath, (err) => {
                            if (err) {
                                reject(new Error(`文件重命名失败: ${err.message}`));
                                return;
                            }
                            
                            // 最终进度更新
                            onProgress({
                                progress: 100,
                                downloadedBytes,
                                totalBytes: totalSize,
                                speed: 0
                            });
                            
                            resolve(true);
                        });
                    });

                    // 监听错误
                    res.on('error', (error) => {
                        fileStream.destroy();
                        reject(new Error(`网络错误: ${error.message}`));
                    });

                    fileStream.on('error', (error) => {
                        reject(new Error(`文件写入错误: ${error.message}`));
                    });

                    // 开始传输
                    res.pipe(fileStream);
                    
                } catch (error) {
                    reject(new Error(`下载处理错误: ${error.message}`));
                }
            });

            // 请求错误处理
            req.on('error', (error) => {
                reject(new Error(`请求错误: ${error.message}`));
            });

            // 超时处理
            req.setTimeout(this.timeout, () => {
                req.destroy();
                reject(new Error(`下载超时 (${this.timeout}ms)`));
            });
        });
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