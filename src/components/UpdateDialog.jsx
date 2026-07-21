import React, { useState, useEffect, useMemo } from 'react';
import { Button, Modal, Progress, Typography, Space, Alert, Tag } from '@arco-design/web-react';
import { IconDownload, IconCheck, IconClose, IconRefresh } from '@arco-design/web-react/icon';
import { marked } from 'marked';
import '../styles/update.css';

// 配置 marked：启用 GFM（表格、删除线、任务列表等）
marked.setOptions({
    gfm: true,
    breaks: true
});

const { Text, Title } = Typography;

function UpdateDialog({ 
    visible = false, 
    updateInfo = null,
    downloadProgress = 0,
    isDownloading = false,
    onDownload,
    onInstall,
    onClose,
    onCancelDownload
}) {
    const [status, setStatus] = useState('checking'); // checking, available, downloading, downloaded, installing
    const [isStartingDownload, setIsStartingDownload] = useState(false);

    // 将 markdown 发布说明解析为 HTML，避免每次渲染重复解析
    const changelogHtml = useMemo(() => {
        if (!updateInfo?.body) return '';
        try {
            return marked.parse(updateInfo.body);
        } catch {
            return updateInfo.body;
        }
    }, [updateInfo?.body]);

    // 通过事件委托拦截更新说明中的链接点击，用系统默认浏览器打开
    const handleChangelogClick = (e) => {
        const link = e.target.closest('a');
        if (link && link.href) {
            e.preventDefault();
            if (window.electron?.openExternal) {
                window.electron.openExternal(link.href);
            }
        }
    };

    useEffect(() => {
        if (updateInfo && updateInfo.downloadComplete) {
            setStatus('downloaded');
        } else if (isDownloading) {
            setStatus('downloading');
        } else if (updateInfo) {
            setStatus('available');
        } else {
            setStatus('checking');
        }
        // 弹窗可见且处于 available 状态时，重置下载启动状态
        if (updateInfo && !isDownloading) {
            setIsStartingDownload(false);
        }
    }, [updateInfo, isDownloading]);

    const formatFileSize = (bytes) => {
        if (bytes === 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const exp = Math.floor(Math.log(bytes) / Math.log(1024));
        const size = bytes / Math.pow(1024, exp);
        return `${size.toFixed(1)} ${units[exp]}`;
    };

    const getUpdateTypeColor = (type) => {
        switch (type) {
            case 'major': return 'red';
            case 'minor': return 'orange';
            case 'patch': return 'blue';
            default: return 'gray';
        }
    };

    const getUpdateTypeText = (type) => {
        switch (type) {
            case 'major': return '重大更新';
            case 'minor': return '功能更新';
            case 'patch': return '补丁更新';
            default: return '更新';
        }
    };

    const handleDownload = async () => {
        setIsStartingDownload(true);
        try {
            if (onDownload) {
                await onDownload();
            }
        } finally {
            setIsStartingDownload(false);
        }
    };

    const handleInstall = () => {
        if (onInstall) {
            onInstall();
        }
        setStatus('installing');
    };

    const handleCancelDownload = () => {
        if (onCancelDownload) {
            onCancelDownload();
        }
        setStatus('available');
    };

    if (!visible) {
        return null;
    }

    return (
        <Modal
            title={
                <Space>
                    <IconRefresh />
                    <span>软件更新</span>
                </Space>
            }
            visible={visible}
            onCancel={onClose}
            footer={null}
            style={{ width: 500 }}
            maskClosable={!isDownloading}
            escToExit={!isDownloading}
        >
            <div style={{ padding: '20px 0' }}>
                {/* 更新可用状态 */}
                {status === 'available' && updateInfo && (
                    <div>
                        <Space direction="vertical" size="large" style={{ width: '100%' }}>
                            <Alert
                                type="info"
                                content="发现新版本，建议及时更新以获得更好的体验"
                                showIcon
                            />
                            
                            <Space direction="vertical" size="small" style={{ width: '100%' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Title heading={6} style={{ margin: 0 }}>
                                        更新详情
                                    </Title>
                                    <Tag color={getUpdateTypeColor(updateInfo.updateType)}>
                                        {getUpdateTypeText(updateInfo.updateType)}
                                    </Tag>
                                </div>
                                
                                <div style={{ backgroundColor: '#f7f8fa', padding: 16, borderRadius: 4 }}>
                                    <Space direction="vertical" size="small" style={{ width: '100%' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <Text>当前版本:</Text>
                                            <Text strong>{updateInfo.currentVersion}</Text>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <Text>最新版本:</Text>
                                            <Text strong type="success">
                                                {updateInfo.version}
                                            </Text>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <Text>更新大小:</Text>
                                            <Text>{formatFileSize(updateInfo.downloadSize)}</Text>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <Text>发布时间:</Text>
                                            <Text>{new Date(updateInfo.publishedAt).toLocaleString('zh-CN')}</Text>
                                        </div>
                                    </Space>
                                </div>
                            </Space>

                            {/* 更新说明 */}
                            {updateInfo.body && (
                                <Space direction="vertical" size="small" style={{ width: '100%' }}>
                                    <Text strong>更新说明:</Text>
                                    <div
                                        className="update-changelog"
                                        onClick={handleChangelogClick}
                                        dangerouslySetInnerHTML={{ __html: changelogHtml }}
                                    />
                                </Space>
                            )}

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                                <Button onClick={onClose} disabled={isDownloading}>
                                    稍后更新
                                </Button>
                                <Button 
                                    type="primary" 
                                    icon={<IconDownload />}
                                    onClick={handleDownload}
                                    loading={isStartingDownload}
                                    disabled={isStartingDownload}
                                >
                                    立即下载
                                </Button>
                            </div>
                        </Space>
                    </div>
                )}

                {/* 下载中状态 */}
                {status === 'downloading' && (
                    <Space direction="vertical" size="large" style={{ width: '100%' }}>
                        <div style={{ textAlign: 'center' }}>
                            <IconDownload style={{ fontSize: 48, color: '#165dff' }} />
                            <Title heading={6}>正在下载更新...</Title>
                        </div>

                        <Progress 
                            percent={Math.round(downloadProgress.progress || 0)}
                            status={downloadProgress.progress === 100 ? 'success' : 'normal'}
                            size="large"
                        />

                        <Space direction="vertical" size="small" style={{ width: '100%' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <Text>已下载:</Text>
                                <Text>{formatFileSize(downloadProgress.downloadedBytes || 0)}</Text>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <Text>总大小:</Text>
                                <Text>{formatFileSize(downloadProgress.totalBytes || 0)}</Text>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <Text>下载速度:</Text>
                                <Text>{formatFileSize(downloadProgress.speed || 0)}/s</Text>
                            </div>
                        </Space>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <Button 
                                icon={<IconRefresh />}
                                onClick={() => {
                                    // 后台下载，关闭弹窗但保持下载
                                    if (onClose) onClose();
                                }}
                            >
                                后台下载
                            </Button>
                            <Button 
                                status="danger" 
                                icon={<IconClose />}
                                onClick={handleCancelDownload}
                            >
                                取消下载
                            </Button>
                        </div>
                    </Space>
                )}

                {/* 下载完成状态 */}
                {status === 'downloaded' && updateInfo && (
                    <Space direction="vertical" size="large" style={{ width: '100%' }}>
                        <div style={{ textAlign: 'center' }}>
                            <IconCheck style={{ fontSize: 48, color: '#00b42a' }} />
                            <Title heading={6}>下载完成</Title>
                            <Text>更新包已下载完成，可以开始安装</Text>
                        </div>

                        <Alert
                            type="success"
                            content="更新包已准备就绪，应用将在安装后自动重启"
                            showIcon
                        />

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <Button onClick={onClose}>
                                稍后安装
                            </Button>
                            <Button 
                                type="primary" 
                                status="success"
                                icon={<IconRefresh />}
                                onClick={handleInstall}
                            >
                                立即安装
                            </Button>
                        </div>
                    </Space>
                )}

                {/* 安装中状态 */}
                {status === 'installing' && (
                    <Space direction="vertical" size="large" style={{ width: '100%' }}>
                        <div style={{ textAlign: 'center' }}>
                            <IconRefresh 
                                style={{ 
                                    fontSize: 48, 
                                    color: '#165dff',
                                    animation: 'spin 1s linear infinite'
                                }} 
                            />
                            <Title heading={6}>正在安装...</Title>
                            <Text>应用正在重启，请稍候...</Text>
                        </div>

                        <Alert
                            type="warning"
                            content="请不要关闭此窗口，安装完成后应用将自动重启"
                            showIcon
                        />
                    </Space>
                )}
            </div>

            <style jsx>{`
                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </Modal>
    );
}

export default UpdateDialog;