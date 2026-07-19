import React, { useState, useEffect } from 'react';
import '../styles/TitleBar.css';

/* --- SVG Icons for Window Controls --- */

const CloseIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 6L6 18" /><path d="M6 6l12 12" />
    </svg>
);

const MinimizeIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14" />
    </svg>
);

const MaximizeIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    </svg>
);

const RestoreIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="7" y="7" width="14" height="14" rx="2" ry="2" />
        <path d="M5 16V5h11" />
    </svg>
);

const AppIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
    </svg>
);

export function TitleBar() {
    const [isMaximized, setIsMaximized] = useState(false);
    const [isDevMode, setIsDevMode] = useState(false);
    const [appVersion, setAppVersion] = useState('');

    useEffect(() => {
        // 查询当前窗口是否已最大化
        if (window.electron?.isMaximized) {
            window.electron.isMaximized().then(setIsMaximized);
        }

        // 判断是否为开发模式
        if (window.electron?.isDev) {
            window.electron.isDev()
                .then(setIsDevMode)
                .catch(() => setIsDevMode(false));
        }

        // 获取应用版本号
        if (window.electron?.getAppVersion) {
            window.electron.getAppVersion()
                .then(setAppVersion)
                .catch(() => setAppVersion(''));
        }

        // 监听最大化/还原事件
        if (window.electron?.onMaximizeChange) {
            const cleanup = window.electron.onMaximizeChange((maximized) => {
                setIsMaximized(maximized);
            });
            return cleanup;
        }
    }, []);

    const handleMinimize = () => {
        window.electron?.minimize();
    };

    const handleMaximize = () => {
        window.electron?.maximize();
    };

    const handleClose = () => {
        window.electron?.close();
    };

    // 双击标题栏最大化/还原
    const handleDoubleClick = () => {
        window.electron?.maximize();
    };

    return (
        <div className="title-bar" onDoubleClick={handleDoubleClick}>
            <div className="title-bar-left">
                <span className="title-bar-icon">
                    <AppIcon />
                </span>
                <span className="title-bar-text">
                    待办事项 · 时间管理
                    {isDevMode && (
                        <span 
                            className="title-bar-dev-badge"
                            onClick={(e) => {
                                e.stopPropagation(); // 防止事件冒泡到标题栏的双击事件
                                if (window.electron?.toggleDevTools) {
                                    window.electron.toggleDevTools().catch(error => {
                                        console.error('切换开发者工具失败:', error);
                                    });
                                } else {
                                    console.log('开发工具切换功能需要在 Electron 环境中使用');
                                }
                            }}
                            onDoubleClick={(e) => {
                                e.stopPropagation(); // 防止双击事件冒泡到标题栏的双击最大化事件
                                e.preventDefault();  // 防止默认的双击行为
                            }}
                            title="点击切换开发者工具"
                            style={{ cursor: 'pointer' }}
                        >
                            开发版
                        </span>
                    )}
                    {appVersion && <span className="title-bar-version">v{appVersion}</span>}
                </span>
            </div>

            {/* macOS 风格红绿灯按钮放在右侧 */}
            <div className="title-bar-center" />

            <div className="title-bar-controls">
                <button
                    className="title-bar-btn title-bar-btn-minimize"
                    onClick={handleMinimize}
                    title="最小化"
                >
                    <MinimizeIcon />
                </button>
                <button
                    className="title-bar-btn title-bar-btn-maximize"
                    onClick={handleMaximize}
                    title={isMaximized ? '还原' : '最大化'}
                >
                    {isMaximized ? <RestoreIcon /> : <MaximizeIcon />}
                </button>
                <button
                    className="title-bar-btn title-bar-btn-close"
                    onClick={handleClose}
                    title="关闭"
                >
                    <CloseIcon />
                </button>
            </div>
        </div>
    );
}
