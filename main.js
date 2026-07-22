/**
 * TimeClock 主进程入口
 *
 * 职责：仅负责应用生命周期管理（启动、初始化、退出清理）。
 * 具体功能逻辑已拆分到 src/main/ 下的各功能模块：
 *
 *   src/main/state.js          - 共享状态与路径常量
 *   src/main/main-window.js    - 主窗口
 *   src/main/tray.js           - 系统托盘
 *   src/main/overlay.js        - 右下角浮层提醒
 *   src/main/compact-window.js - 简约窗口
 *   src/main/reminder.js       - 提醒系统（轮询、精确延时、重复计算、节假日）
 *   src/main/actions.js        - 定时动作执行
 *   src/main/ipc/              - IPC 处理器（todo / window / action / update / system）
 */

const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { initLogger, logger, getLogPaths } = require('./logger');
const dataAccess = require('./data-access');
const UpdateService = require('./src/services/UpdateService');
const { getRegistryDataDir, setRegistryDataDir } = require('./registry');

// 主进程功能模块
const { state, getAppDisplayName, DATA_DIR } = require('./src/main/state');
const { createWindow } = require('./src/main/main-window');
const { createTray, destroyTray } = require('./src/main/tray');
const { createOverlayWindow, updateOverlayContent, destroyOverlayWindow } = require('./src/main/overlay');
const { checkReminders } = require('./src/main/reminder');
const { registerAll } = require('./src/main/ipc');

// ========== 单实例锁 ==========
// 注意：单实例锁需要在 app.whenReady 中设置
let gotTheLock = false;

// ========== 开发/正式环境隔离 ==========
// 问题：正式版安装运行后，npm run dev 的开发版会:
//   1. 因为单实例锁冲突（相同 AppUserModelId）自动退出并弹回正式版
//   2. 因为缓存目录竞争（相同 userData）无法访问缓存文件
// 解决方案：开发版使用独立的身份标识和数据目录，实现完全隔离

app.whenReady().then(async () => {
    // 设置准确的 isDev 值（修复 Electron 40+ 兼容性）
    state.isDev = !app.isPackaged;

    // 开发/正式环境隔离设置
    if (state.isDev) {
        app.setAppUserModelId('com.timeclock.dev');
        // 在默认 userData 路径后加 -dev 后缀，让 Electron 内部缓存完全独立
        const devUserData = app.getPath('userData') + '-dev';
        app.setPath('userData', devUserData);
        app.setPath('cache', path.join(devUserData, 'Cache'));
    }

    // 设置应用名称
    app.setName(getAppDisplayName());

    // 设置单实例锁
    gotTheLock = app.requestSingleInstanceLock();
    state.gotTheLock = gotTheLock;
    if (!gotTheLock) {
        logger.info('检测到应用已在运行，即将退出');
        app.quit();
        return;
    }

    app.on('second-instance', () => {
        logger.info('检测到第二个实例启动，聚焦已有主窗口');
        if (state.mainWindow) {
            if (!state.mainWindow.isVisible()) state.mainWindow.show();
            if (state.mainWindow.isMinimized()) state.mainWindow.restore();
            state.mainWindow.focus();
        }
    });

    // 初始化 logger（日志放在软件所在目录）
    initLogger();
    const logPaths = getLogPaths();
    logger.info('应用启动完成，Logger 已初始化', {
        logDir: logPaths.logDir,
        logFile: logPaths.logFile,
        isDev: state.isDev
    });

    // ── 确定数据目录 ──
    // 开发环境：使用项目目录下的 data/，与生产环境数据完全隔离
    // 生产环境：优先级 1) 注册表（由安装程序写入） 2) Electron 默认用户数据目录
    // 确保 GUI 与 CLI 共享同一个数据库，实现双向互通
    let dataDir = null;

    if (state.isDev) {
        dataDir = DATA_DIR;
        logger.info('开发环境：使用项目目录下的数据目录', { dataDir });
    } else {
        // 读取安装程序写入注册表的路径
        const registryPath = getRegistryDataDir();
        if (registryPath && fs.existsSync(registryPath)) {
            dataDir = registryPath;
            logger.info('使用注册表中的数据目录', { dataDir });
        } else {
            // 回退到 Electron 默认用户数据目录 + /data
            dataDir = path.join(app.getPath('userData'), 'data');
            logger.info('使用 Electron 默认数据目录', { dataDir });

            // 将路径写回注册表，让 CLI 后续也能找到
            try {
                setRegistryDataDir(dataDir);
                logger.info('已将数据目录写入注册表', { dataDir });
            } catch (err) {
                logger.warn('写入注册表失败（不影响运行）', { error: err.message });
            }
        }
    }

    await dataAccess.init(dataDir);
    logger.info('数据库已初始化', { dataDir });

    // 初始化更新服务
    state.updateService = new UpdateService({
        repo: 'panydom/time-clock',
        checkInterval: 24 * 60 * 60 * 1000, // 24小时
        autoDownload: false, // 默认不自动下载
        // 可选：从环境变量读取 GitHub Token 以提高速率限制
        // 如果没有配置 Token，仍可正常工作，但速率限制为 60 次/小时
        token: process.env.GITHUB_TOKEN || null,
        minCheckInterval: 5 * 60 * 1000 // 最小检查间隔 5 分钟
    });
    logger.info('更新服务已初始化', {
        repo: 'panydom/time-clock',
        hasToken: !!process.env.GITHUB_TOKEN,
        minCheckInterval: '5分钟'
    });

    // 注册所有 IPC 处理器
    registerAll();

    // 创建主窗口、系统托盘、浮层窗口
    createWindow();
    createTray();
    createOverlayWindow();

    // 每秒检查一次提醒
    logger.info('启动提醒检查定时器（1秒间隔）');
    setInterval(checkReminders, 1000);

    // 每10秒从磁盘重新加载数据库，感知 CLI 等外部进程的变更
    // 解决：CLI 新增的待办如果发生在 GUI 上次读库之后，
    // 提醒轮询和浮层无法感知，直到下次 get-todos IPC 才会 reload
    setInterval(() => {
        dataAccess.reload();
        updateOverlayContent();
    }, 10000);

    app.on('activate', () => {
        logger.debug('应用激活事件');
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    logger.info('所有窗口已关闭');
    if (process.platform !== 'darwin') {
        logger.info('退出应用');
        app.quit();
    }
});

app.on('activate', () => {
    logger.debug('应用激活事件');
    if (state.mainWindow === null) {
        createWindow();
    }
});

// 退出前清理系统托盘和数据库连接
app.on('before-quit', () => {
    destroyTray();
    destroyOverlayWindow();
    dataAccess.close();
    // 销毁更新服务
    if (state.updateService) {
        state.updateService.destroy();
        state.updateService = null;
        logger.info('更新服务已销毁');
    }
});
