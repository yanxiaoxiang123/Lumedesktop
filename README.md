# Silkdesk

Silkdesk 是基于 [Lume Desktop 1.1.7](https://github.com/HloongDev/Lumedesktop/tree/a0435a714804e553391f0d1aa25cfaed06e42820) 的 Windows x64 桌面定制分支。它保留桌面组件、Dock、灵动岛和任务栏美化，把壁纸管理改为使用本机文件。打开管理窗口即可进入「桌面美化」，无需登录 Lume 账号。

[![Silkdesk 演示：关闭管理窗口后的内存变化、Dock、灵动岛与桌面组件](showcase/silkdesk-preview.webp)](https://raw.githubusercontent.com/yanxiaoxiang123/Lumedesktop/main/showcase/silkdesk.mp4)

**[↓ 下载有声完整版（32.5 秒 · 1080p · 26.8 MB）](https://raw.githubusercontent.com/yanxiaoxiang123/Lumedesktop/main/showcase/silkdesk.mp4)**

短片展示了两次关窗实测，以及 Dock、灵动岛和桌面组件的交互。首次关闭「关于」页所在的管理窗口后，进程树私有提交量中位数从 **323.55 MiB 降至 6.94 MiB**，下降约 **97.9%**。本机测试使用 Silkdesk 0.0.5，未启用组件、Dock 和动态壁纸。

[0.0.6 对应源码](https://github.com/yanxiaoxiang123/Lumedesktop/tree/84344169549d858706a3254a5ffe8d0e1fa84ef7) · [构建说明](BUILDING.md) · [更新记录](CHANGELOG.md) · [第三方许可](THIRD-PARTY.md)

> **版本说明：** Silkdesk 独立编号，0.0.6 是这个分支的版本，并非上游的降级包。当前 Windows 安装包仅供本机验收，尚未公开分发。仓库中的 [SOURCE-REVISION.txt](SOURCE-REVISION.txt) 记录上游导出信息；复现本版请使用上面的源码提交。

## 与原仓库相比，哪些地方变了？

以下以分支起点 [HloongDev/Lumedesktop `a0435a7`](https://github.com/HloongDev/Lumedesktop/commit/a0435a714804e553391f0d1aa25cfaed06e42820) 为准。上游已有的功能与本分支的改动分开列出。

| 使用场景 | Silkdesk 的改动 | 保留的能力 |
| --- | --- | --- |
| 打开管理窗口 | 去掉首页轮播和官方内容入口，改用浅色侧栏、分组卡片和统一的设置控件。窄窗口下调整分页、操作栏和设置标签的布局。 | 搜索桌面功能和本地壁纸，切换简体中文、繁体中文和英文。 |
| 壁纸 | 移除官方目录、在线下载、点赞和相关统计。批量导入按原始顺序报告首个错误，移除操作增加确认。 | 从「我的壁纸」选择或拖入图片、视频，预览后按显示器应用。仍可在本机播放已有且获授权的受保护媒体。 |
| 账号和联网服务 | 移除 Lume 登录、登录回调、配额提示和安装器账号协议注册；去掉在线更新、远程公告和官方反馈入口。 | Windows 登录时启动仍可单独设置。天气和定位按需联网，因此本版并非完全离线。 |
| 音乐 | 上游 1.1.7 已停用内置 Folia 在线播放器。本分支进一步清理独立播放器页面、曲库、播放队列、音乐平台登录、在线歌词和相关依赖。 | 桌面音乐组件和灵动岛控制其他应用的 Windows 媒体会话，Dock 可显示封面。 |
| 桌面工具和提醒 | 移除独立便签及其编辑器、轮盘菜单、专用截图编辑器、独立最小化特效和旧版灵动岛预览。下班提醒改为按原时间显示文字。 | 保留待办备注、QQ 和微信通知、灵动岛展开组件和样式选择、Dock 神灯动画及召唤快捷键。 |
| 安装与诊断 | 更换 Silkdesk 名称和缎带图标。覆盖安装只清理已验证属于本次安装、且已有正确替代链接的旧快捷方式。 | 保留原有配置兼容性、本地自检、日志和手动导出诊断报告。 |

## 日常使用中的改进

- **待办与日历：** 看板按页读取任务，搜索覆盖完整列表。保存长备注时检查实际消息大小；宿主回复较慢时，按 Tab 移到任务标题后不会被拉回复选框。日历设置回传当前主题的宽高。
- **壁纸库：** 首次打开时才生成完整列表，后续增删优先发送增量。缩略图按需解码，关闭管理窗口时释放展示缓存，后台播放不依赖管理页常驻。导入中断后可根据日志和备份恢复。
- **设置与任务栏：** 设置保存超时后先重新读取状态，不自动重复写入。任务栏启动前检查 Explorer 中可能冲突的模块，在无法确认接管时保留恢复信息。
- **诊断与隐私：** ZIP 中的设置只保留应用、Dock 和天气的摘要。例如，Dock 导出固定项数量而非文件路径，天气不导出城市、坐标或缓存。**分享前仍须检查日志、系统事件、崩溃转储和手填描述**，其中可能包含本机信息。

## 构建、运行与升级

支持 Windows 10 / 11 x64。管理界面使用 WebView2；个性化材质仅支持 **Windows 11 25H2 之后的版本**。要构建 0.0.6，请先下载上方对应提交的源码，或在干净的 Git 工作区中执行 `git switch --detach 8434416`。然后在 VS 2022 的 x64 Native Tools 命令提示符中，从仓库根目录运行：

```bat
chcp 65001
cd native-rebuild
cmake --preset windows-release
cmake --build --preset windows-release
```

主程序位于 `build-artifacts/native-rebuild/release/LumeShell.exe`。程序名保留是为了兼容原有启动项和快捷方式。静态壁纸由原生组件绘制；视频壁纸需要另备 mpv，具体工具版本、运行时目录和打包要求见 [BUILDING.md](BUILDING.md)。

**从 Lume 迁移前请备份设置、待办和壁纸库。** 这个分支沿用原安装器的应用 ID，覆盖安装会复用原目录，不是并排安装。0.0.6 本机验收包未签名，也未携带受信签名的通知身份包；不能据此保证所有机器都能即时接收通知。mpv 及其依赖的构建来源和分发许可仍待核验。

## 许可

Copyright (C) 2026 Lume 作者

本程序（包括 Lume 作者自己编写的全部代码）按 **GNU Affero General Public License 第 3 版（AGPL-3.0）**
发布，全文见 [`LICENSE`](LICENSE)。第三方组件保留其原有许可，见下文。

你可以按 AGPL-3.0 的条款使用、研究、修改和再分发本程序。本程序不提供任何担保。
AGPL-3.0 第 7 条允许保留商标条款：本授权不包括使用 “Lume” 名称、标志和图标的权利。
分发修改版时，请使用你自己的名称和图标。

程序中包含的第三方组件按各自的许可使用，清单和对应义务见 [`THIRD-PARTY.md`](THIRD-PARTY.md)，
许可原文随代码放在对应目录里（`licenses/`、`*/licenses/`、`*NOTICE*`、`*SOURCES*`）。主要包括：

- TranslucentTB 2026.1（GPL-3.0）：Windows 11 任务栏核心，源码与 Lume 补丁见
  `native-rebuild/vendor/taskbar-runtime/2026.1/`。
- 以及 lunar-javascript、OpenCC、nlohmann/json 等宽松许可的库。

不在本仓库里的部分：

- **服务端**代码不随客户端分发。天气与定位等功能仍会按需访问网络。
- **壁纸播放器 mpv**：安装包里的 `wallpaper-runtime/mpv.exe` 是第三方预编译程序（独立进程运行），
  见 `THIRD-PARTY.md` 的 mpv 一节；Lume 自己写的 mpv 插件 `lume-mpv-stream.dll` 的源码在
  `native-rebuild/platform/windows/wallpaper/lume_mpv_stream.cpp`。

## 免责声明

- 本仓库源代码仅供学习、研究与技术交流使用。
- 本项目**不提供、也不接受**任何破解、解锁会员、绕过付费、下载或导出受保护内容的功能或代码贡献。
- 使用第三方服务须遵守该平台的用户协议。因使用本项目导致的账号限制、封禁或其他后果，由使用者自行承担。
- 请勿将本项目用于任何违反法律法规或侵害他人合法权益的用途。基于本项目的修改版本及其使用，由修改者和使用者自行负责。
- 如权利人认为本项目的内容侵犯了其合法权益，请通过 GitHub Issues 联系，我们会在核实后及时处理。
- 本程序按“现状”提供，不提供任何明示或默示的担保，详见 `LICENSE` 第 15、16 条。
