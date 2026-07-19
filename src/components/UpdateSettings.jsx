import React, { useState, useEffect } from 'react';
import { Form, Switch, Select, InputNumber, Card, Space, Typography, Divider, Alert } from '@arco-design/web-react';
import { IconSettings, IconNotification } from '@arco-design/web-react/icon';

const { Text } = Typography;
const { Option } = Select;

function UpdateSettings({ 
    preferences = {},
    onPreferencesChange,
    lastCheckTime = null,
    onCheckNow 
}) {
    const [form] = Form.useForm();
    const [formValues, setFormValues] = useState({
        autoCheck: true,
        checkInterval: 24,
        autoDownload: false,
        includePreRelease: false,
        showNotification: true,
        checkOnStartup: true,
        ...preferences
    });

    // 检查间隔选项（小时）
    const intervalOptions = [
        { value: 1, label: '每小时' },
        { value: 6, label: '每6小时' },
        { value: 12, label: '每12小时' },
        { value: 24, label: '每天' },
        { value: 168, label: '每周' }
    ];

    useEffect(() => {
        setFormValues(prev => ({ ...prev, ...preferences }));
        form.setFieldsValue({ ...preferences });
    }, [preferences, form]);

    const handleValuesChange = (changedValues, allValues) => {
        const newValues = { ...formValues, ...allValues };
        setFormValues(newValues);
        
        if (onPreferencesChange) {
            // 转换检查间隔为毫秒
            const updatedPreferences = {
                ...newValues,
                checkInterval: newValues.checkInterval * 60 * 60 * 1000
            };
            onPreferencesChange(updatedPreferences);
        }
    };

    const formatLastCheckTime = () => {
        if (!lastCheckTime) return '从未检查';
        
        const now = new Date();
        const diff = now.getTime() - lastCheckTime.getTime();
        const minutes = Math.floor(diff / 60000);
        const hours = Math.floor(minutes / 60);
        const days = Math.floor(hours / 24);
        
        if (days > 0) return `${days}天前`;
        if (hours > 0) return `${hours}小时前`;
        if (minutes > 0) return `${minutes}分钟前`;
        return '刚刚';
    };

    return (
        <div style={{ padding: 24 }}>
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
                {/* 标题 */}
                <Space>
                    <IconSettings style={{ fontSize: 20 }} />
                    <Typography.Title heading={5} style={{ margin: 0 }}>
                        更新设置
                    </Typography.Title>
                </Space>

                {/* 快速检查 */}
                <Card>
                    <Space direction="vertical" size="large" style={{ width: '100%' }}>
                        <Space direction="vertical" size="small" style={{ width: '100%' }}>
                            <Text strong>手动检查更新</Text>
                            <Text type="secondary">
                                上次检查时间: {formatLastCheckTime()}
                            </Text>
                        </Space>
                        
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <button
                                style={{
                                    padding: '6px 16px',
                                    backgroundColor: '#165dff',
                                    color: 'white',
                                    border: 'none',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    fontSize: '14px'
                                }}
                                onClick={onCheckNow}
                                disabled={!onCheckNow}
                            >
                                立即检查更新
                            </button>
                        </div>
                    </Space>
                </Card>

                {/* 自动检查设置 */}
                <Card title="自动检查">
                    <Form
                        form={form}
                        initialValues={formValues}
                        onValuesChange={handleValuesChange}
                        layout="vertical"
                    >
                        <Space direction="vertical" size="large" style={{ width: '100%' }}>
                            {/* 启用自动检查 */}
                            <Form.Item 
                                label="启用自动检查"
                                field="autoCheck"
                                triggerPropName="checked"
                            >
                                <Switch />
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                    定期自动检查新版本
                                </Text>
                            </Form.Item>

                            {/* 检查间隔 */}
                            {formValues.autoCheck && (
                                <Form.Item 
                                    label="检查频率"
                                    field="checkInterval"
                                >
                                    <Select 
                                        style={{ width: 200 }}
                                        placeholder="选择检查频率"
                                    >
                                        {intervalOptions.map(option => (
                                            <Option 
                                                key={option.value} 
                                                value={option.value}
                                            >
                                                {option.label}
                                            </Option>
                                        ))}
                                    </Select>
                                </Form.Item>
                            )}

                            {/* 启动时检查 */}
                            <Form.Item 
                                label="启动时检查"
                                field="checkOnStartup"
                                triggerPropName="checked"
                            >
                                <Switch />
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                    应用启动时立即检查更新
                                </Text>
                            </Form.Item>
                        </Space>
                    </Form>
                </Card>

                {/* 下载策略 */}
                <Card title="下载策略">
                    <Form
                        form={form}
                        onValuesChange={handleValuesChange}
                        layout="vertical"
                    >
                        <Space direction="vertical" size="large" style={{ width: '100%' }}>
                            {/* 自动下载 */}
                            <Form.Item 
                                label="自动下载更新"
                                field="autoDownload"
                                triggerPropName="checked"
                            >
                                <Switch />
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                    发现更新时自动开始下载
                                </Text>
                            </Form.Item>

                            {formValues.autoDownload && (
                                <Alert
                                    type="warning"
                                    content="启用自动下载可能会消耗较多流量，请确保网络连接稳定"
                                    showIcon
                                    style={{ marginTop: 8 }}
                                />
                            )}
                        </Space>
                    </Form>
                </Card>

                {/* 更新偏好 */}
                <Card title="更新偏好">
                    <Form
                        form={form}
                        onValuesChange={handleValuesChange}
                        layout="vertical"
                    >
                        <Space direction="vertical" size="large" style={{ width: '100%' }}>
                            {/* 包含预发布版本 */}
                            <Form.Item 
                                label="包含预发布版本"
                                field="includePreRelease"
                                triggerPropName="checked"
                            >
                                <Switch />
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                    检查 alpha、beta 等测试版本
                                </Text>
                            </Form.Item>

                            {formValues.includePreRelease && (
                                <Alert
                                    type="info"
                                    content="预发布版本可能包含未修复的问题，仅建议开发者和测试人员使用"
                                    showIcon
                                    style={{ marginTop: 8 }}
                                />
                            )}

                            {/* 显示通知 */}
                            <Form.Item 
                                label="显示桌面通知"
                                field="showNotification"
                                triggerPropName="checked"
                            >
                                <Switch />
                                <Text type="secondary" style={{ marginLeft: 8 }}>
                                    发现更新时显示系统通知
                                </Text>
                            </Form.Item>
                        </Space>
                    </Form>
                </Card>

                {/* 其他说明 */}
                <Card>
                    <Space direction="vertical" size="small" style={{ width: '100%' }}>
                        <Space>
                            <IconNotification style={{ color: '#165dff' }} />
                            <Text strong>更新说明</Text>
                        </Space>
                        
                        <Space direction="vertical" size="small" style={{ width: '100%' }}>
                            <Text type="secondary">• 重大更新需要手动确认，以确保数据安全</Text>
                            <Text type="secondary">• 更新安装过程中应用会自动重启</Text>
                            <Text type="secondary">• 建议在网络稳定的环境下进行更新</Text>
                            <Text type="secondary">• 如果更新失败，应用会自动回滚到当前版本</Text>
                        </Space>
                    </Space>
                </Card>
            </Space>
        </div>
    );
}

export default UpdateSettings;