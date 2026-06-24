@echo off
title PhotoGallery — 后端:3001 + 前端:5173
cd /d "%~dp0"

REM 禁用 QuickEdit 模式（防止误触 Win 键/鼠标点击导致程序暂停）
powershell -Command "$MethodDefinition = '[DllImport(\"kernel32.dll\", SetLastError=true)] public static extern IntPtr GetStdHandle(int nStdHandle); [DllImport(\"kernel32.dll\", SetLastError=true)] public static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode); [DllImport(\"kernel32.dll\", SetLastError=true)] public static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);'; $Kernel32 = Add-Type -MemberDefinition $MethodDefinition -Name 'Kernel32' -Namespace 'Win32' -PassThru; $h = $Kernel32::GetStdHandle(-10); $mode = 0; $Kernel32::GetConsoleMode($h, [ref]$mode); $mode = $mode -band -bnot 0x0040; $Kernel32::SetConsoleMode($h, $mode)" >nul 2>&1

echo.
echo   ╔══════════════════════════════════╗
echo   ║     PhotoGallery 启动中...       ║
echo   ╠══════════════════════════════════╣
echo   ║  后端 API : http://localhost:3001 ║
echo   ║  前端页面 : http://localhost:5173 ║
echo   ╚══════════════════════════════════╝
echo.
echo   ⚠ 请勿点击本窗口内部（会导致暂停）
echo   正在启动服务（Vite 就绪后会自动打开浏览器）...
echo   关闭本窗口即可停止所有服务
echo.

REM 使用 concurrently 在单个窗口中运行前后端
REM Vite 已配置 --open，就绪后会自动呼出浏览器
npm run dev

pause
