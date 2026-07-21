

import React, { useState, useEffect } from 'react';
import '../styles/TitleBar.css';
import UpdateDialog from './UpdateDialog';
import { useUpdateChecker } from '../hooks/useUpdatChecker.mjs';
import { RefreshCw } from 'lucide-react';



/* --- SVG Icons for Window Controls --- */
const AppIcon = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="1" width="14" height="14" rx="3" fill="currentColor" opacity="0.2"/>
        <path d="M4 4h8v1.5H4V4zm0 2.5h8V8H4v-.5zm0 2h6v1.5H4V8.5z" fill="currentColor"/>
    </svg>
);

const UpdateIcon = () => (
    <RefreshCw size={12} />
);

const MinimizeIcon = () => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
        <rect x="2" y="5" width="8" height="1" rx="0.5" fill="currentColor"/>
    </svg>
);

const MaximizeIcon = () => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
        <rect x="2" y="2" width="8" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="1"/>
    </svg>
);

const RestoreIcon = () => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
        <rect x="3" y="3" width="7" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1"/>
        <rect x="2" y="5" width="5" height="5" rx="1" fill="none" stroke="currentColor" strokeWidth="1"/>
    </svg>
);

const CloseIcon = () => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
        <path d="m6.85 6 3.1-3.1a.52.52 0 0 0-.73-.73l-3.1 3.1-3.1-3.1a.52.52 0 1 0-.73.73l3.1 3.1-3.1 3.1a.52.52 0 1 0 .73.73l3.1-3.1 3.1 3.1a.52.52 0 0 0 .73-.73z" />
    </svg>
);

const TitleBar = ({ showToast }) => {
    const [showUpdateDialog, setShowUpdateDialog] = useState(false);
const [appVersion, setAppVersion] = useState('');
const [isMaximized, setIsMaximized] = useState(false);
const [isDevMode, setIsDevMode] = useState(false);
const [isDownloading, setIsDownloading] = useState(false);
const [downloadProgress, setDownloadProgress] = useState({});
const [isBackgroundDownloading, setIsBackgroundDownloading] = useState(false);
    
    // 使用新的更新检查 hook
    const { isChecking: isCheckingUpdate, hasUpdate, updateInfo, error, checkForUpdates, setUpdateInfo } = useUpdateChecker();

    // 获取应用版本信息
    useEffect(() => {
        if (window.electron?.getAppVersion) {
            window.electron.getAppVersion()
                .then(setAppVersion)
                .catch(() => setAppVersion(''));
        }
        
        if (window.electron?.isDev) {
            window.electron.isDev()
                .then(setIsDevMode)
                .catch(() => setIsDevMode(false));
        }

        // 监听最大化/还原事件
        if (window.electron?.onMaximizeChange) {
            const cleanup = window.electron.onMaximizeChange(setIsMaximized);
            return cleanup;
        }
    }, []);

    // 组件挂载时自动检查一次更新（静默）
    useEffect(() => {
        console.log('TitleBar 组件挂载，开始自动检查更新...');
        checkForUpdates(true).catch(err => {
            console.warn('自动检查更新失败:', err);
        });
    }, [checkForUpdates]);

    // 调试状态
    useEffect(() => {
        console.log('hasUpdate 状态更新:', hasUpdate, 'updateInfo:', updateInfo);
    }, [hasUpdate, updateInfo]);

    // 组件挂载时设置监听器
    useEffect(() => {
        // 监听下载进度
        const unsubscribeProgress = window.electron?.on('download-progress', (progress) => {
            console.log('下载进度:', progress);
            setDownloadProgress(progress);
            setIsDownloading(true);
            setIsBackgroundDownloading(true);
        });

        // 监听下载完成
        const unsubscribeComplete = window.electron?.on('download-complete', (updateInfo) => {
            console.log('下载完成', updateInfo);
            setIsDownloading(false);
            setIsBackgroundDownloading(false);
            // 更新 updateInfo，设置 downloadComplete 标志
            if (updateInfo) {
                setUpdateInfo(prev => ({
                    ...prev,
                    downloadComplete: true,
                    downloadedFile: updateInfo.downloadedFile
                }));
            }
            // 保持下载进度为100%，但可以清除速度等信息
            setDownloadProgress(prev => ({
                ...prev,
                progress: 100,
                speed: 0
            }));
        });

        // 监听下载错误
        const unsubscribeError = window.electron?.on('download-error', (error) => {
            console.error('下载错误:', error);
            setIsDownloading(false);
            setIsBackgroundDownloading(false);
            // 保持当前的下载进度，但重置速度
            setDownloadProgress(prev => ({
                ...prev,
                speed: 0
            }));
        });

        // 清理函数
        return () => {
            unsubscribeProgress?.();
            unsubscribeComplete?.();
            unsubscribeError?.();
        };
    }, []);

    // 打开更新对话框
    const handleOpenUpdateDialog = async () => {
        setShowUpdateDialog(true);
    };

    // 关闭更新对话框
    const handleCloseUpdateDialog = () => {
        setShowUpdateDialog(false);
    };

    // 双击标题栏最大化/还原
    const handleDoubleClick = () => {
        window.electron?.toggleMaximize();
    };

    const handleMinimize = () => {
        window.electron?.minimize();
    };

    const handleMaximize = () => {
        window.electron?.toggleMaximize();
    };

    const handleClose = () => {
        window.electron?.close();
    };

    // 格式化文件大小
    const formatFileSize = (bytes) => {
        if (bytes === 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const exp = Math.floor(Math.log(bytes) / Math.log(1024));
        const size = bytes / Math.pow(1024, exp);
        return `${size.toFixed(1)} ${units[exp]}`;
    };

    // 处理检查更新
const handleCheckUpdate = async () => {
    try {
        const result = await checkForUpdates(false);
        console.log('手动检查更新结果:', result);
        
        // 如果有更新，直接打开更新对话框
        if (result && result.isNewer) {
            setShowUpdateDialog(true);
        } else {
            // 没有新版本，提示用户
            showToast?.({ type: 'info', message: '当前已是最新版本' });
        }
    } catch (err) {
        console.error('手动检查更新失败:', err);
        showToast?.({ type: 'error', message: `检查更新失败: ${err.message || '未知错误'}` });
    }
};

    return (
        <>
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
                        {appVersion && (
                            <>
                                <span className="title-bar-version">v{appVersion}</span>
                                {hasUpdate && <span className="version-update-badge">new</span>}
                            </>
                        )}
                    </span>
                </div>

                {/* macOS 风格红绿灯按钮放在右侧 */}
                <div className="title-bar-center" />

                <div className="title-bar-controls">
                    {/* 下载进度指示器 */}
                    {isBackgroundDownloading && downloadProgress.progress > 0 && (
                        <div 
                            className="download-progress-indicator"
                            onClick={(e) => {
                                e.stopPropagation();
                                handleOpenUpdateDialog();
                            }}
                            title={`下载进度: ${Math.round(downloadProgress.progress)}% | 速度: ${formatFileSize(downloadProgress.speed || 0)}/s | 点击查看详情`}
                        >
                            <span className="download-progress-text">
                                {formatFileSize(downloadProgress.speed || 0)}/s | {Math.round(downloadProgress.progress)}%
                            </span>
                        </div>
                    )}
                    <button
                        className={`title-bar-btn title-bar-btn-update ${
                            isCheckingUpdate ? 'updating' : ''
                        } ${hasUpdate ? 'has-update' : ''}`}
                        onClick={handleCheckUpdate}
                        title={hasUpdate ? '有可用更新，点击检查' : '检查更新'}
                        disabled={isCheckingUpdate}
                    >
                        <UpdateIcon />
                        {hasUpdate && <span className="update-indicator" />}
                    </button>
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

            {/* 更新对话框 */}
            <UpdateDialog 
                visible={showUpdateDialog} 
                onClose={handleCloseUpdateDialog}
                updateInfo={updateInfo}
                downloadProgress={downloadProgress}
                isDownloading={isDownloading}
                onDownload={async () => {
                    try {
                        console.log('开始下载更新');
                        const result = await window.electron?.downloadUpdate();
                        console.log('下载更新结果:', result);
                    } catch (error) {
                        console.error('下载更新失败:', error);
                        showToast?.({ type: 'error', message: `下载失败: ${error.message || '未知错误'}` });
                        setIsDownloading(false);
                        setDownloadProgress({});
                    }
                }}
                onInstall={async () => {
                    try {
                        console.log('开始安装更新');
                        const result = await window.electron?.installUpdate();
                        console.log('安装更新结果:', result);
                        showToast?.({ type: 'success', message: '更新安装成功，应用将重启' });
                        handleCloseUpdateDialog();
                    } catch (error) {
                        console.error('安装更新失败:', error);
                        showToast?.({ type: 'error', message: `安装失败: ${error.message || '未知错误'}` });
                    }
                }}
                onCancelDownload={() => {
                    console.log('取消下载');
                    // 这里可以扩展取消下载的逻辑
                    setIsDownloading(false);
                    setDownloadProgress({});
                }}
            />
        </>
    );
};

export default TitleBar;