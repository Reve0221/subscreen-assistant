/**
 * Shared IPC contracts and domain models for 副屏助手 (Subscreen Assistant).
 * Frozen interface boundary between Main (Win32 / HA / Metrics / Agents),
 * Preload (allowlisted bridge), and Renderer (React 200% DPI UI).
 */

export interface DipRect {
  readonly kind: 'dip'
  x: number
  y: number
  width: number
  height: number
}

export interface PhysicalRect {
  readonly kind: 'physical'
  x: number
  y: number
  width: number
  height: number
}

/* ==================== Display & App Shell ==================== */

export interface DisplayInfo {
  id: number
  label: string
  isPrimary: boolean
  scaleFactor: number
  bounds: DipRect
  workArea: DipRect
  isCurrentTarget: boolean
}

export type DisplayFitMode = 'fullscreen' | 'workArea'
export type LayoutTier = 'portrait' | 'ultrabar' | 'standard' | 'compact'
export type LayoutOverride = 'auto' | LayoutTier

export interface ShellState {
  displays: DisplayInfo[]
  targetDisplayId: number
  fitMode: DisplayFitMode
  layoutTier: LayoutTier
  layoutOverride: LayoutOverride
  viewportDip: { width: number; height: number }
  alwaysOnTop: boolean
  dimmed: boolean
  touchLocked: boolean
  uiScale: number
  autoUiScale: boolean
  recommendedUiScale: number
  shortcuts: {
    qqToggle: string
    pipToggle: string
    agentToggle: string
    qqRegistered: boolean
    pipRegistered: boolean
    agentRegistered: boolean
  }
}

/* ==================== Win32 Dock Manager ==================== */

export type DockTargetKind = 'qq' | 'pip' | 'agent' | 'chat'
export type QqDualSplit = 'top-bottom' | 'left-right'
export type ChatDockStatus =
  | 'idle'
  | 'attaching'
  | 'attached'
  | 'suspended'
  | 'incompatible'
  | 'error'

export interface WindowCandidate {
  hwnd: string
  pid: number
  title: string
  className: string
  executable: string
  kind: DockTargetKind | 'other'
  isVisible: boolean
  isMinimized: boolean
  isTopMost: boolean
  rectPx: PhysicalRect
}

export interface DockState {
  mode: 'qq' | 'video'
  attachedKind: 'qq' | 'pip' | null
  attachedWindow: WindowCandidate | null
  secondaryQqWindow: WindowCandidate | null
  agentWindow: WindowCandidate | null
  chatWindow: WindowCandidate | null
  hasSnapshot: boolean
  slotRectDip: DipRect | null
  secondarySlotRectDip: DipRect | null
  agentSlotRectDip: DipRect | null
  chatSlotRectDip: DipRect | null
  chatStatus: ChatDockStatus
  chatSuspendReasons: string[]
  chatWarning: string | null
  autoSnapQq: boolean
  qqDualMode: boolean
  qqDualSplit: QqDualSplit
  overflowAction?: 'none' | 'warn' | 'detached'
  lastMessage: string | null
  lastError: string | null
  sizeWarning: string | null
}

export interface DockResult {
  ok: boolean
  state: DockState
  warning?: string
  error?: string
}

/* ==================== System Metrics ==================== */

export interface MetricsSnapshot {
  timestamp: number
  cpuPercent: number
  cpuTempC: number | null
  gpuPercent: number | null
  gpuTempC: number | null
  memUsedGb: number
  memTotalGb: number
  memPercent: number
  netDownMbps: number
  netUpMbps: number
}

/* ==================== AI Agents ==================== */

export type AgentProvider = 't3' | 'codex' | 'claude' | 'antigravity' | 'dsh' | 'cursor' | 'other'
export type AgentStatus =
  | 'waiting_approval'
  | 'waiting_input'
  | 'running'
  | 'completed'
  | 'error'
  | 'idle'
  | 'unknown'
export type AgentDataSource = 'api' | 'hook' | 'process' | 'mock'

export interface AgentSession {
  id: string
  provider: AgentProvider
  title: string
  project?: string
  summary: string
  status: AgentStatus
  source: AgentDataSource
  updatedAt: number
  hwnd?: string
  deepLink?: string
  capabilities: {
    focus: boolean
    sendMessage: boolean
    approve: boolean
  }
}

/* ==================== Smart Home (HA + MiHome Ready) ==================== */

export type SmartHomeProviderId = 'homeassistant' | 'mijia' | 'mock'

export type HomeDomain =
  | 'light'
  | 'switch'
  | 'fan'
  | 'climate'
  | 'cover'
  | 'media_player'
  | 'scene'
  | 'script'
  | 'input_boolean'
  | 'other'

export type EntityAvailability = 'online' | 'offline' | 'unknown'

export interface HomeEntity {
  id: string // Logical entityRef (e.g. ha:light.desk_lamp)
  provider: SmartHomeProviderId
  platformEntityId: string
  name: string
  domain: HomeDomain
  room?: string
  isOn: boolean
  rawState: string
  availability: EntityAvailability
  isSensitive?: boolean // e.g. PC power switch / lock / dryer — optional confirm hint
  attributes?: {
    brightnessPct?: number
    temperature?: number
    targetTemperature?: number
    hvacMode?: string
  }
}

export interface HomeTileConfig {
  id: string
  entityRef: string
  label: string
  icon: string
  order: number
  confirm?: boolean
}

export interface HomeConnectionStatus {
  activeProvider: SmartHomeProviderId
  connected: boolean
  haUrl: string
  hasToken: boolean
  locationName?: string
  version?: string
  entityCount: number
  lastError: string | null
  mijiaStatus: 'unconfigured' | 'ready' | 'error'
}

export interface HomeStateSnapshot {
  connection: HomeConnectionStatus
  entities: HomeEntity[]
  tiles: HomeTileConfig[]
}

export interface HomeCommand {
  entityRef: string
  action: 'turn_on' | 'turn_off' | 'toggle'
}

export interface HomeCommandResult {
  ok: boolean
  entityRef: string
  newState?: boolean
  error?: string
}

/* ==================== Quick App / Game Launcher ==================== */

export type QuickAppIcon = 'game' | 'app' | 'code' | 'browser' | 'chat' | 'music' | 'tool'

export interface QuickAppItem {
  id: string
  label: string
  target: string // Absolute path (.exe / .lnk / .bat) or protocol URL (steam://, https://)
  icon: QuickAppIcon
  order: number
}

export interface DiscoveredShortcut {
  label: string
  target: string
  source: 'desktop' | 'startmenu'
  suggestedIcon: QuickAppIcon
}

/* ==================== Optional API & App Preferences ==================== */

export interface AppPreferences {
  smartHome: {
    provider: SmartHomeProviderId
    haUrl: string
    mijiaPythonPath: string
    mijiaAuthPath: string
  }
  agent: {
    webhookEnabled: boolean
    webhookPort: number
    t3McpEndpoint: string
  }
  dock: {
    autoSnapQq: boolean
    layoutOverride: LayoutOverride
    autoUiScale: boolean
    uiScale: number
    qqShortcut: string
    pipShortcut: string
    agentShortcut: string
  }
}

/* ==================== Daily AI Chat Hub (API / Web / Desktop) ==================== */

export type ChatMode = 'api' | 'web' | 'desktop'
export type ChatProvider = 'gemini' | 'deepseek' | 'openai-compatible'

export interface ChatProfile {
  id: string
  name: string
  provider: ChatProvider
  baseUrl: string
  model: string
  systemPrompt?: string
  hasKey: boolean
}

export interface ChatProfileInput {
  id?: string
  name: string
  provider: ChatProvider
  baseUrl: string
  model: string
  systemPrompt?: string
}

export interface ChatWebBookmark {
  id: string
  label: string
  url: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  model?: string
  error?: string
}

export interface ChatStateSnapshot {
  mode: ChatMode
  activeProfileId: string
  activeWebSiteId: string
  profiles: ChatProfile[]
  webBookmarks: ChatWebBookmark[]
  encryptionAvailable: boolean
}

export interface ChatSendRequest {
  requestId: string
  profileId: string
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
}

export type ChatStreamEvent =
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'cancelled' }
  | { requestId: string; type: 'error'; message: string }

/* ==================== Media Control ==================== */

export type MediaCommand = 'play_pause' | 'next' | 'prev' | 'volume_up' | 'volume_down' | 'mute'

/* ==================== IPC Channels ==================== */

export const IPC = {
  // Shell & Display
  SHELL_GET_STATE: 'shell:get-state',
  SHELL_SET_DISPLAY: 'shell:set-display',
  SHELL_SET_FIT_MODE: 'shell:set-fit-mode',
  SHELL_SET_ALWAYS_ON_TOP: 'shell:set-always-on-top',
  SHELL_SET_DIMMED: 'shell:set-dimmed',
  SHELL_SET_TOUCH_LOCKED: 'shell:set-touch-locked',
  SHELL_SET_UI_SCALE: 'shell:set-ui-scale',
  SHELL_SET_AUTO_UI_SCALE: 'shell:set-auto-ui-scale',
  SHELL_QUIT: 'shell:quit',
  SHELL_STATE_CHANGED: 'shell:state-changed',

  // Dock
  DOCK_GET_STATE: 'dock:get-state',
  DOCK_SET_MODE: 'dock:set-mode',
  DOCK_SET_AUTO_SNAP_QQ: 'dock:set-auto-snap-qq',
  DOCK_SET_QQ_DUAL_MODE: 'dock:set-qq-dual-mode',
  DOCK_SET_QQ_DUAL_SPLIT: 'dock:set-qq-dual-split',
  DOCK_UPDATE_SLOT_RECT: 'dock:update-slot-rect',
  DOCK_UPDATE_SECONDARY_SLOT_RECT: 'dock:update-secondary-slot-rect',
  DOCK_UPDATE_AGENT_SLOT_RECT: 'dock:update-agent-slot-rect',
  DOCK_UPDATE_CHAT_SLOT_RECT: 'dock:update-chat-slot-rect',
  DOCK_DISCOVER: 'dock:discover',
  DOCK_ATTACH: 'dock:attach',
  DOCK_ATTACH_SECONDARY_QQ: 'dock:attach-secondary-qq',
  DOCK_ATTACH_AGENT: 'dock:attach-agent',
  DOCK_ATTACH_CHAT: 'dock:attach-chat',
  DOCK_RELEASE: 'dock:release',
  DOCK_RELEASE_SECONDARY_QQ: 'dock:release-secondary-qq',
  DOCK_SWAP_QQ_SLOTS: 'dock:swap-qq-slots',
  DOCK_SHOW_QQ: 'dock:show-qq',
  DOCK_RELEASE_AGENT: 'dock:release-agent',
  DOCK_COLLAPSE_AGENT: 'dock:collapse-agent',
  DOCK_RELEASE_CHAT: 'dock:release-chat',
  DOCK_SET_CHAT_SUSPENDED: 'dock:set-chat-suspended',
  DOCK_LAUNCH_GEMINI: 'dock:launch-gemini',
  DOCK_RESTORE: 'dock:restore',
  DOCK_STATE_CHANGED: 'dock:state-changed',

  // Metrics
  METRICS_GET_LATEST: 'metrics:get-latest',
  METRICS_UPDATE: 'metrics:update',

  // Agents
  AGENTS_LIST: 'agents:list',
  AGENTS_FOCUS: 'agents:focus',
  AGENTS_OPEN_LINK: 'agents:open-link',
  AGENTS_UPDATE: 'agents:update',

  // Smart Home
  HOME_GET_STATE: 'home:get-state',
  HOME_REFRESH: 'home:refresh',
  HOME_SAVE_TILES: 'home:save-tiles',
  HOME_EXECUTE: 'home:execute',
  HOME_CONFIGURE_HA: 'home:configure-ha',
  HOME_CLEAR_HA_TOKEN: 'home:clear-ha-token',
  HOME_SWITCH_PROVIDER: 'home:switch-provider',
  HOME_STATE_CHANGED: 'home:state-changed',

  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',

  // Quick Apps / Games
  APPS_LIST: 'apps:list',
  APPS_SAVE: 'apps:save',
  APPS_LAUNCH: 'apps:launch',
  APPS_BROWSE: 'apps:browse',
  APPS_DISCOVER: 'apps:discover',

  // AI Agent Quick Launch
  AGENT_APPS_LIST: 'agent-apps:list',
  AGENT_APPS_SAVE: 'agent-apps:save',
  AGENT_APPS_LAUNCH: 'agent-apps:launch',

  // Daily AI Chat Hub
  CHAT_GET_STATE: 'chat:get-state',
  CHAT_SET_MODE: 'chat:set-mode',
  CHAT_SET_ACTIVE_PROFILE: 'chat:set-active-profile',
  CHAT_SET_ACTIVE_WEB: 'chat:set-active-web',
  CHAT_SAVE_PROFILE: 'chat:save-profile',
  CHAT_DELETE_PROFILE: 'chat:delete-profile',
  CHAT_SET_KEY: 'chat:set-key',
  CHAT_CLEAR_KEY: 'chat:clear-key',
  CHAT_TEST_CONNECTION: 'chat:test-connection',
  CHAT_SEND: 'chat:send',
  CHAT_CANCEL: 'chat:cancel',
  CHAT_OPEN_EXTERNAL: 'chat:open-external',
  CHAT_STATE_CHANGED: 'chat:state-changed',
  CHAT_STREAM_EVENT: 'chat:stream-event',

  // Media
  MEDIA_COMMAND: 'media:command'
} as const

/* ==================== Preload API ==================== */

export interface AssistantApi {
  shell: {
    getState: () => Promise<ShellState>
    setDisplay: (displayId: number) => Promise<ShellState>
    setFitMode: (mode: DisplayFitMode) => Promise<ShellState>
    setAlwaysOnTop: (value: boolean) => Promise<ShellState>
    setDimmed: (value: boolean) => Promise<ShellState>
    setTouchLocked: (value: boolean) => Promise<ShellState>
    setUiScale: (scale: number) => Promise<ShellState>
    setAutoUiScale: (enabled: boolean) => Promise<ShellState>
    quit: () => Promise<void>
    onStateChanged: (cb: (state: ShellState) => void) => () => void
  }
  dock: {
    getState: () => Promise<DockState>
    setMode: (mode: 'qq' | 'video') => Promise<DockState>
    setAutoSnapQq: (enabled: boolean) => Promise<DockState>
    setQqDualMode: (enabled: boolean) => Promise<DockState>
    setQqDualSplit: (split: QqDualSplit) => Promise<DockState>
    updateSlotRect: (rect: DipRect) => Promise<void>
    updateSecondarySlotRect: (rect: DipRect) => Promise<void>
    updateAgentSlotRect: (rect: DipRect) => Promise<void>
    updateChatSlotRect: (rect: DipRect | null) => Promise<void>
    discover: (kind?: DockTargetKind) => Promise<WindowCandidate[]>
    attach: (kind: 'qq' | 'pip', hwnd?: string) => Promise<DockResult>
    attachSecondaryQq: (hwnd?: string) => Promise<DockResult>
    attachAgent: (hwnd: string) => Promise<DockResult>
    attachChat: (hwnd?: string) => Promise<DockResult>
    release: () => Promise<DockState>
    releaseSecondaryQq: () => Promise<DockState>
    swapQqSlots: () => Promise<DockState>
    showQq: (hwnd?: string) => Promise<{ ok: boolean; error?: string; message?: string }>
    releaseAgent: () => Promise<DockState>
    collapseAgent: () => Promise<DockState>
    releaseChat: () => Promise<DockState>
    setChatSuspended: (reason: string, suspended: boolean) => Promise<DockState>
    launchGemini: () => Promise<{ ok: boolean; error?: string }>
    restore: () => Promise<DockState>
    onStateChanged: (cb: (state: DockState) => void) => () => void
  }
  metrics: {
    getLatest: () => Promise<MetricsSnapshot>
    onUpdate: (cb: (snapshot: MetricsSnapshot) => void) => () => void
  }
  agents: {
    list: () => Promise<AgentSession[]>
    focus: (id: string) => Promise<{ ok: boolean; error?: string }>
    openLink: (url: string) => Promise<void>
    onUpdate: (cb: (sessions: AgentSession[]) => void) => () => void
  }
  home: {
    getState: () => Promise<HomeStateSnapshot>
    refresh: () => Promise<HomeStateSnapshot>
    saveTiles: (tiles: HomeTileConfig[]) => Promise<HomeTileConfig[]>
    execute: (command: HomeCommand) => Promise<HomeCommandResult>
    configureHa: (config: { url: string; token?: string }) => Promise<HomeStateSnapshot>
    clearHaToken: () => Promise<HomeStateSnapshot>
    switchProvider: (provider: SmartHomeProviderId) => Promise<HomeStateSnapshot>
    onStateChanged: (cb: (snapshot: HomeStateSnapshot) => void) => () => void
  }
  settings: {
    get: () => Promise<AppPreferences>
    save: (prefs: AppPreferences) => Promise<AppPreferences>
  }
  apps: {
    list: () => Promise<QuickAppItem[]>
    save: (items: QuickAppItem[]) => Promise<QuickAppItem[]>
    launch: (id: string) => Promise<{ ok: boolean; error?: string }>
    browseFile: () => Promise<{ label: string; target: string } | null>
    discoverShortcuts: () => Promise<DiscoveredShortcut[]>
  }
  agentApps: {
    list: () => Promise<QuickAppItem[]>
    save: (items: QuickAppItem[]) => Promise<QuickAppItem[]>
    launch: (id: string) => Promise<{ ok: boolean; error?: string }>
  }
  chat: {
    getState: () => Promise<ChatStateSnapshot>
    setMode: (mode: ChatMode) => Promise<ChatStateSnapshot>
    setActiveProfile: (profileId: string) => Promise<ChatStateSnapshot>
    setActiveWeb: (webSiteId: string) => Promise<ChatStateSnapshot>
    saveProfile: (profile: ChatProfileInput) => Promise<ChatStateSnapshot>
    deleteProfile: (profileId: string) => Promise<ChatStateSnapshot>
    setKey: (profileId: string, apiKey: string) => Promise<{ ok: boolean; state: ChatStateSnapshot; error?: string }>
    clearKey: (profileId: string) => Promise<ChatStateSnapshot>
    testConnection: (profileId: string) => Promise<{ ok: boolean; message?: string; error?: string }>
    send: (request: ChatSendRequest) => Promise<{ ok: boolean; error?: string }>
    cancel: (requestId: string) => Promise<{ ok: boolean }>
    openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>
    onStateChanged: (cb: (state: ChatStateSnapshot) => void) => () => void
    onStreamEvent: (cb: (event: ChatStreamEvent) => void) => () => void
  }
  media: {
    send: (command: MediaCommand) => Promise<{ ok: boolean }>
  }
}

declare global {
  interface Window {
    assistant: AssistantApi
  }
}
