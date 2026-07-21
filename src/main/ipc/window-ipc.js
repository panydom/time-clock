/**
 * 窗口控制 IPC 处理器
 *
 * 包含三类窗口的 IPC：
 *   1. 主窗口控制：最小化、最大化、关闭、退出、置顶判断
 *   2. 浮层窗口：获取状态、关闭、隐藏并打开主窗口
 *   3. 简约窗口：打开、关闭、打开主窗口、切换置顶、获取轻量数据
 */

const { ipcMain, app } = require('electron');
const { logger } = require('../../../logger');
const dataAccess = require('../../../data-access');
const { state } = require('../state');
const { minimizeToTray, destroyTray, updateTrayMenu } = require('../tray');
const { createCompactWindow } = require('../compact-window');
const { findNextReminder, toggleOverlay } = require('../overlay');

/**
 * 注册窗口控制相关的 IPC 处理器
 */
function register() {
    // ========== 主窗口控制 IPC ==========

    ipcMain.on('window-minimize', () => {
        state.mainWindow?.minimize();
    });

    ipcMain.on('window-maximize', () => {
        if (state.mainWindow?.isMaximized()) {
            state.mainWindow.unmaximize();
        } else {
            state.mainWindow?.maximize();
        }
    });

    ipcMain.on('window-close', () => {
        // 点击关闭按钮直接最小化到托盘
        minimizeToTray();
    });

    ipcMain.handle('close-app', () => {
        logger.info('用户选择退出应用');
        destroyTray();
        if (state.compactWindow && !state.compactWindow.isDestroyed()) {
            state.compactWindow._forceClose = true;
            state.compactWindow.close();
        }
        if (state.mainWindow) {
            state.mainWindow._forceClose = true;
            state.mainWindow.close();
        } else {
            app.quit();
        }
    });

    ipcMain.handle('minimize-to-tray', () => {
        minimizeToTray();
    });

    ipcMain.handle('window-is-maximized', () => {
        return state.mainWindow?.isMaximized() ?? false;
    });

    // ========== 浮层窗口 IPC ==========

    ipcMain.handle('get-overlay-state', () => {
        return findNextReminder();
    });

    ipcMain.handle('close-overlay', () => {
        toggleOverlay();
        return state.overlayEnabled;
    });

    ipcMain.handle('hide-overlay-and-open-main', () => {
        // 临时隐藏浮层（不改变 overlayEnabled 状态）
        if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
            state.overlayWindow.hide();
        }
        // 打开主窗口
        if (state.mainWindow) {
            state.mainWindow.show();
            state.mainWindow.focus();
        }
    });

    // ========== 简约窗口 IPC ==========

    ipcMain.handle('open-compact-window', () => {
        createCompactWindow();
    });

    ipcMain.on('compact-close', () => {
        if (state.compactWindow && !state.compactWindow.isDestroyed()) {
            state.compactWindow.hide();
            updateTrayMenu();
        }
    });

    ipcMain.on('compact-open-main', () => {
        if (state.mainWindow) {
            state.mainWindow.show();
            state.mainWindow.focus();
        }
    });

    // 简约窗口置顶切换
    ipcMain.handle('compact-toggle-ontop', () => {
        if (state.compactWindow && !state.compactWindow.isDestroyed()) {
            const isOnTop = state.compactWindow.isAlwaysOnTop();
            state.compactWindow.setAlwaysOnTop(!isOnTop);
            logger.info('简约窗口置顶状态已切换', { isOnTop: !isOnTop });
            return !isOnTop;
        }
        return false;
    });

    // 简约窗口专用的轻量数据获取（只返回关键字段，减少数据传输）
    ipcMain.handle('get-compact-todos', async () => {
        try {
            // 从磁盘重新加载，以捕获 CLI 等外部进程的修改
            dataAccess.reload();
            const todos = dataAccess.getTodos();
            return todos.map(t => ({
                id: t.id,
                title: t.title,
                reminderTime: t.reminderTime,
                repeat: t.repeat,
                completed: t.completed,
                pinned: t.pinned,
            }));
        } catch (error) {
            logger.error('获取简约窗口待办失败', { error: error.message });
            return [];
        }
    });
}

module.exports = { register };
