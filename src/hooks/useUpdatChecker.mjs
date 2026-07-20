import { useState, useEffect, useCallback } from 'react';

/**
 * 统一的版本检查 Hook
 * 处理自动检查和手动检查的逻辑
 */
export const useUpdateChecker = () => {
    const [isChecking, setIsChecking] = useState(false);
    const [hasUpdate, setHasUpdate] = useState(false);
    const [updateInfo, setUpdateInfo] = useState(null);
    const [error, setError] = useState(null);

    // 检查更新的核心逻辑
    const checkForUpdates = useCallback(async (silent = false) => {
        if (!silent) {
            setIsChecking(true);
            setError(null);
        }
        
        try {
            console.log('开始检查更新...', { silent });
            
            if (!window.electron?.checkForUpdates) {
                throw new Error('Electron API 不可用');
            }
            
            const result = await window.electron.checkForUpdates(silent);
            console.log('更新检查结果:', result);
            
            if (result && result.isNewer) {
                setHasUpdate(true);
                setUpdateInfo(result);
                console.log('发现新版本，已设置状态:', result);
            } else {
                setHasUpdate(false);
                setUpdateInfo(null);
                console.log('没有发现新版本');
            }
            
            if (!silent) {
                return result;
            }
        } catch (err) {
            console.error('检查更新失败:', err);
            setError(err.message);
            setHasUpdate(false);
            setUpdateInfo(null);
            
            if (!silent) {
                throw err;
            }
        } finally {
            if (!silent) {
                setIsChecking(false);
            }
        }
    }, []);

    // 监听主进程发送的更新事件（兜底机制）
    useEffect(() => {
        if (window.electron?.on) {
            const cleanup = window.electron.on('update-available', (info) => {
                console.log('收到update-available事件:', info);
                setHasUpdate(true);
                setUpdateInfo(info);
            });
            
            return cleanup;
        }
    }, []);

    // 手动设置更新信息的函数（用于下载完成时的状态更新）
    const setUpdateInfoExternal = useCallback((updater) => {
        setUpdateInfo(prev => {
            const newInfo = typeof updater === 'function' ? updater(prev) : updater;
            console.log('手动设置updateInfo:', newInfo);
            // 同时更新hasUpdate状态
            if (newInfo) {
                setHasUpdate(true);
            }
            return newInfo;
        });
    }, []);

    return {
        isChecking,
        hasUpdate,
        updateInfo,
        error,
        checkForUpdates,
        setUpdateInfo: setUpdateInfoExternal
    };
};