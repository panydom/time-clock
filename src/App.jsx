import React, { useState, useEffect } from 'react';
import { Modal, Radio } from '@arco-design/web-react';
import { TodoForm } from './components/TodoForm';
import { TodoList } from './components/TodoList';
import { useTodos } from './hooks/useTodos.mjs';
import './App.css';

function App() {
    const { todos, loading, addTodo, deleteTodo, updateTodo, reorderTodos } = useTodos();
    const [time, setTime] = useState(new Date());
    const [deleteModalVisible, setDeleteModalVisible] = useState(false);
    const [todoToDelete, setTodoToDelete] = useState(null);
    const [clearAllModalVisible, setClearAllModalVisible] = useState(false);
    const [filter, setFilter] = useState('all');
    const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [focusTodoId, setFocusTodoId] = useState(null);
    const [toast, setToast] = useState(null);

    useEffect(() => {
        const timer = setInterval(() => {
            setTime(new Date());
        }, 1000);

        return () => clearInterval(timer);
    }, []);

    // 请求通知权限
    useEffect(() => {
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
    }, []);

    // 监听系统通知点击事件，跳转到指定待办
    useEffect(() => {
        if (window.electron.onFocusTodo) {
            const cleanup = window.electron.onFocusTodo((todoId) => {
                setFilter('all');
                setSearchQuery('');
                setFocusTodoId(todoId);
                // 1.4 秒后清除高亮（与 TodoList 动画时长一致）
                setTimeout(() => setFocusTodoId(null), 1400);
            });
            return cleanup;
        }
    }, []);

    const handleAddTodo = async (todoData) => {
        // 检查任务名称是否重复（不区分大小写）
        const isDuplicate = todos.some(
            t => t.title && typeof t.title === 'string' &&
                t.title.trim().toLowerCase() === todoData.title.trim().toLowerCase()
        );
        if (isDuplicate) {
            setToast({ type: 'warning', message: '待办事项名称已存在，请使用其他名称' });
            return false;
        }

        // addTodo 返回新创建的待办对象（成功）或 undefined（失败）
        const result = await addTodo(todoData);
        return !!result;
    };

    const handleDeleteTodo = (id) => {
        setTodoToDelete(id);
        setDeleteModalVisible(true);
    };

    const handleConfirmDelete = async () => {
        if (todoToDelete) {
            await deleteTodo(todoToDelete);
            setDeleteModalVisible(false);
            setTodoToDelete(null);
        }
    };

    const handleCancelDelete = () => {
        setDeleteModalVisible(false);
        setTodoToDelete(null);
    };

    const handleClearAll = () => {
        setClearAllModalVisible(true);
    };

    const handleConfirmClearAll = async () => {
        const items = getStatusFilteredTodos();
        for (const todo of items) {
            await deleteTodo(todo.id);
        }
        setClearAllModalVisible(false);
    };

    const handleCancelClearAll = () => {
        setClearAllModalVisible(false);
    };

    const toggleLeftPanel = () => {
        setLeftPanelCollapsed(prev => !prev);
    };

    const handleToggleTodo = async (id, completed) => {
        await updateTodo(id, { completed });
    };

    const handleTogglePin = async (id, pinned) => {
        await updateTodo(id, { pinned });
    };

    const isOverdue = (reminderTime, repeat) => {
        // 周期事件没有过期概念，由系统自动更新下一次提醒时间
        if (repeat) return false;
        return new Date(reminderTime) < new Date();
    };

    const getStatusFilteredTodos = () => {
        switch (filter) {
            case 'pending':
                return todos.filter(todo => !todo.completed && !isOverdue(todo.reminderTime, todo.repeat));
            case 'overdue':
                return todos.filter(todo => !todo.completed && isOverdue(todo.reminderTime, todo.repeat));
            case 'completed':
                return todos.filter(todo => todo.completed);
            case 'all':
            default:
                return todos;
        }
    };

    const filteredTodos = (() => {
        const statusFiltered = getStatusFilteredTodos();
        const q = searchQuery.trim();
        if (!q) return statusFiltered;
        const query = q.toLowerCase();
        return statusFiltered.filter(todo =>
            todo.title && typeof todo.title === 'string' &&
            todo.title.toLowerCase().includes(query)
        );
    })();
    const filterLabel = filter === 'all' ? '全部' : filter === 'pending' ? '待办' : filter === 'overdue' ? '已过期' : '已完成';

    // 自动清除 Toast
    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), 3500);
        return () => clearTimeout(timer);
    }, [toast]);

    return (
        <div className="App">
            <header className="App-header">
                <div className="header-content">
                    <h1>待办事项提醒</h1>
                    <div className="clock">
                        <p className="time">{time.toLocaleTimeString('zh-CN')}</p>
                        <p className="date">{time.toLocaleDateString('zh-CN')}</p>
                    </div>
                </div>
            </header>

            {toast && (
                <div className={`toast toast-${toast.type}`} onClick={() => setToast(null)}>
                    <span className="toast-icon">
                        {toast.type === 'warning' ? (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 9v4"/><path d="M12 17h.01"/>
                                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                            </svg>
                        ) : (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>
                            </svg>
                        )}
                    </span>
                    <span className="toast-message">{toast.message}</span>
                </div>
            )}

            <main className="App-main">
                <div className={`left-panel${leftPanelCollapsed ? ' collapsed' : ''}`}>
                    <div className="left-panel-inner">
                        <TodoForm onSubmit={handleAddTodo} />
                    </div>
                    <button
                        className="collapse-btn"
                        onClick={toggleLeftPanel}
                        title={leftPanelCollapsed ? '展开创建区域' : '收起创建区域'}
                    >
                        {leftPanelCollapsed ? (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="9 18 15 12 9 6"/>
                            </svg>
                        ) : (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="15 18 9 12 15 6"/>
                            </svg>
                        )}
                    </button>
                </div>

                <div className="right-panel">
                    <div className="filter-section">
                        <div className="filter-row">
                            <div className="filter-left">
                                <Radio.Group type="button" value={filter} onChange={setFilter}>
                                    <Radio value="all">全部</Radio>
                                    <Radio value="pending">待办</Radio>
                                    <Radio value="overdue">已过期</Radio>
                                    <Radio value="completed">已完成</Radio>
                                </Radio.Group>
                                <span className="item-count">{filterLabel} · {filteredTodos.length} 项</span>
                            </div>
                            <button className="clear-all-btn" onClick={handleClearAll}>
                                清除全部
                            </button>
                        </div>
                        <div className="search-row">
                            <span className="search-icon">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                            </svg>
                        </span>
                            <input
                                className="search-input"
                                type="text"
                                placeholder="搜索待办事项..."
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button className="search-clear" onClick={() => setSearchQuery('')}>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M18 6L6 18"/><path d="M6 6l12 12"/>
                                    </svg>
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="right-panel-list">
                        {loading ? (
                            <div className="loading">
                                <div className="loading-bar"><div className="loading-bar-inner" /></div>
                                <span className="loading-text">加载中...</span>
                            </div>
                        ) : (
                            <TodoList
                                todos={filteredTodos}
                                onDelete={handleDeleteTodo}
                                onToggle={handleToggleTodo}
                                onTogglePin={handleTogglePin}
                                focusId={focusTodoId}
                                onReorder={reorderTodos}
                            />
                        )}
                    </div>
                </div>
            </main>

            <Modal
                title="确认删除"
                visible={deleteModalVisible}
                onOk={handleConfirmDelete}
                onCancel={handleCancelDelete}
                okText="确定删除"
                cancelText="取消"
                focusOk
            >
                <p>确定要删除这个待办事项吗？</p>
            </Modal>

            <Modal
                title="确认清除"
                visible={clearAllModalVisible}
                onOk={handleConfirmClearAll}
                onCancel={handleCancelClearAll}
                okText="确定清除"
                cancelText="取消"
                focusOk
            >
                <p>确定要清除所有"{filterLabel}"待办事项吗？{searchQuery.trim() ? `(当前搜索 "${searchQuery.trim()}" 范围内的共 ${filteredTodos.length} 项)` : ''}此操作不可恢复。</p>
            </Modal>
        </div>
    );
}

export default App;
