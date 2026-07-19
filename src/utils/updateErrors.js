/**
 * 更新系统错误处理和错误码定义
 */

/**
 * 更新系统错误类型定义
 */
const ErrorTypes = {
    NETWORK_ERROR: 'NETWORK_ERROR',
    API_ERROR: 'API_ERROR', 
    DOWNLOAD_ERROR: 'DOWNLOAD_ERROR',
    INSTALL_ERROR: 'INSTALL_ERROR',
    VERSION_ERROR: 'VERSION_ERROR',
    PERMISSION_ERROR: 'PERMISSION_ERROR',
    DISK_SPACE_ERROR: 'DISK_SPACE_ERROR',
    VALIDATION_ERROR: 'VALIDATION_ERROR',
    UNKNOWN_ERROR: 'UNKNOWN_ERROR'
};

/**
 * 更新系统错误类
 */
class UpdateError extends Error {
    constructor(type, message, originalError = null, context = {}) {
        super(message);
        this.name = 'UpdateError';
        this.type = type;
        this.originalError = originalError;
        this.context = context;
        this.timestamp = new Date().toISOString();
        
        // 保留原始错误的堆栈
        if (originalError && originalError.stack) {
            this.stack = `${this.stack}\nCaused by: ${originalError.stack}`;
        }
    }
}

/**
 * 错误处理器
 */
class ErrorHandler {
    constructor(logger) {
        this.logger = logger;
    }

    /**
     * 处理网络错误
     */
    handleNetworkError(error, context = {}) {
        const errorInfo = {
            type: ErrorTypes.NETWORK_ERROR,
            message: this.getErrorMessage(error),
            context: {
                url: context.url,
                method: context.method,
                timestamp: new Date().toISOString()
            }
        };

        this.logger.error('网络错误', {
            error: error.message,
            context: errorInfo.context
        });

        return new UpdateError(
            ErrorTypes.NETWORK_ERROR,
            `网络连接失败: ${errorInfo.message}`,
            error,
            errorInfo.context
        );
    }

    /**
     * 处理 GitHub API 错误
     */
    handleApiError(error, context = {}) {
        const errorInfo = this.parseApiError(error);
        
        this.logger.error('API 错误', {
            statusCode: errorInfo.statusCode,
            message: errorInfo.message,
            context
        });

        return new UpdateError(
            ErrorTypes.API_ERROR,
            `GitHub API 错误: ${errorInfo.message}`,
            error,
            { ...context, statusCode: errorInfo.statusCode }
        );
    }

    /**
     * 处理下载错误
     */
    handleDownloadError(error, context = {}) {
        const errorInfo = {
            type: ErrorTypes.DOWNLOAD_ERROR,
            message: this.getErrorMessage(error),
            context: {
                url: context.url,
                filePath: context.filePath,
                downloadedBytes: context.downloadedBytes || 0,
                totalBytes: context.totalBytes || 0
            }
        };

        this.logger.error('下载错误', {
            error: error.message,
            context: errorInfo.context
        });

        return new UpdateError(
            ErrorTypes.DOWNLOAD_ERROR,
            `下载失败: ${errorInfo.message}`,
            error,
            errorInfo.context
        );
    }

    /**
     * 处理安装错误
     */
    handleInstallError(error, context = {}) {
        const errorInfo = {
            type: ErrorTypes.INSTALL_ERROR,
            message: this.getErrorMessage(error),
            context: {
                installerPath: context.installerPath,
                exitCode: context.exitCode,
                stdout: context.stdout,
                stderr: context.stderr
            }
        };

        this.logger.error('安装错误', {
            error: error.message,
            context: errorInfo.context
        });

        return new UpdateError(
            ErrorTypes.INSTALL_ERROR,
            `安装失败: ${errorInfo.message}`,
            error,
            errorInfo.context
        );
    }

    /**
     * 处理版本错误
     */
    handleVersionError(error, context = {}) {
        const errorInfo = {
            type: ErrorTypes.VERSION_ERROR,
            message: this.getErrorMessage(error),
            context: {
                currentVersion: context.currentVersion,
                targetVersion: context.targetVersion,
                reason: context.reason
            }
        };

        this.logger.error('版本错误', {
            error: error.message,
            context: errorInfo.context
        });

        return new UpdateError(
            ErrorTypes.VERSION_ERROR,
            `版本处理失败: ${errorInfo.message}`,
            error,
            errorInfo.context
        );
    }

    /**
     * 处理权限错误
     */
    handlePermissionError(error, context = {}) {
        const errorInfo = {
            type: ErrorTypes.PERMISSION_ERROR,
            message: this.getErrorMessage(error),
            context: {
                operation: context.operation,
                path: context.path,
                required: context.required
            }
        };

        this.logger.error('权限错误', {
            error: error.message,
            context: errorInfo.context
        });

        return new UpdateError(
            ErrorTypes.PERMISSION_ERROR,
            `权限不足: ${errorInfo.message}`,
            error,
            errorInfo.context
        );
    }

    /**
     * 处理磁盘空间错误
     */
    handleDiskSpaceError(requiredBytes, availableBytes, context = {}) {
        const errorInfo = {
            type: ErrorTypes.DISK_SPACE_ERROR,
            message: `所需空间: ${this.formatBytes(requiredBytes)}, 可用空间: ${this.formatBytes(availableBytes)}`,
            context: {
                requiredBytes,
                availableBytes,
                path: context.path
            }
        };

        this.logger.error('磁盘空间不足', errorInfo.context);

        return new UpdateError(
            ErrorTypes.DISK_SPACE_ERROR,
            `磁盘空间不足: ${errorInfo.message}`,
            null,
            errorInfo.context
        );
    }

    /**
     * 处理验证错误
     */
    handleValidationError(error, context = {}) {
        const errorInfo = {
            type: ErrorTypes.VALIDATION_ERROR,
            message: this.getErrorMessage(error),
            context: {
                validation: context.validation,
                data: context.data
            }
        };

        this.logger.error('验证错误', {
            error: error.message,
            context: errorInfo.context
        });

        return new UpdateError(
            ErrorTypes.VALIDATION_ERROR,
            `数据验证失败: ${errorInfo.message}`,
            error,
            errorInfo.context
        );
    }

    /**
     * 处理未知错误
     */
    handleUnknownError(error, context = {}) {
        this.logger.error('未知错误', {
            error: error.message,
            stack: error.stack,
            context
        });

        return new UpdateError(
            ErrorTypes.UNKNOWN_ERROR,
            `未知错误: ${error.message}`,
            error,
            context
        );
    }

    /**
     * 统一错误处理入口
     */
    handleError(error, context = {}) {
        if (error instanceof UpdateError) {
            return error; // 已经是自定义错误，直接返回
        }

        // 根据错误类型路由到具体的处理器
        if (this.isNetworkError(error)) {
            return this.handleNetworkError(error, context);
        } else if (this.isApiError(error)) {
            return this.handleApiError(error, context);
        } else if (this.isPermissionError(error)) {
            return this.handlePermissionError(error, context);
        } else {
            return this.handleUnknownError(error, context);
        }
    }

    /**
     * 解析错误消息
     */
    getErrorMessage(error) {
        if (!error) return '未知错误';
        
        if (typeof error === 'string') {
            return error;
        }
        
        if (error.message) {
            return error.message;
        }
        
        return String(error);
    }

    /**
     * 解析 API 错误
     */
    parseApiError(error) {
        if (error.message.includes('404')) {
            return {
                statusCode: 404,
                message: '资源未找到'
            };
        }
        
        if (error.message.includes('403')) {
            return {
                statusCode: 403,
                message: '访问被拒绝（可能达到 API 限制）'
            };
        }
        
        if (error.message.includes('401')) {
            return {
                statusCode: 401,
                message: '认证失败'
            };
        }
        
        if (error.message.includes('timeout')) {
            return {
                statusCode: 408,
                message: '请求超时'
            };
        }
        
        return {
            statusCode: 0,
            message: this.getErrorMessage(error)
        };
    }

    /**
     * 错误类型检查
     */
    isNetworkError(error) {
        if (!error || !error.message) return false;
        const networkKeywords = [
            'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 
            'network', 'connection', 'timeout', 'dns'
        ];
        return networkKeywords.some(keyword => 
            error.message.toLowerCase().includes(keyword.toLowerCase())
        );
    }

    isApiError(error) {
        if (!error || !error.message) return false;
        return /\b(4\d{2}|5\d{2})\b/.test(error.message);
    }

    isPermissionError(error) {
        if (!error || !error.message) return false;
        const permissionKeywords = ['permission', 'access', 'denied', 'EPERM', 'EACCES'];
        return permissionKeywords.some(keyword =>
            error.message.toLowerCase().includes(keyword.toLowerCase())
        );
    }

    /**
     * 格式化字节数
     */
    formatBytes(bytes) {
        if (bytes === 0) return '0 B';
        
        const units = ['B', 'KB', 'MB', 'GB'];
        const exp = Math.floor(Math.log(bytes) / Math.log(1024));
        const size = bytes / Math.pow(1024, exp);
        
        return `${size.toFixed(1)} ${units[exp]}`;
    }

    /**
     * 获取用户友好的错误消息
     */
    getFriendlyErrorMessage(error) {
        if (error instanceof UpdateError) {
            switch (error.type) {
                case ErrorTypes.NETWORK_ERROR:
                    return '网络连接失败，请检查网络设置后重试';
                case ErrorTypes.API_ERROR:
                    return '无法连接到更新服务器，请稍后重试';
                case ErrorTypes.DOWNLOAD_ERROR:
                    return '下载更新失败，请检查网络连接';
                case ErrorTypes.INSTALL_ERROR:
                    return '安装更新失败，请检查权限设置';
                case ErrorTypes.PERMISSION_ERROR:
                    return '权限不足，请以管理员身份运行应用';
                case ErrorTypes.DISK_SPACE_ERROR:
                    return '磁盘空间不足，请清理磁盘后重试';
                case ErrorTypes.VERSION_ERROR:
                    return '版本信息错误，请联系技术支持';
                default:
                    return '更新失败，请稍后重试';
            }
        }
        
        return '更新过程中出现错误，请稍后重试';
    }
}

module.exports = {
    ErrorTypes,
    UpdateError,
    ErrorHandler
};