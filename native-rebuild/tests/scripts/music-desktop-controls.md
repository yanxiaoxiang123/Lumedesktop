# Windows 系统媒体组件检查

在已配置的 Ninja 构建目录中运行 `test-music-desktop-controls.ps1 -BuildDirectory <目录>`。
测试在独立 Windows 桌面内使用模拟会话，检查标题、艺人、进度、内存封面、按钮命令与会话切换。
命令只发送到测试回调，不控制真实播放器。运行脚本还会在输出目录保存离屏渲染结果。

检查偏好保存和多实例时可单独构建 `lume-music-desktop_session-test`，用 CTest 的同名筛选运行。
