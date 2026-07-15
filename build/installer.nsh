; ── TimeClock NSIS Installer 扩展脚本 ──
; 将 CLI 可执行文件从 resources 复制到安装根目录
; 以便用户可以直接在命令行中使用 time-clock-cli

!macro customInstall
    DetailPrint "部署 CLI 命令行工具..."

    ; 从 resources 复制 CLI exe 到安装根目录
    IfFileExists "$INSTDIR\resources\cli\time-clock-cli.exe" 0 +2
        CopyFiles /SILENT "$INSTDIR\resources\cli\time-clock-cli.exe" "$INSTDIR\"

    ; 复制 sql.js WASM 文件（兜底，正常情况下 CLI exe 已内置）
    IfFileExists "$INSTDIR\resources\cli\sql-wasm.wasm" 0 +2
        CopyFiles /SILENT "$INSTDIR\resources\cli\sql-wasm.wasm" "$INSTDIR\"

    ; 删除旧的 bat 脚本（如果存在）
    IfFileExists "$INSTDIR\time-clock.bat" 0 +2
        Delete "$INSTDIR\time-clock.bat"

    DetailPrint "CLI 命令行工具部署完成"
!macroend

!macro customUnInstall
    ; 卸载时清理 CLI exe
    IfFileExists "$INSTDIR\time-clock-cli.exe" 0 +2
        Delete "$INSTDIR\time-clock-cli.exe"
    IfFileExists "$INSTDIR\sql-wasm.wasm" 0 +2
        Delete "$INSTDIR\sql-wasm.wasm"
!macroend
