# 待办事项提醒应用

一个基于 Electron + React 的桌面应用，用于管理待办事项和设置提醒。**支持在提醒时间自动执行命令和脚本**，兼容 CMD、PowerShell、Git Bash、WSL 等多种命令行环境。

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

### ⚡ 定时命令与脚本执行（核心亮点）

> 提醒时间到达时，不仅能通知你，还能**自动执行命令或脚本**，支持多种命令行环境。

- 💻 **运行命令** - 在提醒时间自动运行单条或多条命令
- 📜 **运行脚本** - 支持直接输入脚本内容或选择脚本文件执行
- 🖥️ **多环境支持** - 可选择 CMD、PowerShell、Git Bash、WSL 作为执行环境
- 🪟 **窗口模式** - 可选择在新窗口中执行（查看输出）或后台静默执行
- 🔧 **环境持久化** - Git Bash 路径可持久化保存，无需重复配置
- 🐧 **WSL 发行版选择** - 支持 WSL 多发行版环境，可选择指定发行版执行
- 📂 **文件/程序打开** - 自动打开文件、程序或网址
- 🔒 **进程关闭** - 自动关闭指定进程
- 🔄 **重复执行** - 支持周期性自动任务执行

### 命令行功能
- 💻 **完整的 CLI 支持** - 通过命令行管理所有待办事项，可配合 AI 工具用自然语言进行管理
- ⚡ **批处理操作** - 支持批量操作和脚本集成
- 📝 **格式化输出** - 支持多种显示格式和过滤选项
- 🔧 **灵活配置** - 支持各种参数配置和选项

## 技术栈

- **Electron** - 桌面应用框架
- **React 19** - UI 框架
- **Rspack** - 快速的打包工具
- **Node.js** - 后端运行时
- **Commander.js** - CLI 命令行解析
- **SQLite** - 本地数据存储

---

## 定时命令与脚本执行

TimeClock 支持在提醒时间到达时自动执行各种任务。这是本应用的核心亮点功能，让待办事项不仅是提醒，更能**自动化执行**。

### 支持的执行类型

| 类型 | 说明 | 示例 |
|------|------|------|
| 📂 **open** | 打开文件、程序或网址 | 打开浏览器访问邮箱、启动 Outlook |
| 💻 **command** | 运行单条或多条命令 | `shutdown /s /t 60`、`cleanmgr` |
| 📜 **script** | 运行脚本（内容或文件） | 多行 BAT/PS1/SH 脚本 |
| 🛑 **close** | 关闭指定进程 | 关闭 chrome.exe |

### 多命令行环境支持

运行命令和脚本时，可以选择以下执行环境：

| 环境 | 说明 | 脚本扩展名 |
|------|------|-----------|
| **CMD** | Windows 默认命令行 | `.bat` |
| **PowerShell** | Windows PowerShell | `.ps1` |
| **Git Bash** | Git for Windows 自带的 Bash | `.sh` |
| **WSL** | Windows Subsystem for Linux | `.sh` |

每种环境使用各自的语法和工具链执行命令/脚本。例如：
- 选 CMD → 使用 `cmd.exe` 执行
- 选 PowerShell → 使用 `powershell.exe` 执行
- 选 Git Bash → 使用 `bash.exe` 执行（路径可持久化保存）
- 选 WSL → 使用 `wsl.exe` 执行（可选择具体发行版）

### 运行命令 (command)

在提醒时间运行自定义命令。可选择后台静默执行或在新窗口中执行。

```bash
# CMD 命令 - 后台执行
time-clock-cli.exe add "系统清理" --time "22:00" \
  --action '{"type":"command","target":"cleanmgr","shell":"cmd"}'

# PowerShell 命令 - 新窗口执行
time-clock-cli.exe add "查看进程" --time "9:00" \
  --action '{"type":"command","target":"Get-Process","shell":"powershell","showWindow":true}'

# Git Bash 命令
time-clock-cli.exe add "列出文件" --time "9:00" \
  --action '{"type":"command","target":"ls -la","shell":"gitbash","showWindow":true,"shellPath":"C:\\Program Files\\Git\\bin\\bash.exe"}'

# WSL 命令 - 指定 Ubuntu 发行版
time-clock-cli.exe add "检查磁盘" --time "14:00" \
  --action '{"type":"command","target":"df -h","shell":"wsl","wslDistro":"Ubuntu","showWindow":true}'
```

**可选字段**：
- `shell` - 执行环境：`cmd`（默认）、`powershell`、`gitbash`、`wsl`
- `showWindow` - 是否在新窗口中执行（`true`/`false`）
- `shellPath` - Git Bash 的 `bash.exe` 路径（仅 gitbash，留空自动检测）
- `wslDistro` - WSL 发行版名称（仅 wsl，留空使用默认发行版）

### 运行脚本 (script)

支持两种脚本输入方式：

1. **脚本内容** - 直接输入多行脚本内容，应用自动创建临时文件并执行
2. **脚本文件** - 选择已有的脚本文件（.bat / .ps1 / .sh）

脚本会使用所选环境对应的解释器执行：

```bash
# CMD 批处理脚本 - 内容模式
time-clock-cli.exe add "备份任务" --time "2:00" \
  --action '{"type":"script","target":"echo start\nxcopy C:\\data D:\\backup /E /I /Y\necho done","shell":"cmd","scriptSource":"content","showWindow":true}'

# PowerShell 脚本 - 内容模式
time-clock-cli.exe add "系统检查" --time "9:00" \
  --action '{"type":"script","target":"Get-Process | Sort-Object CPU -Descending | Select-Object -First 10\nWrite-Host Done","shell":"powershell","scriptSource":"content","showWindow":true}'

# Git Bash 脚本 - 内容模式
time-clock-cli.exe add "日志清理" --time "3:00" \
  --action '{"type":"script","target":"find /var/log -name \"*.log\" -mtime +7 -delete\necho cleanup done","shell":"gitbash","scriptSource":"content","showWindow":true}'

# WSL 脚本 - 指定发行版
time-clock-cli.exe add "系统更新" --time "3:00" \
  --action '{"type":"script","target":"sudo apt update\nsudo apt upgrade -y","shell":"wsl","wslDistro":"Ubuntu","scriptSource":"content","showWindow":true}'

# 脚本文件模式
time-clock-cli.exe add "执行维护脚本" --time "2:00" \
  --action '{"type":"script","target":"C:\\scripts\\maintenance.ps1","shell":"powershell","scriptSource":"file"}'
```

**可选字段**（在 command 字段基础上新增）：
- `scriptSource` - 脚本来源：`content`（内联内容）或 `file`（文件路径）

### GUI 操作方式

在待办事项表单中：

1. 展开「定时执行动作」区域
2. 选择动作类型：
   - 📂 打开文件/程序/URL
   - 💻 运行命令
   - 📜 运行脚本
3. 选择执行环境（CMD / PowerShell / Git Bash / WSL）
4. 勾选「在新窗口中执行」可在弹出的终端窗口中查看输出
5. 如选 Git Bash，可指定 `bash.exe` 路径（自动保存，下次自动填充）
6. 如选 WSL，可选择具体的发行版
7. 点击 ▶️ 按钮可立即测试执行

### 打开文件、程序或网址 (open)

```bash
# 打开本地文件
time-clock-cli.exe add "查看报告" --time "9:00" \
  --action '{"type":"open","target":"C:\\Users\\User\\Documents\\report.pdf"}'

# 打开应用程序
time-clock-cli.exe add "启动开发工具" --time "9:00" \
  --action '{"type":"open","target":"code"}'

# 打开网址
time-clock-cli.exe add "查看邮件" --time "8:30" \
  --action '{"type":"open","target":"https://mail.google.com"}'
```

### 关闭进程 (close)

```bash
time-clock-cli.exe add "关闭浏览器" --time "23:00" \
  --action '{"type":"close","target":"chrome.exe"}'
```

### 高级配置示例

#### 工作日自动任务
```bash
# 工作日早上启动工作环境
time-clock-cli.exe add "启动工作环境" --time "8:30" --repeat weekdays \
  --action '{"type":"open","target":"C:\\Program Files\\Microsoft Office\\Office16\\OUTLOOK.EXE"}'

# 每天用 PowerShell 备份数据（新窗口执行）
time-clock-cli.exe add "数据备份" --time "23:30" --repeat daily \
  --action '{"type":"script","target":"$src = \"C:\\data\"\n$dst = \"D:\\backup\\$(Get-Date -Format yyyyMMdd)\"\nCopy-Item -Path $src -Destination $dst -Recurse -Force\nWrite-Host \"Backup complete\"","shell":"powershell","scriptSource":"content","showWindow":true}'
```

#### 周期性系统维护
```bash
# 每周用 WSL 清理日志
time-clock-cli.exe add "日志清理" --time "3:00" --repeat weekly \
  --action '{"type":"script","target":"find /var/log -name \"*.gz\" -delete\necho cleanup done","shell":"wsl","wslDistro":"Ubuntu","scriptSource":"content"}'

# 每月磁盘整理
time-clock-cli.exe add "磁盘整理" --time "2:00" --repeat monthly \
  --action '{"type":"command","target":"defrag C: /U /V","shell":"cmd"}'
```

### 执行时机

定时任务会在以下情况下触发：
- 应用启动时，检查所有到期的任务
- 系统定时检查（每分钟）
- 重复任务的周期到达时

### 注意事项

1. **权限要求**：某些系统命令可能需要管理员权限
2. **路径格式**：JSON 中 Windows 路径使用双反斜杠 `\\`
3. **进程名称**：关闭进程时需要使用准确的进程名称（包含 .exe 扩展名）
4. **Git Bash 路径**：如自动检测失败，可在 GUI 中手动指定 `bash.exe` 路径（会持久化保存）
5. **WSL 发行版**：如未选择，将使用 `wsl --setdefault` 设置的默认发行版
6. **脚本临时文件**：内联脚本内容模式会在系统临时目录创建临时文件，执行完毕后自动清理

---

## 命令行接口 (CLI)

TimeClock 提供完整的命令行接口，方便批处理和脚本集成。

### CLI 位置和使用方式

**已安装版本**：CLI 程序位于安装目录下的 `time-clock-cli.exe`，可以直接运行：
```bash
# Windows 安装目录示例
cd "C:\Program Files\TimeClock"
time-clock-cli.exe --help
```

> 🤖 **AI 集成提示**：可以将 CLI 程序路径添加到系统 PATH，或通过 AI 助手在安装目录中调用 CLI 命令，实现自然语言操控待办事项管理。例如："帮我添加一个明天下午 3 点的会议提醒"

**源代码开发版本**：在源代码目录中可以通过 npm 脚本使用：
```bash
cd time-clock
npm run cli -- --help
```

### CLI 命令参考

| 命令 | 语法 | 说明 | 示例 |
|------|------|------|------|
| **list** | `list [选项]` | 列出待办事项 | `time-clock-cli.exe list` |
| | `--all` | 显示所有待办（包括已完成的） | `time-clock-cli.exe list --all` |
| | `--completed` | 只显示已完成的待办 | `time-clock-cli.exe list --completed` |
| | `--pending` | 只显示未完成的待办（默认） | `time-clock-cli.exe list --pending` |
| **add** | `add <标题> [选项]` | 添加新的待办事项 | `time-clock-cli.exe add "新任务"` |
| | `--time <时间>` | 设置提醒时间 | `time-clock-cli.exe add "会议" --time "2024-12-25 14:00"` |
| | `--repeat <周期>` | 设置重复周期 | `time-clock-cli.exe add "打卡" --repeat daily` |
| | `--pin` | 置顶待办 | `time-clock-cli.exe add "紧急" --pin` |
| | `--action <JSON>` | 设置自动执行动作 | 见上方命令/脚本示例 |
| **complete** | `complete <ID>` | 标记待办为已完成 | `time-clock-cli.exe complete 123` |
| **uncomplete** | `uncomplete <ID>` | 重新激活待办 | `time-clock-cli.exe uncomplete 123` |
| **delete** | `delete <ID>` | 删除待办事项 | `time-clock-cli.exe delete 123` |
| **update** | `update <ID> [选项]` | 更新待办事项 | `time-clock-cli.exe update 123 --title "新标题"` |
| | `--title <标题>` | 更新标题 | `time-clock-cli.exe update 123 --title "新标题"` |
| | `--time <时间>` | 更新提醒时间 | `time-clock-cli.exe update 123 --time "15:00"` |
| | `--repeat <周期>` | 更新重复周期 | `time-clock-cli.exe update 123 --repeat weekly` |
| | `--action <JSON>` | 更新执行动作 | 见上方命令/脚本示例 |
| **show** | `show <ID>` | 显示待办详情 | `time-clock-cli.exe show 123` |
| **search** | `search <关键词> [选项]` | 搜索待办事项 | `time-clock-cli.exe search "会议"` |
| | `--all` | 在所有待办中搜索 | `time-clock-cli.exe search "会议" --all` |
| **stats** | `stats` | 显示统计信息 | `time-clock-cli.exe stats` |
| **clear-completed** | `clear-completed` | 清空已完成的待办 | `time-clock-cli.exe clear-completed` |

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

---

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
这会同时启动 React 开发服务器和 Electron 应用。

#### 启动 GUI 应用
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

> ⚠️ **注意**：目前主要针对 Windows 平台开发和测试。macOS 和 Linux 版本虽然可以编译，但尚未进行完整测试。命令执行功能（CMD、PowerShell、Git Bash、WSL）为 Windows 专属特性。

---

## 项目结构

```
├── main.js                 # Electron 主进程入口
├── preload.js             # 进程间通信桥接
├── cli.js                 # 命令行接口入口
├── data-access.js         # 数据库访问层（SQLite）
├── logger.js              # 日志系统
├── registry.js            # Windows 注册表操作
├── rspack.config.mjs      # Rspack 配置
├── scripts/
│   └── build-cli.mjs     # CLI 构建脚本
├── src/
│   ├── main.jsx           # React 入口
│   ├── App.jsx            # 主应用组件
│   ├── App.css            # 应用样式
│   ├── index.css          # 全局样式
│   ├── main/              # 主进程模块
│   │   ├── state.js       # 共享状态与路径常量
│   │   ├── actions.js     # 定时动作执行（命令/脚本/打开/关闭）
│   │   ├── reminder.js     # 提醒系统
│   │   ├── tray.js         # 系统托盘
│   │   ├── overlay.js      # 浮层提醒
│   │   └── ipc/            # IPC 处理器
│   │       ├── action-ipc.js  # 动作相关（测试、文件选择、WSL、Shell偏好）
│   │       ├── todo-ipc.js    # 待办 CRUD
│   │       └── update-ipc.js  # 更新系统
│   ├── components/        # React 组件
│   │   ├── TodoForm.jsx   # 待办事项表单（含动作配置）
│   │   ├── TodoList.jsx   # 待办事项列表
│   │   └── SoftwarePicker.jsx # 软件选择器
│   ├── hooks/             # React Hooks
│   ├── services/          # 服务层（更新等）
│   ├── types/             # TypeScript 类型定义
│   └── styles/            # 组件样式
├── public/
│   └── index.html         # HTML 模板
├── cli-dist/              # 构建后的 CLI 程序目录
└── data/                  # 数据存储目录（SQLite）
```

## 数据存储

待办事项数据存储在本地 SQLite 数据库中，位于 `data/` 目录下。应用偏好设置（如 Git Bash 路径）也持久化存储在数据库的 `preferences` 表中。

## 注意事项

- 提醒时间必须是未来的时间
- 系统通知需要操作系统支持
- 应用需要在后台运行才能接收提醒
- 命令和脚本执行功能为 Windows 专属

## 许可证

ISC
