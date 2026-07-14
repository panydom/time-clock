import { useState, useEffect, useCallback, useMemo } from 'react';

const STORAGE_KEY = 'todos';

export function useTodos() {
    const [todos, setTodos] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        loadTodos();
    }, []);

    // 监听主进程推送的待办更新（如周期任务的提醒时间自动刷新）
    useEffect(() => {
        if (!window.electron.onTodoUpdated) return;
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
            const data = await window.electron.getTodos();

            if (data && data.length > 0) {
                setTodos(data);
                localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
                return;
            }

            const stored = localStorage.getItem(STORAGE_KEY);
            if (!stored) return;

            const parsed = JSON.parse(stored);
            if (!parsed.length) return;

            const updated = await window.electron.replaceTodos(parsed);
            setTodos(updated);
        } catch (error) {
            console.error('加载待办事项失败:', error);
            try {
                const stored = localStorage.getItem(STORAGE_KEY);
                if (stored) setTodos(JSON.parse(stored));
            } catch (e) {
                console.error('从 localStorage 读取失败:', e);
            }
        } finally {
            setLoading(false);
        }
    }, []);

    const addTodo = useCallback(async (todo) => {

        try {
            const newTodo = await window.electron.addTodo(todo);
            // 新待办插入到最前面，已有项依次后移
            setTodos(prev => {
                const shifted = prev.map(t => ({ ...t, sortOrder: (t.sortOrder ?? 0) + 1 }));
                const updated = [newTodo, ...shifted];
                localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
                return updated;
            });
            return newTodo;
        } catch (error) {
            console.error('添加待办事项失败:', error);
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
        loading,
        addTodo,
        deleteTodo,
        updateTodo,
        reorderTodos,
        loadTodos,
    };
}
