# 构建说明

只支持在 Windows x64 上构建，产物是 x64 程序。以下版本是官方构建实际使用的版本；更新的版本通常也可以，
但不保证与官方安装包逐字节一致。

## 1. 环境

| 工具 | 官方构建版本 | 说明 |
|---|---|---|
| Windows | 10 / 11 x64 | |
| Visual Studio 2022 Build Tools | MSVC 14.44（cl 19.44.35227） | 安装“使用 C++ 的桌面开发”工作负载，包括 MSVC x64/x86 生成工具、Windows SDK、C++ CMake 工具 |
| Windows SDK | 10.0.26100.0 | 需包含 C++/WinRT 头文件（`cppwinrt/winrt/Windows.Graphics.Capture.h`），材质模块要用 |
| CMake | 3.25 或更高（官方用 4.3.2） | |
| Ninja | 1.13.2 | 或使用 Build Tools 自带的 Ninja |
| PowerShell | Windows PowerShell 5.1 或 PowerShell 7 | 构建材质 DLL、打包脚本 |
| Node.js | 24.x | 界面测试和构建检查 |
| Inno Setup | 6.x | 只用于生成安装程序（可选） |
| innounp | 任意版本 | 打包脚本用它解开安装包做校验（可选） |

首次配置时 CMake 会从 nuget.org 下载固定版本的 WebView2 SDK（1.0.2903.40，校验 SHA-256），
需要能访问网络；下载后缓存在 `build-artifacts/dependencies/`。如果代理或防火墙导致下载失败
（例如报 `SSL peer certificate ... was not OK`），可以手动下载
`https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg`，
改名为 `sdk.zip` 放到 `build-artifacts/dependencies/webview2-1.0.2903.40/`，CMake 会校验它的 SHA-256。
客户端界面的第三方源码与资源随仓库提供。桌面音乐读取 Windows 系统媒体会话。

## 2. 编译

在 “x64 Native Tools Command Prompt for VS 2022”（或先运行 `vcvars64.bat`）里，进入本仓库根目录：

```bat
chcp 65001
cd native-rebuild
cmake --preset windows-release
cmake --build --preset windows-release
```

`chcp 65001` 让 Ninja 正确识别中文系统下编译器的依赖输出，建议保留。

产物在 `build-artifacts/native-rebuild/release/`（与 `native-rebuild/` 同级）。主要文件：

- `LumeShell.exe` 是主程序和快捷方式入口
- `LumeIconHost.exe`、`LumeMinimizeHost*.exe`：图标处理和 Dock 动画辅助进程
- `LumeGlass.dll`：材质；`lume-mpv-stream.dll`：mpv 插件
- `ui/`：界面网页资源；`taskbar-runtime/`：任务栏核心

启动后默认进入“桌面美化”。静态图片使用原生渲染，动态壁纸需要 mpv。将 `mpv.exe` 和 `d3dcompiler_43.dll`
放到 `build-artifacts/native-rebuild/wallpaper-runtime/`，或从已安装的 Lume 目录的 `wallpaper-runtime/` 复制。

要使用已签名的任务栏运行时，配置时传入 -DLUME_SIGNED_TASKBAR_SOURCE:PATH=<签名运行时目录>。
程序目录下应保留 wallpaper-runtime/lume-mpv-stream.dll，供旧版受保护媒体使用。仅通过本机验证的第三方播放器仍需核查来源与依赖许可。

## 3. 测试

```bat
ctest --preset windows-release
```

界面测试（在 `native-rebuild/ui/` 下）：

```bat
node --test --test-reporter=spec "tests/*.test.js"
```

部分测试依赖桌面环境（真实窗口、显卡、Edge），在无桌面的环境中会失败或跳过。

## 4. 生成安装程序（可选）

安装包校验会拒绝旧版播放器、音乐服务运行库和播放器页面资源。
安装器保留本地壁纸库和设置目录，不注册 Lume 账号登录协议。

需要 Inno Setup 6 和 innounp。默认在 `%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe` 和 WinGet 的 innounp 位置查找，
也可以用环境变量 `LUME_ISCC`、`LUME_INNOUNP` 指定。还需要上一节提到的 `wallpaper-runtime/mpv.exe`。

打包脚本要求源码在一个干净的 git 工作区里（它记录源码提交号）。在仓库根目录先 `git init` 并提交一次，然后：

```bat
cd native-rebuild
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\scripts\package-original-pages.ps1 ^
  -IncludeWallpaperValidationRuntime -WallpaperValidationOnly -VerificationMode Quick -OutputDirectory <输出目录>
```

## 5. 目录结构

| 目录 | 内容 |
|---|---|
| `native-rebuild/apps/` | 主程序 shell 和安装退出助手 setup-shutdown |
| `native-rebuild/core/` | 与平台无关的模型与逻辑 |
| `native-rebuild/platform/windows/` | Windows 实现：窗口、壁纸、任务栏、组件、材质、系统媒体会话 |
| `native-rebuild/ui/` | 管理与设置界面（WebView2 页面，原生 ES 模块，无需打包） |
| `native-rebuild/vendor/` | 随附的第三方代码与运行时 |
| `native-rebuild/tests/` | 单元测试与打包脚本 |
| `native-rebuild/packaging/` | Inno Setup 安装脚本 |
| `native-rebuild/cmake/` | CMake 模块 |
