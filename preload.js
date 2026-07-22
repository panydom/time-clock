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
    toggleMaximize: () => ipcRenderer.send('window-maximize'),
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
    // 简约窗口
    openCompactWindow: () => ipcRenderer.invoke('open-compact-window'),
    closeCompactWindow: () => ipcRenderer.send('compact-close'),
    openMainWindow: () => ipcRenderer.send('compact-open-main'),
    getCompactTodos: () => ipcRenderer.invoke('get-compact-todos'),
    toggleCompactOnTop: () => ipcRenderer.invoke('compact-toggle-ontop'),
    // 浮层窗口（右下角提醒）
    getOverlayState: () => ipcRenderer.invoke('get-overlay-state'),
    onOverlayUpdate: (callback) => {
        const handler = (_event, todo) => callback(todo);
        ipcRenderer.on('overlay-update', handler);
        return () => ipcRenderer.removeListener('overlay-update', handler);
    },
    closeOverlay: () => ipcRenderer.invoke('close-overlay'),
    hideOverlayAndOpenMain: () => ipcRenderer.invoke('hide-overlay-and-open-main'),
    // 监听主进程发来的数据变更通知（实时双向同步）
    onTodosChanged: (callback) => {
        const handler = () => callback();
        ipcRenderer.on('todos-changed', handler);
        return () => ipcRenderer.removeListener('todos-changed', handler);
    },
    // 判断是否为开发模式
    isDev: () => ipcRenderer.invoke('is-dev'),
    // 获取应用版本号
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
    // 检查是否有可用更新
    hasAvailableUpdate: () => ipcRenderer.invoke('has-available-update'),
    // 定时动作：测试执行动作
    testAction: (action) => ipcRenderer.invoke('test-action', action),
    // 定时动作：打开文件选择对话框
    selectActionFile: (filterName) => ipcRenderer.invoke('select-action-file', filterName),
    // 获取 WSL 发行版列表
    getWslDistros: () => ipcRenderer.invoke('get-wsl-distros'),
    // Shell 偏好设置（持久化 Git Bash 路径等）
    getShellPreference: () => ipcRenderer.invoke('get-shell-preference'),
    setShellPreference: (key, value) => ipcRenderer.invoke('set-shell-preference', { key, value }),
    // 获取已安装软件列表
    getInstalledSoftware: () => ipcRenderer.invoke('get-installed-software'),
    // 切换开发者工具
    toggleDevTools: () => ipcRenderer.invoke('toggle-dev-tools'),
    // 用系统默认浏览器打开外部链接
    openExternal: (url) => ipcRenderer.invoke('open-external-url', url),
    
    // ========== 更新系统 IPC ==========
    
    // 检查更新
    checkForUpdates: (silent) => ipcRenderer.invoke('check-for-updates', silent),
    
    // 下载更新
    downloadUpdate: () => ipcRenderer.invoke('download-update'),
    
    // 安装更新
    installUpdate: () => ipcRenderer.invoke('install-update'),
    
    // 获取更新状态
    getUpdateStatus: () => ipcRenderer.invoke('get-update-status'),
    
    // 获取更新偏好设置
    getUpdatePreferences: () => ipcRenderer.invoke('get-update-preferences'),
    
    // 更新偏好设置
    updatePreferences: (prefs) => ipcRenderer.invoke('update-preferences', prefs),
    
    // 监听更新事件
    on: (eventName, callback) => {
        const validEvents = ['update-available', 'download-progress', 'download-complete', 'download-error'];
        if (!validEvents.includes(eventName)) {
            console.warn(`未知的事件类型: ${eventName}`);
            return () => {};
        }
        
        const handler = (_event, ...args) => callback(...args);
        ipcRenderer.on(eventName, handler);
        return () => ipcRenderer.removeListener(eventName, handler);
    }
});
