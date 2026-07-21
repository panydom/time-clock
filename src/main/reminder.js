/**
 * 提醒系统模块
 *
 * 职责：
 *   1. 轮询检查到期任务（每秒），并在即将到期（< 5s）时安排精确延时器
 *   2. 执行提醒：显示系统通知 + 执行用户配置的定时动作
 *   3. 处理重复任务的下一次提醒时间计算
 *   4. 节假日 / 工作日判断（基于中国法定节假日 API）
 *
 * 精度策略：
 *   - 轮询（1s 间隔）负责粗粒度检测
 *   - 当任务剩余时间 ≤ 5s 时，创建精确的 setTimeout 替代轮询，避免秒级误差
 *   - processingReminders 防止轮询与精确延时器并发触发同一任务
 */

const { Notification } = require('electron');
const https = require('https');
const { logger, todoLogger } = require('../../logger');
const dataAccess = require('../../data-access');
const { executeTodoAction } = require('./actions');
const { state, getAppDisplayName, broadcastTodosChanged, ICON_PATH } = require('./state');

// ── 精确延时器管理 ──

/**
 * 清除指定待办的精确延时器
 */
function clearReminderTimer(todoId) {
    if (state.reminderTimers[todoId]) {
        logger.debug('清除精确延时器', { todoId });
        clearTimeout(state.reminderTimers[todoId]);
        delete state.reminderTimers[todoId];
    }
}

/**
 * 清除所有精确延时器（用于批量替换待办时）
 */
function clearAllReminderTimers() {
    const removed = Object.keys(state.reminderTimers).length;
    for (const id of Object.keys(state.reminderTimers)) {
        clearTimeout(state.reminderTimers[id]);
    }
    state.reminderTimers = {};
    return removed;
}

// ── 系统通知 ──

/**
 * 显示系统通知
 * @param {string} title - 通知正文（待办标题）
 * @param {string} todoId - 关联的待办 ID（点击通知时跳转）
 */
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
                icon: ICON_PATH,
            });
            notification.show();

            notification.on('click', () => {
                logger.info('通知被点击', { todoId, title });
                if (state.mainWindow) {
                    state.mainWindow.show();
                    state.mainWindow.focus();
                    // 通知渲染进程跳转到指定待办
                    state.mainWindow.webContents.send('focus-todo', todoId);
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

// ── 提醒执行 ──

/**
 * 执行提醒并处理后续（通知 + 定时动作 + 重复任务的下一次计算）
 * @param {Object} todo - 待办事项对象
 */
async function executeReminder(todo) {
    // 防止同一待办被并发执行（checkReminders 轮询与精确延时器可能同时触发）
    if (state.processingReminders.has(todo.id)) return;
    state.processingReminders.add(todo.id);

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
        state.processingReminders.delete(todo.id);
    }
}

// ── 精确延时器调度 ──

/**
 * 为即将到期的任务创建精确的 setTimeout 延时器
 * 仅在 0 < 剩余时间 ≤ 5s 时创建，替代轮询的秒级精度误差
 * @param {Object} todo - 待办事项对象
 */
function scheduleExactReminder(todo) {
    // 每个任务只允许有一个精确延时器
    if (state.reminderTimers[todo.id]) return;
    // 已提醒过的任务不再安排延时器
    if (todo.reminded) return;

    const now = Date.now();
    const reminderTime = new Date(todo.reminderTime).getTime();
    const remainingMs = reminderTime - now;

    if (remainingMs > 0 && remainingMs <= 5000) {
        logger.debug('安排精确延时器', {
            todoId: todo.id,
            title: todo.title,
            remainingMs
        });
        state.reminderTimers[todo.id] = setTimeout(() => {
            executeReminder(todo);
        }, remainingMs);
    }
}

// ── 轮询检查 ──

/**
 * 检查是否需要提醒（每秒轮询）
 * 职责：检测已过期的任务 + 检测即将到期（< 5s）的任务并委托给精确延时器
 */
async function checkReminders() {
    const now = new Date();
    const todos = dataAccess.getTodos();

    todos.forEach(todo => {
        if (todo.completed || !todo.reminderTime) return;

        // 如果该任务已有精确延时器在等待，跳过轮询处理
        if (state.reminderTimers[todo.id]) return;

        // 如果该任务正在执行提醒中，跳过避免重复触发
        if (state.processingReminders.has(todo.id)) return;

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

// ── 节假日 / 工作日判断 ──

/**
 * 从中国法定节假日 API 获取指定日期的节假日信息
 * @param {string} dateStr - 日期字符串，格式 YYYY-MM-DD
 * @returns {Promise<Object>} API 返回的 JSON
 */
function fetchHolidayInfo(dateStr) {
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
        }).on('error', reject).on('timeout', function () {
            this.destroy();
            reject(new Error('请求超时'));
        });
    });
}

/**
 * 格式化日期为 YYYY-MM-DD
 */
function formatDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * 判断指定日期是否为工作日
 * 优先使用中国法定节假日 API，失败时降级为周末判断
 * @param {Date} date - 要判断的日期
 * @returns {Promise<boolean>}
 */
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

// ── 重复任务时间计算 ──

/**
 * 根据当前 reminderTime（锚点时间）和周期，计算下一次提醒时间
 * @param {string|Date} fromTime - 锚点时间
 * @param {string} repeat - 重复周期：minutely/hourly/daily/weekly/monthly/quarterly/yearly/weekdays
 * @returns {Promise<Date>} 下一次提醒时间
 */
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

/**
 * 计算第一次提醒时间
 * reminderTime 作为最小开始时间（锚点），第一次提醒必须是 >= 该时间且 > 当前时间的下一个周期对齐点
 * @param {string|Date} baseTime - 锚点时间
 * @param {string} repeat - 重复周期
 * @returns {Promise<Date>} 第一次提醒时间
 */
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

module.exports = {
    // 定时器管理
    clearReminderTimer,
    clearAllReminderTimers,
    // 轮询与执行
    checkReminders,
    executeReminder,
    scheduleExactReminder,
    showNotification,
    // 重复计算
    calculateNextReminder,
    calculateFirstReminder,
    // 节假日
    isWorkDay,
    fetchHolidayInfo,
    formatDate,
};
