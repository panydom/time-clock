#!/usr/bin/env node

const dataAccess = require('./data-access');
const { program } = require('commander');
const { getRegistryDataDir } = require('./registry');

// CLI命令定义
program
    .name('time-clock')
    .description('待办事项提醒应用 - 命令行接口')
    .version(require('./package.json').version)
    .helpOption('-h, --help', '显示帮助信息')
    .addHelpCommand('help [command]', '显示指定命令的帮助信息');

// 初始化数据库的辅助函数
async function initDB() {
    // 开发环境（node cli.js）：直接使用默认数据目录（项目根目录下的 data/），
    //   与开发版 GUI（main.js 中 state.isDev 分支）保持一致。
    //   此时不读注册表，避免在装过正式版的机器上污染/误读正式版数据。
    // 正式环境（CLI 打包 exe，CLI_BUNDLED=true）：优先使用注册表中的数据目录，
    //   与正式版 GUI 共享同一个数据库。
    if (process.env.CLI_BUNDLED) {
        const registryPath = getRegistryDataDir();
        if (registryPath) {
            // 注册表路径是 GUI 写入的完整路径（含 /data），直接使用
            await dataAccess.init(registryPath);
            return;
        }
    }
    // 无注册表配置或开发环境，使用默认行为（CWD/data）
    await dataAccess.init();
}

// 列出所有待办事项
program.command('list')
    .description('列出所有待办事项')
    .option('-a, --all', '显示所有待办（包括已完成的）')
    .option('-c, --completed', '只显示已完成的待办')
    .option('-p, --pending', '只显示未完成的待办（默认）')
    .action(async (options) => {
        await initDB();
        const todos = dataAccess.getTodos();
        let filtered = todos;

        if (options.completed) {
            filtered = todos.filter(t => t.completed);
        } else if (!options.all) {
            filtered = todos.filter(t => !t.completed);
        }

        if (filtered.length === 0) {
            console.log('没有找到待办事项');
            return;
        }

        console.log('\n待办事项列表：');
        console.log('─'.repeat(60));
        filtered.forEach((todo, index) => {
            const status = todo.completed ? '✓' : '○';
            const pin = todo.pinned ? '📌' : ' ';

            console.log(`${status} ${pin} [${index + 1}] ${todo.title}`);
            console.log(`   ID: ${todo.id}`);
            if (todo.reminderTime) {
                const timeStr = new Date(todo.reminderTime).toLocaleString('zh-CN');
                const repeatStr = todo.repeat ? ` 🔁 ${todo.repeat}` : '';
                console.log(`   提醒: ${timeStr}${repeatStr}`);
            }
            if (todo.action) {
                try {
                    const a = typeof todo.action === 'string' ? JSON.parse(todo.action) : todo.action;
                    const labels = { open: '打开', command: '命令', script: '脚本', close: '关闭' };
                    const shellLabels = { cmd: 'CMD', powershell: 'PowerShell', gitbash: 'Git Bash', wsl: 'WSL' };
                    let actionStr = `${labels[a.type] || a.type} → ${a.target.slice(0, 60)}${a.target.length > 60 ? '...' : ''}`;
                    if (a.shell) actionStr += ` [${shellLabels[a.shell] || a.shell}]`;
                    if (a.showWindow) actionStr += ' (窗口)';
                    if (a.shellPath) actionStr += ` 路径:${a.shellPath}`;
                    if (a.wslDistro) actionStr += ` 发行版:${a.wslDistro}`;
                    console.log(`   动作: ${actionStr}`);
                } catch {
                    console.log(`   动作: 已配置（解析失败）`);
                }
            }
        });
        console.log('─'.repeat(60));
        console.log(`总计: ${filtered.length} 个待办事项\n`);
    });

// 添加待办事项
program.command('add <title>')
    .description('添加新的待办事项')
    .option('-t, --time <time>', '提醒时间 (格式: YYYY-MM-DD HH:mm 或 "tomorrow 9:00" 或 YYYY-MM-DDTHH:mm)')
    .option('-r, --repeat <interval>', '重复周期 (minutely, hourly, daily, weekly, monthly, quarterly, yearly, weekdays)')
    .option('-p, --pin', '置顶待办')
    .option('-a, --action <json>', '提醒时执行的动作。支持四种类型: open(打开文件/程序/URL), command(运行命令), script(运行脚本), close(关闭进程)。JSON示例: {"type":"open","target":"notepad.exe"} / {"type":"command","target":"shutdown /s /t 60","shell":"cmd"} / {"type":"command","target":"Get-Process","shell":"powershell","showWindow":true} / {"type":"script","target":"echo hello\npause","shell":"cmd","scriptSource":"content","showWindow":true} / {"type":"script","target":"C:\\scripts\\test.bat","shell":"cmd","scriptSource":"file"} / {"type":"script","target":"Get-Process\nStop-Service -Name spooler","shell":"powershell","scriptSource":"content"} / {"type":"script","target":"ls -la\necho done","shell":"gitbash","scriptSource":"content","showWindow":true} / {"type":"script","target":"df -h","shell":"wsl","wslDistro":"Ubuntu","scriptSource":"content"} / {"type":"close","target":"notepad.exe"}。可选字段: shell(cmd/powershell/gitbash/wsl), showWindow(true/false), shellPath(Git Bash路径), wslDistro(WSL发行版名), scriptSource(content/file)')
    .action(async (title, options) => {
        await initDB();

        // 诊断：输出 options 对象的所有字段，排查 Commander 解析问题
        console.log(`[调试] options 所有字段:`, JSON.stringify(options));

        // 从 Commander 的 options 或原始 process.argv 中获取 --time 值
        // 某些环境下 Commander 可能无法正确解析 -t/--time 短 flag
        const rawTime = options.time !== undefined ? options.time : extractTimeFromArgv();
        const reminderTime = parseTime(rawTime);

        let action = null;
        if (options.action) {
            try {
                action = JSON.parse(options.action);
            } catch {
                console.error(`错误: --action 参数必须是有效的 JSON 字符串`);
                process.exit(1);
            }
        }

        const todo = {
            title: title,
            reminderTime: reminderTime,
            repeat: options.repeat || null,
            completed: false,
            reminded: false,
            sortOrder: 0,
            pinned: options.pin || false,
            action: action ? JSON.stringify(action) : null
        };

        // 处理排序：将现有待办的sortOrder都+1
        const existingTodos = dataAccess.getTodos();
        for (const t of existingTodos) {
            await dataAccess.updateTodo(t.id, { sortOrder: (t.sortOrder ?? 0) + 1 });
        }

        const newTodo = await dataAccess.addTodo(todo);

        console.log(`✓ 已添加待办: "${newTodo.title}"`);
        console.log(`  时间参数: "${rawTime || ''}"`);
        console.log(`  提醒时间: ${newTodo.reminderTime ? new Date(newTodo.reminderTime).toLocaleString('zh-CN') : '(未设置)'}`);
        if (newTodo.repeat) {
            console.log(`  重复周期: ${newTodo.repeat}`);
        }
    });

// 完成待办事项
program.command('complete <id>')
    .description('标记待办事项为已完成')
    .action(async (id) => {
        await initDB();
        const todo = dataAccess.getTodoById(id);
        if (!todo) {
            console.error(`错误: 找不到ID为 ${id} 的待办事项`);
            process.exit(1);
        }

        await dataAccess.updateTodo(id, { completed: true });
        console.log(`✓ 已完成: "${todo.title}"`);
    });

// 取消完成待办事项
program.command('uncomplete <id>')
    .description('标记待办事项为未完成')
    .action(async (id) => {
        await initDB();
        const todo = dataAccess.getTodoById(id);
        if (!todo) {
            console.error(`错误: 找不到ID为 ${id} 的待办事项`);
            process.exit(1);
        }

        await dataAccess.updateTodo(id, { completed: false });
        console.log(`✓ 已重新激活: "${todo.title}"`);
    });

// 删除待办事项
program.command('delete <id>')
    .description('删除待办事项')
    .action(async (id) => {
        await initDB();
        const todo = dataAccess.getTodoById(id);
        if (!todo) {
            console.error(`错误: 找不到ID为 ${id} 的待办事项`);
            process.exit(1);
        }

        await dataAccess.deleteTodo(id);
        console.log(`✓ 已删除: "${todo.title}"`);
    });

// 更新待办事项
program.command('update <id>')
    .description('更新待办事项')
    .option('-t, --title <title>', '新的标题')
    .option('-m, --time <time>', '新的提醒时间')
    .option('-r, --repeat <interval>', '新的重复周期 (minutely, hourly, daily, weekly, monthly, quarterly, yearly, weekdays)')
    .option('-p, --pin', '置顶待办')
    .option('-u, --unpin', '取消置顶')
    .option('-a, --action <json>', '提醒时执行的动作。支持四种类型: open(打开文件/程序/URL), command(运行命令), script(运行脚本), close(关闭进程)。JSON示例: {"type":"open","target":"notepad.exe"} / {"type":"command","target":"shutdown /s /t 60","shell":"cmd"} / {"type":"command","target":"Get-Process","shell":"powershell","showWindow":true} / {"type":"script","target":"echo hello\npause","shell":"cmd","scriptSource":"content","showWindow":true} / {"type":"script","target":"C:\\scripts\\test.bat","shell":"cmd","scriptSource":"file"} / {"type":"script","target":"Get-Process\nStop-Service -Name spooler","shell":"powershell","scriptSource":"content"} / {"type":"script","target":"ls -la\necho done","shell":"gitbash","scriptSource":"content","showWindow":true} / {"type":"script","target":"df -h","shell":"wsl","wslDistro":"Ubuntu","scriptSource":"content"} / {"type":"close","target":"notepad.exe"}。可选字段: shell(cmd/powershell/gitbash/wsl), showWindow(true/false), shellPath(Git Bash路径), wslDistro(WSL发行版名), scriptSource(content/file)。使用 --no-action 清除动作配置')
    .action(async (id, options) => {
        await initDB();
        const todo = dataAccess.getTodoById(id);
        if (!todo) {
            console.error(`错误: 找不到ID为 ${id} 的待办事项`);
            process.exit(1);
        }

        const updates = {};
        if (options.title) updates.title = options.title;
        if (options.time) updates.reminderTime = parseTime(options.time);
        if (options.repeat) updates.repeat = options.repeat;
        if (options.pin) updates.pinned = true;
        if (options.unpin) updates.pinned = false;
        // Commander: --no-action 将 action 设为 false，--action <json> 设为字符串
        if (options.action === false) {
            updates.action = null;
        } else if (typeof options.action === 'string') {
            try {
                const parsed = JSON.parse(options.action);
                updates.action = JSON.stringify(parsed);
            } catch {
                console.error(`错误: --action 参数必须是有效的 JSON 字符串`);
                process.exit(1);
            }
        }

        const updated = await dataAccess.updateTodo(id, updates);
        console.log(`✓ 已更新: "${updated.title}"`);
    });

// 显示待办详情
program.command('show <id>')
    .description('显示待办事项详情')
    .action(async (id) => {
        await initDB();
        const todo = dataAccess.getTodoById(id);
        if (!todo) {
            console.error(`错误: 找不到ID为 ${id} 的待办事项`);
            process.exit(1);
        }

        console.log('\n待办详情：');
        console.log('─'.repeat(60));
        console.log(`ID:          ${todo.id}`);
        console.log(`标题:        ${todo.title}`);
        console.log(`状态:        ${todo.completed ? '已完成' : '进行中'}`);
        console.log(`置顶:        ${todo.pinned ? '是' : '否'}`);
        if (todo.reminderTime) {
            console.log(`提醒时间:    ${new Date(todo.reminderTime).toLocaleString('zh-CN')}`);
        }        if (todo.repeat) {
            console.log(`  重复周期:    ${todo.repeat}`);
        }
        if (todo.action) {
            try {
                const a = typeof todo.action === 'string' ? JSON.parse(todo.action) : todo.action;
                const labels = { open: '打开', command: '命令', script: '脚本', close: '关闭' };
                const shellLabels = { cmd: 'CMD', powershell: 'PowerShell', gitbash: 'Git Bash', wsl: 'WSL' };
                let actionStr = `${labels[a.type] || a.type} → ${a.target.slice(0, 60)}${a.target.length > 60 ? '...' : ''}`;
                if (a.shell) actionStr += ` [${shellLabels[a.shell] || a.shell}]`;
                if (a.showWindow) actionStr += ' (新窗口)';
                if (a.shellPath) actionStr += ` 路径:${a.shellPath}`;
                if (a.wslDistro) actionStr += ` 发行版:${a.wslDistro}`;
                console.log(`  定时动作:    ${actionStr}`);
            } catch {
                console.log(`  定时动作:    已配置（解析失败）`);
            }
        }
        console.log(`  创建时间:    ${new Date(todo.createdAt).toLocaleString('zh-CN')}`);
        console.log('─'.repeat(60));
    });

// 搜索待办事项
program.command('search <keyword>')
    .description('搜索待办事项')
    .option('-a, --all', '在所有待办中搜索（包括已完成的）')
    .action(async (keyword, options) => {
        await initDB();
        const todos = dataAccess.getTodos();
        const q = keyword.toLowerCase();

        let results = todos.filter(t =>
            t.title && typeof t.title === 'string' &&
            t.title.toLowerCase().includes(q)
        );

        if (!options.all) {
            results = results.filter(t => !t.completed);
        }

        if (results.length === 0) {
            console.log(`未找到包含 "${keyword}" 的待办事项`);
            return;
        }

        console.log(`\n搜索 "${keyword}" 结果（共 ${results.length} 项）：`);
        console.log('─'.repeat(60));
        results.forEach((todo, index) => {
            const status = todo.completed ? '✓' : '○';
            const pin = todo.pinned ? '📌' : ' ';
            const reminder = todo.reminderTime ? ` 🕐 ${new Date(todo.reminderTime).toLocaleString('zh-CN')}` : '';
            const repeat = todo.repeat ? ` 🔁 ${todo.repeat}` : '';

            console.log(`${status} ${pin} [${index + 1}] ${todo.title}${reminder}${repeat}`);
            console.log(`   ID: ${todo.id}`);
        });
        console.log('─'.repeat(60));
    });

// 统计待办事项
program.command('stats')
    .description('显示待办事项统计信息')
    .action(async () => {
        await initDB();
        const todos = dataAccess.getTodos();
        const total = todos.length;
        const completed = todos.filter(t => t.completed).length;
        const pending = total - completed;
        const pinned = todos.filter(t => t.pinned).length;
        const withReminder = todos.filter(t => t.reminderTime).length;
        const withRepeat = todos.filter(t => t.repeat).length;
        const overdue = todos.filter(t => !t.completed && t.reminderTime && new Date(t.reminderTime) < new Date() && !t.repeat).length;
        const completionRate = total > 0 ? ((completed / total) * 100).toFixed(1) : '0.0';

        console.log('\n待办事项统计');
        console.log('═'.repeat(60));
        console.log(`  总计:        ${total} 项`);
        console.log(`  ├─ 已完成:    ${completed} 项`);
        console.log(`  ├─ 未完成:    ${pending} 项`);
        console.log(`  ├─ 已过期:    ${overdue} 项`);
        console.log(`  └─ 完成率:    ${completionRate}%`);
        console.log('');
        console.log(`  置顶:        ${pinned} 项`);
        console.log(`  设置提醒:    ${withReminder} 项`);
        console.log(`  重复任务:    ${withRepeat} 项`);
        console.log('─'.repeat(60));
    });

// 清空已完成待办
program.command('clear-completed')
    .description('删除所有已完成的待办事项')
    .action(async () => {
        await initDB();
        const todos = dataAccess.getTodos();
        const completed = todos.filter(t => t.completed);

        if (completed.length === 0) {
            console.log('没有已完成的待办事项');
            return;
        }

        for (const todo of completed) {
            await dataAccess.deleteTodo(todo.id);
        }

        console.log(`✓ 已删除 ${completed.length} 个已完成的待办事项`);
    });

// 从原始命令行参数中手动提取 --time 值（兼容 Commander 无法解析 -t 短 flag 的环境）
function extractTimeFromArgv() {
    const args = process.argv;
    for (let i = 2; i < args.length; i++) {
        // -t "2026-07-23T00:00:00" 或 --time "2026-07-23T00:00:00"
        if ((args[i] === '-t' || args[i] === '--time') && args[i + 1] && !args[i + 1].startsWith('-')) {
            return args[i + 1];
        }
        // --time=2026-07-23T00:00:00
        if (args[i].startsWith('--time=')) {
            return args[i].slice('--time='.length);
        }
        // -t2026-07-23T00:00:00 (连写格式，排除 --time) 
        if (args[i].startsWith('-t') && args[i].length > 2 && !args[i].startsWith('--')) {
            return args[i].slice(2);
        }
    }
    return undefined;
}

// 解析时间字符串
// 支持格式: YYYY-MM-DD HH:mm, YYYY-MM-DDTHH:mm, "tomorrow 9:00" 等
// 如果时间无效，则默认使用当前时间
function parseTime(timeStr) {
    if (!timeStr) return null;

    let normalized = timeStr.trim();

    // 简单解析，支持 "tomorrow 9:00" 格式
    if (normalized.toLowerCase().startsWith('tomorrow')) {
        const match = normalized.match(/(\d{1,2}):(\d{2})/);
        if (match) {
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            tomorrow.setHours(parseInt(match[1]), parseInt(match[2]), 0, 0);
            return tomorrow.toISOString();
        }
    }

    // 将 "YYYY-MM-DD HH:mm" 格式转为标准 ISO 格式
    // new Date("2026-07-23 12:00") 在 Node.js 中无法正确解析
    normalized = normalized.replace(' ', 'T');

    const parsed = new Date(normalized);
    if (!isNaN(parsed.getTime())) {
        return parsed.toISOString();
    }

    // 无效时间，默认使用当前时间
    console.warn(`警告: 无法解析时间格式 "${timeStr}"，将使用当前时间作为提醒时间`);
    return new Date().toISOString();
}

// 解析命令行参数
program.parse();

// 如果没有提供命令，显示帮助
const noArgs = !process.argv.slice(2).length;
if (noArgs) {
    program.outputHelp();
}

// 关闭数据库连接
process.on('exit', () => {
    dataAccess.close();
});