# 副屏助手｜架构与需求审查报告

**审查结论：建议采用 Electron + React + Vite + TypeScript + Koffi，继续推进 Demo。** 现有三栏设计方向合理，但需要优先验证真实 QQ 窗口的尺寸限制、跨屏 DPI 换算和智能家居的认证路线。

智能家居建议正式纳入第一版架构，采用**中栏自选快捷开关 + 独立设备适配器**的方案，近期接入米家，后续兼容 Home Assistant。

本次已只读审查 [README.md](../README.md) 和 [交互草图](./wireframe.html)，并通过 Windows 原生 API 核对本机显示器与 QQ 窗口信息。未修改仓库文件、移动窗口或读取聊天内容。

---

## 一、10.5 寸副屏布局与交互审查

### 1.1 本机硬件实测

通过 Per-Monitor DPI 感知模式重新读取显示器参数，确认如下。

| 显示器 | 物理分辨率 | 系统缩放 | 逻辑分辨率 | 可用工作区 |
|---|---:|---:|---:|---:|
| DISPLAY3 主屏 | 3840×2160 | 150% | 2560×1440 | 2560×1392 |
| DISPLAY1 下方副屏 | 3840×2160 | 300% | 1280×720 | 1280×672 |
| DISPLAY2 右侧副屏 | 2560×1440 | 100% | 2560×1440 | 2560×1392 |

有两个值得立即纳入设计的发现。

- 主屏确实是 4K、150% 缩放。
- **下方副屏的 Windows 任务栏占用了 48 DIP，即 144 个物理像素。**

必须明确 Demo 是覆盖任务栏的全屏模式，还是保留任务栏的工作区模式。建议默认提供无边框全屏，同时兼容 1280×672 的工作区布局。

### 1.2 三栏比例可以保留，但右栏存在尺寸误判

当前 [草图第 90 行](./wireframe.html) 使用：

```css
grid-template-columns: 30% 21% 1fr;
gap: 8px;
padding: 8px;
```

假设实际应用的 `.screen` 正好为 1280×720，扣除容器内边距、栏间距和右栏边框后，计算结果为：

| 区域 | 草图标称 | 按当前 CSS 推算 |
|---|---:|---:|
| 左栏 | 380 DIP | 379.2 DIP |
| 中栏 | 265 DIP | 265.4 DIP |
| 右栏外部 | 615 DIP | 603.4 DIP |
| **QQ 可覆盖区域** | **616 DIP** | **约 587.4 DIP** |

[草图第 899 行](./wireframe.html) 标注的 `616×648 DIP` 不能直接作为 Win32 吸附参数。

而且当前草图还有外部模拟边框和场景工具栏，正式应用应将这些预览元素移除。

**建议保留三栏视觉结构，右栏增加可调宽度和自动适配机制。**

| 布局模式 | 左栏 | 中栏 | 右栏 | 使用场景 |
|---|---:|---:|---:|---|
| 标准 | 30% | 21% | 49% | 默认布局 |
| QQ 宽屏 | 26% | 19% | 55% | QQ 最小宽度较大 |
| QQ 优先 | 23% | 17% | 60% | 极限兼容，精简监控内容 |
| 视频 | 30% | 21% | 49% | 视频与快捷控制 |

所有布局都应以实际 DOM 矩形作为吸附依据。

### 1.3 触控热区明显偏小

10.5 寸、16:9 屏幕的实际宽度约为 232 mm。按 1280 DIP 计算，40 DIP 对应约 7.3 mm。

微软建议一般触控目标约为 7.5 mm，当前草图大量使用 9～11px 字体和约 20～26px 高的按钮，鼠标可以操作，手指容易误触。[微软触控设计指南](https://learn.microsoft.com/en-us/windows/apps/design/input/guidelines-for-targeting)

建议统一以下尺寸。

| 元素 | 建议尺寸 |
|---|---|
| 常规正文 | 13～14 DIP |
| 次要说明 | 11～12 DIP |
| 核心数字 | 18～24 DIP |
| 一般触控按钮 | 至少 42×42 DIP |
| 吸附、切换等高频按钮 | 高 48～52 DIP |
| 智能家居开关 | 高 52～60 DIP |
| 相邻按钮间距 | 6～8 DIP |
| 审批、危险操作 | 高 48 DIP，并与其他操作明显分隔 |

另外，左栏 Agent 列表当前使用 `overflow: hidden`，任务增加后会直接被裁掉，应改为可滚动列表，待处理任务置顶。

### 1.4 智能家居的最佳放置方式

**推荐中栏常驻四个自选开关，完整设备管理通过抽屉展开。**

不建议增加第四栏，现有宽度已经紧张。也不建议把家居控制完全放到右栏，否则看 QQ 或攻略时需要中断当前内容。

中栏建议重新分配为：

```text
┌─────────────────────────┐
│ 18:24          星期二    │
├────────────┬────────────┤
│ CPU   28%  │ GPU   41%  │
│ MEM   57%  │ NET  4.2M  │
├────────────┴────────────┤
│   QQ 聊天  │  攻略视频   │
│      📌 吸附 / 解锁      │
├─────────────────────────┤
│ 智能家居          编辑   │
│ ┌─────────┬───────────┐ │
│ │ 书桌灯  │   风扇    │ │
│ │   开    │    关     │ │
│ ├─────────┼───────────┤ │
│ │ 主灯    │  空气净化 │ │
│ │   关    │    开     │ │
│ └─────────┴───────────┘ │
├─────────────────────────┤
│     媒体播放与音量       │
│   暗化   置顶   锁定     │
└─────────────────────────┘
```

建议用以下交互实现用户自选。

- 默认展示 2×2，共四个快捷开关，可调整为两至六个。
- 点击「编辑」进入设备选择页，支持按房间、设备类型和名称筛选。
- 支持自定义显示名称、图标、排序、替换和取消固定。
- 短按执行开关，长按打开亮度、风速、温度等详细控制。
- 一个设备可固定多个独立开关，例如智能插排的不同插孔。
- 离线、状态未知、执行中和执行失败需要独立显示。
- 门锁、燃气阀等高风险设备默认不提供一键执行。

设备管理抽屉建议向左展开，覆盖 Agent 区域，避免与外部 QQ 窗口产生遮挡冲突。

### 1.5 草图中需要修正的其他交互

| 问题 | 建议 |
|---|---|
| 视频模式点击中栏「吸附画中画」实际切回 QQ | 将模式切换和窗口吸附拆成独立操作 |
| 快捷批准可以再次点击撤销 | 改成一次性请求，等待真实执行回执 |
| 暗化只修改 CSS 透明度 | 明确不能影响外部 QQ、PiP 窗口 |
| 置顶、防误触目前只有提示 | 实现独立状态并持久化 |
| 媒体按钮是普通 `span` | 改成实际按钮并扩大触控热区 |
| 视频输入框是普通 `div` | 改成可粘贴、可校验的输入框 |

---

## 二、Windows 原生窗口吸附技术风险

**这是整个项目优先级最高的技术验证项。**

### 2.1 真实 QQ 窗口实测结果

本机当前检测到一个可见的 `QQ.exe` 窗口。

| 属性 | 实测结果 |
|---|---|
| 所在屏幕 | DISPLAY2 |
| 窗口位置 | 4170, 175 |
| 当前窗口尺寸 | 1585×949 物理像素 |
| 当前 DPI | 96，即 100% |
| DPI 感知模式 | **Per-Monitor v1** |
| 最大化 / 最小化 | 均否 |
| DWM 可见边框 | 与当前窗口矩形一致 |

这意味着 QQ 当前支持按显示器 DPI 感知，但与建议采用 PMv2 的助手存在实现差异。

**当前尺寸不代表 QQ 最小尺寸。** 本次只读审查没有移动、缩放 QQ，因此最低允许宽高仍需在开发阶段实测。

尤其需要注意，当前标准布局只有约 587 DIP 的窗口宽度。即使目标屏幕有 3840 个物理像素，300% 缩放也不会自动解决 QQ 的逻辑最小宽度限制。

### 2.2 DPI 坐标换算

建议明确区分三种坐标。

| 坐标体系 | 用途 |
|---|---|
| CSS 像素 | React 页面布局 |
| Electron DIP | 显示器定位、应用窗口布局 |
| Win32 物理像素 | 真实 QQ、PiP 窗口定位 |

本机副屏物理原点为 `(0,2160)`。

假设一个槽位在副屏内部的逻辑矩形为 `(680,40,580,640)`，在应用无额外缩放、客户区与副屏原点一致时，物理矩形为：

```text
X = 0 + 680 × 3 = 2040
Y = 2160 + 40 × 3 = 2280
W = 580 × 3 = 1740
H = 640 × 3 = 1920
```

最容易出现的错误是把已经属于物理坐标的副屏原点再次乘以 3。

推荐执行流程：

1. Renderer 使用 `ResizeObserver` 获取槽位最新矩形。
2. 主进程确认当前 BrowserWindow 所在显示器及页面缩放。
3. 使用 Electron `screen.dipToScreenRect()`，或在 PMv2 上下文取得真实客户区物理原点并换算局部矩形。
4. 将结果统一转换成物理像素。
5. Win32 Adapter 调用 `SetWindowPos`。
6. 等待目标窗口完成 DPI 重排，重新测量并做有限次数校正。

不同坐标来源只转换一次。建议固定助手的页面缩放为 100%，禁止将浏览器页面缩放当作系统 DPI 缩放。

参考 [Electron Screen API](https://www.electronjs.org/docs/latest/api/screen)、[微软高 DPI 桌面应用指南](https://learn.microsoft.com/en-us/windows/win32/hidpi/high-dpi-desktop-application-development-on-windows)。

### 2.3 主要 Win32 风险及应对策略

| 风险 | 严重性 | 建议 |
|---|---|---|
| QQ 最小宽度超过槽位 | 极高 | 首先实测，支持宽屏布局及独立聊天窗口 |
| 跨屏后 QQ 二次调整大小 | 高 | 先移到目标屏，再按新 DPI 调整尺寸并复测 |
| 隐形边框导致对齐偏移 | 高 | 对比 `GetWindowRect` 与 DWM 可见边框 |
| 助手置顶遮挡 QQ | 高 | 默认关闭全局置顶，采用协调的窗口层级 |
| 点击助手导致 QQ 被盖住 | 高 | 优先采用分离窗口或真实留空区域 |
| PiP 类名与普通浏览器相同 | 高 | 综合进程、样式、尺寸、用户选择识别 |
| QQ 重启导致 HWND 失效 | 高 | 每次操作验证窗口及进程身份 |
| 快捷键已被占用 | 中 | 检查注册结果，支持修改快捷键 |
| 助手异常退出 | 高 | 持久化窗口原始状态，支持恢复 |
| 休眠、拔屏、缩放变化 | 高 | 监听显示器变化，重新计算并验证 |

### 2.4 隐形窗口边框

Windows 的 `GetWindowRect` 可能包含不可见调整边框，而且会受到 DPI 虚拟化影响。`DWMWA_EXTENDED_FRAME_BOUNDS` 可以取得可见窗口范围。[微软 GetWindowRect 文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowrect)

建议动态测量：

```text
原生外框 = GetWindowRect(hwnd)
可见边框 = DwmGetWindowAttribute(hwnd, 9)

根据两者四边差值反推 SetWindowPos 参数
```

本机当前 QQ 的两种矩形完全一致。但切换到 300% DPI 后仍应重新测量，避免硬编码补偿值。

### 2.5 Z-Order 是比透明度更棘手的问题

一个覆盖全屏的 Electron 窗口，即使右侧只绘制了占位背景，也可能在被点击激活后盖住 QQ。

建议分阶段处理。

**P0 使用普通窗口吸附。**

- 助手默认不全局置顶。
- 使用 `SWP_NOACTIVATE` 避免吸附过程抢走焦点。
- 用户点击助手后，按需协调 QQ 与助手的相对层级。
- 发现用户主动拖走 QQ 时暂停跟随，避免双方反复调整。
- 不修改 QQ 的永久置顶状态。

**P1 优先考虑分离窗口架构。**

```text
┌─────────────────────┬─────────────────────┐
│                     │ Electron 槽位标题栏 │
│  Electron 主控制窗   ├─────────────────────┤
│                     │                     │
│  Agent + 中控 + 家居 │     真实 QQ 窗口     │
│                     │                     │
└─────────────────────┴─────────────────────┘
```

左中栏与右侧标题栏由助手管理，QQ 所在区域没有覆盖它的 Electron 主窗口，从结构上降低窗口层级冲突。

**不建议通过 `SetParent` 强行把 NTQQ 嵌入 Electron。** 微软明确说明跨进程、不同 DPI 感知模式下可能出现异常和 DPI 感知重置。[SetParent 官方文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setparent)

### 2.6 NTQQ 最小尺寸验证方案

建议把以下验证放在 UI 精修之前。

1. 分别测试 QQ 主窗口和独立聊天窗口。
2. 移动到 300% DPI 副屏。
3. 请求调整为标准槽位大小。
4. 读取实际窗口矩形，比较请求与结果。
5. 分别测试 55%、60% 的宽屏槽位。
6. 检查聊天输入框、联系人列表、弹出菜单及文件发送功能是否正常。

如果窗口仍无法容纳，降级顺序建议为：

- 优先使用 QQ 独立聊天窗口。
- 自动切换 QQ 宽屏布局。
- 收起部分中控详细指标。
- 提供仅定位、保留原始窗口宽高的兼容模式。

不建议为了强制缩小窗口而修改 QQ 的内部样式或注入代码。

### 2.7 PiP 与内置视频应拆成两条路线

**路线 A：吸附现有浏览器 PiP。**

适合率先实现。保留浏览器已有的登录、会员、弹幕、播放权限及视频解码环境。

识别候选窗口时综合判断：

- 浏览器进程。
- 顶层窗口、可见状态、窗口样式。
- 置顶属性与宽高比例。
- 最近出现时间。
- 多候选情况下由用户选择。

不能只依赖 `Chrome_WidgetWin_1`，普通 Chromium 窗口也可能使用相同类名。

视频槽位还应保持原始画面比例。约 587 DIP 宽的 16:9 视频只需要约 330 DIP 高，其余区域可以放链接、收藏、播放记录和控制面板。

**路线 B：内置链接播放。**

建议后续采用隔离的 `WebContentsView`，优先使用平台允许的嵌入播放器。

需要提前考虑：

- B站登录、会员及部分视频的嵌入限制。
- YouTube 嵌入授权、来源标识及错误码 153。
- 部分视频禁止嵌入或需要浏览器登录。
- 播放失败时提供「浏览器打开并吸附 PiP」。

远程页面必须禁用 Node 权限，与本地控制面板的 IPC、智能家居和 Agent 接口隔离。[Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)、[YouTube 播放器接口](https://developers.google.com/youtube/iframe_api_reference)

### 2.8 窗口恢复机制

吸附前保存：

```ts
interface WindowSnapshot {
  hwnd: string
  pid: number
  processStartedAt: number
  executable: string
  placement: WindowPlacement
  originalRectPx: Rect
  wasTopMost: boolean
  displayId: string
}
```

建议区分两种操作：

- **解锁**：停止跟随，允许自由拖动。
- **恢复原位**：恢复吸附前位置、大小、最大化与置顶状态。

正常退出时恢复，异常退出时通过启动恢复记录处理。恢复前必须验证进程身份，避免 HWND 被复用后误操作其他程序。

`WINDOWPLACEMENT` 包含工作区坐标，应通过匹配的 `GetWindowPlacement` / `SetWindowPlacement` API 恢复。[微软 WINDOWPLACEMENT 文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-windowplacement)

---

## 三、AI Agent 接入与安全边界

### 3.1 三种 Agent 的真实接入可行性

| 能力 | T3 Code | Codex | Claude Code |
|---|---|---|---|
| 进程与窗口探测 | 可行 | 可行 | 可行 |
| 聚焦应用窗口 | 可行 | 可行 | 可行 |
| 获取真实任务状态 | MCP / Events | App Server | Hooks |
| 等待审批提醒 | 可行 | 可行 | 可行 |
| 快捷发送指令 | 授权后可行 | 受管理会话可行 | 需要会话桥接 |
| 副屏直接审批 | 当前接口受限 | 受管理会话可行 | 需明确接入权限 Hook 或 SDK |

### 3.2 T3 Code 应优先做真实接入

这是本项目现阶段最有价值的接入对象。

T3 Code 官方已经提供外部 MCP 接入能力，支持读取项目与线程、查询状态、监控事件，以及在相应授权下发送消息。[T3 Code Outside Agents](https://t3.codes/docs/outside-agents)

建议：

- 使用只读授权连接本地 T3 MCP。
- 首次读取线程快照。
- 订阅任务和审批事件。
- 定期重新同步，处理断线和事件遗漏。
- 使用线程返回的链接跳转对应会话。
- 将等待输入和等待权限审批分别展示。

**当前可用的 `t3_pending_request` 接口明确不能批准权限请求。**

因此建议把草图中的「快捷批准」先替换为「查看并审批」，点击后跳转对应 T3 会话。等存在明确支持的审批接口后，再启用副屏直接批准。

### 3.3 Codex

Codex 官方 App Server 提供结构化会话、事件流以及命令执行和文件修改审批请求。[Codex App Server](https://developers.openai.com/codex/app-server/)

可以通过 Node 子进程与 JSON-RPC 进行集成。

需要区分：

- 助手自己连接或管理的 Codex 会话，可以接收正式审批请求。
- 已经在其他工具中运行的 Codex 会话，不能通过发现进程就取得审批控制权。

对于 T3 托管的 Codex，建议直接读取 T3 的任务状态，避免重复展示。

### 3.4 Claude Code

优先使用官方 Hooks：

- `SessionStart`
- `UserPromptSubmit`
- `PermissionRequest`
- `Notification`
- `Stop`
- `StopFailure`

通过本地事件桥将会话状态推送给助手。初期只用于提醒，不修改现有权限决策流程。

Claude Code 存在正式的权限 Hook 决策机制，接入前需要处理超时、与其他审批端竞争以及同一请求重复响应等问题。[Claude Code Hooks](https://code.claude.com/docs/en/hooks)

### 3.5 统一 Agent 模型

```ts
interface AgentSession {
  id: string
  provider: 't3' | 'codex' | 'claude'
  title: string
  project?: string

  status:
    | 'running'
    | 'waiting_approval'
    | 'waiting_input'
    | 'completed'
    | 'error'
    | 'unknown'

  source: 'api' | 'hook' | 'process' | 'mock'
  updatedAt: number

  capabilities: {
    focus: boolean
    sendMessage: boolean
    approve: boolean
  }
}
```

进程探测只能证明程序存在，无法可靠判断任务是否完成、是否等待审批。因此必须保留 `unknown` 和数据来源字段。

### 3.6 审批安全边界

建议明确约束：

- 不模拟键盘输入 `Y` 或 Enter 来批准任务。
- 不读取、修改第三方工具的内部数据库。
- 不提供默认的「全部批准」按钮。
- 审批请求绑定具体工具、会话、请求 ID 和有效期。
- 显示实际命令、工作目录、文件修改范围。
- 请求在主屏完成后，副屏立即失效。
- 未收到正式回执前保持执行中状态。

聚焦窗口使用 `SetForegroundWindow`，若 Windows 拒绝前台切换，则闪烁任务栏或打开应用提供的会话链接。[微软 SetForegroundWindow 文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow)

---

## 四、智能家居架构审查

### 4.1 推荐总体架构

**把智能家居做成可替换数据源的功能模块。用户固定的是一个具体控制能力，而非某个厂商的设备 ID。**

```text
React 智能家居面板
        │
        ├── 自选开关 / 排序 / 编辑
        ├── 状态展示 / 离线提示
        └── 亮度 / 风速 / 温度控制
        │
  SmartHomeService
        │
        ├── 统一实体与能力模型
        ├── 控制命令与状态同步
        ├── 用户配置与设备绑定
        └── 错误处理与缓存
        │
   Provider Adapter
        │
        ├── MockProvider
        ├── MiHomeProvider
        │      ├── MIoT Cloud
        │      └── miIO / MIoT LAN
        └── HomeAssistantProvider
               ├── WebSocket
               └── REST API
```

UI 层不出现 `did`、`siid`、`piid`、`entity_id` 等具体平台字段。

### 4.2 统一能力模型

```ts
type CapabilityKind =
  | 'power'
  | 'brightness'
  | 'colorTemperature'
  | 'targetTemperature'
  | 'fanSpeed'
  | 'mode'
  | 'sensor'
  | 'scene'

interface Capability {
  id: string
  kind: CapabilityKind
  readable: boolean
  writable: boolean
  valueType: 'boolean' | 'number' | 'enum' | 'action'
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: string[]
}

interface HomeEntity {
  id: string
  name: string
  room?: string
  deviceId: string
  capabilities: Capability[]
  availability: 'online' | 'offline' | 'unknown'
}
```

核心是将物理设备、逻辑实体和可执行能力分开。

例如一台米家智能插排可能包含：

| 物理设备 | 逻辑实体 | 控制能力 |
|---|---|---|
| 智能插排 | 插孔 1 | 开关 |
| 智能插排 | 插孔 2 | 开关 |
| 智能插排 | USB 供电 | 开关 |
| 智能插排 | 总功率 | 只读传感器 |

用户可以只固定其中一个插孔。

### 4.3 用户自选配置 Schema

建议使用稳定的本地逻辑 ID，单独保存平台绑定关系。

```json
{
  "schemaVersion": 1,
  "panels": {
    "homeQuick": {
      "columns": 2,
      "tiles": [
        {
          "id": "tile-01",
          "entityRef": "desk-lamp",
          "capability": "power",
          "label": "书桌灯",
          "icon": "lamp",
          "order": 0,
          "confirm": false
        },
        {
          "id": "tile-02",
          "entityRef": "desk-fan",
          "capability": "power",
          "label": "风扇",
          "icon": "fan",
          "order": 1,
          "confirm": false
        }
      ]
    }
  }
}
```

独立的设备绑定表示例：

```json
{
  "desk-lamp": {
    "activeProvider": "mihome",
    "bindings": {
      "mihome": {
        "accountRef": "mi-account-1",
        "region": "cn",
        "did": "example-device-id",
        "properties": {
          "power": { "siid": 2, "piid": 1 }
        }
      },
      "homeassistant": {
        "entityId": "light.desk_lamp"
      }
    }
  }
}
```

其中的 MIoT 属性编号仅为示例，实际需要根据具体设备 Spec 确认。

后期迁移至 HA 时，只需要补充 HA 实体绑定并切换 Provider，原有开关位置、图标、名称和排序全部保留。

**可以实现 UI 与快捷面板配置零重构，但不能保证不同平台的设备自动一一对应。** 应提供一次性的实体重新绑定界面。

### 4.4 Provider 接口建议

```ts
interface SmartHomeProvider {
  readonly id: string

  connect(): Promise<void>
  disconnect(): Promise<void>

  discover(): Promise<HomeEntity[]>

  getState(entityId: string): Promise<EntityState>

  execute(command: HomeCommand): Promise<CommandResult>

  subscribe(
    listener: (event: HomeEvent) => void
  ): () => void
}
```

另外需要统一处理命令状态：

```text
已确认关闭
    ↓ 点击开启
正在开启
    ↓ 收到设备状态回报
已确认开启
```

云端返回请求成功，不一定意味着物理设备已经执行成功。建议命令执行后等待推送或主动回读。

尽量发送明确的 `setPower(true)` 和 `setPower(false)`，减少因超时重试导致重复反转开关的问题。

---

## 五、MiHome / MiAPI 直连的真实工程风险

### 5.1 首先明确 MiAPI 的含义

目前尚未确认需求中的 MiAPI 指向哪个具体 SDK、第三方服务或开放平台。

公开资料可以确认小米有 MIoT 设备规范，以及官方维护的 Xiaomi Home Home Assistant 集成。但不能由此推断任意 Windows 桌面应用都能直接使用同一套云端 OAuth 权限。

建议现阶段把 MiAPI 作为 `MiHomeProvider` 的预期实现来源，具体 SDK 通过独立验证后确定。

### 5.2 主要风险

| 风险 | 实际影响 | 推荐处理 |
|---|---|---|
| 小米账号验证码、二次验证 | 自动登录失败 | 提供用户参与的授权流程 |
| Token 失效 | 开关突然失效 | 刷新机制及重新授权入口 |
| 区域差异 | 登录成功但没有设备 | 支持明确选择账号对应区域 |
| MIoT 型号差异 | 同类设备属性编号不同 | 根据设备型号动态加载 Spec |
| 老设备协议差异 | 无法使用统一云端指令 | 单独处理旧 miIO 设备 |
| 蓝牙、ZigBee、Mesh | PC 无法直接访问 | 通过合适的网关或云端 |
| 云端接口变化 | 整个功能模块失效 | 独立适配器及版本管理 |
| 云端限流 | 状态刷新延迟 | 合并请求、优先订阅、退避重试 |
| Windows 防火墙、网络隔离 | 局域网发现失败 | 支持手工绑定和网络诊断 |

米家不同区域的数据相互隔离。小米官方 HA 集成也明确说明了地区选择、云端通信、网关和局域网控制范围。[小米官方 Xiaomi Home 集成](https://github.com/XiaoMi/ha_xiaomi_home)

### 5.3 MIoT Spec 与 miIO 的区别

| 特性 | MIoT Spec | 旧 miIO |
|---|---|---|
| 控制方式 | 服务、属性、动作、事件 | 型号相关的方法调用 |
| 常见标识 | SIID、PIID、AIID | 方法名、参数 |
| 通信 | 可能通过云端或局域网 | 常见为局域网 |
| 设备兼容 | 依赖设备规范 | 依赖具体型号实现 |
| 推荐定位 | 统一能力映射的主要来源 | 老设备兼容补充 |

需要特别避免一个误区：MIoT 是设备功能规范，不能仅凭设备支持 MIoT 就认定它支持 Windows 本地直连。

### 5.4 Python 与 Node 方案对比

| 方案 | 优点 | 缺点 | 建议 |
|---|---|---|---|
| `python-miio` | 设备适配资料丰富，支持新旧协议 | 版本与具体型号需要验证，Windows 分发更复杂 | 优先用于可行性验证 |
| `micloud` | Python 云端接入便利 | PyPI 最近公开版本较旧，认证兼容性有风险 | 不单独作为长期认证基础 |
| `node-mihome` | 可直接融入 Node 技术栈 | 账号认证、型号覆盖和维护情况需验证 | 作为候选 |
| 自行实现云端协议 | 可控性高 | 维护成本和认证风险最高 | Demo 不推荐 |
| HA + 小米官方集成 | 标准实体、OAuth、事件订阅 | 需要额外运行 HA 服务 | 长期推荐 |

`python-miio` 项目目前仍提示现代 MIoT 设备需要关注预发行版和重构进度。`micloud` 在 PyPI 展示的 0.6 版本发布于 2022 年。第三方工具也已有验证码和二次验证失败的实际问题记录。

参考 [python-miio](https://github.com/rytilahti/python-miio)、[micloud](https://pypi.org/project/micloud/)、[node-mihome](https://github.com/maxinminax/node-mihome)、[验证码兼容问题](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor/issues/129)。

### 5.5 当前最推荐的米家接入实现

**近期采用独立 Python Adapter 验证米家直连，Electron 与 Adapter 通过标准输入输出通信。**

```text
Electron Main
    │
    │ JSON-RPC / stdio
    ▼
MiHome Adapter
    │
    ├── 账号与认证状态
    ├── 设备列表
    ├── MIoT Spec 映射
    ├── 设备状态同步
    └── 控制命令
```

选择这一方案的原因：

- 本机已有 Python 3.12，可以快速验证。
- 米家协议兼容性问题不会侵入 React UI。
- 适配器异常退出不会直接拖垮整个桌面应用。
- 将来可以替换为 Node 实现或 HA Adapter。
- 无需额外开放本地 HTTP 监听端口。

开发阶段可使用独立虚拟环境，正式发布再评估打包成随应用分发的独立程序。应先验证所选依赖与 Python 3.12 的兼容性及分发许可。

验证目标建议限定为：

1. 合法授权一个米家账号。
2. 获取实际设备列表及房间。
3. 选择一个普通灯具或插座。
4. 读取当前状态。
5. 执行开关并确认真实回读。
6. 测试助手重启、账号失效和网络断开。

以上通过后再扩展设备覆盖范围。

### 5.6 凭证存储

推荐使用 Electron 主进程 `safeStorage`，Windows 下使用 DPAPI 保护本地凭证。[Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)

具体要求：

- 优先保存授权令牌，避免保存小米账号密码。
- 密文保存在用户应用数据目录。
- 不把 Token 放入 React 状态、普通配置文件、命令行参数或日志。
- Python Adapter 只在需要时通过私有 IPC 获取必要凭证。
- 退出账号时清除本地授权数据。
- 区分云端访问令牌、刷新令牌与局域网设备 Token。

DPAPI 可以降低其他 Windows 用户直接读取凭证的风险，但无法完全防止同一 Windows 用户权限下的恶意程序访问。

### 5.7 是否值得提前使用 Home Assistant？

我的建议是**架构现在兼容 HA，部署可以延后**。

如果用户后续已有 NAS、小主机或长期运行的 HA 环境，建议直接采用：

```text
副屏助手
   ↓ WebSocket / REST
Home Assistant
   ↓ Xiaomi Home 官方集成
米家设备
```

HA 侧负责账号认证、设备协议和状态同步。助手只需读取实体、订阅 `state_changed`，通过 `call_service` 调用开关和其他设备能力。[HA WebSocket API](https://developers.home-assistant.io/docs/api/websocket/)

小米官方集成具有以下明显优势：

- 使用 OAuth 2.0 登录。
- 支持设备状态订阅。
- 自动转换部分 MIoT 设备能力。
- 对部分网关和设备提供本地控制支持。
- 后续可接入不同品牌的设备。

同时也有三个需要明确的限制：

- 安装 HA 不代表所有米家设备都能离线控制。
- 部分蓝牙、红外、虚拟设备存在支持限制。
- 小米官方集成说明其部分认证信息会明文保存在 HA 配置中，需要保护 HA 主机及备份。

如果米家直接授权验证遭遇持续的验证码或设备兼容问题，建议提前启用 HA 路线，避免首版进度长期被认证问题拖住。

---

## 六、Demo 技术架构与性能建议

### 6.1 推荐目录结构

```text
src/
├── main/
│   ├── display/
│   ├── windows/
│   │   ├── win32.ts
│   │   ├── window-discovery.ts
│   │   ├── dock-manager.ts
│   │   └── window-recovery.ts
│   ├── agents/
│   │   ├── t3-provider.ts
│   │   ├── codex-provider.ts
│   │   └── claude-provider.ts
│   ├── home/
│   │   ├── home-service.ts
│   │   ├── providers/
│   │   └── credential-store.ts
│   ├── metrics/
│   ├── media/
│   └── ipc/
├── preload/
├── renderer/
│   ├── features/
│   │   ├── agents/
│   │   ├── dashboard/
│   │   ├── home/
│   │   └── dock/
│   └── components/
└── shared/
    ├── contracts/
    └── schemas/

adapters/
└── mihome/
```

### 6.2 主进程与渲染进程边界

| 模块 | 负责内容 |
|---|---|
| Renderer | 界面、触控、状态展示、配置编辑 |
| Preload | 白名单 IPC 接口 |
| Main | 窗口管理、快捷键、配置、凭证、服务调度 |
| Win32 Adapter | HWND、DPI、窗口定位与恢复 |
| Agent Provider | 任务事件、聚焦、授权操作 |
| Home Provider | 设备发现、读取与控制 |

渲染进程只获得必要的语义化接口，例如：

```ts
window.assistant.dock.attach('qq')
window.assistant.dock.release()
window.assistant.agents.focus(sessionId)
window.assistant.home.setPower(entityId, true)
```

避免直接暴露任意 Win32 调用、Shell 执行、文件系统和通用 IPC。

### 6.3 性能监控

常驻助手本身应该尽量少占用性能。

| 指标 | 推荐实现 | 采样周期 |
|---|---|---|
| CPU | Node `os.cpus()` 差值 | 1 秒 |
| 内存 | Node `os` / Win32 | 1～2 秒 |
| 网速 | 网卡累计字节差值 | 1 秒 |
| GPU 使用率 | Windows 性能计数器或厂商接口 | 2 秒 |
| GPU 温度 | 支持的厂商接口 | 3～5 秒 |
| CPU 温度 | 可选硬件监控服务 | 5 秒 |

CPU/GPU 温度不应作为 Demo 的阻塞条件。部分硬件无法通过通用 Windows 接口稳定读取温度，无法读取时应显示 `--`。

建议减少持续模糊滤镜和无意义动画，暗化后降低采样及渲染频率。4K 屏幕即使逻辑尺寸只有 1280×720，实际合成仍需要考虑大量物理像素。

---

## 七、第一版 Demo 优先级裁剪

### P0：尽快交付可运行 Demo

| 模块 | 交付内容 |
|---|---|
| 桌面外壳 | 无边框、副屏自动识别、手动切屏、托盘退出 |
| 三栏 UI | 实际 1280×720 布局，兼容 1280×672，触控优化 |
| QQ | 真实窗口发现、吸附、解锁、恢复原位 |
| 快捷键 | `Ctrl+Alt+Q`，支持冲突提示 |
| 视频 | 真实浏览器 PiP 吸附，`Ctrl+Alt+V` |
| Agent | T3 只读状态验证、应用聚焦、其他来源明确标记模拟数据 |
| 性能 | 真实 CPU、内存、网速 |
| 智能家居 | 自选开关、排序与持久化、Mock Provider |
| 米家 | 并行验证一个真实设备的读取与开关控制 |

**P0 应区分界面可演示和实际设备已接通。** 没有授权或真实设备时，家居面板明确显示「演示设备」。

### P1：完成日常可用功能

- T3 实时状态订阅、待审批跳转、完成提醒。
- Codex App Server 与 Claude Code Hooks。
- 米家真实设备列表、房间选择、开关控制、异常重连。
- 智能家居亮度、温度、风速控制。
- GPU 使用率与可用温度指标。
- 音量、播放暂停、媒体控制。
- QQ 自动布局适配、异常退出恢复。
- B站和 YouTube 链接播放验证。
- 自动暗化与防误触。

### P2：完整闭环

- Home Assistant Provider 与设备重新绑定。
- 多品牌设备、场景和自动化快捷入口。
- 获得正式授权支持的 Agent 快捷审批与指令发送。
- 自定义布局及多套配置。
- 应用启动、更新、安装包及长期运行稳定性。
- 更完善的屏幕休眠、亮度控制与高级窗口管理。

---

## 八、后续并行开发协作建议

建议先确定 `shared/contracts`，再分别开发各个模块。

| 开发线 | 工作范围 | 输出 |
|---|---|---|
| A：桌面原生能力 | Electron、Koffi、DPI、QQ、PiP、快捷键 | DockManager、DisplayService |
| B：前端交互 | 三栏 UI、触控布局、Agent 卡片、智能开关编辑 | React 页面与组件 |
| C：智能家居 | 统一能力模型、Mock、米家认证验证 | SmartHomeService、MiHome Adapter |
| D：Agent 与监控 | T3 MCP、Hooks、系统性能指标 | AgentService、MetricsService |

如果当前仅由两个开发 Agent 并行，建议 A 独立负责 Windows 原生能力，B 负责 React 界面和共享契约。智能家居使用 Mock 先打通交互，再独立验证真实 Provider。

开发前优先冻结以下接口：

```ts
interface DockService {
  discover(): Promise<WindowCandidate[]>
  attach(target: DockTarget, bounds: Rect): Promise<DockResult>
  release(): Promise<void>
  restore(): Promise<void>
  getState(): Promise<DockState>
}

interface AgentService {
  list(): Promise<AgentSession[]>
  focus(id: string): Promise<void>
  subscribe(listener: AgentListener): Unsubscribe
}

interface HomeService {
  listEntities(): Promise<HomeEntity[]>
  getTiles(): Promise<HomeTile[]>
  saveTiles(tiles: HomeTile[]): Promise<void>
  execute(command: HomeCommand): Promise<CommandResult>
}
```

坐标类型必须明确区分 `DipRect` 与 `PhysicalRect`，防止多人开发时产生重复换算。

---

## 九、建议的首轮验收标准

| 测试项目 | 通过条件 |
|---|---|
| 启动定位 | 正确识别 DISPLAY1，覆盖目标区域 |
| 工作区适配 | 720 和 672 DIP 高度均无关键控件裁切 |
| QQ 吸附 | 实际可见边框与目标区域误差控制在约 2 个物理像素内，或明确报告尺寸不兼容 |
| 跨屏切换 | 100%、150%、300% 之间移动后完成正确重排 |
| QQ 解锁 | 可自由拖动，不再被自动拉回 |
| QQ 恢复 | 恢复原始位置、尺寸及最大化状态 |
| 焦点 | 自动吸附时不打断主屏输入 |
| PiP | 多候选窗口可以手工选择，不误吸附浏览器主窗口 |
| Agent | 模拟、进程探测及真实任务状态可明确区分 |
| 家居自选 | 用户可选择、替换、排序，重启后保留 |
| 家居控制 | 命令执行中有反馈，失败不显示虚假的成功状态 |
| 异常恢复 | 网络断开、QQ 重启、显示器拔出后助手不崩溃 |

---

## 最终建议

建议立即推进 Demo，并按以下顺序安排最先验证的三件事。

1. **验证 NTQQ 在 300% DPI 下的真实最小窗口尺寸。** 这是决定最终三栏比例的关键。
2. **跑通真实 Win32 吸附与解锁。** 优先解决跨屏、焦点、层级和恢复问题。
3. **建立智能家居统一接口并验证米家授权。** 中栏四个开关从第一版开始就支持用户自选，真实控制通过独立 Adapter 接入。

现有技术栈不需要更换，也暂时没有引入 Rust 的必要。智能家居功能完全值得加入，最重要的是将米家协议、认证与界面分离，为后续 Home Assistant 接入保留稳定边界。

本次审查已完成。QQ 最小尺寸、具体 MiAPI 来源及实际米家设备兼容性仍属于待验证项，未将其作为已通过的功能。