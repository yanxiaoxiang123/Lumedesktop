# 第一批 UI 还原来源与范围

管理页由静态 HTML、CSS 和 ES 模块组成，通过 WebView2 消息访问原生功能。脚本不能直接读取用户文件。
默认页为“桌面美化”。侧栏保留搜索、我的壁纸、桌面美化、桌面组件与应用设置。搜索只覆盖本地壁纸和桌面功能。
灵动岛设置保留主页标签和 home 图标。桌面音乐组件使用 Windows 媒体会话。

## 参考根目录

历史根目录 `H:/refactor/history/lume1.0.1`；下文 `panel/` 指 `src/vscode-windhawk-ui/apps/vscode-windhawk-ui/src/app/panel/`。

用户参考截图：

- `C:/Users/admin/Desktop/0a0139221ae2283f731fcda561a1bd68.png`：桌面美化四卡。
- `C:/Users/admin/Desktop/dc2206164f093f17686db76f1a30fe88.png`：桌面组件七卡。

所有历史文件只读。截图用于视觉核对，没有作为网页整图背景。

## 原布局参数

|来源|保留的结构/参数|
|---|---|
|`ModuleToolbar`|`top:clamp(54px,7vh,72px)`；左右 `clamp(36px,6.5vw,120px)`；三列 `minmax(0,1fr) auto minmax(0,1fr)`；间距 `clamp(18px,2.4vw,44px)`。小于1180px左右24px、间距16px。|
|`src/vscode-windhawk-ui/apps/vscode-windhawk-ui/src/app/capsuleMaterial.ts`|背景 `rgba(26,36,52,.46)`，边框白色.14，`blur(22px) saturate(1.2)`；原阴影。|
|`ModuleSearch`|高42px，宽不超过480px，padding0 14px，圆角50px；背景 `rgba(17,20,27,.62)`，`blur(24px) saturate(1.18)`；原阴影。|
|`ExperienceRoot` / `DesktopBeautyLayout`|外padding `clamp(50px,5.2vh,64px) clamp(24px,4vw,72px) clamp(4px,.8vh,10px)`；内部顶部 `clamp(76px,8vh,92px)`，左右 `clamp(20px,1.8vw,32px)`；原760px高度响应规则。|
|`panel/ModuleCard.tsx` / `mediaCardGridModel.ts`|四列flex，16:9，最小宽 `clamp(260px,18vw,380px)`；行间距 `clamp(34px,2.35vw,54px)`、列间距 `clamp(22px,1.7vw,38px)`；16px圆角；标题16px/600，说明14px/1.6；纹理700%×100%，七种裁切位置。|
|`panel/DesktopWidgetDetails.tsx` / `widgetManagerModel.ts`|独立七组件列表及返回箭头；时钟设置与详情双标签；启用开关、240px样式选择、恢复默认。时间默认关，样式welfare。|
|`panel/ModDetailsFrame.tsx` / `modDetailsFrameModel.ts`|设置页无边框/无圆角；横padding `clamp(24px,4vw,72px)`；顶部 `clamp(50px,5.2vh,64px) - 8px`。|
|`src/vscode-windhawk-ui/apps/vscode-windhawk-ui/src/app/components/NavigationBackButton.ts`|48×48px返回按钮，背景黑.2，`blur(12px)`，无边框，白.6图标。|
|`panel/wallpaper/wallpaperGlassMaterial.ts`|详情底部胶囊：背景 `rgba(20,24,30,.44)`，边框白.22，`blur(18px) saturate(1.25)`；原阴影。|
|`panel/WindowTitleBar.tsx` → `third_party/folia-major/upstream/shared/lume-titlebar/titlebar.ts`|标题栏高35px，窗口按钮宽46px；设置图标和 Segoe 窗口字形；透明背景、原hover色；全屏隐藏按钮，顶栏悬停恢复。|

`reference.css`、`titlebar.css`、`icons.js` 来自原文件提取；`app.css` 中动态styled属性改成class/CSS变量，未引入新的布局系统。窗口默认尺寸、1536×864参考画布缩放与全屏切换由宿主管理；34 CSS px 圆角由页面根节点单次裁剪保留合成透明度，UI不额外整体scale。

启动时，startup.js 等待首屏图片完成解码、字体就绪和两帧布局，再发送 ready 消息。

## 资产和时钟

- 壁纸缩略图和详情预览使用宿主提供的本地媒体地址。没有远程壁纸封面或下载回退。视频详情关闭或隐藏后释放预览资源。
- 六个字体来自 `src/vscode-windhawk/widget-skins/{Welfare,Mond,Inside Dream}/@Resources/Fonts/`：GeosansLight、Ruthligos、Anurati、Quicksand、Allura、Futurist Fixed-width。原来源说明复制到 `assets/sources/`。
- 时钟预览依据各皮肤 `Clock/Clock.ini` 和 `@Resources/Variables.inc`：Welfare中心x180，星期y0/70pt、时间y50/40pt、日期y105/20pt；Mond比例1.06，中心x340×1.06，星期0/40pt×1.06、日期75×1.06/14pt×1.06、时间120×1.06/14pt×1.06；Inside Dream比例.2，中心x1300×.2，星期0/480pt×.2、日期800×.2/60pt×.2、12小时时间910×.2/80pt×.2。
- 原生时钟通过 DirectWrite 私有字体集合加载六份字体；D2D/WIC 绘制透明位图，不依赖字体系统安装。生产设置页已移除新增的折叠预览，恢复旧版控件顺序。保留的浏览器预览工具仅用于历史测试。

## 组件与管理窗口

时钟、日历和待办使用独立原生会话。管理窗口关闭后，启用的组件或待提醒任务可以继续运行。

Ant Design不随程序分发；开关用同尺寸CSS实现，时间样式使用共用自绘下拉，保留深色弹层与选中标记。`settings-frame.js` 提供返回/标题/说明/标签/内容框架及选择器，组件只提供内容和动作；不承担服务或持久化。原生菜单/编辑器独立为 `platform/windows/widget_ui`，不依赖时钟核心。未接入开关仍禁用。图标使用原标题栏SVG/Segoe字形与内联返回SVG。

## 桌面音乐

`music-desktop.js` 负责桌面组件开关和材质。原生端通过 `musicDesktop` 打开设置，通过 `music-desktop` 接收设置请求。组件直接显示 Windows 媒体会话提供的标题、艺人、封面和进度，向当前会话发送播放、暂停或切歌命令。没有在线账号、歌曲导入和歌词请求。
## 边界协议

`bridge.js` 校验并发送窗口、组件及本地壁纸等命令。以下是部分字符串协议示例。

```
v1|ready
v1|window|minimize
v1|window|maximize
v1|window|close
v1|window|drag
v1|clock|enabled|true
v1|clock|enabled|false
v1|clock|style|welfare
v1|clock|style|mond
v1|clock|style|insideDream
v1|clock|style|sevenSegment
v1|clock|style|pixel
v1|clock|style|simple
v1|clock|style|largeDate
v1|clock|style|analogClassic
v1|clock|style|digitalCard
v1|clock|style|analogMinimal
v1|clock|style|analogSquare
v1|clock|material|none
v1|clock|material|liquid-glass
v1|clock|material|frosted-glass
v1|clock|reset
v1|calendar|enabled|true
v1|calendar|enabled|false
v1|calendar|theme|spacious
v1|calendar|theme|split
v1|calendar|material|liquid-glass
v1|calendar|material|frosted-glass
v1|calendar|textColor
v1|calendar|highlightColor
v1|calendar|reset
```

入站为WebView的message事件对象：`{version:1,type:'settings',clock:{enabled,style},saved:boolean}`，`{version:1,type:'visibility',visible:boolean}`，`{version:1,type:'window',fullscreen:boolean}`，以及 `{version:1,type:'navigate',page:'clock'|'calendar'}`。全部校验后处理。更改设置时不先宣称成功，直到宿主回执；时钟回执false显示失败；无宿主时两个组件都显示未连接。宿主设置回执只更新所属组件控件，不销毁select及预览区域。

日历独立回执为 `{version:1,type:'calendar-settings',calendar:{enabled,theme,material,textColor,highlightColor,locked,running},saved,error,materialStatus,loadStatus,result}`。`materialStatus` 为 `inactive`、`native-starting`、`native-ready` 或 `transparent-fallback` 之一。只允许列出的字段、固定主题与材质、布尔值及严格 `#rrggbb[aa]` 十六进制颜色（入站大小写均可，页面显示大写）。错误限定为空字符串、`invalid/runtime/save/rollback/load`。`CalendarActionForPage` 仅映射启用、主题、材质、恢复默认；颜色命令不带颜色值，留给 Shell 打开原生 RGBA 编辑器。

`CalendarPageState(controller, loadStatus=Loaded, result=Snapshot)` 总是输出固定 `loadStatus` 与 `result`，不拼接任意错误文本。`loadStatus` 来自 `calendar_preferences_store.h`，只能为 `loaded/fresh/recovered-backup/failed`。`result` 只能为 `snapshot/applied/cancelled`；只有 `applied` 且控制器无错误时 `saved=true`。初读、默认值和取消均不称保存成功；取消回当前快照与旧控制器错误，页面保留之前的错误。读取失败显示默认配置未保存提示；备份恢复提示持续至真正成功保存，由宿主在成功保存后改传 `Loaded`。`failed` 可与 `runtime` 等控制器错误共存。JS 为初定协议兼容允许省略两个扩展字段：缺省 `loadStatus=loaded`，缺省 `result` 按 `saved` 推导为 `applied/snapshot`。时钟和日历的 pending/error 完全独立。

日历设置来源为历史 `panel/DesktopWidgetDetails.tsx` 与 `widgetManagerModel.ts`：原描述、经典/舒展主题、液态/磨砂玻璃名称、240×38px颜色控件及28px圆色块；复用 `settings-frame.js`，不改变共享返回位置及卡片材质。当前说明应区分本地提醒、真实材质准备/就绪/降级和未接功能；不能继续沿用C批仅保存提醒字段的历史描述。原生日程编辑与清单几何取自 `calendar-todos.css` 全加载顺序；原生 Unicode EDIT 保留文本编辑能力，数据经独立 TodoSession 与命令端口保存，窗口与 renderer 不读写 JSON。

宿主Ready分别发送时钟与日历快照，然后处理待打开的设置页面。可信WebView命令先投递至管理窗口消息队列，再打开原生模态编辑器，避免在WebView事件回调栈内嵌套消息循环。颜色取消、管理窗口关闭或应用退出均不保存待提交颜色；真正保存成功才清除备份恢复提示。测试可在verification模式注入一次Ready脚本以走真实 `chrome.webview.postMessage`，产品入口不暴露该能力，也未新增页面测试协议。当前宿主接线的验证范围与剩余缺口见 `docs/verification/2026-09-25-calendar-native-window.md`。

应用应通过WebView2虚拟域名只读映射本目录载入（宿主使用 `https://lume.local/index.html`）；本目录所有资产URL仍为相对路径，不依赖网络或localhost服务器。

当前阶段与待验收项见[实施审计](../../docs/verification/2026-09-26-implementation-status.md)。以上参数来源不等于所有页面已完成实窗视觉对照。

## 管理界面验证

在本目录运行 node --test "tests/*.test.js"。浏览器测试需设置 LUME_UI_BROWSER_TESTS=1，并提供 Edge 与 Playwright。
相关用例包括 management-shell、wallpaper-browser、wallpaper-preview-browser 和 application-settings。
测试夹具由 StageUi 排除。组件测试只使用模拟媒体会话。

## 界面资源范围

`cmake/StageUi.cmake` 统一生成程序和恢复副本使用的清单。图标目录 `assets/icons/lume-rounded-v1/` 下的 `*-256.png` 是开发母版，运行时只使用各尺寸的派生图标。
灵动岛设置保留展开态组件、样式卡片和工具拖放预览。通知页的下班提醒只设置启用状态和时间。

## Lume 管理界面字体（assets/fonts/lume）

- 管理界面随包使用 Inter 可变字体与 Noto Sans SC 可变字体。CSS 和 WOFF2 来自 Google Fonts 的 `Inter` v21 与 `Noto Sans SC` v41 分发，下载时使用桌面 Chrome User-Agent；Inter 保留 7 个 `unicode-range` 分片，Noto Sans SC 保留 101 个中文子集分片。运行时只读取本地 `assets/fonts/lume/`，不连接 Google Fonts 或其他 CDN。
- 许可证原文保存在 `assets/fonts/lume/Inter-OFL.txt` 与 `assets/fonts/lume/NotoSansSC-OFL.txt`。前者为 Copyright 2020 The Inter Project Authors，后者为 Copyright 2014-2021 Adobe，均采用 SIL Open Font License 1.1。
- `cmake/StageUi.cmake` 将 WOFF2、CSS 和两份许可证一起纳入 UI 清单及完整性校验。`design-system.css` 是管理界面的最终共享主题，取代仅作用于设置页的旧覆盖样式；`index.html` 预加载 Inter 拉丁分片并保留现有 `font-src 'self'` CSP。
