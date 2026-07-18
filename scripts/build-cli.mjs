#!/usr/bin/env node
/**
 * CLI 构建脚本
 * 
 * 将 cli.js 及其所有依赖打包为独立的 Windows exe 可执行文件。
 * sql.js 的 WASM 二进制以 base64 内嵌，无需外部文件。
 * 
 * 工作流程：
 *   1. 用 esbuild 将所有 JS 依赖打包为单个 CJS 文件
 *   2. 通过 define 注入 sql.js 的 WASM base64（避免运行时寻找 wasm 文件）
 *   3. 用 Node.js SEA（Single Executable Application）编译为 exe
 * 
 * 产物： cli-dist/time-clock-cli.exe （完全自包含）
 */

import * as esbuild from 'esbuild';
import { readFileSync, existsSync, mkdirSync, writeFileSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'cli-dist');

// ──────────────────────────────────────────────
// 1. 读取 sql.js WASM 文件并 base64 编码
// ──────────────────────────────────────────────
const wasmPath = join(ROOT, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
if (!existsSync(wasmPath)) {
    console.error(`[ERROR] sql.js WASM 文件未找到: ${wasmPath}`);
    console.error('        请确保已安装依赖: npm install');
    process.exit(1);
}

const wasmBase64 = readFileSync(wasmPath).toString('base64');
console.log(`[INFO] 已读取 WASM 文件 (${(wasmBase64.length * 3 / 4 / 1024).toFixed(1)} KB base64)`);

// ──────────────────────────────────────────────
// 2. 创建打包入口（注入 WASM + CLI 打包标志）
// ──────────────────────────────────────────────
const entryContent = `// ── CLI 入口（由 build-cli.mjs 自动生成）──
// 内嵌 sql.js WASM 二进制，让 data-access.js 无需在运行时加载外部 wasm 文件
process.env.SQL_WASM_BASE64 = ${JSON.stringify(wasmBase64)};
// 标记为 CLI 打包环境，数据目录使用 exe 所在路径
process.env.CLI_BUNDLED = 'true';
require('${join(ROOT, 'cli.js').replace(/\\/g, '/')}');
`;

// 在 DIST 中生成入口文件
if (!existsSync(DIST)) mkdirSync(DIST, { recursive: true });
const entryFile = join(DIST, '_entry.cjs');
writeFileSync(entryFile, entryContent, 'utf-8');

console.log('[INFO] 已生成打包入口文件');

// ──────────────────────────────────────────────
// 3. 用 esbuild 打包所有 JS 依赖
// ──────────────────────────────────────────────
console.log('[INFO] 开始 esbuild 打包...');

try {
    await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        outfile: join(DIST, 'bundle.js'),
        platform: 'node',
        target: 'node' + process.version.slice(1).split('.').slice(0, 2).join('.'),
        format: 'cjs',
        external: [
            'fs', 'path', 'crypto', 'os', 'util', 'assert',
            'stream', 'events', 'buffer', 'string_decoder',
            'child_process',
        ],
        legalComments: 'none',
        logLevel: 'info',
    });

    console.log('[INFO] esbuild 打包完成');
} catch (err) {
    console.error('[ERROR] esbuild 打包失败:', err.message);
    process.exit(1);
}

// ──────────────────────────────────────────────
// 4. 用 Node.js SEA 编译为独立 exe
// ──────────────────────────────────────────────
const bundleFile = join(DIST, 'bundle.js');
const exeOut = join(DIST, 'time-clock-cli.exe');
const seaConfigFile = join(DIST, 'sea-config.json');
const seaBlobFile = join(DIST, 'sea-prep.blob');

console.log('[INFO] 开始 Node.js SEA 编译...');

try {
    // 4a. 生成 sea-config.json
    const seaConfig = {
        main: bundleFile,
        output: seaBlobFile,
        disableExperimentalSEAWarning: true,
    };
    writeFileSync(seaConfigFile, JSON.stringify(seaConfig, null, 2), 'utf-8');
    console.log('[INFO] 已生成 sea-config.json');

    // 4b. 生成 SEA blob
    execSync(`node --experimental-sea-config "${seaConfigFile}"`, { stdio: 'inherit' });
    console.log('[INFO] 已生成 SEA blob');

    // 4c. 复制 Node.js 可执行文件
    const nodeExe = process.execPath;
    copyFileSync(nodeExe, exeOut);
    console.log(`[INFO] 已复制 Node.js 可执行文件: ${nodeExe}`);

    // 4d. 验证 postject 可用，然后注入 SEA blob
    // postject 用于将 SEA blob 注入到复制的 node.exe 中
    try {
        execSync(`npx --yes postject --help`, { stdio: 'pipe' });
    } catch {
        console.error('[ERROR] postject 不可用，请运行: npm install');
        process.exit(1);
    }
    // 尝试移除 node.exe 的数字签名，方便 postject 注入
    // （非必须：postject --sentinel-fuse 可处理已签名的 exe）
    try {
        execSync(`signtool remove /s "${exeOut}"`, { stdio: 'pipe' });
    } catch {
        // signtool 在大多数开发机上不可用（需要 Windows SDK）
        // postject 的 --sentinel-fuse 已兼容签名 exe，不影响后续注入
    }

    // 4e. 注入 SEA blob 到 exe
    execSync(`npx postject "${exeOut}" NODE_SEA_BLOB "${seaBlobFile}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`, { stdio: 'inherit' });
    console.log('[INFO] 已注入 SEA blob 到 exe');
} catch (err) {
    console.error('[ERROR] Node.js SEA 编译失败:', err.message);
    process.exit(1);
}

// 如果编译失败，提前退出
if (!existsSync(exeOut)) {
    console.error('[ERROR] 产物未找到，编译可能失败');
    process.exit(1);
}

// ──────────────────────────────────────────────
// 5. 清理临时文件
// ──────────────────────────────────────────────
try {
    const fs = await import('fs/promises');
    await fs.unlink(entryFile);
    await fs.unlink(bundleFile);
    await fs.unlink(seaConfigFile);
    await fs.unlink(seaBlobFile);
    console.log('[INFO] 临时文件已清理');
} catch {
    // 清理失败不影响产物
}

// ──────────────────────────────────────────────
// 6. 输出结果
// ──────────────────────────────────────────────
const size = readFileSync(exeOut).length;
console.log('═══════════════════════════════════════');
console.log(`  ✅ CLI 编译成功`);
console.log(`  输出: ${exeOut}`);
console.log(`  大小: ${(size / 1024 / 1024).toFixed(2)} MB`);
console.log('═══════════════════════════════════════');
