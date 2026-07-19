const winston = require('winston');
const path = require('path');
const fs = require('fs');

let logger;
let logDir;
let logFile;
let errorLogFile;

// 检查是否在 asar 打包环境中
function isAsarEnvironment() {
    return __dirname.includes('app.asar');
}

// 动态设置日志目录并初始化 logger
function initLogger(appPath = null) {
    let appDir;
    
    if (appPath) {
        // 如果传入了路径（如 app.getPath('userData')），使用传入的路径
        appDir = appPath;
    } else if (isAsarEnvironment()) {
        // 在 asar 打包环境中，不能写入 asar 内部
        // 尝试使用 exe 所在目录
        appDir = path.dirname(process.execPath);
    } else if (process.mainModule && process.mainModule.filename) {
        // 获取主程序所在目录
        appDir = path.dirname(process.mainModule.filename);
    } else if (__dirname) {
        // 使用 __dirname（logger.js 所在目录）
        appDir = __dirname;
    } else {
        // 备用方案：使用当前工作目录
        appDir = process.cwd();
    }

    // 确保 appDir 是绝对路径
    appDir = path.resolve(appDir);
    logDir = path.resolve(appDir, 'logs');

    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }

    logFile = path.resolve(logDir, 'time-clock.log');
    errorLogFile = path.resolve(logDir, 'time-clock-error.log');

    // 确保日志文件存在，如果不存在则创建空文件
    [logFile, errorLogFile].forEach(file => {
        if (!fs.existsSync(file)) {
            fs.writeFileSync(file, '', { encoding: 'utf8' });
        }
    });

    // 自定义日志格式
    const customFormat = winston.format.combine(
        winston.format.timestamp({
            format: 'YYYY-MM-DD HH:mm:ss.SSS'
        }),
        winston.format.errors({ stack: true }),
        winston.format.splat(),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
            const metaString = Object.keys(meta).length > 0 
                ? ` ${JSON.stringify(meta)}` 
                : '';
            return `[${timestamp}] ${level.toUpperCase()}: ${message}${metaString}`;
        })
    );

    // 创建logger实例
    logger = winston.createLogger({
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        format: customFormat,
        defaultMeta: { service: 'time-clock-app' },
        transports: [
            // 写入所有日志到主文件
            new winston.transports.File({ 
                filename: logFile,
                maxsize: 10 * 1024 * 1024, // 10MB
                maxFiles: 5,
            }),
            // 错误级别及以上写入错误文件
            new winston.transports.File({ 
                filename: errorLogFile, 
                level: 'error',
                maxsize: 10 * 1024 * 1024, // 10MB
                maxFiles: 3,
            }),
        ],
    });

    // 如果不是生产环境，也输出到控制台
    if (process.env.NODE_ENV !== 'production') {
        logger.add(new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        }));
    }

    // 将winston实例保存到realLogger，使导出的logger可以转发调用
    realLogger = logger;

    // 添加应用启动日志
    logger.info('=== 待办事项提醒应用启动 ===', {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        electronVersion: process.versions.electron,
        chromeVersion: process.versions.chrome,
        logPath: logFile
    });

    // 进程异常捕获
    process.on('uncaughtException', (error) => {
        if (realLogger) {
            realLogger.error('未捕获的异常:', { 
                message: error.message, 
                stack: error.stack,
                name: error.name 
            });
        }
    });

    process.on('unhandledRejection', (reason, promise) => {
        if (realLogger) {
            realLogger.error('未处理的Promise拒绝:', { 
                reason: reason instanceof Error ? reason.message : reason,
                promise: promise 
            });
        }
    });
}

// 真实的winston logger实例（初始化前为null）
let realLogger = null;

// 创建一个日志方法转发器，确保在initLogger之前调用不会出错
const createLogWrapper = (methodName) => {
    return function(...args) {
        // 如果realLogger已经初始化且有对应方法，则调用真实方法
        if (realLogger && typeof realLogger[methodName] === 'function') {
            return realLogger[methodName].apply(realLogger, args);
        }
        // 否则静默返回（开发环境中可能会有console输出用于调试）
        if (process.env.NODE_ENV === 'development') {
            console.log(`[${methodName.toUpperCase()}] (logger未初始化)`, ...args);
        }
    };
};

// 创建一个临时logger对象，所有方法都会在logger初始化后转发到真实方法
const exportedLogger = {
    info: createLogWrapper('info'),
    debug: createLogWrapper('debug'), 
    warn: createLogWrapper('warn'),
    error: createLogWrapper('error'),
};

// 在全局logger变量中保存引用，便于内部使用
logger = exportedLogger;

// 辅助函数：获取调用者信息
function getCallerInfo() {
    const stack = new Error().stack.split('\n');
    // 跳过 logger.js 自身的调用栈
    const callerLine = stack[3] || stack[2] || '';
    return callerLine.trim();
}

// IPC日志记录器（专门用于记录IPC通信）
const ipcLogger = {
    incoming: (channel, data) => {
        if (realLogger) {
            realLogger.debug(`IPC接收: ${channel}`, { 
                data: typeof data === 'object' ? JSON.stringify(data) : data,
                caller: getCallerInfo()
            });
        }
    },
    
    outgoing: (channel, data) => {
        if (realLogger) {
            realLogger.debug(`IPC发送: ${channel}`, { 
                data: typeof data === 'object' ? JSON.stringify(data) : data,
                caller: getCallerInfo()
            });
        }
    },
    
    error: (channel, error) => {
        if (realLogger) {
            realLogger.error(`IPC错误: ${channel}`, { 
                message: error.message, 
                stack: error.stack,
                caller: getCallerInfo()
            });
        }
    }
};

// 待办事项操作日志记录器
const todoLogger = {
    add: (todoData, result) => {
        if (realLogger) {
            realLogger.info('添加待办事项', {
                title: todoData.title,
                reminderTime: todoData.reminderTime,
                repeat: todoData.repeat,
                result: result ? '成功' : '失败',
                todoId: result?.id,
                caller: getCallerInfo()
            });
        }
    },
    
    delete: (id, success) => {
        if (realLogger) {
            realLogger.info('删除待办事项', {
                todoId: id,
                result: success ? '成功' : '失败',
                caller: getCallerInfo()
            });
        }
    },
    
    update: (id, updates, result) => {
        if (realLogger) {
            realLogger.info('更新待办事项', {
                todoId: id,
                updates: JSON.stringify(updates),
                result: result ? '成功' : '失败',
                caller: getCallerInfo()
            });
        }
    },
    
    get: (count) => {
        if (realLogger) {
            realLogger.debug('获取待办事项列表', {
                count: count,
                caller: getCallerInfo()
            });
        }
    },
    
    error: (operation, error, todoData = null) => {
        if (realLogger) {
            realLogger.error(`待办事项操作失败: ${operation}`, {
                operation,
                error: error.message,
                stack: error.stack,
                todoData: todoData ? JSON.stringify(todoData) : null,
                caller: getCallerInfo()
            });
        }
    }
};

// 获取日志文件路径
function getLogPaths() {
    return {
        logDir,
        logFile,
        errorLogFile
    };
}

// 导出
module.exports = {
    initLogger,
    logger: exportedLogger,
    ipcLogger,
    todoLogger,
    getCallerInfo,
    getLogPaths
};
