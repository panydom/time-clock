; ── TimeClock NSIS Installer 扩展脚本 ──
; 将 CLI 可执行文件从 resources 复制到安装根目录
; 并提供添加到 PATH 环境变量和数据目录选择的选项

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh
!include WordFunc.nsh

; 设置安装器字体为微软雅黑，改善中文显示效果（必须在顶层，不能在 Function 内）
SetFont "Microsoft YaHei" 9

; 安装目录页面顶部说明文字（必须在 MUI_PAGE_DIRECTORY 之前定义）
!ifndef MUI_DIRECTORYPAGE_TEXT_TOP
    !define MUI_DIRECTORYPAGE_TEXT_TOP "安装程序将在您选择的目录下自动创建 TimeClock 子文件夹。$\r$\n例如：选择 D:\Software，实际安装位置为 D:\Software\TimeClock"
!endif

; 用户输入或选择目录后，自动在路径末尾追加 \TimeClock
Function .onVerifyInstDir
    StrLen $0 $INSTDIR
    IntCmp $0 10 check_suffix 0 check_suffix
    Goto append_dir
    check_suffix:
    IntOp $0 $0 - 10
    StrCpy $1 $INSTDIR 10 $0
    StrCmp $1 "\TimeClock" done_dir 0
    append_dir:
    StrCpy $INSTDIR "$INSTDIR\TimeClock"
    done_dir:
FunctionEnd

; ── MessageBox 返回值常量（NSIS 不内置，需手动定义）──
!ifndef IDYES
    !define IDYES 6
!endif
!ifndef IDNO
    !define IDNO 7
!endif
!ifndef IDCANCEL
    !define IDCANCEL 2
!endif
!ifndef IDRETRY
    !define IDRETRY 4
!endif
!ifndef IDOK
    !define IDOK 1
!endif

; ── 页面变量 ──
Var AddToPathCheckbox
Var AddToPathSelected
Var DataDirRequest
Var DataDirValue
Var DataPathLabel

; ── 自定义页面：数据存储目录 ──
Function DataDirPage
    nsDialogs::Create 1018
    Pop $0

    ; 优先读取用户选择的基目录（不含 \data，新版本写入）
    ReadRegStr $3 HKCU "Software\TimeClock" "DataBasePath"
    StrCmp $3 "" 0 data_dir_ready
        ; 回退：从旧版 DataPath（含 \data）剥离后缀
        ReadRegStr $3 HKCU "Software\TimeClock" "DataPath"
        StrCmp $3 "" 0 strip_data_suffix
            StrCpy $3 "$APPDATA\TimeClock"
            Goto data_dir_ready
        strip_data_suffix:
            StrLen $0 $3
            IntOp $0 $0 - 5
            IntCmp $0 0 data_dir_ready data_dir_ready check_suffix
            check_suffix:
            StrCpy $1 $3 5 $0
            StrCmp $1 "\\data" 0 data_dir_ready
            StrCpy $3 $3 $0
    data_dir_ready:

    ; 初始化 DataDirValue
    StrCpy $DataDirValue $3

    ; 说明文字
    ${NSD_CreateLabel} 0 10u 100% 12u "待办事项数据将存储在此目录下的 data 子文件夹中，重装不会丢失。"
    Pop $0

    ; 目录选择框 + 浏览按钮
    ${NSD_CreateDirRequest} 0 28u 80% 12u $3
    Pop $DataDirRequest

    ${NSD_CreateBrowseButton} 82% 28u 18% 12u "浏览..."
    Pop $0
    ${NSD_OnClick} $0 DataDirBrowse

    ; 实际数据存储路径预览（动态更新）
    ${NSD_CreateLabel} 0 46u 100% 12u "实际数据存储位置：$3\data"
    Pop $DataPathLabel

    ; 注册文本变更事件
    ${NSD_OnChange} $DataDirRequest DataDirOnChange

    ; 提示
    ${NSD_CreateLabel} 0 64u 100% 12u "默认位置：$APPDATA\TimeClock"
    Pop $0

    nsDialogs::Show
FunctionEnd

Function DataDirOnChange
    ; 用户修改目录时动态更新预览标签
    ${NSD_GetText} $DataDirRequest $0
    StrCpy $DataDirValue $0
    SendMessage $DataPathLabel ${WM_SETTEXT} 0 "STR:实际数据存储位置：$0\data"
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

    ${NSD_CreateLabel} 0 22u 100% 30u "将安装目录添加到系统的 PATH 环境变量中，可以在命令行中直接运行 time-clock 命令。"
    Pop $2

    ${NSD_CreateCheckbox} 0 55u 100% 12u "添加到 PATH 环境变量"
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

; ── 初始化变量 & 进程检测（在页面展示前执行）──
!macro customInit
    StrCpy $AddToPathSelected "true"

    ; 静默安装跳过进程检测
    IfSilent cinit_done

    cinit_loop:
        ; 使用 /FO CSV 格式检测进程
        ; 找到进程 → 输出以 " 开头（CSV 引号）
        ; 未找到 → 输出以 I 开头（INFO: No tasks...）
        nsExec::ExecToStack 'tasklist /FI "IMAGENAME eq TimeClock.exe" /NH /FO CSV'
        Pop $0  ; 退出码（不使用，不可靠）
        Pop $1  ; 输出内容

        ; 检查 nsExec 是否出错
        StrCmp $0 "error" cinit_not_found
        StrCmp $0 "timeout" cinit_not_found

        ; 取输出第一个字符
        StrCpy $2 $1 1
        StrCmp $2 '"' 0 cinit_not_found

        ; 进程正在运行 → 弹窗询问
        MessageBox MB_YESNOCANCEL|MB_ICONEXCLAMATION \
            "检测到 TimeClock 正在运行。$\r$\n$\r$\n点击 [是] 强制关闭程序并继续安装$\r$\n点击 [否] 重新检测$\r$\n点击 [取消] 退出安装" \
            IDYES cinit_kill IDNO cinit_loop
        ; IDCANCEL 落到下一条指令
        Abort "安装已取消"

    cinit_kill:
        DetailPrint "正在强制关闭 TimeClock 程序..."
        nsExec::ExecToStack 'taskkill /F /IM TimeClock.exe'
        Pop $0
        Pop $1
        StrCmp $0 "0" 0 cinit_kill_fail
            ; kill 成功，等待进程退出后重新检测
            DetailPrint "等待进程退出..."
            Sleep 2000
            Goto cinit_loop

    cinit_kill_fail:
        ; kill 失败，提示手动关闭
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \
            "强制关闭 TimeClock 失败，请手动关闭程序后重试。$\r$\n$\r$\n点击 [重试] 重新检测$\r$\n点击 [取消] 退出安装" \
            IDRETRY cinit_loop
        ; IDCANCEL 落到下一条指令
        Abort "安装已取消"

    cinit_not_found:
        DetailPrint "TimeClock 未在运行，继续安装..."

    cinit_done:
!macroend

; 注册自定义页面（目录选择 → 数据目录 → PATH → 安装）
Page custom DataDirPage DataDirPageLeave
Page custom AddToPathPage AddToPathPageLeave


; ════════════════════════════════════════════════
; 安装宏
; ════════════════════════════════════════════════

!macro customInstall
    ; 进程检测已在 customInit (.onInit) 中完成，此处直接进入安装流程
    DetailPrint "部署 CLI 命令行工具..."

    ; 从 resources 复制 CLI exe 到安装根目录
    IfFileExists "$INSTDIR\\resources\\cli\\time-clock-cli.exe" 0 +2
        CopyFiles /SILENT "$INSTDIR\\resources\\cli\\time-clock-cli.exe" "$INSTDIR\\"

    ; 复制 sql.js WASM 文件（兜底，正常情况下 CLI exe 已内置）
    IfFileExists "$INSTDIR\\resources\\cli\\sql-wasm.wasm" 0 +2
        CopyFiles /SILENT "$INSTDIR\\resources\\cli\\sql-wasm.wasm" "$INSTDIR\\"

    ; 删除旧的 bat 脚本（如果存在）
    IfFileExists "$INSTDIR\\time-clock.bat" 0 +2
        Delete "$INSTDIR\\time-clock.bat"

    ; 保存数据目录到注册表（HKCU，无需管理员权限）
    ; 注意：/data 子目录是实际存放数据库文件的路径，与 data-access.js 保持一致
    DetailPrint "创建并保存数据存储路径..."

    ; 确保数据目录存在（含 /data 子目录，与代码逻辑一致）
    CreateDirectory "$DataDirValue\\data"

    ; 将完整的数据目录路径（含 /data 子目录）写入注册表
    ; 这样 main.js 和 cli.js 都读取同一个路径，实现数据共享
    WriteRegStr HKCU "Software\\TimeClock" "DataPath" "$DataDirValue\\data"
    ; 同时存储用户选择的基目录（不含 \data），供安装器下次直接读取，无需剥离
    WriteRegStr HKCU "Software\\TimeClock" "DataBasePath" "$DataDirValue"
    DetailPrint "数据目录: $DataDirValue\\data"

    ; ── 迁移已有数据 ──
    ; 如果用户在旧版路径（app.getPath('userData')/data）有数据，自动迁移到新目录
    ; 旧路径1: %APPDATA%\\TimeClock\\data  （基于 productName）
    ; 旧路径2: %APPDATA%\\com.yiliaoliao.timeclock\\data  （基于 appId）
    ; 旧路径3: 安装目录下的 data（纯便携模式）

    IfFileExists "$APPDATA\\TimeClock\\data\\todos.db" 0 +5
    DetailPrint "发现旧版数据：%APPDATA%\\TimeClock\\data"
    CopyFiles /SILENT "$APPDATA\\TimeClock\\data\\todos.db" "$DataDirValue\\data\\"
    Delete "$APPDATA\\TimeClock\\data\\todos.db"
    DetailPrint "已将旧版数据迁移到新目录"

    IfFileExists "$APPDATA\\com.yiliaoliao.timeclock\\data\\todos.db" 0 +5
    DetailPrint "发现旧版数据：%APPDATA%\\com.yiliaoliao.timeclock\\data"
    CopyFiles /SILENT "$APPDATA\\com.yiliaoliao.timeclock\\data\\todos.db" "$DataDirValue\\data\\"
    Delete "$APPDATA\\com.yiliaoliao.timeclock\\data\\todos.db"
    DetailPrint "已将旧版数据迁移到新目录"

    IfFileExists "$INSTDIR\\data\\todos.db" 0 +5
    DetailPrint "发现旧版便携数据：$INSTDIR\\data"
    CopyFiles /SILENT "$INSTDIR\\data\\todos.db" "$DataDirValue\\data\\"
    Delete "$INSTDIR\\data\\todos.db"
    DetailPrint "已将旧版便携数据迁移到新目录"

    ; 添加到 PATH（如果用户勾选了）
    ${If} $AddToPathSelected == "true"
        DetailPrint "正在添加到系统 PATH 环境变量..."
        !insertmacro _AddToPath "$INSTDIR"
        DetailPrint "已添加到系统 PATH 环境变量"
    ${EndIf}

    DetailPrint "CLI 命令行工具部署完成"
!macroend

; ════════════════════════════════════════════════
; 卸载宏
; ════════════════════════════════════════════════

!macro customUnInstall
    Push $R0
    Push $R1
    
    ; 仅在非 silent 模式下检测
    ${IfNot} ${Silent}
        uninstall_check_loop:
            nsExec::ExecToStack 'tasklist /FI "IMAGENAME eq TimeClock.exe" 2>&1'
            Pop $0
            Pop $R1
            
            ; 检查结果是否包含 TimeClock.exe  
            StrCpy $R0 $R1 12
            ${If} $R0 == "TimeClock.exe"
                ; 检测到程序正在运行，显示弹窗
                MessageBox MB_YESNO|MB_ICONEXCLAMATION "检测到 TimeClock 正在运行$\r$\n$\r$\n点击 [是] 强制关闭程序并继续卸载$\r$\n点击 [否] 重试检测" IDNO uninstall_check_loop IDYES do_kill_un
            ${Else}
                Goto done_check_un
            ${EndIf}
            
        do_kill_un:
            DetailPrint "正在强制关闭 TimeClock 程序..."
            nsExec::ExecToStack 'taskkill /F /IM TimeClock.exe'
            Pop $0
            ${If} $0 == 0
                DetailPrint "TimeClock 程序已成功关闭"
                Sleep 1000
                Goto uninstall_check_loop
            ${Else}
                MessageBox MB_OK|MB_ICONEXCLAMATION "强制关闭 TimeClock 失败，请手动关闭程序后再继续卸载。"
                Abort "无法关闭 TimeClock 程序"
            ${EndIf}
            
            
        done_check_un:
            DetailPrint "TimeClock 未在运行，继续卸载..."
    ${EndIf}
    
    Pop $R1
    Pop $R0
    ; 继续正常的卸载流程
    
    ; 卸载时清理 CLI exe
    IfFileExists "$INSTDIR\\time-clock-cli.exe" 0 +2
        Delete "$INSTDIR\\time-clock-cli.exe"
    IfFileExists "$INSTDIR\\sql-wasm.wasm" 0 +2
        Delete "$INSTDIR\\sql-wasm.wasm"

    ; 从 PATH 中移除安装目录
    DetailPrint "正在从系统 PATH 环境变量中移除..."
    !insertmacro _RemoveFromPath "$INSTDIR"
    DetailPrint "已从系统 PATH 环境变量中移除"

    ; 清理注册表（用户卸载时清理，但保留数据文件）
    DetailPrint "清理注册表配置..."
    DeleteRegKey HKCU "Software\\TimeClock"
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
    StrCpy $7 "$7"
    StrCpy $0 $0 "" $6
    Goto _RemoveFromPath_Rep1Loop
    _RemoveFromPath_Rep1Done:

    WriteRegExpandStr HKCU "Environment" "Path" $7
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