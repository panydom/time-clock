/**
 * 更新偏好设置管理器
 * 负责保存和读取用户的更新设置
 */

const path = require('path');
const fs = require('fs');
const { logger } = require('../../logger');

class UpdatePreferences {
    constructor(dataAccess) {
        this.dataAccess = dataAccess;
        this.preferences = this.getDefaultPreferences();
        this.settingsKey = 'update_preferences';
        
        logger.info('UpdatePreferences 初始化');
    }

    /**
     * 获取默认偏好设置
     */
    getDefaultPreferences() {
        return {
            // 自动检查设置
            autoCheck: true,
            checkInterval: 24 * 60 * 60 * 1000, // 24小时（毫秒）
            checkOnStartup: true,
            
            // 下载设置
            autoDownload: false,
            downloadPath: null, // 为null时使用系统临时目录
            
            // 更新类型
            includePreRelease: false,
            notifyMajorOnly: false,
            
            // 通知设置
            showNotification: true,
            showDownloadProgress: true,
            
            // 高级设置
            proxyUrl: '',
            enableLogging: true,
            
            // 统计信息
            lastCheckTime: null,
            lastUpdateTime: null,
            skipVersions: [] // 用户选择跳过的版本
        };
    }

    /**
     * 从数据库加载偏好设置
     */
    async loadPreferences() {
        try {
            const stored = await this.dataAccess.getPreference(this.settingsKey);
            if (stored && typeof stored === 'object') {
                this.preferences = {
                    ...this.getDefaultPreferences(),
                    ...stored
                };
                logger.info('已加载更新偏好设置');
            }
            return this.preferences;
        } catch (error) {
            logger.error('加载更新偏好设置失败', { error: error.message });
            return this.preferences;
        }
    }

    /**
     * 保存偏好设置到数据库
     */
    async savePreferences(newPreferences) {
        try {
            this.preferences = {
                ...this.preferences,
                ...newPreferences
            };
            
            await this.dataAccess.updatePreference(this.settingsKey, this.preferences);
            logger.info('已保存更新偏好设置');
            
            return this.preferences;
        } catch (error) {
            logger.error('保存更新偏好设置失败', { error: error.message });
            throw error;
        }
    }

    /**
     * 获取所有偏好设置
     */
    getPreferences() {
        return { ...this.preferences };
    }

    /**
     * 获取单个偏好设置
     */
    getPreference(key) {
        return this.preferences[key];
    }

    /**
     * 更新偏好设置
     */
    async updatePreferences(updates) {
        return await this.savePreferences(updates);
    }

    /**
     * 更新最后检查时间
     */
    async updateLastCheckTime() {
        return await this.savePreferences({
            lastCheckTime: new Date().toISOString()
        });
    }

    /**
     * 更新最后更新安装时间
     */
    async updateLastUpdateTime() {
        return await this.savePreferences({
            lastUpdateTime: new Date().toISOString()
        });
    }

    /**
     * 跳过指定版本
     */
    async skipVersion(version) {
        const skipVersions = [...this.preferences.skipVersions];
        if (!skipVersions.includes(version)) {
            skipVersions.push(version);
            return await this.savePreferences({ skipVersions });
        }
        return this.preferences;
    }

    /**
     * 取消跳过指定版本
     */
    async unskipVersion(version) {
        const skipVersions = this.preferences.skipVersions.filter(v => v !== version);
        return await this.savePreferences({ skipVersions });
    }

    /**
     * 检查是否跳过指定版本
     */
    isVersionSkipped(version) {
        return this.preferences.skipVersions.includes(version);
    }

    /**
     * 获取检查间隔（小时）
     */
    getCheckIntervalHours() {
        return this.preferences.checkInterval / (60 * 60 * 1000);
    }

    /**
     * 设置检查间隔（小时）
     */
    async setCheckIntervalHours(hours) {
        return await this.savePreferences({
            checkInterval: hours * 60 * 60 * 1000
        });
    }

    /**
     * 检查是否需要自动检查更新
     */
    shouldAutoCheck() {
        if (!this.preferences.autoCheck) {
            return false;
        }

        if (!this.preferences.lastCheckTime) {
            return true;
        }

        const lastCheck = new Date(this.preferences.lastCheckTime);
        const now = new Date();
        const timeDiff = now.getTime() - lastCheck.getTime();

        return timeDiff >= this.preferences.checkInterval;
    }

    /**
     * 重置所有设置
     */
    async resetToDefaults() {
        this.preferences = this.getDefaultPreferences();
        return await this.savePreferences(this.preferences);
    }

    /**
     * 导出设置
     */
    exportSettings() {
        const exportData = {
            ...this.preferences,
            exportTime: new Date().toISOString(),
            appVersion: require('../../package.json').version
        };
        return JSON.stringify(exportData, null, 2);
    }

    /**
     * 导入设置
     */
    async importSettings(settingsJson) {
        try {
            const settings = JSON.parse(settingsJson);
            
            // 验证设置格式
            if (!settings || typeof settings !== 'object') {
                throw new Error('无效的设置格式');
            }

            // 过滤有效的设置项，避免导入无效数据
            const validKeys = Object.keys(this.getDefaultPreferences());
            const filteredSettings = {};
            
            for (const key of validKeys) {
                if (key in settings) {
                    filteredSettings[key] = settings[key];
                }
            }

            return await this.savePreferences(filteredSettings);
        } catch (error) {
            logger.error('导入设置失败', { error: error.message });
            throw new Error('导入设置失败: ' + error.message);
        }
    }
}

module.exports = UpdatePreferences;