/**
 * 待办事项 CRUD IPC 处理器
 *
 * 处理渲染进程对待办事项的增删改查请求：
 *   - add-todo:       添加待办（含重复任务首次提醒时间计算）
 *   - get-todos:      获取全部待办（从磁盘重新加载）
 *   - replace-todos:  批量替换全部待办（用于启动时从 localStorage 恢复）
 *   - delete-todo:    删除指定待办
 *   - update-todo:    更新待办（含 reminded 标志自动管理）
 *   - reorder-todos:  批量重新排序
 */

const { ipcMain } = require('electron');
const { logger, ipcLogger, todoLogger } = require('../../../logger');
const dataAccess = require('../../../data-access');
const { state, broadcastTodosChanged } = require('../state');
const {
    clearReminderTimer,
    clearAllReminderTimers,
    scheduleExactReminder,
    checkReminders,
    calculateFirstReminder,
    calculateNextReminder,
} = require('../reminder');

/**
 * 注册待办事项相关的 IPC 处理器
 */
function register() {
    // ── 添加待办 ──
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
            throw error;
        }
    });

    // ── 获取全部待办 ──
    ipcMain.handle('get-todos', async () => {
        ipcLogger.incoming('get-todos', null);
        try {
            // 从磁盘重新加载，以捕获 CLI 等外部进程的修改
            dataAccess.reload();
            const todos = dataAccess.getTodos();
            logger.debug('获取待办事项列表', { count: todos.length });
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

    // ── 批量替换全部待办 ──
    ipcMain.handle('replace-todos', async (event, newTodos) => {
        ipcLogger.incoming('replace-todos', { count: newTodos.length });
        try {
            logger.info('批量替换待办事项', {
                oldCount: dataAccess.getTodos().length,
                newCount: newTodos.length
            });

            // 先清除所有精确延时器
            const removedTimers = clearAllReminderTimers();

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

    // ── 删除待办 ──
    ipcMain.handle('delete-todo', async (event, id) => {
        ipcLogger.incoming('delete-todo', { id });
        try {
            logger.info('开始删除待办事项', { todoId: id });

            clearReminderTimer(id);
            const success = await dataAccess.deleteTodo(id);

            if (success) {
                logger.info('成功删除待办事项', {
                    todoId: id,
                    remainingTodos: dataAccess.getTodos().length
                });
            } else {
                logger.warn('待办事项未找到', { todoId: id });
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

    // ── 更新待办 ──
    ipcMain.handle('update-todo', async (event, id, updates) => {
        ipcLogger.incoming('update-todo', { id, updates });
        try {
            logger.info('开始更新待办事项', { todoId: id, updates });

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
                logger.info('成功更新待办事项', { todoId: id, updates });
                broadcastTodosChanged();
                todoLogger.update(id, updates, updated);
                return updated;
            }

            logger.warn('待办事项未找到，无法更新', { todoId: id });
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

    // ── 批量重新排序 ──
    ipcMain.handle('reorder-todos', async (event, orderedIds) => {
        ipcLogger.incoming('reorder-todos', { orderedIds });
        try {
            logger.info('开始重新排序待办事项', { count: orderedIds.length });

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
}

module.exports = { register };
