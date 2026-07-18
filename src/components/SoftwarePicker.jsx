import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Modal, Input } from '@arco-design/web-react';
import '../styles/SoftwarePicker.css';

export function SoftwarePicker({ visible, onClose, onSelect }) {
    const [list, setList] = useState([]);
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [error, setError] = useState(null);
    const searchRef = useRef(null);

    useEffect(() => {
        if (!visible) {
            setSearch('');
            return;
        }
        loadSoftware();
        // 自动聚焦搜索框
        setTimeout(() => searchRef.current?.focus?.(), 200);
    }, [visible]);

    const loadSoftware = async () => {
        setLoading(true);
        setError(null);
        try {
            if (!window.electron?.getInstalledSoftware) {
                setError('此功能仅适用于桌面应用');
                setList([]);
                return;
            }
            const result = await window.electron.getInstalledSoftware();
            if (result?.success && Array.isArray(result.list)) {
                setList(result.list);
            } else {
                setError(result?.error || '获取软件列表失败');
                setList([]);
            }
        } catch (err) {
            setError(err.message || '获取软件列表失败');
            setList([]);
        } finally {
            setLoading(false);
        }
    };

    const filteredList = useMemo(() => {
        if (!search.trim()) return list;
        const q = search.trim().toLowerCase();
        return list.filter(item =>
            item.Name?.toLowerCase().includes(q) ||
            item.Path?.toLowerCase().includes(q)
        );
    }, [list, search]);

    const handleSelect = (item) => {
        onSelect?.(item.Path || item.Name);
        onClose();
    };

    return (
        <Modal
            className="software-picker-modal"
            title="选择已安装的软件"
            visible={visible}
            onCancel={onClose}
            footer={null}
            closable
            maskClosable
            style={{ width: 560 }}
            alignCenter
            focusLock={false}
        >
            <div className="software-picker">
                <div className="software-picker-search">
                    <Input
                        ref={searchRef}
                        value={search}
                        onChange={setSearch}
                        placeholder="搜索软件名称或路径..."
                        prefix="🔍"
                        allowClear
                    />
                </div>

                {error && (
                    <div className="software-picker-error">
                        <span>⚠️</span>
                        <span>{error}</span>
                        <button
                            className="software-picker-retry-btn"
                            onClick={loadSoftware}
                        >
                            重试
                        </button>
                    </div>
                )}

                {loading ? (
                    <div className="software-picker-loading">
                        <div className="software-picker-spinner" />
                        <span>正在扫描已安装的软件...</span>
                    </div>
                ) : (
                    <div className="software-picker-list">
                        {filteredList.length === 0 ? (
                            <div className="software-picker-empty">
                                {search.trim()
                                    ? '未找到匹配的软件'
                                    : '暂未检测到已安装的软件'}
                            </div>
                        ) : (
                            filteredList.map((item, idx) => (
                                <div
                                    key={`${item.Path || item.Name}-${idx}`}
                                    className="software-picker-item"
                                    onClick={() => handleSelect(item)}
                                    title={item.Path}
                                >
                                    <span className="software-picker-item-icon">📦</span>
                                    <div className="software-picker-item-info">
                                        <span className="software-picker-item-name">
                                            {item.Name}
                                        </span>
                                        <span className="software-picker-item-path">
                                            {item.Path}
                                        </span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}
