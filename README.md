# 待办事项提醒应用

一个基于Electron + React的桌面应用，用于管理待办事项和设置提醒。

## 功能特性

### 核心功能
- ✅ **添加待办事项** - 创建新的待办事项
- 🕐 **设置提醒时间** - 为每个待办事项设置一个未来的时间点
- 🔄 **重复提醒** - 支持按时间维度设置重复提醒（每分钟、每小时、每天、每周、工作日、每月、每季度、每年）
- 🔔 **系统通知** - 提醒时间到达时显示系统通知
- ✓ **标记完成** - 勾选待办事项标记为完成
- 🗑️ **删除事项** - 删除不需要的待办事项
- 📌 **置顶功能** - 支持将重要待办事项置顶显示
- 🔍 **搜索功能** - 按关键词搜索待办事项
- 📊 **统计分析** - 显示待办事项完成统计信息

### 命令行功能
- 💻 **完整的CLI支持** - 通过命令行管理所有待办事项，可配合AI work、TUI等工具用自然语言进行管理
- ⚡ **批处理操作** - 支持批量操作和脚本集成
- 📝 **格式化输出** - 支持多种显示格式和过滤选项
- 🔧 **灵活配置** - 支持各种参数配置和选项

### 定时任务执行
- ⚙️ **自动任务执行** - 支持在提醒时间自动执行各种操作
- 📂 **文件/程序打开** - 自动打开文件、程序或网址
- 💻 **命令执行** - 在提醒时间运行自定义命令
- 🔒 **进程关闭** - 自动关闭指定进程
- 🔄 **重复执行** - 支持周期性自动任务执行

## 技术栈

- **Electron** - 桌面应用框架
- **React 19** - UI框架
- **Rspack** - 快速的打包工具
- **Node.js** - 后端运行时
- **Commander.js** - CLI命令行解析
- **SQLite** - 本地数据存储

## 命令行接口 (CLI)

TimeClock 提供完整的命令行接口，方便批处理和脚本集成。

### CLI 位置和使用方式

**已安装版本**：CLI程序位于安装目录下的 `time-clock-cli.exe`，可以直接运行：
```bash
# Windows 安装目录示例
cd "C:\Program Files\TimeClock"
time-clock-cli.exe --help
```

> 🤖 **AI 集成提示**：可以将CLI程序路径添加到系统PATH，或通过AI助手在安装目录中调用CLI命令，实现自然语言操控待办事项管理。例如："帮我添加一个明天下午3点的会议提醒"

**源代码开发版本**：在源代码目录中可以通过 npm 脚本使用：
```bash
cd time-clock
npm run cli -- --help
```

### CLI 命令参考

| 命令 | 语法 | 说明 | 示例 |
|------|------|------|------|
| **list** | `list [选项]` | 列出待办事项 | `npm run cli -- list` |
| | `--all` | 显示所有待办（包括已完成的） | `npm run cli -- list --all` |
| | `--completed` | 只显示已完成的待办 | `npm run cli -- list --completed` |
| | `--pending` | 只显示未完成的待办（默认） | `npm run cli -- list --pending` |
| **add** | `add <标题> [选项]` | 添加新的待办事项 | `npm run cli -- add "新任务"` |
| | `--time <时间>` | 设置提醒时间 | `npm run cli -- add "会议" --time "2024-12-25 14:00"` |
| | `--repeat <周期>` | 设置重复周期 | `npm run cli -- add "打卡" --repeat daily` |
| | `--pin` | 置顶待办 | `npm run cli -- add "紧急" --pin` |
| | `--action <JSON>` | 设置自动执行动作 | `npm run cli -- add "启动" --action '{"type":"open","target":"code"}'` |
| **complete** | `complete <ID>` | 标记待办为已完成 | `npm run cli -- complete 123` |
| **uncomplete** | `uncomplete <ID>` | 重新激活待办 | `npm run cli -- uncomplete 123` |
| **delete** | `delete <ID>` | 删除待办事项 | `npm run cli -- delete 123` |
| **update** | `update <ID> [选项]` | 更新待办事项 | `npm run cli -- update 123 --title "新标题"` |
| | `--title <标题>` | 更新标题 | `npm run cli -- update 123 --title "新标题"` |
| | `--time <时间>` | 更新提醒时间 | `npm run cli -- update 123 --time "15:00"` |
| | `--repeat <周期>` | 更新重复周期 | `npm run cli -- update 123 --repeat weekly` |
| **show** | `show <ID>` | 显示待办详情 | `npm run cli -- show 123` |
| **search** | `search <关键词> [选项]` | 搜索待办事项 | `npm run cli -- search "会议"` |
| | `--all` | 在所有待办中搜索 | `npm run cli -- search "会议" --all` |
| **stats** | `stats` | 显示统计信息 | `npm run cli -- stats` |
| **clear-completed** | `clear-completed` | 清空已完成的待办 | `npm run cli -- clear-completed` |

### 命令详细说明

#### 列出待办 (list)
显示待办事项列表，支持过滤选项：
- 默认只显示未完成的待办
- 使用 `--all` 查看所有待办
- 使用 `--completed` 查看已完成的待办

#### 添加待办 (add)
创建新的待办事项，支持多种配置选项：
- **时间格式**：`YYYY-MM-DD HH:mm`、`YYYY-MM-DDTHH:mm`、`tomorrow HH:mm`
- **重复周期**：`minutely`、`hourly`、`daily`、`weekly`、`monthly`、`quarterly`、`yearly`、`weekdays`
- **自动动作**：支持 `open`（打开文件/程序/URL）、`command`（运行命令）、`close`（关闭进程）

#### 管理待办
- **complete/uncomplete**：切换待办完成状态
- **delete**：永久删除待办事项
- **update**：修改待办的标题、时间、重复设置等
- **show**：查看待办的详细信息

#### 搜索和统计
- **search**：按关键词搜索待办标题
- **stats**：显示完成率、置顶数量、提醒设置等统计信息
- **clear-completed**：批量删除所有已完成的待办

### 时间格式支持

支持多种时间格式：
- `YYYY-MM-DD HH:mm` - 如 "2024-12-25 14:00"
- `YYYY-MM-DDTHH:mm` - 如 "2024-12-25T14:00"
- `tomorrow HH:mm` - 如 "tomorrow 9:00"

### 重复周期选项

- `minutely` - 每分钟
- `hourly` - 每小时  
- `daily` - 每天
- `weekly` - 每周
- `monthly` - 每月
- `quarterly` - 每季度
- `yearly` - 每年
- `weekdays` - 工作日

### 自动执行动作

支持三种类型的自动执行动作：

1. **打开文件/程序/URL**
   ```bash
   npm run cli -- add "打开文档" --time "9:00" --action '{"type":"open","target":"C:\\path\\to\\file.docx"}'
   npm run cli -- add "查看邮件" --time "9:00" --action '{"type":"open","target":"https://mail.google.com"}'
   ```

2. **运行命令**
   ```bash
   npm run cli -- add "系统清理" --time "23:00" --action '{"type":"command","target":"cleanmgr"}'
   ```

3. **关闭进程**
   ```bash
   npm run cli -- add "关闭程序" --time "23:30" --action '{"type":"close","target":"notepad.exe"}'
   ```

## 定时任务执行

TimeClock 支持在提醒时间到达时自动执行各种任务，让您的待办事项更加智能化。

### 支持的执行类型

#### 1. 打开文件、程序或网址 (open)
自动打开指定的文件、应用程序或网页链接。

```bash
# 打开本地文件
npm run cli -- add "查看报告" --time "9:00" --action '{"type":"open","target":"C:\\Users\\User\\Documents\\report.pdf"}'

# 打开应用程序
npm run cli -- add "启动开发工具" --time "9:00" --action '{"type":"open","target":"code"}'

# 打开网址
npm run cli -- add "查看邮件" --time "8:30" --action '{"type":"open","target":"https://mail.google.com"}'
```

#### 2. 执行系统命令 (command)
在提醒时间运行指定的系统命令。

```bash
# Windows 系统清理
npm run cli -- add "清理临时文件" --time "22:00" --action '{"type":"command","target":"cleanmgr"}'

# 创建备份文件夹
npm run cli -- add "创建备份" --time "23:00" --action '{"type":"command","target":"mkdir C:\\backup\\%date:~0,4%%date:~5,2%%date:~8,2%"}'

# 运行自定义脚本
npm run cli -- add "执行维护脚本" --time "2:00" --action '{"type":"command","target":"C:\\scripts\\maintenance.bat"}'
```

#### 3. 关闭进程 (close)
在指定时间自动关闭运行中的程序。

```bash
# 关闭指定程序
npm run cli -- add "关闭游戏" --time "23:30" --action '{"type":"close","target":"minecraft.exe"}'

# 关闭浏览器
npm run cli -- add "关闭浏览器" --time "23:00" --action '{"type":"close","target":"chrome.exe"}'
```

### 高级配罝示例

#### 工作日自动任务
```bash
# 工作日早上启动工作环境
npm run cli -- add "启动工作环境" --time "weekdays 8:30" --repeat weekdays --action '{"type":"open","target":"C:\\Program Files\\Microsoft Office\\Office16\\OUTLOOK.EXE"}'

# 每天备份数据
npm run cli -- add "数据备份" --time "daily 23:30" --repeat daily --action '{"type":"command","target":"xcopy C:\\data D:\\backup /E /I /Y"}'
```

#### 周期性系统维护
```bash
# 每周清理临时文件
npm run cli -- add "系统维护" --time "weekly 3:00" --repeat weekly --action '{"type":"command","target":"cleanmgr /sagerun:1"}'

# 每月磁盘整理
npm run cli -- add "磁盘整理" --time "monthly 2:00" --repeat monthly --action '{"type":"command","target":"defrag C: /U /V"}'
```

### 执行时机

定时任务会在以下情况下触发：
- 应用启动时，检查所有到期的任务
- 系统定时检查（每分钟）
- 重复任务的周期到达时

### 注意事项

1. **权限要求**：某些系统命令可能需要管理员权限
2. **路径格式**：Windows系统使用反斜杠 `\\`，确保JSON格式正确
3. **进程名称**：关闭进程时需要使用准确的进程名称（包含.exe扩展名）
4. **网络连接**：打开网址需要网络连接正常
5. **程序路径**：确保指定的程序或文件路径存在且可访问

## 安装和运行

### 开发环境安装

#### 安装依赖
```bash
npm install
```

#### 开发模式
```bash
npm run dev
```
这会同时启动React开发服务器和Electron应用。

#### 启动GUI应用
```bash
npm run start
```

### 生产环境构建

#### 构建完整应用
```bash
npm run build
```

#### 构建特定平台
```bash
npm run build:win    # Windows
npm run build:mac    # macOS
npm run build:linux  # Linux
npm run build:all    # 所有平台
```

### 跨平台支持

> ⚠️ **注意**：目前主要针对Windows平台开发和测试。macOS和Linux版本虽然可以编译，但尚未进行完整测试。如果您需要在这些平台上使用，请自行编译尝试，并可能需要根据具体环境进行调整。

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
├── cli.js                 # 命令行接口入口
├── data-access.js         # 数据库访问层
├── logger.js              # 日志系统
├── registry.js            # Windows注册表操作
├── rspack.config.mjs      # Rspack配置
├── scripts/
│   └── build-cli.mjs     # CLI构建脚本
├── src/
│   ├── main.jsx           # React入口
│   ├── App.jsx            # 主应用组件
│   ├── App.css            # 应用样式
│   ├── index.css          # 全局样式
│   ├── components/        # React组件
│   │   ├── TodoForm.jsx   # 待办事项表单
│   │   ├── TodoList.jsx   # 待办事项列表
│   │   └── SoftwarePicker.jsx # 软件选择器
│   ├── hooks/             # React Hooks
│   │   └── useTodos.js    # 待办事项管理Hook
│   ├── types/             # TypeScript类型定义
│   └── styles/            # 组件样式
│       ├── TodoForm.css
│       ├── TodoList.css
│       ├── SoftwarePicker.css
│       └── TitleBar.css
├── public/
│   └── index.html         # HTML模板
├── cli-dist/              # 构建后的CLI程序目录
└── data/                  # 数据存储目录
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
