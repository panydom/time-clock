import React, { useState, useEffect } from 'react';
import { Input, DatePicker, Select, Button, Form, ConfigProvider } from '@arco-design/web-react';
import '../styles/TodoForm.css';
import { SoftwarePicker } from './SoftwarePicker';
import ResizeObserverErrorBoundary from './ResizeObserverErrorBoundary';

const Option = Select.Option;

const ACTION_TYPES = [
    { value: 'open', label: '打开文件/程序/URL', icon: '📂' },
    { value: 'command', label: '运行命令', icon: '💻' },
    { value: 'script', label: '运行脚本', icon: '📜' },
    // { value: 'close', label: '关闭进程', icon: '🛑' },
];

const SHELL_LABELS = { cmd: 'CMD', powershell: 'PowerShell', gitbash: 'Git Bash', wsl: 'WSL' };

export function TodoForm({ onSubmit, onUpdate, initialTodo, resetTrigger, onToast }) {
    const isEdit = !!initialTodo;
    const [title, setTitle] = useState('');
    const [reminderTime, setReminderTime] = useState(null);
    const [repeat, setRepeat] = useState('none');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // 定时动作状态
    const [actionEnabled, setActionEnabled] = useState(false);
    const [actionType, setActionType] = useState('open');
    const [actionTarget, setActionTarget] = useState('');
    const [actionTesting, setActionTesting] = useState(false);
    const [actionMessage, setActionMessage] = useState(null);
    const [actionShowWindow, setActionShowWindow] = useState(false);
    const [actionShell, setActionShell] = useState('cmd');
    const [actionShellPath, setActionShellPath] = useState('');
    const [savedShellPath, setSavedShellPath] = useState('');
    const [actionWslDistro, setActionWslDistro] = useState('');
    const [wslDistros, setWslDistros] = useState([]);
    const [wslDistrosLoading, setWslDistrosLoading] = useState(false);
    const [scriptSource, setScriptSource] = useState('content');

    // 已安装软件列表弹窗状态
    const [softwarePickerVisible, setSoftwarePickerVisible] = useState(false);

    // 加载 WSL 发行版列表（选择 WSL 环境时触发）
    useEffect(() => {
        if (actionShell !== 'wsl' || wslDistros.length > 0 || wslDistrosLoading) return;
        setWslDistrosLoading(true);
        window.electron?.getWslDistros?.()
            .then(result => {
                if (result?.success && result.distros?.length > 0) {
                    setWslDistros(result.distros);
                }
            })
            .catch(() => {})
            .finally(() => setWslDistrosLoading(false));
    }, [actionShell]);

    // 加载持久化的 Shell 路径（组件挂载时执行一次）
    useEffect(() => {
        window.electron?.getShellPreference?.()
            .then(result => {
                if (result?.success && result.data?.gitbashPath) {
                    setSavedShellPath(result.data.gitbashPath);
                }
            })
            .catch(() => {});
    }, []);

    // 自动清除动作提示消息
    useEffect(() => {
        if (!actionMessage) return;
        const timer = setTimeout(() => setActionMessage(null), 3000);
        return () => clearTimeout(timer);
    }, [actionMessage]);

    // 监听重置信号，用于清空表单
    useEffect(() => {
        if (resetTrigger !== undefined) {
            setTitle('');
            setReminderTime(null);
            setRepeat('none');
            setActionEnabled(false);
            setActionType('open');
            setActionTarget('');
            setActionTesting(false);
            setActionMessage(null);
            setActionShowWindow(false);
            setActionShell('cmd');
            setActionShellPath('');
            setActionWslDistro('');
            setScriptSource('content');
            setError(null);
            setLoading(false);
        }
    }, [resetTrigger]);

    // 编辑模式：当 initialTodo 变化时填充表单
    useEffect(() => {
        if (!initialTodo) return;
        setTitle(initialTodo.title || '');
        setReminderTime(initialTodo.reminderTime ? new Date(initialTodo.reminderTime) : null);
        setRepeat(initialTodo.repeat || 'none');
        // 解析定时动作配置
        if (initialTodo.action) {
            try {
                const action = typeof initialTodo.action === 'string'
                    ? JSON.parse(initialTodo.action)
                    : initialTodo.action;
                if (action && action.type && action.target) {
                    setActionEnabled(true);
                    setActionType(action.type);
                    setActionTarget(action.target);
                    setActionShowWindow(!!action.showWindow);
                    setActionShell(action.shell || 'cmd');
                    setActionShellPath(action.shellPath || '');
                    setActionWslDistro(action.wslDistro || '');
                    setScriptSource(action.scriptSource || 'content');
                } else {
                    setActionEnabled(false);
                }
            } catch {
                setActionEnabled(false);
            }
        } else {
            setActionEnabled(false);
            setActionType('open');
            setActionTarget('');
            setActionShowWindow(false);
            setActionShell('cmd');
            setActionShellPath('');
            setActionWslDistro('');
            setScriptSource('content');
        }
        setError(null);
        setActionMessage(null);
    }, [initialTodo]);

    const showActionMsg = (type, text) => {
        setActionMessage({ type, text });
    };

    const getActionPlaceholder = () => {
        switch (actionType) {
            case 'open': return '例如: notepad.exe 或 C:\\Program Files\\App\\app.exe 或 https://...';
            case 'command': return '例如: shutdown /s /t 60';
            case 'close': return '例如: notepad.exe';
            default: return '';
        }
    };

    const buildActionConfig = () => {
        if (!actionEnabled || !actionTarget.trim()) return null;
        const config = { type: actionType, target: actionTarget.trim() };
        if (actionType === 'command' || actionType === 'script') {
            config.shell = actionShell;
            if (actionShowWindow) {
                config.showWindow = true;
            }
            if (actionShell === 'gitbash' && actionShellPath.trim()) {
                config.shellPath = actionShellPath.trim();
                if (actionType === 'command') {
                    window.electron?.setShellPreference?.('gitbashPath', actionShellPath.trim());
                }
            }
            if (actionShell === 'wsl' && actionWslDistro.trim()) {
                config.wslDistro = actionWslDistro.trim();
            }
        }
        if (actionType === 'script') {
            config.scriptSource = scriptSource;
        }
        return JSON.stringify(config);
    };

    const handleSelectFile = async () => {
        try {
            if (!window.electron?.selectActionFile) {
                showActionMsg('warning', '文件选择功能仅适用于桌面应用');
                return;
            }
            const result = await window.electron.selectActionFile();
            if (result && !result.canceled && result.filePath) {
                setActionTarget(result.filePath);
            }
        } catch (err) {
            console.error('选择文件失败:', err);
        }
    };

    const handleSoftwareSelect = (filePath) => {
        setActionTarget(filePath);
    };

    const handleSelectShellPath = async () => {
        try {
            if (!window.electron?.selectActionFile) {
                showActionMsg('warning', '文件选择功能仅适用于桌面应用');
                return;
            }
            const result = await window.electron.selectActionFile('选择 Shell 可执行文件');
            if (result && !result.canceled && result.filePath) {
                setActionShellPath(result.filePath);
                window.electron?.setShellPreference?.('gitbashPath', result.filePath);
            }
        } catch (err) {
            console.error('选择 Shell 路径失败:', err);
        }
    };

    const handleTestAction = async () => {
        if (!actionTarget.trim()) {
            showActionMsg('warning', '请先输入动作目标');
            return;
        }
        setActionTesting(true);
        try {
            if (!window.electron?.testAction) {
                showActionMsg('warning', '测试功能仅适用于桌面应用');
                return;
            }
            const action = buildActionConfig();
            const result = await window.electron.testAction(action);
            if (result && result.success) {
                if (onToast) {
                    onToast({ type: 'success', message: '动作测试已触发，请查看效果' });
                } else {
                    showActionMsg('success', '动作测试已触发，请查看效果');
                }
            } else {
                showActionMsg('error', `测试失败: ${result?.error || '未知错误'}`);
            }
        } catch (err) {
            showActionMsg('error', `测试出错: ${err.message}`);
        } finally {
            setActionTesting(false);
        }
    };

    const handleSubmit = async () => {
        // 清除之前的错误
        setError(null);

        if (!title.trim() || !reminderTime) {
            setError('请填写完整信息');
            return;
        }

        // 检查标题长度
        if (title.trim().length > 100) {
            setError('待办事项标题不能超过100个字符');
            return;
        }

        setLoading(true);

        try {
            // 将 Dayjs 对象转为原生 Date，确保通过 IPC 时能正确序列化
            const date = reminderTime ? new Date(reminderTime) : null;

            // 构建动作配置
            const action = buildActionConfig();

            const payload = {
                title: title.trim(),
                reminderTime: date,
                repeat: repeat === 'none' ? null : repeat,
                action,
            };

            if (isEdit && onUpdate) {
                // 编辑模式：调用更新回调
                const success = await onUpdate(initialTodo.id, payload);
                if (!success) {
                    setError('保存失败，请检查输入信息');
                }
                return success;
            }

            // 创建模式：仅当创建成功后才清除表单数据（失败时保留，如重名提示后用户可修改）
            const success = await onSubmit(payload);

            if (success) {
                setTitle('');
                setReminderTime(null);
                setRepeat('none');
                setActionEnabled(false);
                setActionType('open');
                setActionTarget('');
                setActionShowWindow(false);
                setActionShell('cmd');
                setActionShellPath('');
                setActionWslDistro('');
                setScriptSource('content');
            } else {
                // 父组件会处理具体的错误信息
                setError('添加失败，请检查输入信息');
            }
            return success;
        } catch (error) {
            console.error('表单提交出错:', error);
            setError(`提交失败: ${error.message || '未知错误'}`);
        } finally {
            setLoading(false);
        }
    };

    // 获取最小时间（今日0点）
    const getMinDateTime = () => {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        return now;
    };

    return (
        <ConfigProvider>
            <Form className="todo-form" onSubmit={handleSubmit}>
                <Form.Item label="待办事项" required>
                    <Input
                        value={title}
                        onChange={setTitle}
                        placeholder="输入待办事项..."
                        maxLength={100}
                    />
                </Form.Item>

                <Form.Item label="提醒时间" required>
                    <DatePicker
                        showTime
                        value={reminderTime}
                        onChange={(date) => setReminderTime(date)}
                        style={{ width: '100%' }}
                        getPopupContainer={() => document.body}
                        popupStyle={{ zIndex: 2000 }}
                        disabledDate={(current) => {
                            return current && current < getMinDateTime();
                        }}
                    />
                </Form.Item>

                <Form.Item label="重复">
                    <ResizeObserverErrorBoundary fallback={
                        <Select
                            value={repeat}
                            onChange={setRepeat}
                            style={{ width: '100%' }}
                            placeholder="选择重复周期"
                            disabled
                        >
                            <Option value="none">不重复</Option>
                        </Select>
                    }>
                        <Select
                            value={repeat}
                            onChange={setRepeat}
                            style={{ width: '100%' }}
                            getPopupContainer={() => document.body}
                            autoClearSearchValue={false}
                            triggerProps={{
                                getPopupContainer: () => document.body,
                                destroyPopupOnHide: true,
                                autoFitPosition: false
                            }}
                        >
                            <Option value="none">不重复</Option>
                            <Option value="minutely">每分钟</Option>
                            <Option value="hourly">每小时</Option>
                            <Option value="daily">每天</Option>
                            <Option value="weekly">每周</Option>
                            <Option value="monthly">每月</Option>
                            <Option value="quarterly">每个季度</Option>
                            <Option value="yearly">每年</Option>
                            <Option value="weekdays">工作日</Option>
                        </Select>
                    </ResizeObserverErrorBoundary>
                </Form.Item>

                {/* 定时动作配置 */}
                <div className="action-section">
                    <div
                        className={`action-toggle ${actionEnabled ? 'active' : ''}`}
                        onClick={() => setActionEnabled(!actionEnabled)}
                    >
                        <span className="action-toggle-icon">{actionEnabled ? '⚡' : '⚙️'}</span>
                        <span className="action-toggle-label">
                            定时执行动作 {actionEnabled ? (actionTarget ? '(已配置)' : '(未配置)') : '(可选)'}
                        </span>
                        <span className={`action-toggle-arrow ${actionEnabled ? 'open' : ''}`}>▾</span>
                    </div>

                    {actionEnabled && (
                        <div className="action-config">
                            <div className="action-config-row">
                                <Select
                                    value={actionType}
                                    onChange={setActionType}
                                    style={{ width: '100%' }}
                                >
                                    {ACTION_TYPES.map(at => (
                                        <Option key={at.value} value={at.value}>
                                            {at.icon} {at.label}
                                        </Option>
                                    ))}
                                </Select>
                            </div>

                            {actionType !== 'script' && (
                                <div className="action-config-row action-target-row">
                                    <div className="action-target-input-wrap">
                                        <Input
                                            value={actionTarget}
                                            onChange={setActionTarget}
                                            placeholder={getActionPlaceholder()}
                                        />
                                    </div>
                                    {actionType === 'open' && (
                                        <button
                                            type="button"
                                            className="action-file-btn"
                                            onClick={handleSelectFile}
                                            title="浏览文件..."
                                        >
                                            📁
                                        </button>
                                    )}
                                    {actionType === 'open' && (
                                        <button
                                            type="button"
                                            className="action-apps-btn"
                                            onClick={() => setSoftwarePickerVisible(true)}
                                            title="从已安装的软件中选择..."
                                        >
                                            📋
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="action-test-btn"
                                        onClick={handleTestAction}
                                        disabled={actionTesting || !actionTarget.trim()}
                                        title="立即测试执行此动作"
                                    >
                                        {actionTesting ? '⏳' : '▶️'}
                                    </button>
                                </div>
                            )}

                            {actionType === 'script' && (
                                <div className="action-script-section">
                                    <div className="action-script-mode-toggle">
                                        <div className="action-script-mode-buttons">
                                            <button
                                                type="button"
                                                className={`action-script-mode-btn ${scriptSource === 'content' ? 'active' : ''}`}
                                                onClick={() => setScriptSource('content')}
                                            >
                                                脚本内容
                                            </button>
                                            <button
                                                type="button"
                                                className={`action-script-mode-btn ${scriptSource === 'file' ? 'active' : ''}`}
                                                onClick={() => setScriptSource('file')}
                                            >
                                                脚本文件
                                            </button>
                                        </div>
                                        <button
                                            type="button"
                                            className="action-test-btn"
                                            onClick={handleTestAction}
                                            disabled={actionTesting || !actionTarget.trim()}
                                            title="立即测试执行此脚本"
                                        >
                                            {actionTesting ? '⏳' : '▶️'}
                                        </button>
                                    </div>
                                    {scriptSource === 'content' ? (
                                        <textarea
                                            className="action-script-textarea"
                                            value={actionTarget}
                                            onChange={(e) => setActionTarget(e.target.value)}
                                            placeholder={'输入脚本内容...\n如: echo hello\ndir\npause'}
                                            rows={6}
                                        />
                                    ) : (
                                        <div className="action-shellpath-row">
                                            <input
                                                className="action-shellpath-input"
                                                value={actionTarget}
                                                onChange={(e) => setActionTarget(e.target.value)}
                                                placeholder="选择脚本文件路径..."
                                            />
                                            <button
                                                type="button"
                                                className="action-shellpath-btn"
                                                onClick={handleSelectFile}
                                                title="浏览选择脚本文件"
                                            >
                                                📁
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="action-hint">
                                {actionType === 'open' && '⏰ 提醒时会打开此文件、程序或网址'}
                                {actionType === 'command' && (actionShowWindow
                                    ? `⏰ 提醒时会打开${SHELL_LABELS[actionShell] || actionShell}窗口执行该命令（窗口保持打开）`
                                    : `⏰ 提醒时会在${SHELL_LABELS[actionShell] || actionShell}中运行该命令（后台执行，30秒超时）`)}
                                {actionType === 'script' && (actionShowWindow
                                    ? `⏰ 提醒时会打开${SHELL_LABELS[actionShell] || actionShell}窗口执行该脚本（窗口保持打开）`
                                    : `⏰ 提醒时会在${SHELL_LABELS[actionShell] || actionShell}中执行该脚本（后台执行，30秒超时）`)}
                                {actionType === 'close' && '⏰ 提醒时会强制关闭该进程'}
                            </div>

                            {(actionType === 'command' || actionType === 'script') && (
                                <div className="action-options-row">
                                    <div className="action-shell-select">
                                        <span className="action-shell-label">环境</span>
                                        <select
                                            className="action-shell-dropdown"
                                            value={actionShell}
                                            onChange={(e) => {
                                                const newShell = e.target.value;
                                                setActionShell(newShell);
                                                if (newShell === 'gitbash' && !actionShellPath && savedShellPath) {
                                                    setActionShellPath(savedShellPath);
                                                }
                                            }}
                                        >
                                            <option value="cmd">CMD</option>
                                            <option value="powershell">PowerShell</option>
                                            <option value="gitbash">Git Bash</option>
                                            <option value="wsl">WSL</option>
                                        </select>
                                    </div>
                                    <label className="action-checkbox-row">
                                        <input
                                            type="checkbox"
                                            checked={actionShowWindow}
                                            onChange={(e) => setActionShowWindow(e.target.checked)}
                                        />
                                        <span>在新窗口中执行（可查看输出）</span>
                                    </label>
                                </div>
                            )}

                            {(actionType === 'command' || actionType === 'script') && actionShell === 'gitbash' && (
                                <div className="action-shellpath-row">
                                    <input
                                        className="action-shellpath-input"
                                        value={actionShellPath}
                                        onChange={(e) => setActionShellPath(e.target.value)}
                                        placeholder="bash.exe 路径（留空则自动检测）"
                                    />
                                    <button
                                        type="button"
                                        className="action-shellpath-btn"
                                        onClick={handleSelectShellPath}
                                        title="浏览选择 bash.exe"
                                    >
                                        📁
                                    </button>
                                </div>
                            )}

                            {(actionType === 'command' || actionType === 'script') && actionShell === 'wsl' && (
                                <div className="action-shellpath-row">
                                    <span className="action-shell-label">发行版</span>
                                    <select
                                        className="action-shell-dropdown"
                                        value={actionWslDistro}
                                        onChange={(e) => setActionWslDistro(e.target.value)}
                                        disabled={wslDistrosLoading}
                                    >
                                        <option value="">默认发行版</option>
                                        {wslDistros.map(d => (
                                            <option key={d} value={d}>{d}</option>
                                        ))}
                                    </select>
                                    {wslDistros.length === 0 && !wslDistrosLoading && (
                                        <span className="action-shellpath-hint">未检测到 WSL 发行版</span>
                                    )}
                                </div>
                            )}

                            {actionMessage && (
                                <div className={`action-message action-message-${actionMessage.type}`}>
                                    <span className="action-message-icon">
                                        {actionMessage.type === 'success' ? '✅' : actionMessage.type === 'warning' ? '⚠️' : '❌'}
                                    </span>
                                    <span className="action-message-text">{actionMessage.text}</span>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {error && (
                    <div className="form-error-message">
                        <span className="error-icon">⚠️</span>
                        <span className="error-text">{error}</span>
                    </div>
                )}

                <Button
                    type="primary"
                    htmlType="submit"
                    style={{ width: '100%', marginTop: 24 }}
                    loading={loading}
                    disabled={loading}
                >
                    {loading ? (isEdit ? '保存中...' : '添加中...') : (isEdit ? '保存修改' : '添加待办事项')}
                </Button>
            </Form>

            <SoftwarePicker
                visible={softwarePickerVisible}
                onClose={() => setSoftwarePickerVisible(false)}
                onSelect={handleSoftwareSelect}
            />
        </ConfigProvider>
    );
}
