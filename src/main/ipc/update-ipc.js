/**
 * 更新系统 IPC 处理器
 *
 * 封装对 UpdateService 的调用，提供以下接口：
 *   - check-for-updates:       检查更新
 *   - download-update:         下载更新
 *   - install-update:          安装更新
 *   - get-update-status:       获取更新状态
 *   - has-available-update:    检查是否有可用更新
 *   - get-update-preferences:  获取更新偏好设置
 *   - update-preferences:      更新偏好设置
 */

const { ipcMain } = require('electron');
const { logger, ipcLogger } = require('../../../logger');
const { state } = require('../state');

/**
 * 注册更新系统相关的 IPC 处理器
 */
function register() {
    // 检查更新
    ipcMain.handle('check-for-updates', async (event, silent) => {
        logger.info('收到渲染进程的check-for-updates请求', { silent });

        try {
            if (!state.updateService) {
                throw new Error('更新服务未初始化');
            }

            logger.info('开始调用updateService.checkForUpdates');
            const updateInfo = await state.updateService.checkForUpdates(silent);
            logger.info('IPC处理完成，准备返回给渲染进程', { hasResult: !!updateInfo });

            return updateInfo;
        } catch (error) {
            logger.error('检查更新失败', { error: error.message });
            ipcLogger.error('check-for-updates', error);
            throw error;
        }
    });

    // 下载更新
    ipcMain.handle('download-update', async () => {
        ipcLogger.incoming('download-update', null);
        try {
            if (!state.updateService) {
                throw new Error('更新服务未初始化');
            }
            return await state.updateService.downloadUpdate();
        } catch (error) {
            logger.error('下载更新失败', { error: error.message });
            ipcLogger.error('download-update', error);
            throw error;
        }
    });

    // 安装更新
    ipcMain.handle('install-update', async () => {
        ipcLogger.incoming('install-update', null);
        try {
            if (!state.updateService) {
                throw new Error('更新服务未初始化');
            }
            return await state.updateService.installUpdate();
        } catch (error) {
            logger.error('安装更新失败', { error: error.message });
            ipcLogger.error('install-update', error);
            throw error;
        }
    });

    // 获取更新状态
    ipcMain.handle('get-update-status', () => {
        ipcLogger.incoming('get-update-status', null);
        try {
            if (!state.updateService) {
                throw new Error('更新服务未初始化');
            }
            return state.updateService.getStatus();
        } catch (error) {
            logger.error('获取更新状态失败', { error: error.message });
            ipcLogger.error('get-update-status', error);
            throw error;
        }
    });

    // 检查是否有可用更新
    ipcMain.handle('has-available-update', () => {
        ipcLogger.incoming('has-available-update', null);
        try {
            if (!state.updateService) {
                return false;
            }
            return state.updateService.hasAvailableUpdate();
        } catch (error) {
            logger.error('检查可用更新失败', { error: error.message });
            return false;
        }
    });

    // 获取更新偏好设置
    ipcMain.handle('get-update-preferences', () => {
        ipcLogger.incoming('get-update-preferences', null);
        try {
            if (!state.updateService) {
                throw new Error('更新服务未初始化');
            }
            return state.updateService.userPreferences || {};
        } catch (error) {
            logger.error('获取更新偏好设置失败', { error: error.message });
            ipcLogger.error('get-update-preferences', error);
            throw error;
        }
    });

    // 更新偏好设置
    ipcMain.handle('update-preferences', async (event, preferences) => {
        ipcLogger.incoming('update-preferences', preferences);
        try {
            if (!state.updateService) {
                throw new Error('更新服务未初始化');
            }
            state.updateService.setUserPreferences(preferences);
            return { success: true };
        } catch (error) {
            logger.error('更新偏好设置失败', { error: error.message });
            ipcLogger.error('update-preferences', error);
            throw error;
        }
    });
}

module.exports = { register };
