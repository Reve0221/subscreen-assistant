<img src="assets/icon.svg" width="64" height="64" alt="副屏助手">

# 副屏助手 (Subscreen Assistant)

专为 Windows 下方小尺寸高分副屏（如 10.5 寸 4K @ 200% DPI，1920×1080 逻辑视口）打造的桌面中控工作台，基于 **Electron + React + Vite + TypeScript + Koffi (Win32)** 构建。

## 核心功能

- **四档多分辨率自适应引擎（自动匹配工作区 DIP）**
  - **竖屏 / 方屏（`W/H ≤ 1.35`）**：顶栏监控 + 上全宽主外窗槽 + 下双栏 Agent 与家居/应用。
  - **超宽条屏（`W/H ≥ 2.4 且 W ≥ 1400`）**：横向三栏（左 Agent + 中单行监控配 4×2 统一控制带 + 右全高外窗）。
  - **标准宽屏（`W ≥ 1600 且 H ≥ 900`）**：左栏「上 AI Agent + 下性能监控与媒体」、中栏全高 `2×7` HA 智能家居与快捷应用自适应共享、右栏全高 QQ/视频；点选 Agent 自动合并左+中栏与 QQ 并排。
  - **紧凑横屏（其余横屏，含 `1280×720` / `1366×768`）**：58 DIP 精简顶栏 + 左综合控制 / 右保底 ≥640 DIP 外窗槽，矮屏自动切分页。
  - 内置外窗最小宽高安全保护闭环（超限警告 / 严重越界自动取消吸附恢复原位），并在「设置」中支持手动切换或预览任意布局档位。
- **AI Agent 管理与并排展开**
  - 自动探测本机运行中的 T3 Code / Antigravity / Codex / Claude / DSH / Cursor 等窗口。
  - 点击任意项目卡片即可将其覆盖展开到左侧 + 中栏，与右侧 QQ 窗口左右并排工作；支持全局快捷键（默认 `Ctrl+Alt+A`）一键收起返回监控与家居中控。
  - 可选开启本地 `127.0.0.1` HTTP Webhook（`POST /events/agent`）接收外部审批与任务状态事件。
- **硬件监控 + 自适应智能家居 & 快捷启动（中栏）**
  - 实时采集 CPU / GPU / 内存 / 网速指标，提供媒体控制、暗化防烧屏、置顶与防误触锁定。
  - **智能家居控制**：内置 Home Assistant REST + WebSocket 实时适配器（支持自选开关、过滤离线与杂项实体、敏感开关二次确认防误触），预留 `mijia-api` 适配器接口。
  - **快捷打开**：支持一键启动本地 `.exe / .lnk / .url` 或 `steam://` 协议游戏/软件，支持自动扫描桌面与开始菜单快捷方式。
  - **自适应共用空间**：智能家居与快捷打开共用中栏 `2×7` 空间，各自至少保留 `2×1`，空态自动收缩并将空间让给另一模块。
- **动态窗口槽位（右栏）**
  - **QQ 自动吸附与双开分屏**：Win32 DWM 隐形边框补偿与协同 `TopMost` 层级，支持 `Ctrl+Alt+Q` 一键吸附 / 解锁及恢复原位；吸附后自动收起顶部栏最大化聊天高度。新增 **QQ 双开模式**，可将 QQ 显示区平分为两份（支持**上下平分 / 左右平分**与一键互换），同时展示两个不同 QQ 窗口；未显示 QQ 时提供 **「显示 QQ」** 一键将其唤起至前台。
  - **攻略视频双模式**：支持 `Ctrl+Alt+V` 吸附浏览器画中画（PiP）窗口，或粘贴 B站 / YouTube 链接在隔离 `<webview>` 中精简播放。
- **统一设置与安全设计**
  - 点击中栏底部「设置」即可配置所有可选 API（Home Assistant 地址与令牌、`mijia-api` 路径、Agent Webhook 端口、外部 MCP 端点、目标副屏与全局快捷键）。
  - 仓库内**不含任何个人 IP、账号或访问令牌**；运行时令牌通过 Electron `safeStorage`（Windows DPAPI）加密保存于本机用户数据目录，可随时在设置中一键清除。

## 本地开发与运行

前置要求：Windows 10/11、Node.js、pnpm。

```powershell
pnpm install
pnpm typecheck
pnpm build
pnpm start
```

开发模式（热重载）：

```powershell
pnpm dev
```

打包 Windows 便携版（输出至 `dist/SubscreenAssistant-*-win-x64-portable.zip`）：

```powershell
pnpm pack:portable
```

## 目录结构

```text
src/
├── main/
│   ├── agents/       # 本机 Agent 窗口探测与本地 Webhook
│   ├── apps/         # 快捷应用/游戏启动与快捷方式扫描
│   ├── display/      # 多屏识别与 DipRect/PhysicalRect 换算
│   ├── home/         # Home Assistant WS/REST 与扩展 Provider 接口
│   ├── metrics/      # CPU / GPU / 内存 / 网速监控
│   ├── settings/     # 可选 API 与应用偏好持久化
│   └── windows/      # Koffi Win32 API 与双槽位窗口吸附引擎
├── preload/          # 白名单 contextBridge 桥接
├── renderer/         # React + TypeScript 三栏触控界面
└── shared/           # 前后端共享 IPC 与数据契约
```
