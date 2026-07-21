const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

class DataAccess {
    constructor() {
        this.db = null;
        this.dbPath = null;
        this.SQL = null;
    }

    // 初始化数据库连接
    // @param {string} [dataDir] - 可选的自定义数据存储目录。
    //   如果传入，数据库将存储在此目录下（如 Electron 的 userData）。
    //   此目录在应用重装和卸载后均不会被删除，确保已有数据安全保留。
    //   如果未传入，自动选择：
    //     - CLI 单文件打包：exe 所在目录的 data/
    //     - 开发/桌面环境：当前工作目录的 data/
    async init(dataDir) {
        if (this.db) return this.db;

        // 初始化 SQL.js（支持从环境变量注入 WASM 二进制，用于 CLI 单文件打包）
        const initConfig = {};
        if (process.env.SQL_WASM_BASE64) {
            initConfig.wasmBinary = Buffer.from(process.env.SQL_WASM_BASE64, 'base64');
        }
        this.SQL = await initSqlJs(initConfig);

        // ── 确定数据目录 ──
        // 优先级：1) 传入的 dataDir  2) CLI 打包内置逻辑  3) 默认当前工作目录
        const finalDataDir = dataDir || (
            process.env.CLI_BUNDLED
                ? path.join(path.dirname(process.execPath), 'data')
                : path.join(process.cwd(), 'data')
        );

        if (!fs.existsSync(finalDataDir)) {
            fs.mkdirSync(finalDataDir, { recursive: true });
        }

        this.dbPath = path.join(finalDataDir, 'todos.db');

        // ── 平滑迁移 ──
        // 如果指定了新的 dataDir 且新路径无数据库，但旧位置有已有的数据库文件，
        // 自动将其复制到新位置，确保用户升级应用时已有数据不丢失。
        if (dataDir && !fs.existsSync(this.dbPath)) {
            // 检查多个可能的旧数据位置
            const possibleOldDirs = [];

            // 1) CLI 打包：exe 所在目录的 data/
            if (process.env.CLI_BUNDLED) {
                possibleOldDirs.push(path.join(path.dirname(process.execPath), 'data'));
            }

            // 2) 默认 CWD：当前工作目录的 data/
            possibleOldDirs.push(path.join(process.cwd(), 'data'));

            // 3) Electron 用户数据目录（v0.0.5 及之前版本）
            const appData = process.env.APPDATA || '';
            if (appData) {
                // 基于 productName
                possibleOldDirs.push(path.join(appData, 'TimeClock', 'data'));
                // 基于 appId
                possibleOldDirs.push(path.join(appData, 'com.yiliaoliao.timeclock', 'data'));
                // 开发环境 Electron 默认
                possibleOldDirs.push(path.join(appData, 'Electron', 'data'));
            }

            // 去重并检查每个旧路径
            const checked = new Set();
            for (const oldDir of possibleOldDirs) {
                const resolved = path.resolve(oldDir);
                if (checked.has(resolved)) continue;
                checked.add(resolved);

                const oldDbPath = path.join(resolved, 'todos.db');
                if (fs.existsSync(oldDbPath)) {
                    try {
                        fs.copyFileSync(oldDbPath, this.dbPath);
                        console.log('[DataAccess] 已从旧位置迁移数据库:', oldDbPath, '->', this.dbPath);
                        break; // 只迁移第一个找到的
                    } catch (err) {
                        console.error('[DataAccess] 数据库迁移失败:', err.message);
                    }
                }
            }
        }

        // 加载或创建数据库
        if (fs.existsSync(this.dbPath)) {
            const buffer = fs.readFileSync(this.dbPath);
            this.db = new this.SQL.Database(buffer);
            // 执行增量迁移（为新版添加缺失的列）
            this.migrate();
        } else {
            this.db = new this.SQL.Database();
            this.createTables();
            this.save();
        }
        
        return this.db;
    }

    createTables() {
        this.db.run(`
            CREATE TABLE IF NOT EXISTS todos (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                reminderTime TEXT,
                repeat TEXT,
                completed INTEGER DEFAULT 0,
                reminded INTEGER DEFAULT 0,
                createdAt TEXT,
                sortOrder INTEGER DEFAULT 0,
                pinned INTEGER DEFAULT 0,
                action TEXT
            );
        `);
        
        this.db.run(`
            CREATE INDEX IF NOT EXISTS idx_todos_sortOrder ON todos(sortOrder);
        `);
        
        this.db.run(`
            CREATE INDEX IF NOT EXISTS idx_todos_completed ON todos(completed);
        `);
    }

    // 保存数据库到文件
    save() {
        const data = this.db.export();
        const buffer = Buffer.from(data);
        fs.writeFileSync(this.dbPath, buffer);
    }

    // 获取所有待办事项
    getTodos() {
        const stmt = this.db.prepare('SELECT * FROM todos ORDER BY sortOrder ASC');
        const rows = [];
        while (stmt.step()) {
            rows.push(stmt.getAsObject());
        }
        stmt.free();
        return rows.map(row => this.rowToTodo(row));
    }

    // ========== 偏好设置操作 ==========
    
    // 获取偏好设置
    async getPreference(key) {
        if (!this.db) {
            throw new Error('数据库未初始化，请先调用 init()');
        }
        
        try {
            let stmt = this.db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='preferences'`);
            const tableExists = stmt.step();
            stmt.free();
            
            if (!tableExists) {
                return null;
            }
            
            stmt = this.db.prepare(`SELECT value FROM preferences WHERE key = ?`);
            stmt.bind([key]);
            
            let result = null;
            if (stmt.step()) {
                const row = stmt.getAsObject();
                try {
                    result = JSON.parse(row.value);
                } catch (e) {
                    result = row.value;
                }
            }
            stmt.free();
            return result;
        } catch (error) {
            console.error(`获取偏好设置失败 [${key}]:`, error.message);
            return null;
        }
    }

    // 更新偏好设置
    async updatePreference(key, value) {
        if (!this.db) {
            throw new Error('数据库未初始化，请先调用 init()');
        }
        
        try {
            // 写前同步：防止外部进程的写入被覆盖
            this._syncFromDisk();
            // 确保表存在
            let stmt = this.db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='preferences'`);
            const tableExists = stmt.step();
            stmt.free();
            
            if (!tableExists) {
                stmt = this.db.prepare(`
                    CREATE TABLE preferences (
                        key TEXT PRIMARY KEY,
                        value TEXT,
                        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                    )
                `);
                stmt.step();
                stmt.free();
            }
            
            // 序列化值
            const serializedValue = typeof value === 'string' ? value : JSON.stringify(value);
            
            // 插入或更新
            stmt = this.db.prepare(`
                INSERT OR REPLACE INTO preferences (key, value, updated_at)
                VALUES (?, ?, CURRENT_TIMESTAMP)
            `);
            stmt.bind([key, serializedValue]);
            stmt.step();
            stmt.free();
            
            this.save();
            return value;
        } catch (error) {
            console.error(`更新偏好设置失败 [${key}]:`, error.message);
            throw error;
        }
    }

    // 删除偏好设置
    async deletePreference(key) {
        if (!this.db) {
            throw new Error('数据库未初始化，请先调用 init()');
        }
        
        try {
            // 写前同步：防止外部进程的写入被覆盖
            this._syncFromDisk();
            const stmt = this.db.prepare(`DELETE FROM preferences WHERE key = ?`);
            stmt.bind([key]);
            stmt.step();
            const changes = this.db.getChanges();
            stmt.free();
            this.save();
            return changes > 0;
        } catch (error) {
            console.error(`删除偏好设置失败 [${key}]:`, error.message);
            throw error;
        }
    }

    // 根据ID获取待办事项
    getTodoById(id) {
        const stmt = this.db.prepare('SELECT * FROM todos WHERE id = ?');
        stmt.bind([id]);
        if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return this.rowToTodo(row);
        }
        stmt.free();
        return null;
    }

    // 添加待办事项
    addTodo(todo) {
        // 写前同步：防止 CLI 等外部进程的写入被覆盖
        this._syncFromDisk();
        // 不修改入参，自动生成缺失的 ID 和创建时间
        const enriched = {
            id: require('crypto').randomUUID(),
            createdAt: new Date().toISOString(),
            ...todo,
        };
        const row = this.todoToRow(enriched);
        this.db.run(`
            INSERT INTO todos (id, title, reminderTime, repeat, completed, reminded, createdAt, sortOrder, pinned, action)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [row.id, row.title, row.reminderTime, row.repeat, row.completed, row.reminded, row.createdAt, row.sortOrder, row.pinned, row.action]);
        
        this.save();
        return this.getTodoById(row.id);
    }

    // 更新待办事项
    updateTodo(id, updates) {
        // 写前同步：防止 CLI 等外部进程的写入被覆盖
        this._syncFromDisk();
        const fields = [];
        const values = [];
        
        if (updates.title !== undefined) {
            fields.push('title = ?');
            values.push(updates.title);
        }
        if (updates.reminderTime !== undefined) {
            fields.push('reminderTime = ?');
            values.push(updates.reminderTime instanceof Date
                ? updates.reminderTime.toISOString()
                : updates.reminderTime);
        }
        if (updates.repeat !== undefined) {
            fields.push('repeat = ?');
            values.push(updates.repeat);
        }
        if (updates.completed !== undefined) {
            fields.push('completed = ?');
            values.push(updates.completed ? 1 : 0);
        }
        if (updates.reminded !== undefined) {
            fields.push('reminded = ?');
            values.push(updates.reminded ? 1 : 0);
        }
        if (updates.sortOrder !== undefined) {
            fields.push('sortOrder = ?');
            values.push(updates.sortOrder);
        }
        if (updates.pinned !== undefined) {
            fields.push('pinned = ?');
            values.push(updates.pinned ? 1 : 0);
        }
        if (updates.action !== undefined) {
            fields.push('action = ?');
            values.push(typeof updates.action === 'string' ? updates.action : JSON.stringify(updates.action));
        }
        
        if (fields.length === 0) return this.getTodoById(id);
        
        values.push(id);
        this.db.run(`UPDATE todos SET ${fields.join(', ')} WHERE id = ?`, values);
        
        this.save();
        return this.getTodoById(id);
    }

    // 删除待办事项
    deleteTodo(id) {
        // 写前同步：防止 CLI 等外部进程的写入被覆盖
        this._syncFromDisk();
        this.db.run('DELETE FROM todos WHERE id = ?', [id]);
        this.save();
        return true;
    }

    // 批量替换待办事项（安全合并模式）
    // 使用 INSERT OR REPLACE 代替 DELETE + INSERT，
    // 保留外部进程（CLI）写入的、不在 newTodos 列表中的行，
    // 避免误判「DB 为空」时清空已有数据。
    replaceTodos(newTodos) {
        // 写前同步：确保内存状态与磁盘一致
        this._syncFromDisk();
        
        const stmt = this.db.prepare(`
            INSERT OR REPLACE INTO todos (id, title, reminderTime, repeat, completed, reminded, createdAt, sortOrder, pinned, action)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        for (const todo of newTodos) {
            const row = this.todoToRow(todo);
            stmt.run([row.id, row.title, row.reminderTime, row.repeat, row.completed, row.reminded, row.createdAt, row.sortOrder, row.pinned, row.action]);
        }
        stmt.free();
        
        this.save();
        return this.getTodos();
    }

    // 重新排序
    reorderTodos(orderedIds) {
        // 写前同步：防止 CLI 等外部进程的写入被覆盖
        this._syncFromDisk();
        const stmt = this.db.prepare('UPDATE todos SET sortOrder = ? WHERE id = ?');
        
        orderedIds.forEach((id, index) => {
            stmt.run([index, id]);
        });
        stmt.free();
        
        this.save();
        return this.getTodos();
    }

    // 数据库行转换为待办对象
    rowToTodo(row) {
        return {
            id: row.id,
            title: row.title,
            reminderTime: row.reminderTime,
            repeat: row.repeat,
            completed: row.completed === 1,
            reminded: row.reminded === 1,
            createdAt: row.createdAt,
            sortOrder: row.sortOrder,
            pinned: row.pinned === 1,
            action: row.action || null
        };
    }

    // 待办对象转换为数据库行
    // 注意：sql.js 不支持 Date 类型绑定，必须转为字符串
    todoToRow(todo) {
        return {
            id: todo.id,
            title: todo.title,
            reminderTime: todo.reminderTime instanceof Date
                ? todo.reminderTime.toISOString()
                : todo.reminderTime,
            repeat: todo.repeat,
            completed: todo.completed ? 1 : 0,
            reminded: todo.reminded ? 1 : 0,
            createdAt: todo.createdAt instanceof Date
                ? todo.createdAt.toISOString()
                : todo.createdAt,
            sortOrder: todo.sortOrder ?? 0,
            pinned: todo.pinned ? 1 : 0,
            action: todo.action ? (typeof todo.action === 'string' ? todo.action : JSON.stringify(todo.action)) : null
        };
    }

    // 从磁盘重新加载数据库（用于 CLI 修改后同步到 GUI 主进程）
    reload() {
        if (this.db && this.dbPath && fs.existsSync(this.dbPath)) {
            this.db.close();
            const buffer = fs.readFileSync(this.dbPath);
            this.db = new this.SQL.Database(buffer);
        }
    }

    // 写前同步：在每次写操作前从磁盘重新加载数据库
    // 确保内存状态与磁盘文件一致，避免外部进程（如 CLI）的写入
    // 被 GUI 的内存快照覆盖丢失。
    // 与 reload() 的区别：增加错误处理，重载失败时保持当前内存状态。
    _syncFromDisk() {
        if (!this.db || !this.dbPath || !fs.existsSync(this.dbPath)) {
            return;
        }
        try {
            this.db.close();
            const buffer = fs.readFileSync(this.dbPath);
            this.db = new this.SQL.Database(buffer);
        } catch (err) {
            // 重载失败时保持当前内存状态，避免写入操作完全中断
            console.error('[DataAccess] 写前同步失败，使用当前内存状态继续:', err.message);
        }
    }

    // ========== 数据库迁移 ==========
    // 在已有数据库上安全地添加新版所需的列，不影响已有数据
    migrate() {
        const columns = this.getTableColumns('todos');

        // v0.0.9: 添加 action 列（定时执行动作）
        if (!columns.includes('action')) {
            this.db.run('ALTER TABLE todos ADD COLUMN action TEXT');
            this.save();
        }
    }

    // 获取指定表的列名列表
    getTableColumns(tableName) {
        const stmt = this.db.prepare(`PRAGMA table_info(${tableName})`);
        const columns = [];
        while (stmt.step()) {
            const row = stmt.getAsObject();
            columns.push(row.name);
        }
        stmt.free();
        return columns;
    }

    // 关闭数据库连接
    close() {
        if (this.db) {
            this.save();
            this.db.close();
            this.db = null;
        }
    }
}

// 导出单例
module.exports = new DataAccess();