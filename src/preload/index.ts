import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC,
  type AgentSession,
  type AppPreferences,
  type AssistantApi,
  type DipRect,
  type DisplayFitMode,
  type DockState,
  type DockTargetKind,
  type HomeCommand,
  type HomeStateSnapshot,
  type HomeTileConfig,
  type MediaCommand,
  type MetricsSnapshot,
  type QqDualSplit,
  type QuickAppItem,
  type ShellState,
  type SmartHomeProviderId
} from '../shared/contracts'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => {
    cb(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const assistantApi: AssistantApi = {
  shell: {
    getState: () => ipcRenderer.invoke(IPC.SHELL_GET_STATE),
    setDisplay: (displayId: number) => ipcRenderer.invoke(IPC.SHELL_SET_DISPLAY, displayId),
    setFitMode: (mode: DisplayFitMode) => ipcRenderer.invoke(IPC.SHELL_SET_FIT_MODE, mode),
    setAlwaysOnTop: (value: boolean) => ipcRenderer.invoke(IPC.SHELL_SET_ALWAYS_ON_TOP, value),
    setDimmed: (value: boolean) => ipcRenderer.invoke(IPC.SHELL_SET_DIMMED, value),
    setTouchLocked: (value: boolean) => ipcRenderer.invoke(IPC.SHELL_SET_TOUCH_LOCKED, value),
    setUiScale: (scale: number) => ipcRenderer.invoke(IPC.SHELL_SET_UI_SCALE, scale),
    setAutoUiScale: (enabled: boolean) => ipcRenderer.invoke(IPC.SHELL_SET_AUTO_UI_SCALE, enabled),
    quit: () => ipcRenderer.invoke(IPC.SHELL_QUIT),
    onStateChanged: (cb) => subscribe<ShellState>(IPC.SHELL_STATE_CHANGED, cb)
  },
  dock: {
    getState: () => ipcRenderer.invoke(IPC.DOCK_GET_STATE),
    setMode: (mode: 'qq' | 'video') => ipcRenderer.invoke(IPC.DOCK_SET_MODE, mode),
    setAutoSnapQq: (enabled: boolean) => ipcRenderer.invoke(IPC.DOCK_SET_AUTO_SNAP_QQ, enabled),
    setQqDualMode: (enabled: boolean) => ipcRenderer.invoke(IPC.DOCK_SET_QQ_DUAL_MODE, enabled),
    setQqDualSplit: (split: QqDualSplit) => ipcRenderer.invoke(IPC.DOCK_SET_QQ_DUAL_SPLIT, split),
    updateSlotRect: (rect: DipRect) => ipcRenderer.invoke(IPC.DOCK_UPDATE_SLOT_RECT, rect),
    updateSecondarySlotRect: (rect: DipRect) =>
      ipcRenderer.invoke(IPC.DOCK_UPDATE_SECONDARY_SLOT_RECT, rect),
    updateAgentSlotRect: (rect: DipRect) => ipcRenderer.invoke(IPC.DOCK_UPDATE_AGENT_SLOT_RECT, rect),
    updateChatSlotRect: rect => ipcRenderer.invoke(IPC.DOCK_UPDATE_CHAT_SLOT_RECT, rect),
    discover: (kind?: DockTargetKind) => ipcRenderer.invoke(IPC.DOCK_DISCOVER, kind),
    attach: (kind: 'qq' | 'pip', hwnd?: string) => ipcRenderer.invoke(IPC.DOCK_ATTACH, kind, hwnd),
    attachSecondaryQq: (hwnd?: string) => ipcRenderer.invoke(IPC.DOCK_ATTACH_SECONDARY_QQ, hwnd),
    attachAgent: (hwnd: string) => ipcRenderer.invoke(IPC.DOCK_ATTACH_AGENT, hwnd),
    attachChat: hwnd => ipcRenderer.invoke(IPC.DOCK_ATTACH_CHAT, hwnd),
    release: () => ipcRenderer.invoke(IPC.DOCK_RELEASE),
    releaseSecondaryQq: () => ipcRenderer.invoke(IPC.DOCK_RELEASE_SECONDARY_QQ),
    swapQqSlots: () => ipcRenderer.invoke(IPC.DOCK_SWAP_QQ_SLOTS),
    showQq: (hwnd?: string) => ipcRenderer.invoke(IPC.DOCK_SHOW_QQ, hwnd),
    releaseAgent: () => ipcRenderer.invoke(IPC.DOCK_RELEASE_AGENT),
    collapseAgent: () => ipcRenderer.invoke(IPC.DOCK_COLLAPSE_AGENT),
    releaseChat: () => ipcRenderer.invoke(IPC.DOCK_RELEASE_CHAT),
    setChatSuspended: (reason, suspended) => ipcRenderer.invoke(IPC.DOCK_SET_CHAT_SUSPENDED, reason, suspended),
    launchGemini: () => ipcRenderer.invoke(IPC.DOCK_LAUNCH_GEMINI),
    restore: () => ipcRenderer.invoke(IPC.DOCK_RESTORE),
    onStateChanged: (cb) => subscribe<DockState>(IPC.DOCK_STATE_CHANGED, cb)
  },
  chat: {
    getState: () => ipcRenderer.invoke(IPC.CHAT_GET_STATE),
    setMode: mode => ipcRenderer.invoke(IPC.CHAT_SET_MODE, mode),
    setActiveProfile: id => ipcRenderer.invoke(IPC.CHAT_SET_ACTIVE_PROFILE, id),
    setActiveWeb: id => ipcRenderer.invoke(IPC.CHAT_SET_ACTIVE_WEB, id),
    saveProfile: profile => ipcRenderer.invoke(IPC.CHAT_SAVE_PROFILE, profile),
    deleteProfile: id => ipcRenderer.invoke(IPC.CHAT_DELETE_PROFILE, id),
    setKey: (id, key) => ipcRenderer.invoke(IPC.CHAT_SET_KEY, id, key),
    clearKey: id => ipcRenderer.invoke(IPC.CHAT_CLEAR_KEY, id),
    testConnection: id => ipcRenderer.invoke(IPC.CHAT_TEST_CONNECTION, id),
    send: request => ipcRenderer.invoke(IPC.CHAT_SEND, request),
    cancel: id => ipcRenderer.invoke(IPC.CHAT_CANCEL, id),
    openExternal: url => ipcRenderer.invoke(IPC.CHAT_OPEN_EXTERNAL, url),
    onStateChanged: cb => subscribe(IPC.CHAT_STATE_CHANGED, cb),
    onStreamEvent: cb => subscribe(IPC.CHAT_STREAM_EVENT, cb)
  },
  metrics: {
    getLatest: () => ipcRenderer.invoke(IPC.METRICS_GET_LATEST),
    onUpdate: (cb) => subscribe<MetricsSnapshot>(IPC.METRICS_UPDATE, cb)
  },
  agents: {
    list: () => ipcRenderer.invoke(IPC.AGENTS_LIST),
    focus: (id: string) => ipcRenderer.invoke(IPC.AGENTS_FOCUS, id),
    openLink: (url: string) => ipcRenderer.invoke(IPC.AGENTS_OPEN_LINK, url),
    onUpdate: (cb) => subscribe<AgentSession[]>(IPC.AGENTS_UPDATE, cb)
  },
  home: {
    getState: () => ipcRenderer.invoke(IPC.HOME_GET_STATE),
    refresh: () => ipcRenderer.invoke(IPC.HOME_REFRESH),
    saveTiles: (tiles: HomeTileConfig[]) => ipcRenderer.invoke(IPC.HOME_SAVE_TILES, tiles),
    execute: (command: HomeCommand) => ipcRenderer.invoke(IPC.HOME_EXECUTE, command),
    configureHa: (config: { url: string; token?: string }) =>
      ipcRenderer.invoke(IPC.HOME_CONFIGURE_HA, config),
    clearHaToken: () => ipcRenderer.invoke(IPC.HOME_CLEAR_HA_TOKEN),
    switchProvider: (provider: SmartHomeProviderId) =>
      ipcRenderer.invoke(IPC.HOME_SWITCH_PROVIDER, provider),
    onStateChanged: (cb) => subscribe<HomeStateSnapshot>(IPC.HOME_STATE_CHANGED, cb)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
    save: (prefs: AppPreferences) => ipcRenderer.invoke(IPC.SETTINGS_SAVE, prefs)
  },
  apps: {
    list: () => ipcRenderer.invoke(IPC.APPS_LIST),
    save: (items: QuickAppItem[]) => ipcRenderer.invoke(IPC.APPS_SAVE, items),
    launch: (id: string) => ipcRenderer.invoke(IPC.APPS_LAUNCH, id),
    browseFile: () => ipcRenderer.invoke(IPC.APPS_BROWSE),
    discoverShortcuts: () => ipcRenderer.invoke(IPC.APPS_DISCOVER)
  },
  agentApps: {
    list: () => ipcRenderer.invoke(IPC.AGENT_APPS_LIST),
    save: (items: QuickAppItem[]) => ipcRenderer.invoke(IPC.AGENT_APPS_SAVE, items),
    launch: (id: string) => ipcRenderer.invoke(IPC.AGENT_APPS_LAUNCH, id)
  },
  media: {
    send: (command: MediaCommand) => ipcRenderer.invoke(IPC.MEDIA_COMMAND, command)
  }
}

contextBridge.exposeInMainWorld('assistant', assistantApi)
