import React, { useState, useEffect, useRef } from 'react';
import '../styles/ShortcutsHint.css';

const shortcuts = [
    { key: 'Enter', desc: '聚焦搜索框' },
    { key: 'Esc', desc: '清空 / 取消搜索' },
];

const KeyHintIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M6 16h.01M10 16h.01M14 16h.01M18 16h.01" />
    </svg>
);

const CloseIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 6L6 18" /><path d="M6 6l12 12" />
    </svg>
);

export function ShortcutsHint() {
    const [isOpen, setIsOpen] = useState(false);
    const panelRef = useRef(null);
    const btnRef = useRef(null);

    // 点击外部关闭 + Esc 关闭面板
    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (e) => {
            if (
                panelRef.current && !panelRef.current.contains(e.target) &&
                btnRef.current && !btnRef.current.contains(e.target)
            ) {
                setIsOpen(false);
            }
        };

        const handleEsc = (e) => {
            if (e.key === 'Escape') {
                setIsOpen(false);
            }
        };

        document.addEventListener('click', handleClickOutside);
        document.addEventListener('keydown', handleEsc);

        return () => {
            document.removeEventListener('click', handleClickOutside);
            document.removeEventListener('keydown', handleEsc);
        };
    }, [isOpen]);

    return (
        <div className="shortcuts-hint">
            <button
                ref={btnRef}
                className={`shortcuts-btn ${isOpen ? 'active' : ''}`}
                onClick={() => setIsOpen(prev => !prev)}
                title="快捷键"
                aria-label="查看快捷键"
            >
                <KeyHintIcon />
                <span className="shortcuts-btn-text">快捷键</span>
            </button>

            {isOpen && (
                <div ref={panelRef} className="shortcuts-panel">
                    <div className="shortcuts-panel-header">
                        <span className="shortcuts-title">快捷键</span>
                        <button
                            className="shortcuts-close"
                            onClick={() => setIsOpen(false)}
                            aria-label="关闭"
                        >
                            <CloseIcon />
                        </button>
                    </div>
                    <div className="shortcuts-list">
                        {shortcuts.map((s, i) => (
                            <div key={i} className="shortcuts-item">
                                <kbd className="shortcuts-kbd">{s.key}</kbd>
                                <span className="shortcuts-desc">{s.desc}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
