/**
 * 主窗口模块
 *
 * 创建应用的主 BrowserWindow，加载前端页面（开发环境从 dev server，生产环境从 dist/index.html）。
 * 处理窗口最大化/还原事件通知、关闭拦截（最小化到托盘）。
 */

const path = require('path');
const fs = require('fs');
const { BrowserWindow, app } = require('electron');
const { logger } = require('../../logger');
const { state, ICON_PATH, PRELOAD_PATH, DIST_DIR } = require('./state');

/**
 * 创建主窗口
 */
function createWindow() {
    logger.info('开始创建主窗口', {
        width: 1200,
        height: 800,
        isDev: state.isDev,
        isPackaged: app.isPackaged,
        __dirname
    });

    state.mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: ICON_PATH,
        frame: false,
        webPreferences: {
            preload: PRELOAD_PATH,
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    state.mainWindow.on('maximize', () => {
        state.mainWindow?.webContents.send('window-maximize-change', true);
    });

    state.mainWindow.on('unmaximize', () => {
        state.mainWindow?.webContents.send('window-maximize-change', false);
    });

    let startUrl;
    if (state.isDev) {
        startUrl = 'http://localhost:3788';
    } else {
        const indexPath = path.join(DIST_DIR, 'index.html');
        logger.info('生产环境 index.html 路径', { indexPath, exists: fs.existsSync(indexPath) });
        startUrl = `file://${indexPath}`;
    }

    logger.info('加载窗口 URL', { startUrl, isDev: state.isDev });
    state.mainWindow.loadURL(startUrl);

    if (state.isDev) {
        logger.info('开发环境：打开开发者工具');
        state.mainWindow.webContents.openDevTools();
    }

    // 拦截窗口关闭事件，直接最小化到托盘
    state.mainWindow.on('close', (event) => {
        // 允许通过 close-app IPC 触发的关闭
        if (state.mainWindow._forceClose) {
            return;
        }
        event.preventDefault();
        // 延迟 require，避免循环依赖（main-window → tray → ... → main-window）
        const { minimizeToTray } = require('./tray');
        minimizeToTray();
    });

    state.mainWindow.on('closed', () => {
        logger.info('主窗口已关闭');
        state.mainWindow = null;
    });
}

module.exports = { createWindow };
