/**
 * 系统功能 IPC 处理器
 *
 * 包含杂项系统级 IPC：
 *   - open-log-file:          打开日志文件或日志目录
 *   - get-log-paths:          获取日志文件路径
 *   - is-dev:                 判断是否为开发版
 *   - get-app-version:        获取应用版本号
 *   - get-installed-software: 扫描已安装软件列表（PowerShell）
 *   - toggle-dev-tools:       切换开发者工具
 *   - open-external-url:      用系统默认浏览器打开外部链接
 */

const path = require('path');
const fs = require('fs');
const { ipcMain, app, shell } = require('electron');
const { execFile } = require('child_process');
const { logger, ipcLogger, getLogPaths } = require('../../../logger');
const { state } = require('../state');

/**
 * 通过 PowerShell 扫描 Windows 注册表获取已安装软件列表
 * 数据源：
 *   1. App Paths (可直接运行的 exe)
 *   2. HKLM Uninstall (系统级安装)
 *   3. HKCU Uninstall (用户级安装)
 * @returns {Promise<Array<{Name: string, Path: string, Source: string}>>}
 */
function scanInstalledSoftware() {
    return new Promise((resolve, reject) => {
        // 创建临时PowerShell脚本文件避免null字节问题
        const tempScriptPath = path.join(app.getPath('temp'), 'scan-software-temp.ps1');

        // 完整扫描策略 - 包含所有主要注册表源和文件系统源
        const psScript = `
$ErrorActionPreference='Stop'

function Fix-ChineseEncoding($text){
if(-not $text){return'Unknown'}
if($text -match '\\p{IsCJKUnifiedIdeographs}'){return $text}
try{
$bytes=[System.Text.Encoding]::UTF8.GetBytes($text)
$fixed=[System.Text.Encoding]::GetEncoding(936).GetString($bytes)
if($fixed.Length-gt 0 -and $fixed.Length -lt $text.Length*2){return $fixed}
}catch{$null=$null}
return $text}

$results=@()

# 1. App Paths - Directly launchable programs
$appPaths='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths'
if(Test-Path $appPaths){
Get-ChildItem $appPaths|ForEach-Object{
$exeName=$_.PSChildName;$exePath=$_.GetValue('')
if($exePath -and (Test-Path $exePath)){
$name=[System.IO.Path]::GetFileNameWithoutExtension($exeName)
if($name -notmatch '^(conhost|cmd|dllhost|rundll32|sihost|smss|csrss|wininit|services|lsass|svchost|fontdrv|spoolsv|taskhost|runtimebroker|startmenuexperiencehost|searchapp|shellexperiencehost|systemsettings|windowsinternal|securityhealth)$'){
$fixedName=Fix-ChineseEncoding $name
$results+=@{Name=$fixedName;Path=$exePath;Source='AppPaths'}
}
}
}
}

# 2. Uninstall registry - System and user installed programs
$uninstallPaths=@(
'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
)
foreach($up in $uninstallPaths){if(Test-Path $up){Get-ChildItem $up -ErrorAction SilentlyContinue|ForEach-Object{
$displayName=$_.GetValue('DisplayName');if($displayName){
$installPath=$_.GetValue('InstallLocation');$displayIcon=$_.GetValue('DisplayIcon');$exePath=$null
if($installPath -and (Test-Path $installPath)){
$mainExe=Get-ChildItem "$installPath\\*.exe" -ErrorAction SilentlyContinue|Select-Object -First 1
if($mainExe){$exePath=$mainExe.FullName}
}
if(-not $exePath -and $displayIcon){
$iconPath=$displayIcon -replace ',.*$',''
if($iconPath -and (Test-Path $iconPath)){$exePath=$iconPath}
}
if($displayName -and $exePath){
$fixedName=Fix-ChineseEncoding $displayName
$results+=@{Name=$fixedName;Path=$exePath;Source='Uninstall'}
}
}
}
}}

# 3. HKCU Uninstall - User-level installed programs
$userUninstall='HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
if(Test-Path $userUninstall){Get-ChildItem $userUninstall -ErrorAction SilentlyContinue|ForEach-Object{
$displayName=$_.GetValue('DisplayName');if($displayName){
$installPath=$_.GetValue('InstallLocation');$displayIcon=$_.GetValue('DisplayIcon');$exePath=$null
if($installPath -and (Test-Path $installPath)){
$mainExe=Get-ChildItem "$installPath\\*.exe" -ErrorAction SilentlyContinue|Select-Object -First 1
if($mainExe){$exePath=$mainExe.FullName}
}
if(-not $exePath -and $displayIcon){
$iconPath=$displayIcon -replace ',.*$',''
if($iconPath -and (Test-Path $iconPath)){$exePath=$iconPath}
}
if($displayName -and $exePath){
$fixedName=Fix-ChineseEncoding $displayName
$results+=@{Name=$fixedName;Path=$exePath;Source='UserInstall'}
}
}
}
}

# Dedup - Deduplicate by Path, keep first occurrence
$seen=@{}
$uniqueResults=$results|Where-Object{
if($seen[$_.Path]-eq $null){
$seen[$_.Path]=$true
return $true
}
return $false
}

$json=$uniqueResults|Sort-Object Name|ConvertTo-Json -Compress
[Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json))`;

        // 写入临时文件 (带 UTF-8 BOM, 确保 PowerShell 在中文 Windows 上正确识别编码)
        fs.writeFileSync(tempScriptPath, '\uFEFF' + psScript, 'utf8');

        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tempScriptPath],
            {
                timeout: 15000,
                maxBuffer: 5 * 1024 * 1024,
                windowsHide: true,
                encoding: 'buffer'
            },
            (error, stdout, stderr) => {
                // 清理临时文件
                try { fs.unlinkSync(tempScriptPath); } catch (e) { /* 忽略 */ }

                if (error) {
                    logger.error('获取已安装软件失败', { error: error.message, stderr: stderr?.toString() });
                    return reject(error);
                }
                try {
                    const stdoutStr = stdout.toString('latin1').trim();
                    const jsonStr = Buffer.from(stdoutStr, 'base64').toString('utf-8');
                    const data = JSON.parse(jsonStr);
                    resolve(Array.isArray(data) ? data : [data]);
                } catch (parseErr) {
                    logger.error('解析已安装软件列表失败', { error: parseErr.message, stdout: stdout.toString('latin1').slice(0, 500) });
                    reject(parseErr);
                }
            }
        );
    });
}

/**
 * 注册系统功能相关的 IPC 处理器
 */
function register() {
    // ── 打开日志文件或日志目录 ──
    ipcMain.handle('open-log-file', async (event, type = 'main') => {
        ipcLogger.incoming('open-log-file', { type });
        try {
            const logPaths = getLogPaths();
            let pathToOpen;

            if (type === 'error') {
                pathToOpen = logPaths.errorLogFile;
            } else if (type === 'dir') {
                pathToOpen = logPaths.logDir;
            } else {
                pathToOpen = logPaths.logFile;
            }

            // 确保是绝对路径
            pathToOpen = path.resolve(pathToOpen);
            logger.info('打开日志文件/目录', { type, path: pathToOpen, isAbsolute: path.isAbsolute(pathToOpen), exists: fs.existsSync(pathToOpen) });

            // 确保文件或目录存在
            if (!fs.existsSync(pathToOpen)) {
                if (type === 'dir') {
                    fs.mkdirSync(pathToOpen, { recursive: true });
                } else {
                    // 确保目录存在
                    const dir = path.dirname(pathToOpen);
                    if (!fs.existsSync(dir)) {
                        fs.mkdirSync(dir, { recursive: true });
                    }
                    fs.writeFileSync(pathToOpen, '', { encoding: 'utf8' });
                }
            }

            // 尝试使用 shell.openPath 打开
            let result;
            try {
                result = await shell.openPath(pathToOpen);
            } catch (openError) {
                logger.warn('shell.openPath 抛出异常，尝试其他方法', { openError: openError.message });
                // 尝试用 shell.showItemInFolder
                if (type !== 'dir') {
                    shell.showItemInFolder(pathToOpen);
                    return { success: true, path: pathToOpen };
                } else {
                    throw openError;
                }
            }

            if (result) {
                // openPath 返回非空字符串表示有错误
                logger.error('shell.openPath 返回错误', { result, path: pathToOpen });
                throw new Error(`无法打开文件: ${result}`);
            }

            return { success: true, path: pathToOpen };
        } catch (error) {
            logger.error('打开日志文件失败', {
                error: error.message,
                stack: error.stack
            });
            ipcLogger.error('open-log-file', error);
            // 返回错误信息，而不是抛出错误，让前端能正常接收
            return { success: false, error: error.message };
        }
    });

    // ── 获取日志文件路径 ──
    ipcMain.handle('get-log-paths', () => {
        ipcLogger.incoming('get-log-paths', null);
        try {
            return getLogPaths();
        } catch (error) {
            logger.error('获取日志路径失败', {
                error: error.message,
                stack: error.stack
            });
            ipcLogger.error('get-log-paths', error);
            throw error;
        }
    });

    // ── 判断是否为开发版 ──
    ipcMain.handle('is-dev', () => {
        return state.isDev;
    });

    // ── 获取应用版本号 ──
    ipcMain.handle('get-app-version', () => {
        return require('../../../package.json').version;
    });

    // ── 获取已安装软件列表 ──
    ipcMain.handle('get-installed-software', async () => {
        ipcLogger.incoming('get-installed-software', null);
        try {
            const list = await scanInstalledSoftware();
            logger.info('成功获取已安装软件列表', { count: list.length });
            return { success: true, list };
        } catch (error) {
            logger.error('获取已安装软件失败', { error: error.message });
            return { success: false, error: error.message, list: [] };
        }
    });

    // ── 切换开发者工具 ──
    ipcMain.handle('toggle-dev-tools', async () => {
        try {
            if (state.mainWindow && !state.mainWindow.isDestroyed()) {
                if (state.mainWindow.webContents.isDevToolsOpened()) {
                    state.mainWindow.webContents.closeDevTools();
                    logger.info('开发者工具已关闭');
                } else {
                    state.mainWindow.webContents.openDevTools();
                    logger.info('开发者工具已打开');
                }
                return { success: true };
            }
            return { success: false, error: '主窗口不存在' };
        } catch (error) {
            logger.error('切换开发者工具失败', { error: error.message });
            return { success: false, error: error.message };
        }
    });

    // ── 用系统默认浏览器打开外部链接 ──
    ipcMain.handle('open-external-url', async (event, url) => {
        try {
            if (!url || typeof url !== 'string') {
                return { success: false, error: '无效的 URL' };
            }
            // 仅允许 http/https 协议，防止任意协议注入
            if (!/^https?:\/\//i.test(url)) {
                logger.warn('拒绝打开非 http(s) 链接', { url });
                return { success: false, error: '仅支持 http/https 链接' };
            }
            await shell.openExternal(url);
            logger.info('已在默认浏览器打开链接', { url });
            return { success: true };
        } catch (error) {
            logger.error('打开外部链接失败', { url, error: error.message });
            return { success: false, error: error.message };
        }
    });
}

module.exports = { register };
