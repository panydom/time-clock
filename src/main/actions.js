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
const path = require('path');
const fs = require('fs');
const { logger } = require('../../logger');

/**
 * 支持的命令行环境
 */
const SHELL_LABELS = { cmd: 'CMD', powershell: 'PowerShell', gitbash: 'Git Bash', wsl: 'WSL' };

/**
 * 查找 Git Bash 可执行文件路径
 * 按常见安装路径依次检测
 * @returns {string|null} bash.exe 的完整路径，未找到则返回 null
 */
function findGitBashPath() {
    const candidates = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
    ];
    for (const p of candidates) {
        try {
            if (fs.existsSync(p)) return p;
        } catch { /* 忽略权限/路径错误 */ }
    }
    return null;
}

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
            const shellType = action.shell || 'cmd';
            const shellLabel = SHELL_LABELS[shellType] || shellType;

            // 根据环境类型和是否开窗，构建实际要执行的命令字符串
            let execCmd;

            if (shellType === 'powershell') {
                execCmd = action.showWindow
                    ? `start "" powershell -NoExit -Command "${cmd}"`
                    : `powershell -NoProfile -Command "${cmd}"`;
            } else if (shellType === 'gitbash') {
                // 优先使用用户手动指定的路径，否则自动检测
                const bashPath = action.shellPath?.trim() || findGitBashPath();
                if (!bashPath) {
                    logger.error('未找到 Git Bash，请在待办动作配置中手动指定 bash.exe 路径', { cmd, shell: shellLabel });
                    break;
                }
                execCmd = action.showWindow
                    ? `start "" "${bashPath}" --login -i -c "${cmd}; exec bash"`
                    : `"${bashPath}" --login -i -c "${cmd}"`;
            } else if (shellType === 'wsl') {
                // WSL: wsl.exe 在系统路径中，可选指定发行版
                const distroFlag = action.wslDistro ? `-d ${action.wslDistro} ` : '';
                execCmd = action.showWindow
                    ? `start "" wsl ${distroFlag}bash -c "${cmd}; exec bash"`
                    : `wsl ${distroFlag}bash -c "${cmd}"`;
            } else {
                // 默认 CMD
                execCmd = action.showWindow
                    ? `start "" cmd /k "${cmd}"`
                    : cmd;
            }

            // 开窗模式不设超时（由用户手动关闭窗口），后台模式设 30 秒超时
            const execOpts = action.showWindow ? {} : { timeout: 30000 };

            exec(execCmd, execOpts, (error, stdout, stderr) => {
                if (error) {
                    logger.error(
                        action.showWindow ? '打开命令行窗口失败' : '执行命令失败',
                        { cmd, shell: shellLabel, error: error.message }
                    );
                } else {
                    logger.info(
                        action.showWindow ? '已在新窗口中执行命令' : '命令执行成功',
                        { cmd, shell: shellLabel, ...(action.showWindow ? {} : { stdout: stdout?.slice(0, 200) }) }
                    );
                }
                if (!action.showWindow && stderr) {
                    logger.warn('命令执行有 stderr 输出', { cmd, shell: shellLabel, stderr: stderr?.slice(0, 200) });
                }
            });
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
