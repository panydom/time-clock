/**
 * Windows 注册表工具（读取/写入数据目录路径）
 *
 * 安装程序（NSIS）将用户选择的完整数据路径（含 \data 子目录）写入注册表
 * HKCU\Software\TimeClock\DataPath。
 * 此模块提供统一的读取/写入接口，供 main.js（GUI）和 cli.js 使用。
 * 
 * 约定：
 *   - 注册表中可能存储完整路径（含 \data）或基目录（不含 \data），
 *     取决于是由安装程序写入还是由 setRegistryDataDir() 写入。
 *   - getRegistryDataDir() 会自动检测并追加 \data（如尚未包含）。
 *   - setRegistryDataDir() 存入时自动剥离末尾的 \data，保持与安装程序
 *     相同的格式（基目录），避免混淆。
 * 
 * 在非 Windows 系统上，这些函数静默返回 null/无操作。
 */

const { execSync } = require('child_process');
const path = require('path');
const os = require('os');

const REG_KEY = 'HKCU\\Software\\TimeClock';
const REG_VALUE = 'DataPath';

/**
 * 从 Windows 注册表读取数据目录路径（含 /data 子目录，与 data-access.js 的约定一致）
 * @returns {string|null} 注册表中的路径 + /data，如果不可用则返回 null
 */
function getRegistryDataDir() {
    if (os.platform() !== 'win32') {
        return null;
    }

    try {
        const output = execSync(
            `reg query "${REG_KEY}" /v "${REG_VALUE}"`,
            { encoding: 'utf8', timeout: 3000, stdio: ['pipe', 'pipe', 'pipe'] }
        );

        // reg query 输出格式:
        // HKEY_CURRENT_USER\Software\TimeClock
        //     DataPath    REG_SZ    C:\Users\xxx\AppData\Roaming\TimeClock
        // 使用正则提取 REG_SZ/REG_EXPAND_SZ 后面的所有内容作为路径
        for (const line of output.split(/\r?\n/)) {
            const match = line.trim().match(
                new RegExp(`^${REG_VALUE}\\s+REG_\\w+\\s+(.+)$`)
            );
            if (match) {
                const dirFromReg = match[1].trim();

                // 智能追加 /data：
                // - 安装程序写入的路径已包含 \data（例如 $APPDATA\TimeClock\data）
                // - setRegistryDataDir() 写入的路径不包含 \data（例如 $APPDATA\TimeClock）
                // - 两种情况都要兼容，避免路径变成 ...\data\data
                const lastSegment = path.basename(dirFromReg);
                if (lastSegment === 'data') {
                    // 注册表已包含 /data，直接使用
                    return dirFromReg;
                }
                // 注册表不包含 /data，追加
                return path.join(dirFromReg, 'data');
            }
        }

        return null;
    } catch {
        // 注册表项不存在或 reg 命令不可用
        return null;
    }
}

/**
 * 将数据基目录路径写入 Windows 注册表（不含 /data，由 getRegistryDataDir 自动追加）
 * @param {string} dataDir - 包含 /data 的完整数据目录路径
 * @returns {boolean} 是否写入成功
 */
function setRegistryDataDir(dataDir) {
    if (os.platform() !== 'win32') {
        return false;
    }

    try {
        // 从完整路径中取出基目录（去掉尾部的 /data）
        // 这样注册表中存储的是基目录，与安装程序写入的路径格式一致
        const dirParts = dataDir.split(path.sep);
        let baseDir = dataDir;
        if (dirParts[dirParts.length - 1] === 'data') {
            baseDir = dirParts.slice(0, -1).join(path.sep);
        }

        execSync(
            `reg add "${REG_KEY}" /v "${REG_VALUE}" /t REG_SZ /d "${baseDir}" /f`,
            { encoding: 'utf8', timeout: 3000, stdio: ['pipe', 'pipe', 'pipe'] }
        );
        return true;
    } catch {
        return false;
    }
}

/**
 * 检查注册表中是否有数据目录
 * @returns {boolean}
 */
function hasRegistryDataDir() {
    return getRegistryDataDir() !== null;
}

module.exports = {
    getRegistryDataDir,
    setRegistryDataDir,
    hasRegistryDataDir,
};
