/**
 * IPC 处理器注册入口
 *
 * 统一调用各功能模块的 register() 函数，完成所有 IPC 处理器的注册。
 * 在 app.whenReady() 中调用 registerAll() 即可。
 */

const todoIpc = require('./todo-ipc');
const windowIpc = require('./window-ipc');
const actionIpc = require('./action-ipc');
const updateIpc = require('./update-ipc');
const systemIpc = require('./system-ipc');

/**
 * 注册所有 IPC 处理器
 */
function registerAll() {
    todoIpc.register();
    windowIpc.register();
    actionIpc.register();
    updateIpc.register();
    systemIpc.register();
}

module.exports = { registerAll };
