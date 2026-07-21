/**
 * 应用共享状态模块
 *
 * 集中管理主进程中各模块共享的可变状态（窗口引用、标志位、定时器等），
 * 以及跨模块使用的路径常量和工具函数。
 *
 * 设计原则：
 *   - 各模块通过此处的 state 对象读写共享状态，避免循环依赖
 *   - 对其他模块函数的调用使用延迟 require（在函数内部 require），
 *     以规避 CommonJS 循环依赖问题
 */

const path = require('path');
const { BrowserWindow } = require('electron');
const { logger } = require('../../logger');

// ── 路径常量 ──
// src/main/ → 项目根目录
const APP_ROOT = path.join(__dirname, '../..');
const PUBLIC_DIR = path.join(APP_ROOT, 'public');
const DIST_DIR = path.join(APP_ROOT, 'dist');
const DATA_DIR = path.join(APP_ROOT, 'data');
const PRELOAD_PATH = path.join(APP_ROOT, 'preload.js');
const ICON_PATH = path.join(PUBLIC_DIR, 'icon.png');

// ── 共享可变状态 ──
const state = {
    isDev: true,                  // 是否开发环境（app.whenReady 中更新）
    mainWindow: null,             // 主窗口
    compactWindow: null,          // 简约窗口
    overlayWindow: null,          // 浮层窗口
    overlayEnabled: true,         // 是否启用右下角浮层提醒
    tray: null,                   // 系统托盘
    reminderTimers: {},           // todoId → setTimeout ID
    processingReminders: new Set(), // 防止同一待办被并发执行提醒
    updateService: null,          // 更新服务实例
    gotTheLock: false,            // 单实例锁
};

/**
 * 获取应用显示名称（区分开发版/正式版）
 */
function getAppDisplayName() {
    return state.isDev ? '待办事项提醒 开发版' : '待办事项提醒';
}

/**
 * 广播数据变更通知到所有窗口，并同步更新浮层内容
 *
 * 职责：
 *   1. 向所有 BrowserWindow 发送 'todos-changed' 事件，触发渲染进程重新拉取数据
 *   2. 调用 overlay.updateOverlayContent() 刷新右下角浮层显示
 */
function broadcastTodosChanged() {
    const windows = BrowserWindow.getAllWindows();
    windows.forEach(win => {
        if (!win.isDestroyed()) {
            win.webContents.send('todos-changed');
        }
    });

    // 延迟 require，避免循环依赖（overlay → state → overlay）
    const overlay = require('./overlay');
    overlay.updateOverlayContent();

    logger.debug('已广播 todos-changed 事件', { windowCount: windows.length });
}

module.exports = {
    // 路径常量
    APP_ROOT,
    PUBLIC_DIR,
    DIST_DIR,
    DATA_DIR,
    PRELOAD_PATH,
    ICON_PATH,
    // 共享状态
    state,
    // 工具函数
    getAppDisplayName,
    broadcastTodosChanged,
};
