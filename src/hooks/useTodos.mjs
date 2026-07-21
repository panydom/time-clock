import { useState, useEffect, useCallback, useMemo } from 'react';

const STORAGE_KEY = 'todos';

export function useTodos() {
    const [todos, setTodos] = useState([]);
    const [loading, setLoading] = useState(true);
    const [initialLoadComplete, setInitialLoadComplete] = useState(false);

    useEffect(() => {
        loadTodos();
    }, []);

    // 轻量同步函数（用于实时双向同步，不包含 localStorage 回退逻辑）
    const syncTodos = useCallback(async () => {
        try {
            if (!window.electron?.getTodos) return;
            const data = await window.electron.getTodos();
            if (data) {
                setTodos(data);
                localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            }
        } catch (e) {
            console.error('同步待办失败:', e);
        }
    }, []);

    // 监听主进程推送的待办数据变更通知（实时双向同步）
    useEffect(() => {
        if (!window.electron || !window.electron.onTodosChanged) return;
        const cleanup = window.electron.onTodosChanged(() => {
            syncTodos();
        });
        return cleanup;
    }, [syncTodos]);

    // 监听主进程推送的待办更新（如周期任务的提醒时间自动刷新）
    useEffect(() => {
        if (!window.electron || !window.electron.onTodoUpdated) return;
        const cleanup = window.electron.onTodoUpdated((updatedTodo) => {
            setTodos(prev => {
                const newTodos = prev.map(t =>
                    t.id === updatedTodo.id ? { ...t, ...updatedTodo } : t
                );
                localStorage.setItem(STORAGE_KEY, JSON.stringify(newTodos));
                return newTodos;
            });
        });
        return cleanup;
    }, []);

    // 按 sortOrder 升序排列，置顶项优先
    const sortedTodos = useMemo(() => {
        return [...todos].sort((a, b) => {
            if (a.pinned && !b.pinned) return -1;
            if (!a.pinned && b.pinned) return 1;
            return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
        });
    }, [todos]);

    const loadTodos = useCallback(async () => {
        try {
            // 检查electron API是否可用
            if (!window.electron || !window.electron.getTodos) {
                console.warn('Electron API not available, falling back to localStorage');
                throw new Error('Electron API not available');
            }

            // 添加超时机制，防止长时间等待
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('加载超时')), 3000);
            });

            const data = await Promise.race([
                window.electron.getTodos(),
                timeoutPromise
            ]);

            if (data) {
                setTodos(data);
                localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
                setInitialLoadComplete(true);
                return;
            }

            const stored = localStorage.getItem(STORAGE_KEY);
            if (!stored) {
                setInitialLoadComplete(true);
                return;
            }

            const parsed = JSON.parse(stored);
            if (!parsed.length) {
                setInitialLoadComplete(true);
                return;
            }

            // replaceTodos 已改为安全合并模式（INSERT OR REPLACE），
            // 不会删除 DB 中已有但不在 parsed 列表中的行（如 CLI 新增的待办），
            // 因此即使此处误触发也不会造成数据丢失
            const updated = await window.electron.replaceTodos(parsed);
            setTodos(updated);
            setInitialLoadComplete(true);
        } catch (error) {
            console.error('加载待办事项失败:', error);
            try {
                const stored = localStorage.getItem(STORAGE_KEY);
                if (stored) {
                    setTodos(JSON.parse(stored));
                }
            } catch (e) {
                console.error('从 localStorage 读取失败:', e);
            } finally {
                setInitialLoadComplete(true);
            }
        } finally {
            setLoading(false);
        }
    }, []);

    const addTodo = useCallback(async (todo) => {
        try {
            // 检查electron API是否可用
            if (!window.electron || !window.electron.addTodo) {
                console.error('Electron API not available for addTodo');
                throw new Error('Electron API not available - 无法添加待办事项');
            }

            // 验证待办数据
            if (!todo || !todo.title || !todo.title.trim()) {
                throw new Error('待办事项标题不能为空');
            }

            if (!todo.reminderTime || isNaN(new Date(todo.reminderTime).getTime())) {
                throw new Error('提醒时间无效');
            }

            const newTodo = await window.electron.addTodo(todo);

            if (!newTodo) {
                throw new Error('添加待办事项失败，服务器未返回数据');
            }

            // 新待办插入到最前面，已有项依次后移
            setTodos(prev => {
                const shifted = prev.map(t => ({ ...t, sortOrder: (t.sortOrder ?? 0) + 1 }));
                const updated = [newTodo, ...shifted];
                localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
                return updated;
            });

            console.log('成功添加待办事项:', newTodo.title);
            return newTodo;
        } catch (error) {
            console.error('添加待办事项失败:', error);
            // 重新抛出错误，让调用者可以处理
            throw error;
        }
    }, []);

    const deleteTodo = useCallback(async (id) => {
        try {
            await window.electron.deleteTodo(id);
            setTodos(prev => {
                const updated = prev.filter(todo => todo.id !== id);
                localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
                return updated;
            });
        } catch (error) {
            console.error('删除待办事项失败:', error);
        }
    }, []);

    const updateTodo = useCallback(async (id, updates) => {
        try {
            const updated = await window.electron.updateTodo(id, updates);
            setTodos(prev => {
                const newTodos = prev.map(todo => (todo.id === id ? updated : todo));
                localStorage.setItem(STORAGE_KEY, JSON.stringify(newTodos));
                return newTodos;
            });
            return updated;
        } catch (error) {
            console.error('更新待办事项失败:', error);
        }
    }, []);

    const reorderTodos = useCallback((orderedIds) => {
        setTodos(prev => {
            const map = new Map(prev.map(t => [t.id, t]));
            const reordered = orderedIds.map(id => map.get(id)).filter(Boolean);
            const remaining = prev.filter(t => !orderedIds.includes(t.id));
            const result = [...reordered, ...remaining].map((t, i) => ({ ...t, sortOrder: i }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(result));
            return result;
        });
        window.electron.reorderTodos(orderedIds).catch(err => {
            console.error('重新排序同步失败:', err);
        });
    }, []);

    return {
        todos: sortedTodos,
        loading: loading && !initialLoadComplete,
        addTodo,
        deleteTodo,
        updateTodo,
        reorderTodos,
        loadTodos,
        initialLoadComplete,
    };
}
