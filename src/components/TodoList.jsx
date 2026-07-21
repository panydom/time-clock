import React, { useState, useRef, useEffect } from 'react';
import {
    DndContext,
    closestCenter,
    PointerSensor,
    useSensor,
    useSensors,
    DragOverlay,
} from '@dnd-kit/core';
import {
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Pin, PinOff } from 'lucide-react';
import '../styles/TodoList.css';

/* --- SVG Icon Components --- */

const DragHandleIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="5" r="1" /><circle cx="15" cy="5" r="1" />
        <circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" />
        <circle cx="9" cy="19" r="1" /><circle cx="15" cy="19" r="1" />
    </svg>
);

const ClockIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
    </svg>
);

const RepeatIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" />
        <polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
);

const DeleteIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
);

const EditIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
);

/* --- Todo Item Content --- */

function TodoItemContent({ todo, onDelete, onToggle, onTogglePin, onEdit, focusId, dragHandleProps }) {
    const formatDateTime = (date) => {
        return new Date(date).toLocaleString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });
    };

    const formatShortDateTime = (date) => {
        return new Date(date).toLocaleString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const getActionBadgeLabel = (action) => {
        if (!action) return '';
        try {
            const a = typeof action === 'string' ? JSON.parse(action) : action;
            const labels = { open: '打开', command: '命令', close: '关闭' };
            return `${labels[a.type] || a.type}: ${a.target}`;
        } catch {
            return '已配置';
        }
    };

    const getRepeatLabel = (repeat) => {
        const labels = {
            minutely: '每分钟',
            hourly: '每小时',
            daily: '每天',
            weekly: '每周',
            monthly: '每月',
            quarterly: '每个季度',
            yearly: '每年',
            weekdays: '工作日',
        };
        return labels[repeat] || '不重复';
    };

    return (
        <>
            <div className="todo-content">
                <div className="drag-handle" {...dragHandleProps}>
                    <DragHandleIcon />
                </div>
                <input
                    type="checkbox"
                    checked={todo.completed}
                    onChange={() => onToggle(todo.id, !todo.completed)}
                    className="todo-checkbox"
                />
                <div className="todo-info">
                    <h3 className="todo-title">{todo.title}</h3>
                    <div className="todo-meta">
                        <span className="reminder-time">
                            <ClockIcon /> {formatDateTime(todo.reminderTime)}
                        </span>
                        {todo.repeat && (
                            <span className="repeat-label">
                                <RepeatIcon /> {getRepeatLabel(todo.repeat)}
                            </span>
                        )}
                        {todo.action && (
                            <span className="action-badge" title={`定时动作: ${getActionBadgeLabel(todo.action)}`}>
                                <span className="action-badge-icon">⚡</span>
                            </span>
                        )}
                    </div>
                </div>
            </div>
            <span className="created-time">
                {formatShortDateTime(todo.createdAt)}
            </span>
            <button
                className="edit-btn"
                onClick={() => onEdit(todo)}
                title="编辑"
            >
                <EditIcon />
            </button>
            <button
                className="pin-btn"
                onClick={() => onTogglePin(todo.id, !todo.pinned)}
                title={todo.pinned ? '取消置顶' : '置顶'}
            >
                {todo.pinned ? <Pin size={15} /> : <PinOff size={15} />}
            </button>
            <button
                className="delete-btn"
                onClick={() => onDelete(todo.id)}
                title="删除"
            >
                <DeleteIcon />
            </button>
        </>
    );
}

/* --- Sortable Item with Stagger Mount --- */

function SortableTodoItem({ todo, onDelete, onToggle, onTogglePin, onEdit, focusId, activeId, overId }) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: todo.id });

    const isOverdue = (reminderTime, repeat) => {
        if (repeat) return false;
        return new Date(reminderTime) < new Date();
    };

    const showDropIndicator = activeId && overId === todo.id && activeId !== todo.id;

    return (
        <div className="todo-item-wrapper">
            <div
                ref={setNodeRef}
                style={{
                    transform: CSS.Transform.toString(transform),
                    transition,
                    opacity: isDragging ? 0.3 : 1,
                }}
                data-todo-id={todo.id}
                className={`todo-item ${todo.completed ? 'completed' : ''} ${isOverdue(todo.reminderTime, todo.repeat) && !todo.completed ? 'overdue' : ''
                    } ${todo.pinned ? 'pinned' : ''} ${todo.id === focusId ? 'highlight' : ''} ${isDragging ? 'sort-placeholder' : ''} ${showDropIndicator ? 'drop-target' : ''}`}
            >
                {showDropIndicator && <div className="drop-indicator"><span>松开此处</span></div>}
                <TodoItemContent
                    todo={todo}
                    onDelete={onDelete}
                    onToggle={onToggle}
                    onTogglePin={onTogglePin}
                    onEdit={onEdit}
                    focusId={focusId}
                    dragHandleProps={{ ...attributes, ...listeners }}
                />
            </div>
        </div>
    );
}

/* --- Overlay --- */

function TodoItemOverlay({ todo }) {
    return (
        <div className="todo-item drag-overlay">
            <TodoItemContent
                todo={todo}
                onDelete={() => { }}
                onToggle={() => { }}
                onTogglePin={() => { }}
                onEdit={() => { }}
                dragHandleProps={{
                    style: { color: 'var(--color-accent)', cursor: 'grabbing' },
                }}
            />
        </div>
    );
}

// 错误边界组件
class ErrorBoundary extends React.Component {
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

        // 可以在这里记录错误到日志服务
        console.error('TodoList组件错误:', error);
        console.error('错误堆栈:', errorInfo.componentStack);
    }

    render() {
        if (this.state.hasError) {
            return this.props.fallback || (
                <div className="error-boundary-fallback">
                    <h3>组件加载出错</h3>
                    <p>请刷新页面重试</p>
                </div>
            );
        }

        return this.props.children;
    }
}

// TodoList整体错误回退组件
function TodoListErrorFallback() {
    return (
        <div className="todo-list-error-fallback">
            <div className="error-icon">⚠️</div>
            <h3>待办列表加载失败</h3>
            <p>无法加载待办事项列表，请尝试刷新页面或稍后重试</p>
            <button
                className="error-retry-btn"
                onClick={() => window.location.reload()}
            >
                刷新页面
            </button>
        </div>
    );
}

// 单个待办项错误回退组件
function TodoItemErrorFallback({ todo }) {
    return (
        <div className="todo-item-error-fallback">
            <div className="error-icon">⚠️</div>
            <div className="error-content">
                <h4>待办项加载失败</h4>
                {todo && todo.title && (
                    <p className="error-title">标题: {todo.title}</p>
                )}
                <p className="error-message">此待办项无法正确显示</p>
                <div className="error-actions">
                    <button
                        className="error-action-btn"
                        onClick={() => window.location.reload()}
                    >
                        刷新
                    </button>
                </div>
            </div>
        </div>
    );
}

export function TodoList({ todos, onDelete, onToggle, onTogglePin, onEdit, focusId, onReorder }) {
    const [activeId, setActiveId] = useState(null);
    const [overId, setOverId] = useState(null);
    const listRef = useRef(null);

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        })
    );

    useEffect(() => {
        if (!focusId) return;
        const el = listRef.current?.querySelector(`[data-todo-id="${focusId}"]`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [focusId]);

    const activeTodo = activeId ? todos.find(t => t.id === activeId) : null;

    const handleDragStart = (event) => {
        setActiveId(event.active.id);
        setOverId(event.over?.id ?? null);
    };

    const handleDragOver = (event) => {
        setOverId(event.over?.id ?? null);
    };

    const handleDragEnd = (event) => {
        setActiveId(null);
        setOverId(null);
        const { active, over } = event;
        if (!over || active.id === over.id) return;

        const oldIndex = todos.findIndex(t => t.id === active.id);
        const newIndex = todos.findIndex(t => t.id === over.id);
        if (oldIndex === -1 || newIndex === -1) return;

        const reordered = [...todos];
        const [moved] = reordered.splice(oldIndex, 1);
        reordered.splice(newIndex, 0, moved);

        if (onReorder) {
            onReorder(reordered.map(t => t.id));
        }
    };

    const handleDragCancel = () => {
        setActiveId(null);
        setOverId(null);
    };

    if (todos.length === 0) {
        return (
            <div className="todo-list empty">
                <div className="empty-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                    </svg>
                </div>
                <p className="empty-title">暂无待办事项</p>
                <p className="empty-desc">在左侧面板创建您的第一个待办事项，或调整筛选条件查看已有任务</p>
            </div>
        );
    }

    return (
        <ErrorBoundary fallback={<TodoListErrorFallback />}>
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
            >
                <SortableContext
                    items={todos.map(t => t.id)}
                    strategy={verticalListSortingStrategy}
                >
                    <div className="todo-list" ref={listRef}>
                        {todos.map((todo) => (
                            <SortableTodoItem
                                key={todo.id}
                                todo={todo}
                                onDelete={onDelete}
                                onToggle={onToggle}
                                onTogglePin={onTogglePin}
                                onEdit={onEdit}
                                focusId={focusId}
                                activeId={activeId}
                                overId={overId}
                            />
                        ))}
                    </div>
                </SortableContext>

                <DragOverlay>
                    {activeTodo ? <TodoItemOverlay todo={activeTodo} /> : null}
                </DragOverlay>
            </DndContext>
        </ErrorBoundary>
    );
}
