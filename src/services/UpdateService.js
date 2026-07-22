/**
 * 应用更新服务
 * 负责检查、下载和安装更新
 */

const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const { logger } = require('../../logger');
const GitHubApi = require('../utils/githubApi');
const { hasUpdate, getUpdateType, compareVersions } = require('../utils/version');
const DownloadManager = require('./DownloadManager.js');

class UpdateService {
    constructor(options = {}) {
        this.repo = options.repo || 'panydom/time-clock';
        this.checkInterval = options.checkInterval || 24 * 60 * 60 * 1000; // 24小时
        this.autoDownload = options.autoDownload !== false;
        this.userPreferences = options.userPreferences || {};
        // 最小检查间隔：防止短时间内重复请求
        this.minCheckInterval = options.minCheckInterval || 5 * 60 * 1000; // 默认 5 分钟

        this.githubApi = new GitHubApi(this.repo, {
            token: options.token || null,
            cacheTTL: options.cacheTTL || 5 * 60 * 1000
        });
        this.downloadManager = new DownloadManager({
            timeout:60 * 1000
        });
        this.updateChecker = null;
        this.isChecking = false;
        this.lastCheckTime = null;

        // 更新状态
        this.updateInfo = null;
        this.isUpdateAvailable = false;
        this.downloadProgress = 0;
        this.isDownloading = false;

        logger.info('UpdateService 初始化完成', { repo: this.repo });
    }

    /**
     * 启动定期更新检查
     */
    startAutoCheck() {
        if (this.updateChecker) {
            clearInterval(this.updateChecker);
        }
        
        this.updateChecker = setInterval(() => {
            this.checkForUpdates(true);
        }, this.checkInterval);
        
        logger.info('已启动自动更新检查', { interval: this.checkInterval });
    }

    /**
     * 停止自动更新检查
     */
    stopAutoCheck() {
        if (this.updateChecker) {
            clearInterval(this.updateChecker);
            this.updateChecker = null;
            logger.info('已停止自动更新检查');
        }
    }

    /**
     * 检查是否有更新
     * @param {boolean} silent - 是否为静默检查（不显示提示）
     * @returns {Promise<Object>} 更新信息
     */
    async checkForUpdates(silent = false) {
        // 节流：如果上次检查时间未过最小间隔，直接返回上次结果
        if (this.lastCheckTime && Date.now() - this.lastCheckTime.getTime() < this.minCheckInterval) {
            const timeSinceLast = Date.now() - this.lastCheckTime.getTime();
            const remainingTime = Math.ceil((this.minCheckInterval - timeSinceLast) / 1000);
            logger.debug('检查更新被节流', { lastCheck: this.lastCheckTime, remainingTime: `${remainingTime}s` });
            return this.updateInfo;
        }

        // 如果正在检查，等待当前检查完成
        if (this.isChecking) {
            logger.debug('更新检查正在进行中，等待完成');
            return new Promise((resolve) => {
                const checkInterval = setInterval(() => {
                    if (!this.isChecking) {
                        clearInterval(checkInterval);
                        resolve(this.updateInfo);
                    }
                }, 100);
            });
        }

        this.isChecking = true;
        this.lastCheckTime = new Date();
        
        try {
            logger.info('开始检查更新', { silent });
            
            // 获取当前版本
            const currentVersion = app.getVersion();
            
            // 获取最新版本信息
            const release = await this.githubApi.getLatestRelease();
            if (!release) {
                logger.info('未找到可用的更新');
                this.isUpdateAvailable = false;
                this.updateInfo = null;
                return null;
            }

            const latestVersion = release.tag_name.replace(/^v/, '');
            
            // 检查是否有更新
            const hasNewUpdate = hasUpdate(currentVersion, latestVersion, this.userPreferences.includePreRelease);
            
            if (!hasNewUpdate) {
                logger.info('当前已是最新版本', { current: currentVersion, latest: latestVersion });
                this.isUpdateAvailable = false;
                this.updateInfo = null;
                
                if (!silent) {
                    this.notifyUpdateResult({ hasUpdate: false, message: '当前已是最新版本' });
                }
                
                return null;
            }

            // 解析更新信息
            const updateInfo = this.githubApi.parseReleaseInfo(release);
            updateInfo.isNewer = compareVersions(latestVersion, currentVersion) > 0;
            updateInfo.updateType = getUpdateType(currentVersion, latestVersion);
            updateInfo.currentVersion = currentVersion;
            
            this.updateInfo = updateInfo;
            this.isUpdateAvailable = true;

            logger.info('发现新版本', {
                current: currentVersion,
                latest: latestVersion,
                updateType: updateInfo.updateType
            });

            // 校验是否已下载过该版本的安装包（支持应用重启后恢复"下载完成"状态）
            const downloadDir = path.join(app.getPath('temp'), 'time-clock-updates');
            const fileName = `TimeClock-Setup-${updateInfo.version}.exe`;
            const downloadedFilePath = path.join(downloadDir, fileName);
            logger.info("下载完成没有", {is: fs.existsSync(downloadedFilePath), downloadedFilePath})
            if (fs.existsSync(downloadedFilePath)) {
                try {
                    const stats = fs.statSync(downloadedFilePath);
                    // 校验文件大小匹配，避免残留的不完整文件被误判为已下载完成
                    if (updateInfo.downloadSize && stats.size === updateInfo.downloadSize) {
                        updateInfo.downloadComplete = true;
                        updateInfo.downloadedFile = downloadedFilePath;
                        logger.info('检测到已下载的更新包', { filePath: downloadedFilePath, size: stats.size });
                    } else {
                        logger.warn('已下载的更新包大小不匹配，可能不完整', {
                            expected: updateInfo.downloadSize,
                            actual: stats.size
                        });
                    }
                } catch (err) {
                    logger.warn('检查已下载文件失败', { filePath: downloadedFilePath, error: err.message });
                }
            }

            // 通知渲染进程
            this.notifyUpdateAvailable(updateInfo);

            // 如果设置了自动下载，开始下载
            if (this.autoDownload && this.userPreferences.autoDownload !== false) {
                logger.info('开始自动下载更新');
                this.downloadUpdate();
            }
            logger.info('更新检查完成', { updateInfo });
            return updateInfo;

        } catch (error) {
            // 识别速率限制错误，静默模式下降级为警告，不抛出
            const isRateLimitError = error.message.includes('速率限制') || error.message.includes('rate limit');
            if (isRateLimitError) {
                logger.warn('更新检查因速率限制失败', { error: error.message });
                if (!silent) {
                    this.notifyUpdateResult({
                        hasUpdate: false,
                        error: true,
                        message: 'API 请求频率限制，请稍后再试'
                    });
                }
                // 静默模式不抛出错误，避免频繁报错
                if (silent) {
                    this.isChecking = false;
                    return null;
                }
            } else {
                logger.error('检查更新失败', { error: error.message });
            }

            if (!silent) {
                this.notifyUpdateResult({
                    hasUpdate: false,
                    error: true,
                    message: '检查更新失败: ' + error.message
                });
            }

            // 非速率限制错误才抛出
            if (!isRateLimitError) {
                throw error;
            }
        } finally {
            this.isChecking = false;
        }
    }

    /**
     * 下载更新
     * @returns {Promise<boolean>} 下载是否成功
     */
    async downloadUpdate() {
        if (!this.updateInfo || !this.isUpdateAvailable) {
            throw new Error('没有可用的更新');
        }
        
        if (this.isDownloading) {
            logger.info('更新正在下载中');
            return false;
        }

        // 如果已经下载完成（如应用重启后检测到已下载文件），直接返回，不重复下载
        if (this.updateInfo.downloadComplete && this.updateInfo.downloadedFile) {
            logger.info('更新已下载完成，跳过重复下载', { filePath: this.updateInfo.downloadedFile });
            return true;
        }

        if (!this.updateInfo.downloadUrl) {
            throw new Error('更新包下载链接不可用');
        }

        this.isDownloading = true;
        this.downloadProgress = 0;
        
        try {
            logger.info('开始下载更新', { 
                version: this.updateInfo.version,
                url: this.updateInfo.downloadUrl,
                size: this.updateInfo.downloadSize
            });

            // 创建下载目录
            const downloadDir = path.join(app.getPath('temp'), 'time-clock-updates');
            if (!fs.existsSync(downloadDir)) {
                fs.mkdirSync(downloadDir, { recursive: true });
            }

            const fileName = `TimeClock-Setup-${this.updateInfo.version}.exe`;
            const filePath = path.join(downloadDir, fileName);

            // 开始下载
            await this.downloadManager.downloadFile({
                url: this.updateInfo.downloadUrl,
                filePath: filePath,
                onProgress: (progress) => {
                    this.downloadProgress = progress;
                    this.notifyDownloadProgress(progress);
                }
            });

            // 验证下载的文件
            const stats = fs.statSync(filePath);
            if (stats.size !== this.updateInfo.downloadSize) {
                throw new Error('下载文件完整性验证失败');
            }

            logger.info('更新下载完成', { filePath, size: stats.size });
            
            // 保存下载信息
            this.updateInfo.downloadedFile = filePath;
            this.updateInfo.downloadComplete = true;
            
            // 通知下载完成
            this.notifyDownloadComplete(this.updateInfo);
            
            return true;
            
        } catch (error) {
            logger.error('下载更新失败', { error: error.message });
            this.notifyDownloadError(error.message);
            throw error;
        } finally {
            this.isDownloading = false;
        }
    }

    /**
     * 安装更新
     * @returns {Promise<boolean>} 安装是否成功
     */
    async installUpdate() {
        if (!this.updateInfo || !this.updateInfo.downloadedFile) {
            throw new Error('没有已下载的更新文件');
        }

        const installerPath = this.updateInfo.downloadedFile;
        
        if (!fs.existsSync(installerPath)) {
            throw new Error('安装文件不存在或已被删除');
        }

        try {
            logger.info('开始安装更新', { installerPath });
            
            // 通知渲染进程即将重启
            this.notifyBeforeInstall();
            
            // 延迟一下让用户看到提示
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // 执行安装程序
            const { exec } = require('child_process');
            const command = `"${installerPath}" /SILENT /NORESTART`;
            
            exec(command, (error, stdout, stderr) => {
                if (error) {
                    logger.error('安装程序执行失败', { error: error.message });
                } else {
                    logger.info('安装程序已启动', { stdout });
                }
            });
            
            // 退出应用，让安装程序继续
            logger.info('应用即将退出以完成更新');
            app.quit();
            
            return true;
            
        } catch (error) {
            logger.error('安装更新失败', { error: error.message });
            throw error;
        }
    }

    /**
     * 获取更新检查状态
     * @returns {Object} 当前状态信息
     */
    getStatus() {
        return {
            isChecking: this.isChecking,
            isUpdateAvailable: this.isUpdateAvailable,
            isDownloading: this.isDownloading,
            downloadProgress: this.downloadProgress,
            updateInfo: this.updateInfo,
            lastCheckTime: this.lastCheckTime
        };
    }

    /**
     * 检查是否有可用的更新
     * @returns {boolean} 是否有更新可用
     */
    hasAvailableUpdate() {
        logger.debug('查询是否有可用更新', { isUpdateAvailable: this.isUpdateAvailable });
        return this.isUpdateAvailable && this.updateInfo !== null;
    }

    /**
     * 设置用户偏好
     * @param {Object} preferences - 用户偏好设置
     */
    setUserPreferences(preferences) {
        this.userPreferences = { ...this.userPreferences, ...preferences };
        
        // 更新检查间隔
        if (preferences.checkInterval) {
            this.checkInterval = preferences.checkInterval;
            if (this.updateChecker) {
                this.startAutoCheck();
            }
        }
        
        logger.info('已更新用户偏好设置', { preferences: this.userPreferences });
    }

    /**
     * 通知渲染进程有更新可用
     * @private
     */
    notifyUpdateAvailable(updateInfo) {
        const { BrowserWindow } = require('electron');
        const windows = BrowserWindow.getAllWindows();
        
        windows.forEach(window => {
            if (!window.isDestroyed()) {
                window.webContents.send('update-available', updateInfo);
            }
        });
    }

    /**
     * 通知下载进度
     * @private
     */
    notifyDownloadProgress(progress) {
        const { BrowserWindow } = require('electron');
        const windows = BrowserWindow.getAllWindows();
        
        windows.forEach(window => {
            if (!window.isDestroyed()) {
                window.webContents.send('download-progress', progress);
            }
        });
    }

    /**
     * 通知下载完成
     * @private
     */
    notifyDownloadComplete(updateInfo) {
        const { BrowserWindow } = require('electron');
        const windows = BrowserWindow.getAllWindows();
        
        windows.forEach(window => {
            if (!window.isDestroyed()) {
                window.webContents.send('download-complete', updateInfo);
            }
        });
    }

    /**
     * 通知下载错误
     * @private
     */
    notifyDownloadError(error) {
        const { BrowserWindow } = require('electron');
        const windows = BrowserWindow.getAllWindows();
        
        windows.forEach(window => {
            if (!window.isDestroyed()) {
                window.webContents.send('download-error', { error });
            }
        });
    }

    /**
     * 通知更新检查结果
     * @private
     */
    notifyUpdateResult(result) {
        const { BrowserWindow } = require('electron');
        const windows = BrowserWindow.getAllWindows();
        
        windows.forEach(window => {
            if (!window.isDestroyed()) {
                window.webContents.send('update-check-result', result);
            }
        });
    }

    /**
     * 通知即将安装更新
     * @private
     */
    notifyBeforeInstall() {
        const { BrowserWindow } = require('electron');
        const windows = BrowserWindow.getAllWindows();
        
        windows.forEach(window => {
            if (!window.isDestroyed()) {
                window.webContents.send('before-install');
            }
        });
    }

    /**
     * 释放资源
     */
    destroy() {
        this.stopAutoCheck();
        this.downloadManager.destroy();
        logger.info('UpdateService 已销毁');
    }
}

module.exports = UpdateService;