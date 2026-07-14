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
import '../styles/TodoList.css';

/* --- SVG Icon Components --- */

const DragHandleIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="5" r="1"/><circle cx="15" cy="5" r="1"/>
        <circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/>
        <circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/>
    </svg>
);

const ClockIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
    </svg>
);

const RepeatIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/>
        <polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>
    </svg>
);

const PinIcon = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2z"/>
    </svg>
);

const PinFilledIcon = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none">
        <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2z"/>
    </svg>
);

const DeleteIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
    </svg>
);

/* --- Todo Item Content --- */

function TodoItemContent({ todo, onDelete, onToggle, onTogglePin, focusId, dragHandleProps }) {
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
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const getRepeatLabel = (repeat) => {
        const labels = {
            minutely: '\u6bcf\u5206\u949f',
            hourly: '\u6bcf\u5c0f\u65f6',
            daily: '\u6bcf\u5929',
            weekly: '\u6bcf\u5468',
            monthly: '\u6bcf\u6708',
            yearly: '\u6bcf\u5e74',
        };
        return labels[repeat] || '\u4e0d\u91cd\u590d';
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
                    </div>
                </div>
            </div>
                <span className="created-time">
                    {formatShortDateTime(todo.createdAt)}
                </span>
                <button
                    className="pin-btn"
                    onClick={() => onTogglePin(todo.id, !todo.pinned)}
                    title={todo.pinned ? '\u53d6\u6d88\u7f6e\u9876' : '\u7f6e\u9876'}
                >
                    {todo.pinned ? <PinFilledIcon /> : <PinIcon />}
                </button>
                <button
                    className="delete-btn"
                    onClick={() => onDelete(todo.id)}
                    title="\u5220\u9664"
                >
                    <DeleteIcon />
                </button>
            </>
    );
}

/* --- Sortable Item with Stagger Mount --- */

function SortableTodoItem({ todo, onDelete, onToggle, onTogglePin, focusId, activeId, overId }) {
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
                {showDropIndicator && <div className="drop-indicator"><span>\u677e\u5f00\u6b64\u5904</span></div>}
                <TodoItemContent
                    todo={todo}
                    onDelete={onDelete}
                    onToggle={onToggle}
                    onTogglePin={onTogglePin}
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
                onDelete={() => {}}
                onToggle={() => {}}
                onTogglePin={() => {}}
                dragHandleProps={{
                    style: { color: 'var(--color-accent)', cursor: 'grabbing' },
                }}
            />
        </div>
    );
}

export function TodoList({ todos, onDelete, onToggle, onTogglePin, focusId, onReorder }) {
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
                        <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
                    </svg>
                </div>
                <p className="empty-title">暂无待办事项</p>
                <p className="empty-desc">在左侧面板创建您的第一个待办事项，或调整筛选条件查看已有任务</p>
            </div>
        );
    }

    return (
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
    );
}
