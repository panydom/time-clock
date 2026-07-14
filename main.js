const { app, BrowserWindow, ipcMain, Notification } = require('electron');
const path = require('path');
const isDev = require('electron-is-dev');

let mainWindow;
let todos = [];
let reminderTimers = {}; // todoId → setTimeout ID

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: path.join(__dirname, 'public/icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    const startUrl = isDev
        ? 'http://localhost:3788'
        : `file://${path.join(__dirname, './dist/index.html')}`;

    mainWindow.loadURL(startUrl);

    if (isDev) {
        mainWindow.webContents.openDevTools();
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

// 检查是否需要提醒（每秒轮询）
// 职责：检测已过期的任务 + 检测即将到期（< 5s）的任务并委托给精确延时器
function checkReminders() {
    const now = new Date();

    todos.forEach(todo => {
        if (todo.completed || !todo.reminderTime) return;

        // 如果该任务已有精确延时器在等待，跳过轮询处理
        if (reminderTimers[todo.id]) return;

        const reminderTime = new Date(todo.reminderTime);
        const remainingMs = reminderTime.getTime() - now.getTime();

        if (remainingMs <= 0 && !todo.reminded) {
            // 已过期 → 直接触发提醒
            console.log(`触发提醒（轮询）: ${todo.title}`);
            executeReminder(todo);
        } else if (remainingMs > 0 && remainingMs <= 5000 && !todo.reminded) {
            // 即将到期（5秒内）→ 安排精确延时器，避免轮询精度误差
            scheduleExactReminder(todo);
        }
    });
}

// 显示系统通知
function showNotification(title, todoId) {
    console.log('尝试显示通知:', title, 'ID:', todoId);

    try {
        if (Notification.isSupported()) {
            const notification = new Notification({
                title: '待办事项提醒',
                body: title,
                icon: path.join(__dirname, 'public/icon.png'),
            });
            notification.show();

            notification.on('click', () => {
                console.log('通知被点击, 跳转到待办:', todoId);
                if (mainWindow) {
                    mainWindow.show();
                    mainWindow.focus();
                    // 通知渲染进程跳转到指定待办
                    mainWindow.webContents.send('focus-todo', todoId);
                }
            });
        } else {
            console.log('Electron Notification 不支持');
        }
    } catch (error) {
        console.error('Electron Notification error:', error);
    }
}

// ========== 精确延时器（Precise Timer）系统 ==========
// 在任务即将到期（< 5秒）时创建精确的 setTimeout，替代轮询依赖

// 清除指定待办的精确延时器
function clearReminderTimer(todoId) {
    if (reminderTimers[todoId]) {
        clearTimeout(reminderTimers[todoId]);
        delete reminderTimers[todoId];
    }
}

// 执行提醒并处理后续（通知 + 重复任务的下一次计算）
function executeReminder(todo) {
    // 先清除延时器引用，避免重复触发
    clearReminderTimer(todo.id);

    console.log('触发提醒:', todo.title);
    showNotification(todo.title, todo.id);

    todo.reminded = true;

    // 如果有重复设置，基于锚点时间计算下一次提醒，保持周期对齐
    if (todo.repeat) {
        const nextTime = calculateNextReminder(todo.reminderTime, todo.repeat);
        todo.reminderTime = nextTime;
        todo.reminded = false;
        // 通知渲染进程更新此待办（前端无需刷新即可看到新提醒时间）
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('todo-updated', { ...todo });
        }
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
        console.log(`安排精确延时器: ${todo.title}, 剩余 ${remainingMs}ms`);
        reminderTimers[todo.id] = setTimeout(() => {
            executeReminder(todo);
        }, remainingMs);
    }
}

// 根据当前 reminderTime（锚点时间）和周期，计算下一次提醒时间
function calculateNextReminder(fromTime, repeat) {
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
        case 'yearly':
            next.setFullYear(next.getFullYear() + 1);
            break;
    }
    return next;
}

// 计算第一次提醒时间
// reminderTime 作为最小开始时间（锚点），第一次提醒必须是 >= 该时间且 > 当前时间的下一个周期对齐点
function calculateFirstReminder(baseTime, repeat) {
    const now = new Date();
    const base = new Date(baseTime);

    // 防御：如果 baseTime 无效（如序列化丢失类型），返回一个安全的未来时间
    if (isNaN(base.getTime())) {
        console.error('calculateFirstReminder: invalid baseTime', baseTime);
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
    }
    return next;
}

// IPC处理器
// 为新待办生成完整对象
function createTodo(todo) {
    return {
        id: todo.id || Date.now().toString(),
        title: todo.title,
        reminderTime: todo.reminderTime,
        repeat: todo.repeat || null,
        completed: todo.completed || false,
        reminded: todo.reminded || false,
        createdAt: todo.createdAt || new Date(),
        sortOrder: todo.sortOrder ?? todos.length,
        pinned: todo.pinned || false,
    };
}

ipcMain.handle('add-todo', (event, todo) => {
    // 新待办插入到最前面（sortOrder: 0），已有项依次后移
    todos.forEach(t => { t.sortOrder = (t.sortOrder ?? 0) + 1; });

    let reminderTime = todo.reminderTime;
    if (todo.repeat && todo.repeat !== 'none') {
        if (reminderTime) {
            // reminderTime 作为锚点（最小开始时间），计算下一个 >= 锚点且 > 当前时间的周期对齐点
            reminderTime = calculateFirstReminder(reminderTime, todo.repeat);
        } else {
            // 未指定锚点时间，从当前时间开始计算下一次提醒
            const now = new Date();
            let current = now;
            reminderTime = calculateNextReminder(current, todo.repeat);
            while (reminderTime <= current) {
                current = new Date(reminderTime.getTime() + 1);
                reminderTime = calculateNextReminder(current, todo.repeat);
            }
        }
    }

    const newTodo = createTodo({ ...todo, reminderTime, sortOrder: 0 });
    todos.unshift(newTodo);

    // 新创建的任务如果即将到期（< 5s），立即安排精确延时器，不等下一轮轮询
    if (reminderTime) {
        const remainingMs = new Date(reminderTime).getTime() - Date.now();
        if (remainingMs > 0 && remainingMs <= 5000) {
            scheduleExactReminder(newTodo);
        }
    }

    return newTodo;
});

ipcMain.handle('get-todos', () => {
    return todos;
});

// 批量替换全部待办事项（用于启动时从 localStorage 恢复，保持 ID 一致）
ipcMain.handle('replace-todos', (event, newTodos) => {
    // 先清除所有精确延时器
    for (const id of Object.keys(reminderTimers)) {
        clearTimeout(reminderTimers[id]);
    }
    reminderTimers = {};
    todos = newTodos.map(t => createTodo(t));
    // 启动时立即检查过期提醒，捕获关闭期间错过的提醒
    checkReminders();
    // 返回更新后的数据（reminded 已同步标记）
    return todos;
});

ipcMain.handle('delete-todo', (event, id) => {
    clearReminderTimer(id);
    todos = todos.filter(todo => todo.id !== id);
    return true;
});

ipcMain.handle('update-todo', (event, id, updates) => {
    const todo = todos.find(t => t.id === id);
    if (todo) {
        // 提醒时间或完成状态变更 → 清除已有的精确延时器，下次轮询会重新调度
        if (updates.reminderTime || updates.completed !== undefined) {
            clearReminderTimer(id);
        }
        Object.assign(todo, updates);
        return todo;
    }
    return null;
});

// 批量重新排序（仅更新 visible 项的 sortOrder，保留所有待办）
ipcMain.handle('reorder-todos', (event, orderedIds) => {
    orderedIds.forEach((id, index) => {
        const todo = todos.find(t => t.id === id);
        if (todo) todo.sortOrder = index;
    });
    return [...todos];
});

app.whenReady().then(() => {
    // 设置应用名称
    app.setName('待办事项提醒');

    createWindow();

    // 每秒检查一次提醒
    setInterval(checkReminders, 1000);

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});
