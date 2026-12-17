# Windows 灵动岛

入口是桌面美化页的独立卡片，默认关闭，不依赖 Dock。

## 结构

- `core/dynamic_island/island_model.*`：媒体快照与专注计时。
- `core/dynamic_island/compact_widgets.h`：左右小组件稳定 ID。
- `platform/windows/dynamic_island/island_window.*`：独立 HWND、动画、音乐/提醒展开态、输入与材质。
- `platform/windows/dynamic_island/compact_widgets.*` 读取并绘制实际收缩态组件。旧配置中的左右组件 ID 仍可读取。
- `apps/shell/dynamic_island_session.*` 管理生命周期、偏好保存和失败回退。
- `ui/dynamic-island.js` 与 `ui/expanded-widgets.js` 提供展开态组件、样式和行为设置。样式卡片与工具拖放预览由管理页渲染。

## 通知

接收 QQ 和微信通知，保留待办、喝水、久坐、睡眠、下班及天气提醒。下班提醒按本地时间显示文字。加载旧偏好时沿用开关和时间，忽略原语音样式和公告开关。历史中的旧公告会被逐条跳过，其他本地记录仍可查看。

## 资源与验证

- 按真实组件和提醒的需要申请共享天气数据和性能采样，释放窗口时解除资源占用。
- 动画只在过渡期间运行；播放频谱 80ms 重绘只在实际可见时运行。关闭释放 HWND、钩子、定时器、位图、画布和玻璃。
- `lume-dynamic-island-test` 覆盖原生点击、滚轮、左右选择、天气和性能资源启停、提醒、保存回退及窗口绘制；`lume-desktop-dynamic-island-test` 覆盖真实管理页协议。
