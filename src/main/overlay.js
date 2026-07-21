/**
 * 右下角浮层提醒模块（Overlay）
 *
 * 在屏幕右下角显示一个无边框透明的小窗口，实时展示下一个即将到来的待办提醒。
 * 窗口不抢焦点、不在任务栏显示、始终置顶。
 *
 * 数据流：
 *   findNextReminder() → updateOverlayContent() → overlayWindow.webContents.send('overlay-update', todo)
 */

const path = require('path');
const fs = require('fs');
const { BrowserWindow, screen } = require('electron');
const { logger } = require('../../logger');
const dataAccess = require('../../data-access');
const { state, PUBLIC_DIR, ICON_PATH, PRELOAD_PATH } = require('./state');

const OVERLAY_WIDTH = 340;
const OVERLAY_HEIGHT = 80;
const OVERLAY_MARGIN = 20; // 距屏幕右下角的边距

/**
 * 查找下一个即将到来的待办提醒
 * 排除已完成的、已提醒过的、以及已过期的
 * @returns {Object|null} 包含 id、title、reminderTime 的待办对象，或 null
 */
function findNextReminder() {
    const todos = dataAccess.getTodos();
    const now = new Date();

    // 筛选：未完成、有提醒时间、尚未提醒过、且提醒时间在未来的
    const upcoming = todos
        .filter(t =>
            !t.completed &&
            t.reminderTime &&
            !t.reminded &&
            new Date(t.reminderTime).getTime() > now.getTime()
        )
        .map(t => ({
            id: t.id,
            title: t.title,
            reminderTime: t.reminderTime,
            repeat: t.repeat,
        }))
        .sort((a, b) =>
            new Date(a.reminderTime).getTime() - new Date(b.reminderTime).getTime()
        );

    if (upcoming.length === 0) return null;

    // 返回时间最近的一个
    return upcoming[0];
}

/**
 * 更新浮层内容：查找下一个提醒并推送到浮层窗口
 */
function updateOverlayContent() {
    if (!state.overlayEnabled) {
        // 如果用户关闭了浮层，直接隐藏
        if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
            state.overlayWindow.webContents.send('overlay-update', null);
        }
        return;
    }

    const next = findNextReminder();

    if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
        if (next) {
            state.overlayWindow.webContents.send('overlay-update', next);
            // 如果窗口已隐藏则显示
            if (!state.overlayWindow.isVisible()) {
                state.overlayWindow.showInactive(); // 显示但不抢焦点
            }
        } else {
            state.overlayWindow.webContents.send('overlay-update', null);
        }
    }
}

/**
 * 重新计算浮层窗口位置（在显示器尺寸变化时调用）
 */
function repositionOverlay() {
    if (!state.overlayWindow || state.overlayWindow.isDestroyed()) return;
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;
    state.overlayWindow.setBounds({
        x: screenWidth - OVERLAY_WIDTH - OVERLAY_MARGIN,
        y: screenHeight - OVERLAY_HEIGHT - OVERLAY_MARGIN,
    });
    logger.debug('浮层窗口位置已调整');
}

/**
 * 创建浮层窗口
 */
function createOverlayWindow() {
    if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
        return;
    }

    const overlayPath = path.join(PUBLIC_DIR, 'overlay.html');
    logger.info('创建浮层窗口', { overlayPath, exists: fs.existsSync(overlayPath) });

    // 获取主显示器的尺寸，将浮层放置在右下角
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

    state.overlayWindow = new BrowserWindow({
        width: OVERLAY_WIDTH,
        height: OVERLAY_HEIGHT,
        x: screenWidth - OVERLAY_WIDTH - OVERLAY_MARGIN,
        y: screenHeight - OVERLAY_HEIGHT - OVERLAY_MARGIN,
        icon: ICON_PATH,
        frame: false,
        transparent: true,
        resizable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        show: false, // 初始隐藏，有提醒时才显示
        focusable: false, // 不抢焦点
        webPreferences: {
            preload: PRELOAD_PATH,
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    // 加载浮层 HTML
    state.overlayWindow.loadFile(overlayPath);

    state.overlayWindow.once('ready-to-show', () => {
        // 加载完成后立即更新内容
        updateOverlayContent();
        logger.info('浮层窗口已就绪');
    });

    state.overlayWindow.on('closed', () => {
        logger.info('浮层窗口已销毁');
        state.overlayWindow = null;
    });

    // 如果显示器尺寸变化（如拔插显示器），更新位置
    screen.on('display-metrics-changed', () => {
        repositionOverlay();
    });
}

/**
 * 切换浮层提醒的开启/关闭状态
 * @returns {boolean} 切换后的状态（true=开启）
 */
function toggleOverlay() {
    state.overlayEnabled = !state.overlayEnabled;
    logger.info('浮层提醒已切换', { enabled: state.overlayEnabled });

    if (!state.overlayEnabled) {
        // 关闭浮层
        if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
            state.overlayWindow.webContents.send('overlay-update', null);
            state.overlayWindow.hide();
        }
    } else {
        // 启用浮层，立即更新内容
        updateOverlayContent();
    }

    // 延迟 require，避免循环依赖（tray → overlay → tray）
    const tray = require('./tray');
    tray.updateTrayMenu();

    return state.overlayEnabled;
}

/**
 * 销毁浮层窗口
 */
function destroyOverlayWindow() {
    if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
        state.overlayWindow.destroy();
        state.overlayWindow = null;
        logger.info('浮层窗口已销毁');
    }
}

module.exports = {
    findNextReminder,
    updateOverlayContent,
    createOverlayWindow,
    repositionOverlay,
    toggleOverlay,
    destroyOverlayWindow,
};
