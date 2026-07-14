# 待办事项提醒应用

一个基于Electron + React的桌面应用，用于管理待办事项和设置提醒。

## 功能特性

- ✅ **添加待办事项** - 创建新的待办事项
- 🕐 **设置提醒时间** - 为每个待办事项设置一个未来的时间点
- 🔄 **重复提醒** - 支持按时间维度设置重复提醒（每天、每周、每月、每年）
- 🔔 **系统通知** - 提醒时间到达时显示系统通知
- ✓ **标记完成** - 勾选待办事项标记为完成
- 🗑️ **删除事项** - 删除不需要的待办事项

## 技术栈

- **Electron** - 桌面应用框架
- **React 19** - UI框架
- **Rspack** - 快速的打包工具
- **Node.js** - 后端运行时

## 安装和运行

### 安装依赖
```bash
npm install
```

### 开发模式
```bash
npm run dev
```
这会同时启动React开发服务器和Electron应用。

### 构建生产版本
```bash
npm run build
```

### 构建特定平台
```bash
npm run build:win    # Windows
npm run build:mac    # macOS
npm run build:linux  # Linux
npm run build:all    # 所有平台
```

## 使用说明

1. **添加待办事项**
   - 在表单中输入待办事项标题
   - 选择提醒时间（必须是未来的时间）
   - 可选：选择重复周期（不重复、每天、每周、每月、每年）
   - 点击"添加待办事项"按钮

2. **管理待办事项**
   - 勾选复选框标记事项为完成
   - 点击✕按钮删除事项
   - 已过期的事项会显示红色边框

3. **接收提醒**
   - 当提醒时间到达时，会显示系统通知
   - 如果设置了重复，会自动计算下一个提醒时间

## 项目结构

```
├── main.js                 # Electron主进程
├── preload.js             # 进程间通信桥接
├── rspack.config.mjs      # Rspack配置
├── src/
│   ├── main.jsx           # React入口
│   ├── App.jsx            # 主应用组件
│   ├── App.css            # 应用样式
│   ├── index.css          # 全局样式
│   ├── components/        # React组件
│   │   ├── TodoForm.jsx   # 待办事项表单
│   │   └── TodoList.jsx   # 待办事项列表
│   ├── hooks/             # React Hooks
│   │   └── useTodos.js    # 待办事项管理Hook
│   └── styles/            # 组件样式
│       ├── TodoForm.css
│       └── TodoList.css
└── public/
    └── index.html         # HTML模板
```

## 数据存储

目前待办事项存储在内存中，应用重启后会丢失。如需持久化存储，可以：
1. 使用localStorage（浏览器存储）
2. 使用SQLite数据库
3. 使用文件系统存储JSON文件

## 注意事项

- 提醒时间必须是未来的时间
- 系统通知需要操作系统支持
- 应用需要在后台运行才能接收提醒

## 许可证

ISC
