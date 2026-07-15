const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
    addTodo: (todo) => ipcRenderer.invoke('add-todo', todo),
    getTodos: () => ipcRenderer.invoke('get-todos'),
    replaceTodos: (todos) => ipcRenderer.invoke('replace-todos', todos),
    deleteTodo: (id) => ipcRenderer.invoke('delete-todo', id),
    updateTodo: (id, todo) => ipcRenderer.invoke('update-todo', id, todo),
    reorderTodos: (orderedIds) => ipcRenderer.invoke('reorder-todos', orderedIds),
    // 窗口控制
    minimize: () => ipcRenderer.send('window-minimize'),
    maximize: () => ipcRenderer.send('window-maximize'),
    close: () => ipcRenderer.send('window-close'),
    closeApp: () => ipcRenderer.invoke('close-app'),
    minimizeToTray: () => ipcRenderer.invoke('minimize-to-tray'),
    isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
    onMaximizeChange: (callback) => {
        const handler = (_event, isMaximized) => callback(isMaximized);
        ipcRenderer.on('window-maximize-change', handler);
        return () => ipcRenderer.removeListener('window-maximize-change', handler);
    },
    // 主进程发起关闭确认请求
    onCloseConfirm: (callback) => {
        const handler = () => callback();
        ipcRenderer.on('show-close-confirm', handler);
        return () => ipcRenderer.removeListener('show-close-confirm', handler);
    },
    // 监听主进程发来的跳转待办事件
    onFocusTodo: (callback) => {
        const handler = (_event, todoId) => callback(todoId);
        ipcRenderer.on('focus-todo', handler);
        // 返回清理函数
        return () => ipcRenderer.removeListener('focus-todo', handler);
    },
    // 监听主进程发来的待办更新事件（如周期任务的提醒时间刷新）
    onTodoUpdated: (callback) => {
        const handler = (_event, todo) => callback(todo);
        ipcRenderer.on('todo-updated', handler);
        return () => ipcRenderer.removeListener('todo-updated', handler);
    },
    // 打开日志文件
    openLogFile: (type) => ipcRenderer.invoke('open-log-file', type),
    // 获取日志文件路径
    getLogPaths: () => ipcRenderer.invoke('get-log-paths'),
});
