; ── TimeClock NSIS Installer 扩展脚本 ──
; 将 CLI 可执行文件从 resources 复制到安装根目录
; 并提供添加到 PATH 环境变量和数据目录选择的选项

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh

; ── 页面变量 ──
Var AddToPathCheckbox
Var AddToPathSelected
Var DataDirRequest
Var DataDirValue

; ── 自定义页面：数据存储目录 ──
Function DataDirPage
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateLabel} 0 6u 100% 10u "选择数据存储目录"
    Pop $1

    ${NSD_CreateLabel} 0 20u 100% 10u "待办事项数据将持久化存储在此目录中，重装应用不会丢失。"
    Pop $2

    ${NSD_CreateLabel} 0 36u 100% 12u "请选择一个不会被重新安装过程删除的目录："
    Pop $3

    ; 读取已有配置（注册表中存储的是基目录，不含 \data），如果没有则使用默认值
    ReadRegStr $4 HKCU "Software\TimeClock" "DataPath"
    ${If} $4 == ""
        StrCpy $4 "$APPDATA\TimeClock"
    ${EndIf}

    ${NSD_CreateDirRequest} 0 52u 80% 12u $4
    Pop $DataDirRequest

    ${NSD_CreateBrowseButton} 82% 52u 18% 12u "浏览..."
    Pop $5
    ${NSD_OnClick} $5 DataDirBrowse

    ${NSD_CreateLabel} 0 68u 100% 20u "提示：选择非系统盘（如 D:\MyTimeClockData）可以更好地保护数据安全。$\r$\n$APPDATA\TimeClock 是默认推荐位置。"
    Pop $6

    nsDialogs::Show
FunctionEnd

Function DataDirBrowse
    Pop $0
    ${NSD_GetText} $DataDirRequest $0
    nsDialogs::SelectFolderDialog /NOUNLOAD "选择数据存储目录" $0
    Pop $0
    ${If} $0 != "error"
        ${NSD_SetText} $DataDirRequest $0
    ${EndIf}
FunctionEnd

Function DataDirPageLeave
    ${NSD_GetText} $DataDirRequest $0
    StrCpy $DataDirValue $0
    ; 验证目录不为空
    ${If} $0 == ""
        StrCpy $DataDirValue "$APPDATA\TimeClock"
    ${EndIf}
FunctionEnd

; ── 自定义页面：PATH 环境变量选项 ──
Function AddToPathPage
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateLabel} 0 6u 100% 10u "配置 CLI 环境变量"
    Pop $1

    ${NSD_CreateLabel} 0 20u 100% 10u "选择是否将 TimeClock 命令行工具添加到系统 PATH。"
    Pop $2

    ${NSD_CreateLabel} 0 36u 100% 32u "TimeClock 提供了命令行工具 time-clock-cli，将安装目录添加到 PATH 环境变量后，您可以直接在终端中运行 time-clock-cli 来管理待办事项，无需进入安装目录。"
    Pop $3

    ${NSD_CreateCheckbox} 0 72u 100% 12u "将 TimeClock CLI 添加到系统 PATH 环境变量"
    Pop $AddToPathCheckbox
    ${NSD_Check} $AddToPathCheckbox

    nsDialogs::Show
FunctionEnd

Function AddToPathPageLeave
    ${NSD_GetState} $AddToPathCheckbox $0
    ${If} $0 == ${BST_CHECKED}
        StrCpy $AddToPathSelected "true"
    ${Else}
        StrCpy $AddToPathSelected "false"
    ${EndIf}
FunctionEnd

; ── 初始化变量 ──
!macro customInit
    StrCpy $AddToPathSelected "true"
!macroend

; 注册自定义页面（目录选择 → 数据目录 → PATH → 安装）
Page custom DataDirPage DataDirPageLeave
Page custom AddToPathPage AddToPathPageLeave


; ════════════════════════════════════════════════
; 安装宏
; ════════════════════════════════════════════════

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

    ; 保存数据目录到注册表（HKCU，无需管理员权限）
    ; 注意：/data 子目录是实际存放数据库文件的路径，与 data-access.js 保持一致
    DetailPrint "创建并保存数据存储路径..."
    
    ; 确保数据目录存在（含 /data 子目录，与代码逻辑一致）
    CreateDirectory "$DataDirValue\data"
    
    ; 将完整的数据目录路径（含 /data 子目录）写入注册表
    ; 这样 main.js 和 cli.js 都读取同一个路径，实现数据共享
    WriteRegStr HKCU "Software\TimeClock" "DataPath" "$DataDirValue\data"
    DetailPrint "数据目录: $DataDirValue\data"
    
    ; ── 迁移已有数据 ──
    ; 如果用户在旧版路径（app.getPath('userData')/data）有数据，自动迁移到新目录
    ; 旧路径1: %APPDATA%\TimeClock\data  （基于 productName）
    ; 旧路径2: %APPDATA%\com.yiliaoliao.timeclock\data  （基于 appId）
    ; 旧路径3: 安装目录下的 data（纯便携模式）
    
    IfFileExists "$APPDATA\TimeClock\data\todos.db" 0 +5
        DetailPrint "发现旧版数据：%APPDATA%\TimeClock\data"
        CopyFiles /SILENT "$APPDATA\TimeClock\data\todos.db" "$DataDirValue\data\"
        Delete "$APPDATA\TimeClock\data\todos.db"
        DetailPrint "已将旧版数据迁移到新目录"
    
    IfFileExists "$APPDATA\com.yiliaoliao.timeclock\data\todos.db" 0 +5
        DetailPrint "发现旧版数据：%APPDATA%\com.yiliaoliao.timeclock\data"
        CopyFiles /SILENT "$APPDATA\com.yiliaoliao.timeclock\data\todos.db" "$DataDirValue\data\"
        Delete "$APPDATA\com.yiliaoliao.timeclock\data\todos.db"
        DetailPrint "已将旧版数据迁移到新目录"
    
    IfFileExists "$INSTDIR\data\todos.db" 0 +5
        DetailPrint "发现旧版便携数据：$INSTDIR\data"
        CopyFiles /SILENT "$INSTDIR\data\todos.db" "$DataDirValue\data\"
        Delete "$INSTDIR\data\todos.db"
        DetailPrint "已将旧版便携数据迁移到新目录"

    ; 添加到 PATH（如果用户勾选了）
    ${If} $AddToPathSelected == "true"
        DetailPrint "正在添加到系统 PATH 环境变量..."
        !insertmacro _AddToPath "$INSTDIR"
        DetailPrint "已添加到系统 PATH 环境变量"
    ${EndIf}

    DetailPrint "CLI 命令行工具部署完成"
!macroend

!macro customUnInstall
    ; 卸载时清理 CLI exe
    IfFileExists "$INSTDIR\time-clock-cli.exe" 0 +2
        Delete "$INSTDIR\time-clock-cli.exe"
    IfFileExists "$INSTDIR\sql-wasm.wasm" 0 +2
        Delete "$INSTDIR\sql-wasm.wasm"

    ; 从 PATH 中移除安装目录
    DetailPrint "正在从系统 PATH 环境变量中移除..."
    !insertmacro _RemoveFromPath "$INSTDIR"
    DetailPrint "已从系统 PATH 环境变量中移除"

    ; 清理注册表（用户卸载时清理，但保留数据文件）
    DetailPrint "清理注册表配置..."
    DeleteRegKey HKCU "Software\TimeClock"
    DetailPrint "注册表配置已清理"
!macroend


; ════════════════════════════════════════════════
; PATH 操作辅助宏
; ════════════════════════════════════════════════

; 将指定目录添加到用户 PATH 环境变量（如果尚不存在）
!macro _AddToPath _DIR
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4

    ReadRegStr $0 HKCU "Environment" "Path"

    ; 检查是否已在 PATH 中
    ${If} $0 != ""
        StrLen $3 "${_DIR}"
        StrCpy $4 0
        StrCpy $1 ""
        _AddToPath_SearchLoop:
            StrLen $2 $0
            IntCmp $2 $4 _AddToPath_NotFound _AddToPath_NotFound
            StrCpy $2 $0 $3 $4
            StrCmp $2 "${_DIR}" _AddToPath_Found
            IntOp $4 $4 + 1
            Goto _AddToPath_SearchLoop
        _AddToPath_Found:
            DetailPrint "PATH 中已存在，跳过"
            Goto _AddToPath_Done
        _AddToPath_NotFound:
    ${EndIf}

    ; 添加到 PATH 开头
    ${If} $0 != ""
        StrCpy $0 "${_DIR};$0"
    ${Else}
        StrCpy $0 "${_DIR}"
    ${EndIf}

    WriteRegExpandStr HKCU "Environment" "Path" $0

    ; 广播环境变更，让已打开的程序也能感知
    SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000

_AddToPath_Done:
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
!macroend

; 从用户 PATH 环境变量中移除指定目录
!macro _RemoveFromPath _DIR
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    Push $6
    Push $7

    ReadRegStr $0 HKCU "Environment" "Path"
    ${If} $0 == ""
        Goto _RemoveFromPath_Done
    ${EndIf}

    ; 检查是否存在
    StrLen $3 "${_DIR}"
    StrCpy $4 0
    StrCpy $1 ""
    _RemoveFromPath_SearchLoop:
        StrLen $2 $0
        IntCmp $2 $4 _RemoveFromPath_NotFound _RemoveFromPath_NotFound
        StrCpy $2 $0 $3 $4
        StrCmp $2 "${_DIR}" _RemoveFromPath_Found
        IntOp $4 $4 + 1
        Goto _RemoveFromPath_SearchLoop
    _RemoveFromPath_Found:
        Goto _RemoveFromPath_DoRemove
    _RemoveFromPath_NotFound:
        DetailPrint "PATH 中未找到，跳过"
        Goto _RemoveFromPath_Done

    _RemoveFromPath_DoRemove:
    ; 字符串替换：将 "${_DIR};" 替换为 ""
    StrCpy $5 "${_DIR};"
    StrLen $6 $5
    StrCpy $7 ""
    _RemoveFromPath_Rep1Loop:
        StrLen $2 $0
        IntCmp $2 0 _RemoveFromPath_Rep1Done _RemoveFromPath_Rep1Done
        StrCpy $2 $0 $6
        StrCmp $2 $5 _RemoveFromPath_Rep1Match
        StrCpy $2 $0 1
        StrCpy $7 "$7$2"
        StrCpy $0 $0 "" 1
        Goto _RemoveFromPath_Rep1Loop
    _RemoveFromPath_Rep1Match:
        StrCpy $0 $0 "" $6
        Goto _RemoveFromPath_Rep1Loop
    _RemoveFromPath_Rep1Done:
    StrCpy $0 $7

    ; 字符串替换：将 ";${_DIR}" 替换为 ""
    StrCpy $5 ";${_DIR}"
    StrLen $6 $5
    StrCpy $7 ""
    _RemoveFromPath_Rep2Loop:
        StrLen $2 $0
        IntCmp $2 0 _RemoveFromPath_Rep2Done _RemoveFromPath_Rep2Done
        StrCpy $2 $0 $6
        StrCmp $2 $5 _RemoveFromPath_Rep2Match
        StrCpy $2 $0 1
        StrCpy $7 "$7$2"
        StrCpy $0 $0 "" 1
        Goto _RemoveFromPath_Rep2Loop
    _RemoveFromPath_Rep2Match:
        StrCpy $0 $0 "" $6
        Goto _RemoveFromPath_Rep2Loop
    _RemoveFromPath_Rep2Done:
    StrCpy $0 $7

    ; 如果 PATH 只剩下该目录本身，清空
    ${If} $0 == "${_DIR}"
        StrCpy $0 ""
    ${EndIf}

    WriteRegExpandStr HKCU "Environment" "Path" $0
    SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000

_RemoveFromPath_Done:
    Pop $7
    Pop $6
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
!macroend
