/**
 * 定时动作执行模块
 *
 * 负责执行待办事项配置的定时动作，支持三种类型：
 *   - open:   打开文件 / 程序 / URL
 *   - command:运行命令（可选在可见命令行窗口中执行）
 *   - close:  关闭进程（taskkill）
 */

const { shell } = require('electron');
const { exec } = require('child_process');
const { logger } = require('../../logger');

/**
 * 执行待办事项配置的定时动作
 * @param {Object} todo - 待办事项对象，其 action 字段为 JSON 字符串或对象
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
        target: action.target,
        label: actionLabel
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

module.exports = { executeTodoAction };
