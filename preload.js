const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
    addTodo: (todo) => ipcRenderer.invoke('add-todo', todo),
    getTodos: () => ipcRenderer.invoke('get-todos'),
    replaceTodos: (todos) => ipcRenderer.invoke('replace-todos', todos),
    deleteTodo: (id) => ipcRenderer.invoke('delete-todo', id),
    updateTodo: (id, todo) => ipcRenderer.invoke('update-todo', id, todo),
    reorderTodos: (orderedIds) => ipcRenderer.invoke('reorder-todos', orderedIds),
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
});
