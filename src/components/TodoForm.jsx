import React, { useState } from 'react';
import { Input, DatePicker, Select, Button, Form, ConfigProvider } from '@arco-design/web-react';
import '../styles/TodoForm.css';

const Option = Select.Option;

export function TodoForm({ onSubmit }) {
    const [title, setTitle] = useState('');
    const [reminderTime, setReminderTime] = useState(null);
    const [repeat, setRepeat] = useState('none');

    const handleSubmit = async () => {
        if (!title.trim() || !reminderTime) {
            alert('请填写完整信息');
            return;
        }

        // 将 Dayjs 对象转为原生 Date，确保通过 IPC 时能正确序列化
        const date = reminderTime ? new Date(reminderTime) : null;

        // 仅当创建成功后才清除表单数据（失败时保留，如重名提示后用户可修改）
        const success = await onSubmit({
            title: title.trim(),
            reminderTime: date,
            repeat: repeat === 'none' ? null : repeat,
        });

        if (success) {
            setTitle('');
            setReminderTime(null);
            setRepeat('none');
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
                        disabledDate={(current) => {
                            return current && current < getMinDateTime();
                        }}
                    />
                </Form.Item>

                <Form.Item label="重复">
                    <Select
                        value={repeat}
                        onChange={setRepeat}
                        style={{ width: '100%' }}
                    >
                        <Option value="none">不重复</Option>
                        <Option value="minutely">每分钟</Option>
                        <Option value="hourly">每小时</Option>
                        <Option value="daily">每天</Option>
                        <Option value="weekly">每周</Option>
                        <Option value="monthly">每月</Option>
                        <Option value="yearly">每年</Option>
                    </Select>
                </Form.Item>

                <Button type="primary" htmlType="submit" style={{ width: '100%', marginTop: 24 }}>
                    添加待办事项
                </Button>
            </Form>
        </ConfigProvider>
    );
}
