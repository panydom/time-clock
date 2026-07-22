/**
 * 定时动作 IPC 处理器
 *
 *   - test-action:         测试执行一个动作配置（用于前端测试按钮）
 *   - select-action-file:  打开系统文件选择对话框
 */

const { ipcMain, dialog } = require('electron');
const { execFile } = require('child_process');
const { logger } = require('../../../logger');
const { state } = require('../state');
const { executeTodoAction } = require('../actions');

/**
 * 注册定时动作相关的 IPC 处理器
 */
function register() {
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
     * 打开系统文件选择对话框，选择任意文件
     * （默认显示所有文件，也可筛选可执行文件）
     */
    ipcMain.handle('select-action-file', async (event, title) => {
        try {
            const result = await dialog.showOpenDialog(state.mainWindow, {
                title: title || '选择要打开的文件',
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
}

    /**
     * 获取已安装的 WSL 发行版列表
     * 通过 wsl.exe --list --quiet 获取
     */
    ipcMain.handle('get-wsl-distros', async () => {
        try {
            return await new Promise((resolve) => {
                execFile('wsl.exe', ['--list', '--quiet'], {
                    encoding: 'utf16le',
                    timeout: 5000,
                    windowsHide: true
                }, (error, stdout) => {
                    if (error) {
                        // WSL 未安装或未配置
                        resolve({ success: false, distros: [] });
                        return;
                    }
                    // 移除 BOM 和 null 字符，解析发行版列表
                    const distros = stdout
                        .replace(/^\uFEFF/, '')
                        .split('\n')
                        .map(d => d.trim().replace(/\0/g, ''))
                        .filter(d => d.length > 0);
                    resolve({ success: true, distros });
                });
            });
        } catch (error) {
            logger.error('获取 WSL 发行版列表失败', { error: error.message });
            return { success: false, distros: [] };
        }
    });
}

module.exports = { register };
