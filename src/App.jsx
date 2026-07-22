import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Modal, Radio } from '@arco-design/web-react';
import { TodoForm } from './components/TodoForm';
import { TodoList } from './components/TodoList';
import TitleBar from './components/TitleBar';
import { ShortcutsHint } from './components/ShortcutsHint';
import { useTodos } from './hooks/useTodos.mjs';
import './App.css';

function App() {
    const { todos, loading, addTodo, deleteTodo, updateTodo, reorderTodos, loadTodos } = useTodos();
    const [time, setTime] = useState(new Date());
    const [deleteModalVisible, setDeleteModalVisible] = useState(false);
    const [todoToDelete, setTodoToDelete] = useState(null);
    const [clearAllModalVisible, setClearAllModalVisible] = useState(false);
    const [createModalVisible, setCreateModalVisible] = useState(false);
    const [editModalVisible, setEditModalVisible] = useState(false);
    const [editingTodo, setEditingTodo] = useState(null);
    const [closeConfirmVisible, setCloseConfirmVisible] = useState(false);
    const [filter, setFilter] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [refreshing, setRefreshing] = useState(false);
    const [focusTodoId, setFocusTodoId] = useState(null);
    const [toast, setToast] = useState(null);
    const searchInputRef = useRef(null);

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
        // 安全检查：确保window.electron存在
        if (!window.electron) {
            console.warn('window.electron is not available');
            return;
        }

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

    // 监听主进程发起的关闭确认请求
    useEffect(() => {
        if (!window.electron?.onCloseConfirm) {
            console.warn('window.electron.onCloseConfirm is not available');
            return;
        }
        const cleanup = window.electron.onCloseConfirm(() => {
            setCloseConfirmVisible(true);
        });
        return cleanup;
    }, []);

    const handleCloseConfirmExit = async () => {
        setCloseConfirmVisible(false);
        if (window.electron?.closeApp) {
            await window.electron.closeApp();
        }
    };

    const handleCloseConfirmTray = async () => {
        setCloseConfirmVisible(false);
        if (window.electron?.minimizeToTray) {
            await window.electron.minimizeToTray();
        }
    };

    const handleCloseConfirmCancel = () => {
        setCloseConfirmVisible(false);
    };

    const handleAddTodo = async (todoData) => {
        try {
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

            if (!result) {
                setToast({
                    type: 'error',
                    message: '添加待办事项失败，请检查网络连接或稍后重试'
                });
                return false;
            }

            return true;
        } catch (error) {
            console.error('添加待办事项出错:', error);

            // 显示具体的错误信息
            let errorMessage = '添加待办事项失败';

            if (error.message) {
                if (error.message.includes('Electron API not available')) {
                    errorMessage = '应用未正确初始化，请刷新页面重试';
                } else if (error.message.includes('timeout')) {
                    errorMessage = '操作超时，请检查网络连接';
                } else {
                    errorMessage = `添加失败：${error.message}`;
                }
            }

            setToast({
                type: 'error',
                message: errorMessage
            });

            return false;
        }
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

    const handleOpenCreate = () => {
        setCreateModalVisible(true);
    };

const handleCancelCreate = () => {
    setCreateModalVisible(false);
    // 表单重置会通过 resetTrigger 处理
};

    const handleCreateFromModal = async (todoData) => {
        const success = await handleAddTodo(todoData);
        if (success) {
            setCreateModalVisible(false);
        }
        return success;
    };

    const handleEditTodo = (todo) => {
        setEditingTodo(todo);
        setEditModalVisible(true);
    };

    const handleCancelEdit = () => {
        setEditModalVisible(false);
        setEditingTodo(null);
    };

    const handleUpdateFromModal = async (id, todoData) => {
        try {
            // 检查任务名称是否重复（不区分大小写），排除自身
            const isDuplicate = todos.some(
                t => t.id !== id &&
                    t.title && typeof t.title === 'string' &&
                    t.title.trim().toLowerCase() === todoData.title.trim().toLowerCase()
            );
            if (isDuplicate) {
                setToast({ type: 'warning', message: '待办事项名称已存在，请使用其他名称' });
                return false;
            }

            const result = await updateTodo(id, todoData);

            if (!result) {
                setToast({
                    type: 'error',
                    message: '保存修改失败，请稍后重试'
                });
                return false;
            }

            setToast({ type: 'success', message: '已保存修改' });
            setEditModalVisible(false);
            setEditingTodo(null);
            return true;
        } catch (error) {
            console.error('保存修改出错:', error);
            setToast({
                type: 'error',
                message: `保存失败：${error.message || '未知错误'}`
            });
            return false;
        }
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

    // 键盘快捷键：Enter 聚焦搜索，Esc 清空搜索
    const handleSearchShortcut = useCallback((e) => {
        // 如果弹窗开着，不处理快捷键
        if (deleteModalVisible || clearAllModalVisible || createModalVisible || closeConfirmVisible) return;

        if (e.key === 'Enter') {
            const tag = document.activeElement?.tagName?.toLowerCase();
            // 不在输入框中时才聚焦搜索
            if (tag !== 'input' && tag !== 'textarea') {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
        }

        if (e.key === 'Escape') {
            if (searchQuery) {
                e.preventDefault();
                setSearchQuery('');
                searchInputRef.current?.blur();
            } else if (document.activeElement === searchInputRef.current) {
                searchInputRef.current?.blur();
            }
        }
    }, [searchQuery, deleteModalVisible, clearAllModalVisible, createModalVisible, closeConfirmVisible]);

    useEffect(() => {
        window.addEventListener('keydown', handleSearchShortcut);
        return () => window.removeEventListener('keydown', handleSearchShortcut);
    }, [handleSearchShortcut]);

    // 自动清除 Toast
    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), 3500);
        return () => clearTimeout(timer);
    }, [toast]);

    // 刷新待办事项（从数据库重新加载）
    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        try {
            await loadTodos();
            setToast({ type: 'info', message: '已刷新待办事项' });
        } catch (error) {
            console.error('刷新失败:', error);
            setToast({ type: 'error', message: `刷新失败: ${error.message}` });
        } finally {
            setTimeout(() => setRefreshing(false), 600);
        }
    }, [loadTodos]);

    // 打开日志相关
    const handleOpenLogFile = async (type) => {
        try {
            if (window.electron && window.electron.openLogFile) {
                const result = await window.electron.openLogFile(type);
                if (result.success) {
                    setToast({ type: 'info', message: '正在打开日志文件...' });
                } else {
                    setToast({ type: 'error', message: `打开失败: ${result.error}` });
                }
            }
        } catch (error) {
            console.error('打开日志失败', error);
            setToast({ type: 'error', message: `打开失败: ${error.message}` });
        }
    };

    return (
        <div className="App">
            <TitleBar showToast={setToast} />
            <header className="App-header">
                <div className="header-content">
                    <h1>待办事项提醒</h1>
                    <div className="clock">
                        <p className="time">{time.toLocaleTimeString('zh-CN')}</p>
                        <p className="date">{time.toLocaleDateString('zh-CN')}</p>
                    </div>
                    <div className="log-buttons">
                        <button
                            className="compact-btn"
                            onClick={() => window.electron?.openCompactWindow()}
                            title="打开简约窗口（待办倒计时）"
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                                <line x1="3" y1="9" x2="21" y2="9" />
                                <line x1="9" y1="21" x2="9" y2="9" />
                            </svg>
                            简约
                        </button>
                        <button
                            className="log-btn"
                            onClick={() => handleOpenLogFile('main')}
                            title="打开主日志文件"
                        >
                            查看日志
                        </button>
                        <button
                            className="log-btn"
                            onClick={() => handleOpenLogFile('error')}
                            title="打开错误日志文件"
                        >
                            错误日志
                        </button>
                        <button
                            className="log-btn"
                            onClick={() => handleOpenLogFile('dir')}
                            title="打开日志目录"
                        >
                            日志目录
                        </button>
                    </div>
                </div>
            </header>

            {toast && (
                <div className={`toast toast-${toast.type}`} onClick={() => setToast(null)}>
                    <span className="toast-icon">
                        {toast.type === 'warning' ? (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 9v4" /><path d="M12 17h.01" />
                                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                            </svg>
                        ) : toast.type === 'success' ? (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                                <polyline points="22,4 12,14.01 9,11.01" />
                            </svg>
                        ) : (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />
                            </svg>
                        )}
                    </span>
                    <span className="toast-message">{toast.message}</span>
                </div>
            )}

            <main className="App-main">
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
                            <div className="filter-right">
                                <div className="search-row">
                                    <span className="search-icon">
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
                                        </svg>
                                    </span>
                                    <input
                                        ref={searchInputRef}
                                        className="search-input"
                                        type="text"
                                        placeholder="搜索..."
                                        value={searchQuery}
                                        onChange={e => setSearchQuery(e.target.value)}
                                    />
                                    {searchQuery && (
                                        <button className="search-clear" onClick={() => setSearchQuery('')}>
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M18 6L6 18" /><path d="M6 6l12 12" />
                                            </svg>
                                        </button>
                                    )}
                                </div>
                                <button className="create-todo-btn" onClick={handleOpenCreate}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M12 5v14" /><path d="M5 12h14" />
                                    </svg>
                                    创建
                                </button>
                                <button
                                    className={`refresh-btn${refreshing ? ' refreshing' : ''}`}
                                    onClick={handleRefresh}
                                    title="从数据库刷新待办事项"
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="refresh-icon">
                                        <polyline points="23 4 23 10 17 10" />
                                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                                    </svg>
                                    刷新
                                </button>
                                <button className="clear-all-btn" onClick={handleClearAll}>
                                    清除
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="right-panel-list">
                        {loading ? (
                            <div className="loading">
                                <div className="loading-bar"><div className="loading-bar-inner" /></div>
                                <span className="loading-text">加载中...</span>
                            </div>
                        ) : filteredTodos.length === 0 ? (
                            <div className="empty-state">
                                <div className="empty-icon">📝</div>
                                <p className="empty-title">暂无待办事项</p>
                                <p className="empty-description">点击上方"创建"按钮开始添加待办事项</p>
                            </div>
                        ) : (
                            <TodoList
                                todos={filteredTodos}
                                onDelete={handleDeleteTodo}
                                onToggle={handleToggleTodo}
                                onTogglePin={handleTogglePin}
                                onEdit={handleEditTodo}
                                focusId={focusTodoId}
                                onReorder={reorderTodos}
                            />
                        )}
                    </div>
                </div>
            </main>

            {/* 创建待办事项弹窗 */}
            <Modal
                title={<span style={{ fontSize: '1.05rem', fontWeight: 600 }}>创建待办事项</span>}
                visible={createModalVisible}
                onCancel={handleCancelCreate}
                footer={null}
                width={520} maskClosable={false}
                afterClose={() => {
                    // Modal 完全关闭后，触发表单重置以确保下次打开时是干净的
                    setCreateModalVisible(false);
                }}
            >
                <TodoForm 
                    key={`todo-form-${createModalVisible}`}
                    onSubmit={handleCreateFromModal} 
                    onToast={(t) => setToast(t)}
                />
            </Modal>

            {/* 编辑待办事项弹窗 */}
            <Modal
                title={<span style={{ fontSize: '1.05rem', fontWeight: 600 }}>编辑待办事项</span>}
                visible={editModalVisible}
                onCancel={handleCancelEdit}
                footer={null}
                width={520} maskClosable={false}
                afterClose={() => {
                    setEditModalVisible(false);
                    setEditingTodo(null);
                }}
            >
                {editingTodo && (
                    <TodoForm
                        key={`todo-form-edit-${editingTodo?.id}-${editModalVisible}`}
                        initialTodo={editingTodo}
                        onUpdate={handleUpdateFromModal}
                        onToast={(t) => setToast(t)}
                    />
                )}
            </Modal>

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

            {/* 关闭确认弹窗 */}
            <Modal
                title={<span style={{ fontSize: '1.05rem', fontWeight: 600 }}>关闭应用</span>}
                visible={closeConfirmVisible}
                onCancel={handleCloseConfirmCancel}
                footer={null}
                maskClosable={false}
                style={{ width: 340 }}
            >
                <div className="close-confirm">
                    <div className="close-confirm-icon">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 9v4" /><path d="M12 17h.01" />
                            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                        </svg>
                    </div>
                    <p className="close-confirm-text">
                        关闭后将继续在后台接收提醒
                    </p>
                    <div className="close-confirm-actions">
                        <button
                            className="close-confirm-btn close-confirm-btn-tray"
                            onClick={handleCloseConfirmTray}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M5 12h14" /><rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                            </svg>
                            最小化到托盘
                        </button>
                        <button
                            className="close-confirm-btn close-confirm-btn-exit"
                            onClick={handleCloseConfirmExit}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 6L6 18" /><path d="M6 6l12 12" />
                            </svg>
                            退出应用
                        </button>
                    </div>
                    <button
                        className="close-confirm-cancel"
                        onClick={handleCloseConfirmCancel}
                    >
                        取消
                    </button>
                </div>
            </Modal>

            <ShortcutsHint />
        </div>
    );
}

// 全局错误边界组件
class AppErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null, errorInfo: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        this.setState({
            error: error,
            errorInfo: errorInfo
        });

        // 记录错误到控制台
        console.error('应用级错误:', error);
        console.error('组件堆栈:', errorInfo.componentStack);

        // 这里可以添加错误上报逻辑
        // 例如: reportErrorToService(error, errorInfo);
    }

    handleRetry = () => {
        // 清除错误状态，重新渲染
        this.setState({ hasError: false, error: null, errorInfo: null });

        // 如果是严重错误，也可以重新加载页面
        if (this.state.error && this.state.error.message.includes('fatal')) {
            window.location.reload();
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="app-error-boundary">
                    <div className="app-error-content">
                        <div className="app-error-icon">🚨</div>
                        <h1>应用遇到问题</h1>
                        <p className="app-error-message">
                            抱歉，应用程序遇到了一个错误，导致无法正常运行。
                        </p>

                        {/* 总是显示具体的错误信息 */}
                        {this.state.error && (
                            <div className="app-error-details">
                                <h3>错误详情:</h3>
                                <div className="app-error-main">
                                    <strong>错误类型:</strong> {this.state.error.name || '未知错误'}
                                </div>
                                <div className="app-error-main">
                                    <strong>错误信息:</strong> {this.state.error.message || '未提供错误信息'}
                                </div>

                                {this.state.error.stack && (
                                    <details className="app-error-stack-details">
                                        <summary>查看错误堆栈</summary>
                                        <pre className="app-error-stack">
                                            {this.state.error.stack}
                                        </pre>
                                    </details>
                                )}

                                {this.state.errorInfo?.componentStack && (
                                    <details className="app-error-stack-details">
                                        <summary>查看组件堆栈</summary>
                                        <pre className="app-error-stack">
                                            {this.state.errorInfo.componentStack}
                                        </pre>
                                    </details>
                                )}
                            </div>
                        )}

                        <div className="app-error-actions">
                            <button
                                className="app-error-retry"
                                onClick={this.handleRetry}
                            >
                                重试应用
                            </button>
                            <button
                                className="app-error-reload"
                                onClick={() => window.location.reload()}
                            >
                                刷新页面
                            </button>
                        </div>

                        <p className="app-error-help">
                            如果问题持续存在，请联系技术支持或检查控制台获取更多信息。
                        </p>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

// 包装App组件
const AppWithErrorBoundary = () => (
    <AppErrorBoundary>
        <App />
    </AppErrorBoundary>
);

export default AppWithErrorBoundary;
