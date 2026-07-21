/**
 * 简约窗口模块（Compact Window）
 *
 * 提供一个轻量级的待办事项查看窗口，可置顶显示，适合在工作时快速查看。
 * 窗口位置可持久化（每次移动后自动保存，重启后恢复）。
 * 关闭时改为隐藏（复用窗口，避免反复创建）。
 */

const path = require('path');
const fs = require('fs');
const { BrowserWindow } = require('electron');
const { logger } = require('../../logger');
const dataAccess = require('../../data-access');
const { state, PUBLIC_DIR, ICON_PATH, PRELOAD_PATH } = require('./state');

// 简约窗口位置持久化
let compactWindowSaveTimer = null;
const COMPACT_POSITION_KEY = 'compact-window-position';

/**
 * 保存简约窗口位置到数据库
 */
async function saveCompactWindowPosition(x, y) {
    try {
        await dataAccess.updatePreference(COMPACT_POSITION_KEY, { x, y });
    } catch (err) {
        logger.error('保存简约窗口位置失败', { error: err.message });
    }
}

/**
 * 读取上次保存的简约窗口位置
 * @returns {Promise<{x: number, y: number}|null>}
 */
async function getSavedCompactWindowPosition() {
    try {
        const pos = await dataAccess.getPreference(COMPACT_POSITION_KEY);
        if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
            return pos;
        }
    } catch (err) {
        logger.debug('读取简约窗口位置失败', { error: err.message });
    }
    return null;
}

/**
 * 创建或显示简约窗口
 * 如果窗口已存在则显示并聚焦，否则创建新窗口。
 */
async function createCompactWindow() {
    if (state.compactWindow && !state.compactWindow.isDestroyed()) {
        state.compactWindow.show();
        state.compactWindow.focus();
        // 延迟 require，避免循环依赖
        const tray = require('./tray');
        tray.updateTrayMenu();
        return;
    }

    const compactPath = path.join(PUBLIC_DIR, 'compact.html');
    logger.info('创建简约窗口', { compactPath, exists: fs.existsSync(compactPath) });

    // 恢复上次保存的位置
    const savedPos = await getSavedCompactWindowPosition();
    const windowOptions = {
        width: 380,
        height: 520,
        minWidth: 300,
        minHeight: 400,
        icon: ICON_PATH,
        frame: false,
        transparent: true,
        resizable: true,
        alwaysOnTop: true,
        skipTaskbar: false,
        show: false,
        webPreferences: {
            preload: PRELOAD_PATH,
            nodeIntegration: false,
            contextIsolation: true,
        },
    };

    if (savedPos) {
        windowOptions.x = savedPos.x;
        windowOptions.y = savedPos.y;
        logger.info('恢复简约窗口位置', { x: savedPos.x, y: savedPos.y });
    }

    state.compactWindow = new BrowserWindow(windowOptions);

    // 加载简约窗口 HTML
    state.compactWindow.loadFile(compactPath);

    // 开发模式：支持 Ctrl+R / F5 刷新简约窗口，方便实时预览修改
    if (state.isDev) {
        state.compactWindow.webContents.on('before-input-event', (event, input) => {
            if (input.key === 'r' && (input.control || input.meta)) {
                state.compactWindow.reload();
                event.preventDefault();
            } else if (input.key === 'F5') {
                state.compactWindow.reload();
                event.preventDefault();
            }
        });
    }

    state.compactWindow.once('ready-to-show', () => {
        state.compactWindow.show();
        state.compactWindow.focus();
        const tray = require('./tray');
        tray.updateTrayMenu();
        logger.info('简约窗口已显示');
    });

    // 监听窗口移动事件，自动保存位置（防抖 500ms）
    state.compactWindow.on('move', () => {
        if (compactWindowSaveTimer) clearTimeout(compactWindowSaveTimer);
        compactWindowSaveTimer = setTimeout(() => {
            if (state.compactWindow && !state.compactWindow.isDestroyed()) {
                const [x, y] = state.compactWindow.getPosition();
                saveCompactWindowPosition(x, y);
            }
        }, 500);
    });

    // 拦截关闭事件，改为隐藏（复用窗口，避免反复创建）
    state.compactWindow.on('close', (event) => {
        if (state.compactWindow._forceClose) {
            return;
        }
        event.preventDefault();
        state.compactWindow.hide();
        const tray = require('./tray');
        tray.updateTrayMenu();
    });

    state.compactWindow.on('closed', () => {
        logger.info('简约窗口已销毁');
        state.compactWindow = null;
        const tray = require('./tray');
        tray.updateTrayMenu();
    });
}

module.exports = {
    createCompactWindow,
    saveCompactWindowPosition,
    getSavedCompactWindowPosition,
};
