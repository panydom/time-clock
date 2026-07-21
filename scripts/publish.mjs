#!/usr/bin/env node
/**
 * 发布脚本
 *
 * 将 build:win 生成的安装包发布到 GitHub Release。
 *
 * 标准发布流程：
 *   1. npm run version   → standard-version 升级版本号 + commit + 打本地 tag
 *   2. npm run build:win → 构建并打包为 dist/TimeClock-Setup-x.y.z.exe
 *   3. npm run publish   → 本脚本：推送 tag + 创建/更新 GitHub Release
 *
 * 设计要点：
 *   - 用 spawnSync 传参数组，避免文件名空格的引号转义问题
 *   - 若 Release 已存在则补传资产并去掉草稿状态，可重复执行
 *   - 自动推送 standard-version 创建的本地 tag 到远程
 */

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const REPO = 'panydom/time-clock';

// ──────────────────────────────────────────────
// 1. 读取版本号
// ──────────────────────────────────────────────
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
const version = pkg.version;
const tag = `v${version}`;

// ──────────────────────────────────────────────
// 2. 确认构建产物存在
// ──────────────────────────────────────────────
const exePath = join(ROOT, `dist/TimeClock-Setup-${version}.exe`);
const blockmapPath = join(ROOT, `dist/TimeClock-Setup-${version}.exe.blockmap`);

if (!existsSync(exePath)) {
    console.error(`[ERROR] 找不到安装包: ${exePath}`);
    console.error('        请先运行: npm run build:win');
    process.exit(1);
}

const assets = [exePath];
if (existsSync(blockmapPath)) assets.push(blockmapPath);

function run(file, args) {
    console.log(`$ ${file} ${args.map(a => a.includes(' ') ? `"${a}"` : a).join(' ')}`);
    const r = spawnSync(file, args, { stdio: 'inherit', shell: false });
    if (r.status !== 0) throw new Error(`${file} 退出码 ${r.status}`);
    return r;
}

// ──────────────────────────────────────────────
// 从 CHANGELOG.md 中提取对应版本的更新说明
// ──────────────────────────────────────────────
function extractChangelog(version) {
    const changelogPath = join(ROOT, 'CHANGELOG.md');
    if (!existsSync(changelogPath)) return null;

    const content = readFileSync(changelogPath, 'utf-8');
    const lines = content.split('\n');

    // 匹配版本标题行，兼容以下格式：
    //   ### [0.0.13](https://...) (2026-07-20)
    //   ### [0.0.5-alpha.1](///...) (2026-07-16)
    //   ### 0.0.2 (2026-07-15)
    const versionHeaderRe = /^#{2,3}\s+\[?(\d+\.\d+\.\d+[^\s\]]*)\]?/;

    let startIdx = -1;
    let endIdx = lines.length;

    for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(versionHeaderRe);
        if (match) {
            if (match[1] === version) {
                startIdx = i + 1; // 版本标题行的下一行开始
            } else if (startIdx !== -1) {
                // 已找到目标版本，当前行是下一个版本的标题
                endIdx = i;
                break;
            }
        }
    }

    if (startIdx === -1) return null;

    return lines.slice(startIdx, endIdx).join('\n').trim();
}

const releaseNotes = extractChangelog(version);

// ──────────────────────────────────────────────
// 3. 推送 commit + tag 到远程（standard-version 已本地提交 + 打 tag）
// ──────────────────────────────────────────────
console.log('[INFO] 推送 tag 到远程仓库...');
try {
    run('git', ['push', '--follow-tags']);
} catch {
    console.warn('[WARN] git push 失败或已推送，继续执行...');
}

// ──────────────────────────────────────────────
// 4. 检查 Release 是否已存在
// ──────────────────────────────────────────────
let exists = false;
try {
    run('gh', ['release', 'view', tag, '--repo', REPO]);
    exists = true;
} catch {
    exists = false;
}

// ──────────────────────────────────────────────
// 5. 创建或更新 Release
// ──────────────────────────────────────────────
if (!exists) {
    console.log(`[INFO] 创建 Release ${tag}...`);
    const createArgs = [
        'release', 'create', tag,
        ...assets,
        '--repo', REPO,
        '--title', `TimeClock ${version}`,
    ];

    if (releaseNotes) {
        console.log('[INFO] 从 CHANGELOG.md 提取更新说明...');
        createArgs.push('--notes', releaseNotes);
    } else {
        console.warn('[WARN] CHANGELOG.md 中未找到版本记录，使用 GitHub 自动生成...');
        createArgs.push('--generate-notes');
    }

    run('gh', createArgs);
} else {
    console.log(`[INFO] Release ${tag} 已存在，上传资产...`);
    try {
        run('gh', ['release', 'upload', tag, ...assets, '--repo', REPO]);
    } catch {
        console.warn('[WARN] 上传失败（资产可能已存在），继续...');
    }
    const editArgs = ['release', 'edit', tag, '--draft=false', '--repo', REPO];
    if (releaseNotes) {
        editArgs.push('--notes', releaseNotes);
    }
    run('gh', editArgs);
}

console.log('═══════════════════════════════════════');
console.log('  ✅ 发布完成');
console.log(`  ${tag}: https://github.com/${REPO}/releases/tag/${tag}`);
console.log('═══════════════════════════════════════');
