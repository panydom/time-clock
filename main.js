const { app, BrowserWindow, ipcMain, Notification, shell, Menu, Tray } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const { initLogger, logger, todoLogger, ipcLogger, getLogPaths } = require('./logger');
const dataAccess = require('./data-access');
const UpdateService = require('./src/services/UpdateService');
const { getRegistryDataDir, setRegistryDataDir } = require('./registry');
const { exec, execFile } = require('child_process');

// 使用 Electron 原生的 app.isPackaged 判断环境，比 electron-is-dev 更可靠
let isDev = true; // 临时设置，后续在app.whenReady中更新

// ========== 开发/正式环境隔离（防止与已安装的正式版冲突） ==========
// 问题：正式版安装运行后，npm run dev 的开发版会:
//   1. 因为单实例锁冲突（相同 AppUserModelId）自动退出并弹回正式版
//   2. 因为缓存目录竞争（相同 userData）无法访问缓存文件
// 解决方案：开发版使用独立的身份标识和数据目录，实现完全隔离
// 注意：app相关的设置需要延迟到app.whenReady中执行

let mainWindow;
let compactWindow = null;
let overlayWindow = null;
let overlayEnabled = true; // 是否启用右下角浮层提醒
let tray = null;
let reminderTimers = {}; // todoId → setTimeout ID
const processingReminders = new Set(); // 防止同一待办被并发执行提醒
let updateService = null; // 更新服务实例

// ========== 单实例锁 ==========
// 注意：单实例锁需要在app.whenReady中设置
let gotTheLock = false;

function createWindow() {
    logger.info('开始创建主窗口', {
        width: 1200,
        height: 800,
        isDev,
        isPackaged: app.isPackaged,
        __dirname
    });

    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: path.join(__dirname, 'public/icon.png'),
        frame: false,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    mainWindow.on('maximize', () => {
        mainWindow?.webContents.send('window-maximize-change', true);
    });

    mainWindow.on('unmaximize', () => {
        mainWindow?.webContents.send('window-maximize-change', false);
    });

    let startUrl;
    if (isDev) {
        startUrl = 'http://localhost:3788';
    } else {
        const indexPath = path.join(__dirname, 'dist', 'index.html');
        logger.info('生产环境 index.html 路径', { indexPath, exists: fs.existsSync(indexPath) });
        startUrl = `file://${indexPath}`;
    }

    logger.info('加载窗口 URL', { startUrl, isDev });
    mainWindow.loadURL(startUrl);

    if (isDev) {
        logger.info('开发环境：打开开发者工具');
        mainWindow.webContents.openDevTools();
    }

    // 拦截窗口关闭事件，直接最小化到托盘
    mainWindow.on('close', (event) => {
        // 允许通过 close-app IPC 触发的关闭
        if (mainWindow._forceClose) {
            return;
        }
        event.preventDefault();
        minimizeToTray();
    });

    mainWindow.on('closed', () => {
        logger.info('主窗口已关闭');
        mainWindow = null;
    });
}

// ========== 系统托盘（Tray） ==========
function getCompactLabel() {
    if (compactWindow && !compactWindow.isDestroyed() && compactWindow.isVisible()) {
        return '关闭简约窗口';
    }
    return '显示简约窗口';
}

function getOverlayLabel() {
    return overlayEnabled ? '关闭右下角浮层提醒' : '开启右下角浮层提醒';
}

function handleCompactTrayClick() {
    if (compactWindow && !compactWindow.isDestroyed() && compactWindow.isVisible()) {
        compactWindow.hide();
        updateTrayMenu();
    } else {
        createCompactWindow();
    }
}

function updateTrayMenu() {
    if (!tray || tray.isDestroyed()) return;
    const compactLabel = getCompactLabel();
    const overlayLabel = getOverlayLabel();
    const contextMenu = Menu.buildFromTemplate([
        {
            label: '显示窗口',
            click: () => {
                mainWindow?.show();
                mainWindow?.focus();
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
                toggleOverlay();
            }
        },
        { type: 'separator' },
        {
            label: '退出',
            click: () => {
                if (compactWindow && !compactWindow.isDestroyed()) {
                    compactWindow._forceClose = true;
                }
                if (overlayWindow && !overlayWindow.isDestroyed()) {
                    overlayWindow._forceClose = true;
                }
                mainWindow._forceClose = true;
                app.quit();
            }
        }
    ]);
    tray.setContextMenu(contextMenu);
}

function createTray() {
    if (tray) return;
    const iconPath = path.join(__dirname, 'public/icon.png');
    try {
        tray = new Tray(iconPath);
        tray.setToolTip(getAppDisplayName());
        updateTrayMenu();
        tray.on('double-click', () => {
            mainWindow?.show();
            mainWindow?.focus();
        });
        logger.info('系统托盘已创建');
    } catch (error) {
        logger.error('创建系统托盘失败', { error: error.message });
    }
}

function destroyTray() {
    if (tray) {
        tray.destroy();
        tray = null;
        logger.info('系统托盘已销毁');
    }
}

function minimizeToTray() {
    logger.info('最小化到系统托盘');
    createTray();
    mainWindow?.hide();
}

// ========== 右下角浮层提醒（Overlay） ==========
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
    if (!overlayEnabled) {
        // 如果用户关闭了浮层，直接隐藏
        if (overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('overlay-update', null);
        }
        return;
    }

    const next = findNextReminder();

    if (overlayWindow && !overlayWindow.isDestroyed()) {
        if (next) {
            overlayWindow.webContents.send('overlay-update', next);
            // 如果窗口已隐藏则显示
            if (!overlayWindow.isVisible()) {
                overlayWindow.showInactive(); // 显示但不抢焦点
            }
        } else {
            overlayWindow.webContents.send('overlay-update', null);
        }
    }
}

function createOverlayWindow() {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
        return;
    }

    const overlayPath = path.join(__dirname, 'public/overlay.html');
    logger.info('创建浮层窗口', { overlayPath, exists: fs.existsSync(overlayPath) });

    // 获取主显示器的尺寸，将浮层放置在右下角
    const { screen } = require('electron');
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

    overlayWindow = new BrowserWindow({
        width: 340,
        height: 80,
        x: screenWidth - 340 - 20, // 距右侧20px
        y: screenHeight - 80 - 20, // 距底部20px
        icon: path.join(__dirname, 'public/icon.png'),
        frame: false,
        transparent: true,
        resizable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        show: false, // 初始隐藏，有提醒时才显示
        focusable: false, // 不抢焦点
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    // 加载浮层 HTML
    overlayWindow.loadFile(overlayPath);

    overlayWindow.once('ready-to-show', () => {
        // 加载完成后立即更新内容
        updateOverlayContent();
        logger.info('浮层窗口已就绪');
    });

    overlayWindow.on('closed', () => {
        logger.info('浮层窗口已销毁');
        overlayWindow = null;
    });

    // 如果显示器尺寸变化（如拔插显示器），更新位置
    screen.on('display-metrics-changed', () => {
        repositionOverlay();
    });
}

function repositionOverlay() {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const { screen } = require('electron');
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;
    overlayWindow.setBounds({
        x: screenWidth - 340 - 20,
        y: screenHeight - 80 - 20,
    });
    logger.debug('浮层窗口位置已调整');
}

function toggleOverlay() {
    overlayEnabled = !overlayEnabled;
    logger.info('浮层提醒已切换', { enabled: overlayEnabled });

    if (!overlayEnabled) {
        // 关闭浮层
        if (overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('overlay-update', null);
            overlayWindow.hide();
        }
    } else {
        // 启用浮层，立即更新内容
        updateOverlayContent();
    }

    updateTrayMenu();
    return overlayEnabled;
}

function destroyOverlayWindow() {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.destroy();
        overlayWindow = null;
        logger.info('浮层窗口已销毁');
    }
}

// ========== 简约窗口（Compact Window） ==========

// 简约窗口位置持久化（每次移动后自动保存，重启后恢复）
let compactWindowSaveTimer = null;
const COMPACT_POSITION_KEY = 'compact-window-position';

async function saveCompactWindowPosition(x, y) {
    try {
        await dataAccess.updatePreference(COMPACT_POSITION_KEY, { x, y });
    } catch (err) {
        logger.error('保存简约窗口位置失败', { error: err.message });
    }
}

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

async function createCompactWindow() {
    if (compactWindow && !compactWindow.isDestroyed()) {
        compactWindow.show();
        compactWindow.focus();
        updateTrayMenu();
        return;
    }

    const compactPath = path.join(__dirname, 'public/compact.html');
    logger.info('创建简约窗口', { compactPath, exists: fs.existsSync(compactPath) });

    // 恢复上次保存的位置
    const savedPos = await getSavedCompactWindowPosition();
    const windowOptions = {
        width: 380,
        height: 520,
        minWidth: 300,
        minHeight: 400,
        icon: path.join(__dirname, 'public/icon.png'),
        frame: false,
        transparent: true,
        resizable: true,
        alwaysOnTop: true,
        skipTaskbar: false,
        show: false,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    };

    if (savedPos) {
        windowOptions.x = savedPos.x;
        windowOptions.y = savedPos.y;
        logger.info('恢复简约窗口位置', { x: savedPos.x, y: savedPos.y });
    }

    compactWindow = new BrowserWindow(windowOptions);

    // 加载简约窗口 HTML
    compactWindow.loadFile(compactPath);

    // 开发模式：支持 Ctrl+R / F5 刷新简约窗口，方便实时预览修改
    if (isDev) {
        compactWindow.webContents.on('before-input-event', (event, input) => {
            if (input.key === 'r' && (input.control || input.meta)) {
                compactWindow.reload();
                event.preventDefault();
            } else if (input.key === 'F5') {
                compactWindow.reload();
                event.preventDefault();
            }
        });
    }

    compactWindow.once('ready-to-show', () => {
        compactWindow.show();
        compactWindow.focus();
        updateTrayMenu();
        logger.info('简约窗口已显示');
    });

    // 监听窗口移动事件，自动保存位置（防抖 500ms）
    compactWindow.on('move', () => {
        if (compactWindowSaveTimer) clearTimeout(compactWindowSaveTimer);
        compactWindowSaveTimer = setTimeout(() => {
            if (compactWindow && !compactWindow.isDestroyed()) {
                const [x, y] = compactWindow.getPosition();
                saveCompactWindowPosition(x, y);
            }
        }, 500);
    });

    // 拦截关闭事件，改为隐藏（复用窗口，避免反复创建）
    compactWindow.on('close', (event) => {
        if (compactWindow._forceClose) {
            return;
        }
        event.preventDefault();
        compactWindow.hide();
        updateTrayMenu();
    });

    compactWindow.on('closed', () => {
        logger.info('简约窗口已销毁');
        compactWindow = null;
        updateTrayMenu();
    });
}

// ========== 数据变更广播（实时同步到所有窗口） ==========
function broadcastTodosChanged() {
    const windows = BrowserWindow.getAllWindows();
    windows.forEach(win => {
        if (!win.isDestroyed()) {
            win.webContents.send('todos-changed');
        }
    });
    // 同时更新浮层内容
    updateOverlayContent();
    logger.debug('已广播 todos-changed 事件', { windowCount: windows.length });
}

// 检查是否需要提醒（每秒轮询）
// 职责：检测已过期的任务 + 检测即将到期（< 5s）的任务并委托给精确延时器
async function checkReminders() {
    const now = new Date();
    const todos = dataAccess.getTodos();
    
    // logger.debug('开始检查提醒', {
    //     timestamp: now.toISOString(),
    //     totalTodos: todos.length,
    //     activeTimers: Object.keys(reminderTimers).length
    // });

    todos.forEach(todo => {
        if (todo.completed || !todo.reminderTime) return;

        // 如果该任务已有精确延时器在等待，跳过轮询处理
        if (reminderTimers[todo.id]) return;

        // 如果该任务正在执行提醒中，跳过避免重复触发
        if (processingReminders.has(todo.id)) return;

        const reminderTime = new Date(todo.reminderTime);
        const remainingMs = reminderTime.getTime() - now.getTime();

        if (remainingMs <= 0 && !todo.reminded) {
            // 已过期 → 直接触发提醒
            logger.info(`触发提醒（轮询）: ${todo.title}`, {
                todoId: todo.id,
                reminderTime: todo.reminderTime
            });
            executeReminder(todo);
        } else if (remainingMs > 0 && remainingMs <= 5000 && !todo.reminded) {
            // 即将到期（5秒内）→ 安排精确延时器，避免轮询精度误差
            scheduleExactReminder(todo);
        }
    });
}

// 显示系统通知
function showNotification(title, todoId) {
    logger.info('尝试显示通知', {
        title,
        todoId,
        notificationSupported: Notification.isSupported()
    });

    try {
        if (Notification.isSupported()) {
            const notification = new Notification({
                title: getAppDisplayName(),
                body: title,
                icon: path.join(__dirname, 'public/icon.png'),
            });
            notification.show();

            notification.on('click', () => {
                logger.info('通知被点击', {
                    todoId,
                    title
                });
                if (mainWindow) {
                    mainWindow.show();
                    mainWindow.focus();
                    // 通知渲染进程跳转到指定待办
                    mainWindow.webContents.send('focus-todo', todoId);
                }
            });
        } else {
            logger.warn('Electron Notification 不支持');
        }
    } catch (error) {
        logger.error('显示通知失败', {
            message: error.message,
            stack: error.stack,
            title,
            todoId
        });
    }
}

// ========== 精确延时器（Precise Timer）系统 ==========
// 在任务即将到期（< 5秒）时创建精确的 setTimeout，替代轮询依赖

// 清除指定待办的精确延时器
function clearReminderTimer(todoId) {
    if (reminderTimers[todoId]) {
        logger.debug('清除精确延时器', { todoId });
        clearTimeout(reminderTimers[todoId]);
        delete reminderTimers[todoId];
    }
}

// ========== 定时动作执行系统 ==========

/**
 * 执行待办事项配置的定时动作
 * 支持三种类型：open（打开文件/程序/URL）、command（运行命令）、close（关闭进程）
 */
async function executeTodoAction(todo) {
    let action;
    try {
        action = typeof todo.action === 'string' ? JSON.parse(todo.action) : todo.action;
    } catch {
        logger.error('解析动作配置失败', { todoId: todo.id, title: todo.title, action: todo.action });
        return;
    }

    if (!action || !action.type || !action.target) {
        logger.warn('动作配置不完整，跳过执行', { todoId: todo.id, action });
        return;
    }

    const actionLabel = { open: '打开', command: '命令', close: '关闭' }[action.type] || action.type;
    logger.info('执行定时动作', {
        todoId: todo.id,
        title: todo.title,
        type: action.type,
        target: action.target
    });

    switch (action.type) {
        case 'open': {
            const target = action.target.trim();
            try {
                if (/^https?:\/\//i.test(target)) {
                    // URL → 用默认浏览器打开
                    await shell.openExternal(target);
                    logger.info('已打开 URL', { target });
                } else {
                    // 本地文件/程序 → 用 shell.openPath 打开
                    const error = await shell.openPath(target);
                    if (error) {
                        // shell.openPath 失败，回退到 exec
                        logger.warn('shell.openPath 失败，尝试 exec 回退', { target, error });
                        exec(`"${target}"`, (err, stdout, stderr) => {
                            if (err) {
                                logger.error('exec 打开程序失败', { target, error: err.message });
                            } else {
                                logger.info('exec 打开程序成功', { target });
                            }
                        });
                    } else {
                        logger.info('已打开文件/程序', { target });
                    }
                }
            } catch (err) {
                logger.error('执行打开动作失败', { target, error: err.message });
            }
            break;
        }

        case 'command': {
            const cmd = action.target.trim();
            if (action.showWindow) {
                // 在可见的命令行窗口中执行，使用 /k 保持窗口打开以便查看输出
                exec(`start "" cmd /k "${cmd}"`, (error) => {
                    if (error) {
                        logger.error('打开命令行窗口失败', { cmd, error: error.message });
                    } else {
                        logger.info('已在新命令行窗口中执行命令', { cmd });
                    }
                });
            } else {
                // 后台静默执行，30秒超时
                exec(cmd, { timeout: 30000 }, (error, stdout, stderr) => {
                    if (error) {
                        logger.error('执行命令失败', { cmd, error: error.message });
                    } else {
                        logger.info('命令执行成功', { cmd, stdout: stdout?.slice(0, 200) });
                    }
                    if (stderr) {
                        logger.warn('命令执行有 stderr 输出', { cmd, stderr: stderr?.slice(0, 200) });
                    }
                });
            }
            break;
        }

        case 'close': {
            const procName = action.target.trim();
            exec(`taskkill /f /im "${procName}"`, (error, stdout) => {
                if (error) {
                    logger.warn('关闭进程失败（可能未运行）', { procName, error: error.message });
                } else {
                    logger.info('已关闭进程', { procName });
                }
            });
            break;
        }

        default:
            logger.warn('未知的动作类型', { type: action.type });
    }
}

// 执行提醒并处理后续（通知 + 定时动作 + 重复任务的下一次计算）
async function executeReminder(todo) {
    // 防止同一待办被并发执行（checkReminders 轮询与精确延时器可能同时触发）
    if (processingReminders.has(todo.id)) return;
    processingReminders.add(todo.id);

    try {
        logger.info('执行提醒', {
            todoId: todo.id,
            title: todo.title,
            reminderTime: todo.reminderTime,
            hasAction: !!todo.action
        });

        // 先清除延时器引用，避免重复触发
        clearReminderTimer(todo.id);

        showNotification(todo.title, todo.id);

        // ── 执行用户配置的定时动作 ──
        if (todo.action) {
            await executeTodoAction(todo);
        }

        // 更新数据库
        const updates = { reminded: true };
        
        // 如果有重复设置，基于锚点时间计算下一次提醒，保持周期对齐
        if (todo.repeat) {
            const nextTime = await calculateNextReminder(todo.reminderTime, todo.repeat);
            updates.reminderTime = nextTime;
            updates.reminded = false;

            logger.info('设置重复任务的下一次提醒', {
                todoId: todo.id,
                originalTime: todo.reminderTime,
                nextTime
            });
        }
        
        await dataAccess.updateTodo(todo.id, updates);

        // 通知所有窗口同步更新
        broadcastTodosChanged();
    } finally {
        processingReminders.delete(todo.id);
    }
}

// 为即将到期的任务创建精确的 setTimeout 延时器
function scheduleExactReminder(todo) {
    // 每个任务只允许有一个精确延时器
    if (reminderTimers[todo.id]) return;
    // 已提醒过的任务不再安排延时器
    if (todo.reminded) return;

    const now = Date.now();
    const reminderTime = new Date(todo.reminderTime).getTime();
    const remainingMs = reminderTime - now;

    // 仅在 0 < 剩余时间 <= 5s 时创建精确延时器
    if (remainingMs > 0 && remainingMs <= 5000) {
        logger.debug(`安排精确延时器`, {
            todoId: todo.id,
            title: todo.title,
            remainingMs
        });
        reminderTimers[todo.id] = setTimeout(() => {
            executeReminder(todo);
        }, remainingMs);
    }
}

// 判断指定日期是否为工作日（基于中国法定节假日 API）
// type.type: 0=工作日, 1=周末, 2=法定假日, 3=调休上班日
async function fetchHolidayInfo(dateStr) {
    return new Promise((resolve, reject) => {
        https.get(`https://timor.tech/api/holiday/info/${dateStr}`, { timeout: 5000 }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            });
        }).on('error', reject).on('timeout', function() {
            this.destroy();
            reject(new Error('请求超时'));
        });
    });
}

function formatDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

async function isWorkDay(date) {
    const dateStr = formatDate(date);
    try {
        const result = await fetchHolidayInfo(dateStr);
        if (result && result.code === 0 && result.type) {
            // type.type: 0=工作日, 1=周末, 2=法定假日, 3=调休上班日
            return result.type.type === 0 || result.type.type === 3;
        }
    } catch (err) {
        logger.debug('获取节假日信息失败，降级为周末判断', {
            date: dateStr,
            error: err.message
        });
    }
    // 降级：简单跳过周六周日
    const day = date.getDay();
    return day !== 0 && day !== 6;
}

// 根据当前 reminderTime（锚点时间）和周期，计算下一次提醒时间
async function calculateNextReminder(fromTime, repeat) {
    const next = new Date(fromTime);
    switch (repeat) {
        case 'minutely':
            next.setMinutes(next.getMinutes() + 1);
            break;
        case 'hourly':
            next.setHours(next.getHours() + 1);
            break;
        case 'daily':
            next.setDate(next.getDate() + 1);
            break;
        case 'weekly':
            next.setDate(next.getDate() + 7);
            break;
        case 'monthly':
            next.setMonth(next.getMonth() + 1);
            break;
        case 'quarterly':
            next.setMonth(next.getMonth() + 3);
            break;
        case 'yearly':
            next.setFullYear(next.getFullYear() + 1);
            break;
        case 'weekdays':
            next.setDate(next.getDate() + 1);
            // 跳过非法定工作日：法定假日跳过，调休上班日算工作日
            while (!(await isWorkDay(next))) {
                next.setDate(next.getDate() + 1);
            }
            break;
    }
    return next;
}

// 计算第一次提醒时间
// reminderTime 作为最小开始时间（锚点），第一次提醒必须是 >= 该时间且 > 当前时间的下一个周期对齐点
async function calculateFirstReminder(baseTime, repeat) {
    const now = new Date();
    const base = new Date(baseTime);

    // 防御：如果 baseTime 无效（如序列化丢失类型），返回一个安全的未来时间
    if (isNaN(base.getTime())) {
        logger.error('calculateFirstReminder: 无效的 baseTime', { baseTime });
        return new Date(now.getTime() + 60000); // 1分钟后
    }

    // 如果锚点时间已在未来，直接使用
    if (base > now) return base;

    // 否则从锚点开始递增，找到第一个 > 当前时间且保持锚点对齐的周期点
    const next = new Date(base);
    switch (repeat) {
        case 'minutely':
            while (next <= now) next.setMinutes(next.getMinutes() + 1);
            break;
        case 'hourly':
            while (next <= now) next.setHours(next.getHours() + 1);
            break;
        case 'daily':
            while (next <= now) next.setDate(next.getDate() + 1);
            break;
        case 'weekly':
            while (next <= now) next.setDate(next.getDate() + 7);
            break;
        case 'monthly':
            while (next <= now) next.setMonth(next.getMonth() + 1);
            break;
        case 'yearly':
            while (next <= now) next.setFullYear(next.getFullYear() + 1);
            break;
        case 'quarterly':
            while (next <= now) next.setMonth(next.getMonth() + 3);
            break;
        case 'weekdays':
            while (next <= now) {
                next.setDate(next.getDate() + 1);
                // 跳过非法定工作日：法定假日跳过，调休上班日算工作日
                while (!(await isWorkDay(next))) {
                    next.setDate(next.getDate() + 1);
                }
            }
            break;
    }
    return next;
}

// IPC处理器
ipcMain.handle('add-todo', async (event, todo) => {
    ipcLogger.incoming('add-todo', todo);

    try {
        logger.info('开始添加待办事项', {
            title: todo.title,
            reminderTime: todo.reminderTime,
            repeat: todo.repeat
        });

        // 验证输入数据
        if (!todo || typeof todo !== 'object') {
            throw new Error('无效的待办数据格式');
        }

        if (!todo.title || typeof todo.title !== 'string' || todo.title.trim() === '') {
            throw new Error('待办事项标题不能为空');
        }

        if (!todo.reminderTime) {
            throw new Error('提醒时间不能为空');
        }

        // 验证日期格式
        const reminderDate = new Date(todo.reminderTime);
        if (isNaN(reminderDate.getTime())) {
            throw new Error('无效的提醒时间格式');
        }

        // 新待办插入到最前面（sortOrder: 0），已有项依次后移
        const existingTodos = dataAccess.getTodos();
        for (const t of existingTodos) {
            await dataAccess.updateTodo(t.id, { sortOrder: (t.sortOrder ?? 0) + 1 });
        }

        let reminderTime = todo.reminderTime;
        if (todo.repeat && todo.repeat !== 'none') {
            if (reminderTime) {
                // reminderTime 作为锚点（最小开始时间），计算下一个 >= 锚点且 > 当前时间的周期对齐点
                reminderTime = await calculateFirstReminder(reminderTime, todo.repeat);
                logger.debug('计算重复任务提醒时间', {
                    originalTime: todo.reminderTime,
                    calculatedTime: reminderTime,
                    repeat: todo.repeat
                });
            } else {
                // 未指定锚点时间，从当前时间开始计算下一次提醒
                const now = new Date();
                let current = now;
                reminderTime = await calculateNextReminder(current, todo.repeat);
                while (reminderTime <= current) {
                    current = new Date(reminderTime.getTime() + 1);
                    reminderTime = await calculateNextReminder(current, todo.repeat);
                }
            }
        }

        const newTodo = await dataAccess.addTodo({
            ...todo,
            reminderTime,
            sortOrder: 0
        });

        logger.info('成功添加待办事项', {
            todoId: newTodo.id,
            title: newTodo.title,
            reminderTime: newTodo.reminderTime,
            totalTodos: dataAccess.getTodos().length
        });

        // 广播变更通知到所有窗口
        broadcastTodosChanged();

        // 新创建的任务如果即将到期（< 5s），立即安排精确延时器，不等下一轮轮询
        if (reminderTime) {
            const remainingMs = new Date(reminderTime).getTime() - Date.now();
            if (remainingMs > 0 && remainingMs <= 5000) {
                logger.debug('安排精确延时提醒', {
                    todoId: newTodo.id,
                    title: newTodo.title,
                    remainingMs: remainingMs
                });
                scheduleExactReminder(newTodo);
            }
        }

        todoLogger.add(todo, newTodo);
        return newTodo;
    } catch (error) {
        logger.error('添加待办事项失败', {
            error: error.message,
            stack: error.stack,
            todo: todo
        });
        todoLogger.error('add', error, todo);
        throw error; // 重新抛出错误，让前端可以捕获
    }
});

ipcMain.handle('get-todos', async () => {
    ipcLogger.incoming('get-todos', null);
    try {
        // 从磁盘重新加载，以捕获 CLI 等外部进程的修改
        dataAccess.reload();
        const todos = dataAccess.getTodos();
        logger.debug('获取待办事项列表', {
            count: todos.length
        });
        todoLogger.get(todos.length);
        return todos;
    } catch (error) {
        logger.error('获取待办事项列表失败', {
            error: error.message,
            stack: error.stack
        });
        throw error;
    }
});

// 批量替换全部待办事项（用于启动时从 localStorage 恢复，保持 ID 一致）
ipcMain.handle('replace-todos', async (event, newTodos) => {
    ipcLogger.incoming('replace-todos', { count: newTodos.length });
    try {
        logger.info('批量替换待办事项', {
            oldCount: dataAccess.getTodos().length,
            newCount: newTodos.length
        });

        // 先清除所有精确延时器
        const removedTimers = Object.keys(reminderTimers).length;
        for (const id of Object.keys(reminderTimers)) {
            clearTimeout(reminderTimers[id]);
        }
        reminderTimers = {};

        const updatedTodos = await dataAccess.replaceTodos(newTodos);

        logger.info('成功替换待办事项', {
            removedTimers: removedTimers,
            newTodos: updatedTodos.length
        });

        broadcastTodosChanged();

        // 启动时立即检查过期提醒，捕获关闭期间错过的提醒
        await checkReminders();
        // 返回更新后的数据（reminded 已同步标记）
        return updatedTodos;
    } catch (error) {
        logger.error('批量替换待办事项失败', {
            error: error.message,
            stack: error.stack
        });
        throw error;
    }
});

ipcMain.handle('delete-todo', async (event, id) => {
    ipcLogger.incoming('delete-todo', { id });
    try {
        logger.info('开始删除待办事项', {
            todoId: id
        });

        clearReminderTimer(id);
        const success = await dataAccess.deleteTodo(id);

        if (success) {
            logger.info('成功删除待办事项', {
                todoId: id,
                remainingTodos: dataAccess.getTodos().length
            });
        } else {
            logger.warn('待办事项未找到', {
                todoId: id
            });
        }

        broadcastTodosChanged();

        todoLogger.delete(id, success);
        return success;
    } catch (error) {
        logger.error('删除待办事项失败', {
            error: error.message,
            stack: error.stack,
            todoId: id
        });
        todoLogger.error('delete', error, { id });
        throw error;
    }
});

ipcMain.handle('update-todo', async (event, id, updates) => {
    ipcLogger.incoming('update-todo', { id, updates });
    try {
        logger.info('开始更新待办事项', {
            todoId: id,
            updates
        });

        // 提醒时间或完成状态变更 → 清除已有的精确延时器，下次轮询会重新调度
        if (updates.reminderTime || updates.completed !== undefined) {
            clearReminderTimer(id);
        }

        // 修改提醒时间时，根据新时间是否在未来决定是否重置 reminded 标志
        // - 新时间在未来 → 需要重新提醒，重置 reminded = false
        // - 新时间在过去 → 保留原 reminded 值，避免已提醒过的任务被重复触发
        // （除非调用方明确指定了 reminded 的值）
        if (updates.reminderTime && updates.reminded === undefined) {
            const newReminderTime = new Date(updates.reminderTime).getTime();
            if (newReminderTime > Date.now()) {
                updates.reminded = false;
                logger.info('修改提醒时间为未来时间，已重置 reminded 标志', { todoId: id });
            } else {
                logger.info('修改提醒时间为过去时间，保留原 reminded 标志', { todoId: id });
            }
        }

        const updated = await dataAccess.updateTodo(id, updates);

        if (updated) {
            logger.info('成功更新待办事项', {
                todoId: id,
                updates
            });

            broadcastTodosChanged();

            todoLogger.update(id, updates, updated);
            return updated;
        }

        logger.warn('待办事项未找到，无法更新', {
            todoId: id
        });

        todoLogger.update(id, updates, null);
        return null;
    } catch (error) {
        logger.error('更新待办事项失败', {
            error: error.message,
            stack: error.stack,
            todoId: id,
            updates
        });
        todoLogger.error('update', error, { id, updates });
        throw error;
    }
});

// 批量重新排序（仅更新 visible 项的 sortOrder，保留所有待办）
ipcMain.handle('reorder-todos', async (event, orderedIds) => {
    ipcLogger.incoming('reorder-todos', { orderedIds });
    try {
        logger.info('开始重新排序待办事项', {
            count: orderedIds.length
        });

        const updatedTodos = await dataAccess.reorderTodos(orderedIds);

        logger.info('成功重新排序待办事项');
        broadcastTodosChanged();
        return updatedTodos;
    } catch (error) {
        logger.error('重新排序待办事项失败', {
            error: error.message,
            stack: error.stack,
            orderedIds
        });
        throw error;
    }
});

// ========== 窗口控制 IPC（全局注册，避免重复监听） ==========
ipcMain.on('window-minimize', () => {
    mainWindow?.minimize();
});

ipcMain.on('window-maximize', () => {
    if (mainWindow?.isMaximized()) {
        mainWindow.unmaximize();
    } else {
        mainWindow?.maximize();
    }
});

ipcMain.on('window-close', () => {
    // 点击关闭按钮直接最小化到托盘
    minimizeToTray();
});

ipcMain.handle('close-app', () => {
    logger.info('用户选择退出应用');
    destroyTray();
    if (compactWindow && !compactWindow.isDestroyed()) {
        compactWindow._forceClose = true;
        compactWindow.close();
    }
    if (mainWindow) {
        mainWindow._forceClose = true;
        mainWindow.close();
    } else {
        app.quit();
    }
});

ipcMain.handle('minimize-to-tray', () => {
    minimizeToTray();
});

ipcMain.handle('window-is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
});

// ========== 浮层窗口 IPC ==========
ipcMain.handle('get-overlay-state', () => {
    return findNextReminder();
});

ipcMain.handle('close-overlay', () => {
    toggleOverlay();
    return overlayEnabled;
});

ipcMain.handle('hide-overlay-and-open-main', () => {
    // 临时隐藏浮层（不改变 overlayEnabled 状态）
    if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.hide();
    }
    // 打开主窗口
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
    }
});

// ========== 简约窗口 IPC ==========
ipcMain.handle('open-compact-window', () => {
    createCompactWindow();
});

ipcMain.on('compact-close', () => {
    if (compactWindow && !compactWindow.isDestroyed()) {
        compactWindow.hide();
        updateTrayMenu();
    }
});

ipcMain.on('compact-open-main', () => {
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
    }
});

// ========== 定时动作 IPC ==========

/**
 * 测试执行一个动作（用于前端测试按钮）
 * 接收动作配置 JSON，立即执行并返回结果
 */
ipcMain.handle('test-action', async (event, actionJson) => {
    try {
        const action = typeof actionJson === 'string' ? JSON.parse(actionJson) : actionJson;
        if (!action || !action.type || !action.target) {
            return { success: false, error: '动作配置不完整' };
        }
        // 模拟一个虚拟的 todo 来执行动作
        const mockTodo = { id: 'test', title: '测试动作', action: actionJson };
        await executeTodoAction(mockTodo);
        return { success: true };
    } catch (error) {
        logger.error('测试动作失败', { error: error.message });
        return { success: false, error: error.message };
    }
});

/**
 * 打开系统文件选择对话框，选择任意文件（默认显示所有文件，也可筛选可执行文件）
 */
ipcMain.handle('select-action-file', async () => {
    try {
        const { dialog } = require('electron');
        const result = await dialog.showOpenDialog(mainWindow, {
            title: '选择要打开的文件',
            properties: ['openFile'],
            filters: [
                { name: '所有文件', extensions: ['*'] },
                { name: '可执行文件', extensions: ['exe', 'bat', 'cmd', 'com'] }
            ]
        });
        if (result.canceled || result.filePaths.length === 0) {
            return { canceled: true };
        }
        return { canceled: false, filePath: result.filePaths[0] };
    } catch (error) {
        logger.error('文件选择对话框失败', { error: error.message });
        return { canceled: true, error: error.message };
    }
});

// 简约窗口置顶切换
ipcMain.handle('compact-toggle-ontop', () => {
    if (compactWindow && !compactWindow.isDestroyed()) {
        const isOnTop = compactWindow.isAlwaysOnTop();
        compactWindow.setAlwaysOnTop(!isOnTop);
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

function getAppDisplayName() {
    return isDev ? '待办事项提醒 开发版' : '待办事项提醒';
}

app.whenReady().then(async () => {
    // 设置准确的isDev值（修复Electron 40+兼容性）
    isDev = !app.isPackaged;
    
    // 开发/正式环境隔离设置
    if (isDev) {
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
    if (!gotTheLock) {
        logger.info('检测到应用已在运行，即将退出');
        app.quit();
        return;
    }
    
    app.on('second-instance', () => {
        logger.info('检测到第二个实例启动，聚焦已有主窗口');
        if (mainWindow) {
            if (!mainWindow.isVisible()) mainWindow.show();
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });

    // 初始化 logger（日志放在软件所在目录）
    // 不传入 userDataPath，让 logger.js 使用软件所在目录
    initLogger();
    const logPaths = getLogPaths();
    logger.info('应用启动完成，Logger 已初始化', {
        logDir: logPaths.logDir,
        logFile: logPaths.logFile,
        isDev
    });

    // ── 确定数据目录 ──
    // 开发环境：使用项目目录下的 data/，与生产环境数据完全隔离
    // 生产环境：优先级 1) 注册表（由安装程序写入） 2) Electron 默认用户数据目录
    // 确保 GUI 与 CLI 共享同一个数据库，实现双向互通
    let dataDir = null;

    if (isDev) {
        dataDir = path.join(__dirname, 'data');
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
    updateService = new UpdateService({
        repo: 'panydom/time-clock',
        checkInterval: 24 * 60 * 60 * 1000, // 24小时
        autoDownload: false // 默认不自动下载
    });
    logger.info('更新服务已初始化');

    createWindow();
    // 启动时立即创建系统托盘图标
    createTray();
    // 启动时创建右下角浮层窗口
    createOverlayWindow();

    // 每秒检查一次提醒
    logger.info('启动提醒检查定时器（1秒间隔）');
    setInterval(checkReminders, 1000);

    // 每10秒更新一次浮层内容（确保倒计时和状态同步）
    setInterval(updateOverlayContent, 10000);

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
    if (mainWindow === null) {
        createWindow();
    }
});

// ========== 更新系统 IPC 处理程序 ==========

// 检查更新
ipcMain.handle('check-for-updates', async (event, silent) => {
    logger.info('收到渲染进程的check-for-updates请求', { silent });
    
    try {
        if (!updateService) {
            throw new Error('更新服务未初始化');
        }
        
        

        logger.info('开始调用updateService.checkForUpdates');
        const updateInfo = await updateService.checkForUpdates(silent);
        logger.info("IPC处理完成，准备返回给渲染进程", { hasResult: !!updateInfo })
        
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
        if (!updateService) {
            throw new Error('更新服务未初始化');
        }
        return await updateService.downloadUpdate();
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
        if (!updateService) {
            throw new Error('更新服务未初始化');
        }
        return await updateService.installUpdate();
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
        if (!updateService) {
            throw new Error('更新服务未初始化');
        }
        return updateService.getStatus();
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
        if (!updateService) {
            return false;
        }
        return updateService.hasAvailableUpdate();
    } catch (error) {
        logger.error('检查可用更新失败', { error: error.message });
        return false;
    }
});

// 获取更新偏好设置
ipcMain.handle('get-update-preferences', () => {
    ipcLogger.incoming('get-update-preferences', null);
    try {
        if (!updateService) {
            throw new Error('更新服务未初始化');
        }
        return updateService.userPreferences || {};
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
        if (!updateService) {
            throw new Error('更新服务未初始化');
        }
        updateService.setUserPreferences(preferences);
        return { success: true };
    } catch (error) {
        logger.error('更新偏好设置失败', { error: error.message });
        ipcLogger.error('update-preferences', error);
        throw error;
    }
});

// 退出前清理系统托盘和数据库连接
app.on('before-quit', () => {
    destroyTray();
    destroyOverlayWindow();
    dataAccess.close();
    // 销毁更新服务
    if (updateService) {
        updateService.destroy();
        updateService = null;
        logger.info('更新服务已销毁');
    }
});

// 打开日志文件或日志目录
ipcMain.handle('open-log-file', async (event, type = 'main') => {
    ipcLogger.incoming('open-log-file', { type });
    try {
        const logPaths = getLogPaths();
        let pathToOpen;

        if (type === 'error') {
            pathToOpen = logPaths.errorLogFile;
        } else if (type === 'dir') {
            pathToOpen = logPaths.logDir;
        } else {
            pathToOpen = logPaths.logFile;
        }

        // 确保是绝对路径
        pathToOpen = path.resolve(pathToOpen);
        logger.info('打开日志文件/目录', { type, path: pathToOpen, isAbsolute: path.isAbsolute(pathToOpen), exists: fs.existsSync(pathToOpen) });

        // 确保文件或目录存在
        if (!fs.existsSync(pathToOpen)) {
            if (type === 'dir') {
                fs.mkdirSync(pathToOpen, { recursive: true });
            } else {
                // 确保目录存在
                const dir = path.dirname(pathToOpen);
                if (!fs.existsSync(dir)) {
                    fs.mkdirSync(dir, { recursive: true });
                }
                fs.writeFileSync(pathToOpen, '', { encoding: 'utf8' });
            }
        }

        // 尝试使用 shell.openPath 打开
        let result;
        try {
            result = await shell.openPath(pathToOpen);
        } catch (openError) {
            logger.warn('shell.openPath 抛出异常，尝试其他方法', { openError: openError.message });
            // 尝试用 shell.showItemInFolder
            if (type !== 'dir') {
                shell.showItemInFolder(pathToOpen);
                return { success: true, path: pathToOpen };
            } else {
                throw openError;
            }
        }

        if (result) {
            // openPath 返回非空字符串表示有错误
            logger.error('shell.openPath 返回错误', { result, path: pathToOpen });
            throw new Error(`无法打开文件: ${result}`);
        }

        return { success: true, path: pathToOpen };
    } catch (error) {
        logger.error('打开日志文件失败', {
            error: error.message,
            stack: error.stack
        });
        ipcLogger.error('open-log-file', error);
        // 返回错误信息，而不是抛出错误，让前端能正常接收
        return { success: false, error: error.message };
    }
});

// 获取日志文件路径
ipcMain.handle('get-log-paths', () => {
    ipcLogger.incoming('get-log-paths', null);
    try {
        return getLogPaths();
    } catch (error) {
        logger.error('获取日志路径失败', {
            error: error.message,
            stack: error.stack
        });
        ipcLogger.error('get-log-paths', error);
        throw error;
    }
});

// 判断是否为开发版（让渲染进程也能感知）
ipcMain.handle('is-dev', () => {
    return isDev;
});

// 获取应用版本号
ipcMain.handle('get-app-version', () => {
    return require('./package.json').version;
});

// ========== 获取已安装软件列表 ==========

/**
 * 通过 PowerShell 扫描 Windows 注册表获取已安装软件列表
 * 数据源：
 *   1. App Paths (可直接运行的 exe)
 *   2. HKLM Uninstall (系统级安装)
 *   3. HKCU Uninstall (用户级安装)
 */
function scanInstalledSoftware() {
    return new Promise((resolve, reject) => {
        // 创建临时PowerShell脚本文件避免null字节问题
        const tempScriptPath = path.join(app.getPath('temp'), 'scan-software-temp.ps1');
        
           // 完整扫描策略 - 包含所有主要注册表源和文件系统源
        const psScript = `
$ErrorActionPreference='Stop'

function Fix-ChineseEncoding($text){
if(-not $text){return'Unknown'}
if($text -match '\\p{IsCJKUnifiedIdeographs}'){return $text}
try{
$bytes=[System.Text.Encoding]::UTF8.GetBytes($text)
$fixed=[System.Text.Encoding]::GetEncoding(936).GetString($bytes)
if($fixed.Length-gt 0 -and $fixed.Length -lt $text.Length*2){return $fixed}
}catch{$null=$null}
return $text}

$results=@()

# 1. App Paths - Directly launchable programs
$appPaths='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths'
if(Test-Path $appPaths){
Get-ChildItem $appPaths|ForEach-Object{
$exeName=$_.PSChildName;$exePath=$_.GetValue('')
if($exePath -and (Test-Path $exePath)){
$name=[System.IO.Path]::GetFileNameWithoutExtension($exeName)
if($name -notmatch '^(conhost|cmd|dllhost|rundll32|sihost|smss|csrss|wininit|services|lsass|svchost|fontdrv|spoolsv|taskhost|runtimebroker|startmenuexperiencehost|searchapp|shellexperiencehost|systemsettings|windowsinternal|securityhealth)$'){
$fixedName=Fix-ChineseEncoding $name
$results+=@{Name=$fixedName;Path=$exePath;Source='AppPaths'}
}
}
}
}

# 2. Uninstall registry - System and user installed programs
$uninstallPaths=@(
'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
)
foreach($up in $uninstallPaths){if(Test-Path $up){Get-ChildItem $up -ErrorAction SilentlyContinue|ForEach-Object{
$displayName=$_.GetValue('DisplayName');if($displayName){
$installPath=$_.GetValue('InstallLocation');$displayIcon=$_.GetValue('DisplayIcon');$exePath=$null
if($installPath -and (Test-Path $installPath)){
$mainExe=Get-ChildItem "$installPath\\*.exe" -ErrorAction SilentlyContinue|Select-Object -First 1
if($mainExe){$exePath=$mainExe.FullName}
}
if(-not $exePath -and $displayIcon){
$iconPath=$displayIcon -replace ',.*$',''
if($iconPath -and (Test-Path $iconPath)){$exePath=$iconPath}
}
if($displayName -and $exePath){
$fixedName=Fix-ChineseEncoding $displayName
$results+=@{Name=$fixedName;Path=$exePath;Source='Uninstall'}
}
}
}
}}

# 3. HKCU Uninstall - User-level installed programs
$userUninstall='HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
if(Test-Path $userUninstall){Get-ChildItem $userUninstall -ErrorAction SilentlyContinue|ForEach-Object{
$displayName=$_.GetValue('DisplayName');if($displayName){
$installPath=$_.GetValue('InstallLocation');$displayIcon=$_.GetValue('DisplayIcon');$exePath=$null
if($installPath -and (Test-Path $installPath)){
$mainExe=Get-ChildItem "$installPath\\*.exe" -ErrorAction SilentlyContinue|Select-Object -First 1
if($mainExe){$exePath=$mainExe.FullName}
}
if(-not $exePath -and $displayIcon){
$iconPath=$displayIcon -replace ',.*$',''
if($iconPath -and (Test-Path $iconPath)){$exePath=$iconPath}
}
if($displayName -and $exePath){
$fixedName=Fix-ChineseEncoding $displayName
$results+=@{Name=$fixedName;Path=$exePath;Source='UserInstall'}
}
}
}
}

# Dedup - Deduplicate by Path, keep first occurrence
$seen=@{}
$uniqueResults=$results|Where-Object{
if($seen[$_.Path]-eq $null){
$seen[$_.Path]=$true
return $true
}
return $false
}

$json=$uniqueResults|Sort-Object Name|ConvertTo-Json -Compress
[Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json))`;
        
        // 写入临时文件 (带 UTF-8 BOM, 确保 PowerShell 在中文 Windows 上正确识别编码)
        fs.writeFileSync(tempScriptPath, '\uFEFF' + psScript, 'utf8');
        
        const ps = execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tempScriptPath],
            {
                timeout: 15000,
                maxBuffer: 5 * 1024 * 1024,
                windowsHide: true,
                encoding: 'buffer'
            },
            (error, stdout, stderr) => {
                // 清理临时文件
                try { fs.unlinkSync(tempScriptPath); } catch (e) {}
                
                if (error) {
                    logger.error('获取已安装软件失败', { error: error.message, stderr: stderr?.toString() });
                    return reject(error);
                }
                try {
                    const stdoutStr = stdout.toString('latin1').trim();
                    const jsonStr = Buffer.from(stdoutStr, 'base64').toString('utf-8');
                    const data = JSON.parse(jsonStr);
                    resolve(Array.isArray(data) ? data : [data]);
                } catch (parseErr) {
                    logger.error('解析已安装软件列表失败', { error: parseErr.message, stdout: stdout.toString('latin1').slice(0, 500) });
                    reject(parseErr);
                }
            }
        );
    });
}

ipcMain.handle('get-installed-software', async () => {
    ipcLogger.incoming('get-installed-software', null);
    try {
        const list = await scanInstalledSoftware();
        logger.info('成功获取已安装软件列表', { count: list.length });
        return { success: true, list };
    } catch (error) {
        logger.error('获取已安装软件失败', { error: error.message });
        return { success: false, error: error.message, list: [] };
    }
});

// 切换开发者工具
ipcMain.handle('toggle-dev-tools', async () => {
    try {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.webContents.isDevToolsOpened()) {
                mainWindow.webContents.closeDevTools();
                logger.info('开发者工具已关闭');
            } else {
                mainWindow.webContents.openDevTools();
                logger.info('开发者工具已打开');
            }
            return { success: true };
        }
        return { success: false, error: '主窗口不存在' };
    } catch (error) {
        logger.error('切换开发者工具失败', { error: error.message });
        return { success: false, error: error.message };
    }
});

// 用系统默认浏览器打开外部链接
ipcMain.handle('open-external-url', async (event, url) => {
    try {
        if (!url || typeof url !== 'string') {
            return { success: false, error: '无效的 URL' };
        }
        // 仅允许 http/https 协议，防止任意协议注入
        if (!/^https?:\/\//i.test(url)) {
            logger.warn('拒绝打开非 http(s) 链接', { url });
            return { success: false, error: '仅支持 http/https 链接' };
        }
        await shell.openExternal(url);
        logger.info('已在默认浏览器打开链接', { url });
        return { success: true };
    } catch (error) {
        logger.error('打开外部链接失败', { url, error: error.message });
        return { success: false, error: error.message };
    }
});
