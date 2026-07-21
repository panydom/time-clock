/**
 * 系统托盘模块（Tray）
 *
 * 管理系统托盘图标的创建、销毁、右键菜单。
 * 提供最小化到托盘功能。
 *
 * 菜单项：
 *   - 显示窗口
 *   - 显示/关闭简约窗口
 *   - 开启/关闭右下角浮层提醒
 *   - 退出
 */

const { app, Menu, Tray } = require('electron');
const { logger } = require('../../logger');
const { state, getAppDisplayName, ICON_PATH } = require('./state');

/**
 * 获取简约窗口菜单项标签
 */
function getCompactLabel() {
    if (state.compactWindow && !state.compactWindow.isDestroyed() && state.compactWindow.isVisible()) {
        return '关闭简约窗口';
    }
    return '显示简约窗口';
}

/**
 * 获取浮层提醒菜单项标签
 */
function getOverlayLabel() {
    return state.overlayEnabled ? '关闭右下角浮层提醒' : '开启右下角浮层提醒';
}

/**
 * 处理托盘菜单中"简约窗口"的点击
 */
function handleCompactTrayClick() {
    if (state.compactWindow && !state.compactWindow.isDestroyed() && state.compactWindow.isVisible()) {
        state.compactWindow.hide();
        updateTrayMenu();
    } else {
        // 延迟 require，避免循环依赖（compact-window → tray → compact-window）
        const { createCompactWindow } = require('./compact-window');
        createCompactWindow();
    }
}

/**
 * 更新托盘右键菜单
 * 在窗口状态变化（如简约窗口显示/隐藏、浮层开关）时调用。
 */
function updateTrayMenu() {
    if (!state.tray || state.tray.isDestroyed()) return;
    const compactLabel = getCompactLabel();
    const overlayLabel = getOverlayLabel();
    const contextMenu = Menu.buildFromTemplate([
        {
            label: '显示窗口',
            click: () => {
                state.mainWindow?.show();
                state.mainWindow?.focus();
            }
        },
        { type: 'separator' },
        {
            label: compactLabel,
            click: () => {
                handleCompactTrayClick();
            }
        },
        { type: 'separator' },
        {
            label: overlayLabel,
            click: () => {
                // 延迟 require，避免循环依赖（overlay → tray → overlay）
                const { toggleOverlay } = require('./overlay');
                toggleOverlay();
            }
        },
        { type: 'separator' },
        {
            label: '退出',
            click: () => {
                if (state.compactWindow && !state.compactWindow.isDestroyed()) {
                    state.compactWindow._forceClose = true;
                }
                if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
                    state.overlayWindow._forceClose = true;
                }
                if (state.mainWindow) {
                    state.mainWindow._forceClose = true;
                }
                app.quit();
            }
        }
    ]);
    state.tray.setContextMenu(contextMenu);
}

/**
 * 创建系统托盘图标
 */
function createTray() {
    if (state.tray) return;
    try {
        state.tray = new Tray(ICON_PATH);
        state.tray.setToolTip(getAppDisplayName());
        updateTrayMenu();
        state.tray.on('double-click', () => {
            state.mainWindow?.show();
            state.mainWindow?.focus();
        });
        logger.info('系统托盘已创建');
    } catch (error) {
        logger.error('创建系统托盘失败', { error: error.message });
    }
}

/**
 * 销毁系统托盘
 */
function destroyTray() {
    if (state.tray) {
        state.tray.destroy();
        state.tray = null;
        logger.info('系统托盘已销毁');
    }
}

/**
 * 最小化到系统托盘
 * 自动创建托盘（如果尚未创建），然后隐藏主窗口。
 */
function minimizeToTray() {
    logger.info('最小化到系统托盘');
    createTray();
    state.mainWindow?.hide();
}

module.exports = {
    createTray,
    destroyTray,
    minimizeToTray,
    updateTrayMenu,
    getCompactLabel,
    getOverlayLabel,
    handleCompactTrayClick,
};
