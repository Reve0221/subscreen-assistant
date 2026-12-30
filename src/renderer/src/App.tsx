import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bot, LockOpen, Magnet, Unlock } from 'lucide-react'
import type {
  AgentSession,
  AppPreferences,
  ChatMessage,
  ChatMode,
  ChatProfileInput,
  ChatStateSnapshot,
  DipRect,
  DockState,
  HomeEntity,
  HomeStateSnapshot,
  HomeTileConfig,
  MediaCommand,
  MetricsSnapshot,
  QqDualSplit,
  QuickAppItem,
  ShellState,
  SmartHomeProviderId,
  WindowCandidate
} from '@shared/contracts'
import { clampUiScale, resolveLayoutProfile } from '@shared/layout'
import { AgentColumn } from './features/agents/AgentColumn'
import { AppLauncherDrawer } from './features/apps/AppLauncherDrawer'
import { AiChatPanel } from './features/chat/AiChatPanel'
import { SharedControlDeck } from './features/dashboard/SharedControlDeck'
import { TelemetryBlock } from './features/dashboard/TelemetryBlock'
import { RightSlotColumn } from './features/dock/RightSlotColumn'
import { HomePickerDrawer } from './features/home/HomePickerDrawer'
import { SettingsDrawer } from './features/settings/SettingsDrawer'

const DEFAULT_SHELL: ShellState = {
  displays: [],
  targetDisplayId: 0,
  fitMode: 'fullscreen',
  layoutTier: 'standard',
  layoutOverride: 'auto',
  viewportDip: { width: 1920, height: 1080 },
  alwaysOnTop: true,
  dimmed: false,
  touchLocked: false,
  uiScale: 1,
  autoUiScale: true,
  recommendedUiScale: 1,
  shortcuts: {
    qqToggle: 'Ctrl+Alt+Q',
    pipToggle: 'Ctrl+Alt+V',
    agentToggle: 'Ctrl+Alt+A',
    qqRegistered: false,
    pipRegistered: false,
    agentRegistered: false
  }
}

const DEFAULT_METRICS: MetricsSnapshot = {
  timestamp: Date.now(),
  cpuPercent: 0,
  cpuTempC: null,
  gpuPercent: null,
  gpuTempC: null,
  memUsedGb: 0,
  memTotalGb: 0,
  memPercent: 0,
  netDownMbps: 0,
  netUpMbps: 0
}

const DEFAULT_DOCK: DockState = {
  mode: 'qq',
  attachedKind: null,
  attachedWindow: null,
  secondaryQqWindow: null,
  agentWindow: null,
  chatWindow: null,
  hasSnapshot: false,
  slotRectDip: null,
  secondarySlotRectDip: null,
  agentSlotRectDip: null,
  chatSlotRectDip: null,
  chatStatus: 'idle',
  chatSuspendReasons: [],
  chatWarning: null,
  autoSnapQq: true,
  qqDualMode: false,
  qqDualSplit: 'top-bottom',
  overflowAction: 'none',
  lastMessage: null,
  lastError: null,
  sizeWarning: null
}

const DEFAULT_CHAT: ChatStateSnapshot = {
  mode: 'api',
  activeProfileId: 'gemini-flash',
  activeWebSiteId: 'deepseek-web',
  profiles: [],
  webBookmarks: [],
  encryptionAvailable: false
}

const DEFAULT_HOME: HomeStateSnapshot = {
  connection: {
    activeProvider: 'homeassistant',
    connected: false,
    haUrl: '',
    hasToken: false,
    entityCount: 0,
    lastError: null,
    mijiaStatus: 'unconfigured'
  },
  entities: [],
  tiles: []
}

const DEFAULT_PREFS: AppPreferences = {
  smartHome: {
    provider: 'homeassistant',
    haUrl: '',
    mijiaPythonPath: 'python',
    mijiaAuthPath: ''
  },
  agent: {
    webhookEnabled: true,
    webhookPort: 18421,
    t3McpEndpoint: ''
  },
  dock: {
    autoSnapQq: true,
    layoutOverride: 'auto',
    autoUiScale: true,
    uiScale: 1,
    qqShortcut: 'Ctrl+Alt+Q',
    pipShortcut: 'Ctrl+Alt+V',
    agentShortcut: 'Ctrl+Alt+A'
  }
}

export default function App(): React.ReactElement {
  const [shell, setShell] = useState<ShellState>(DEFAULT_SHELL)
  const [metrics, setMetrics] = useState<MetricsSnapshot>(DEFAULT_METRICS)
  const [dock, setDock] = useState<DockState>(DEFAULT_DOCK)
  const [agents, setAgents] = useState<AgentSession[]>([])
  const [homeState, setHomeState] = useState<HomeStateSnapshot>(DEFAULT_HOME)
  const [quickApps, setQuickApps] = useState<QuickAppItem[]>([])
  const [agentApps, setAgentApps] = useState<QuickAppItem[]>([])
  const [chatState, setChatState] = useState<ChatStateSnapshot>(DEFAULT_CHAT)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [streamingRequestId, setStreamingRequestId] = useState<string | null>(null)
  const [chatExpanded, setChatExpanded] = useState(false)
  const [altTierChatOpen, setAltTierChatOpen] = useState(false)
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFS)
  const [leftDrawer, setLeftDrawer] = useState<'none' | 'home' | 'apps' | 'agentApps' | 'settings'>('none')
  const [busyEntities, setBusyEntities] = useState<Set<string>>(() => new Set())
  const [toast, setToast] = useState<string | null>(null)
  const [liveUiScale, setLiveUiScale] = useState(1)
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth || 1920,
    height: window.innerHeight || 1080
  }))
  const agentStageRef = useRef<HTMLDivElement | null>(null)
  const activeStreamMapRef = useRef<Map<string, string>>(new Map())

  const showToast = useCallback((message: string) => {
    setToast(message)
  }, [])

  // Keep live UI scale synced from shell state (and apply CSS vars synchronously without fighting !important)
  useEffect(() => {
    setLiveUiScale(shell.uiScale || 1)
  }, [shell.uiScale])

  useEffect(() => {
    const scaleStr = String(clampUiScale(liveUiScale))
    document.documentElement.style.setProperty('--ui-scale', scaleStr)
    document.documentElement.style.setProperty('--s', scaleStr)
  }, [liveUiScale])

  // Keyboard shortcuts: Ctrl + = / - / 0 adjust vector UI scale without breaking Win32 DIP coords
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === '=' || e.key === '+') {
        e.preventDefault()
        const next = clampUiScale(liveUiScale + 0.1)
        setLiveUiScale(next)
        void window.assistant?.shell.setUiScale(next)
        showToast(`UI 缩放：${next.toFixed(2)}×`)
      } else if (e.key === '-') {
        e.preventDefault()
        const next = clampUiScale(liveUiScale - 0.1)
        setLiveUiScale(next)
        void window.assistant?.shell.setUiScale(next)
        showToast(`UI 缩放：${next.toFixed(2)}×`)
      } else if (e.key === '0') {
        e.preventDefault()
        void window.assistant?.shell.setAutoUiScale(true)
        showToast(`UI 缩放已重置为高 DPI 自动（${shell.recommendedUiScale.toFixed(2)}×）`)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [liveUiScale, shell.recommendedUiScale, showToast])

  useEffect(() => {
    const onResize = (): void => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const api = window.assistant
    if (!api) return

    void api.shell.getState().then(setShell)
    void api.metrics.getLatest().then(setMetrics)
    void api.dock.getState().then(setDock)
    void api.agents.list().then(setAgents)
    void api.home.getState().then(setHomeState)
    void api.apps.list().then(setQuickApps)
    void api.agentApps.list().then(setAgentApps)
    void api.chat.getState().then(setChatState)
    void api.settings.get().then(setPreferences)

    const unsubs = [
      api.shell.onStateChanged(setShell),
      api.metrics.onUpdate(setMetrics),
      api.dock.onStateChanged((next) => {
        setDock(next)
        if (next.lastError) showToast(`窗口吸附提示：${next.lastError}`)
        else if (next.lastMessage) showToast(next.lastMessage)
      }),
      api.agents.onUpdate(setAgents),
      api.home.onStateChanged(setHomeState),
      api.chat.onStateChanged(setChatState),
      api.chat.onStreamEvent((ev) => {
        const msgId = activeStreamMapRef.current.get(ev.requestId)
        if (!msgId) return
        if (ev.type === 'delta') {
          setChatMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, content: m.content + ev.text } : m))
          )
        } else if (ev.type === 'done' || ev.type === 'cancelled') {
          activeStreamMapRef.current.delete(ev.requestId)
          setStreamingRequestId((cur) => (cur === ev.requestId ? null : cur))
        } else if (ev.type === 'error') {
          activeStreamMapRef.current.delete(ev.requestId)
          setStreamingRequestId((cur) => (cur === ev.requestId ? null : cur))
          setChatMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, error: ev.message } : m))
          )
        }
      })
    ]

    return () => {
      unsubs.forEach((fn) => fn())
    }
  }, [showToast])

  // Single source of truth 4-tier layout profile
  const profile = useMemo(
    () =>
      resolveLayoutProfile(
        viewport.width,
        viewport.height,
        preferences.dock.layoutOverride ?? shell.layoutOverride ?? 'auto'
      ),
    [viewport.width, viewport.height, preferences.dock.layoutOverride, shell.layoutOverride]
  )

  // Measure Left+Center combined Agent slot rect in Standard tier
  useEffect(() => {
    const el = agentStageRef.current
    if (!el || profile.agentExpandMode !== 'split-left-center') return

    const report = (): void => {
      const r = el.getBoundingClientRect()
      if (r.width < 120 || r.height < 120) return
      const rect: DipRect = {
        kind: 'dip',
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height)
      }
      void window.assistant?.dock.updateAgentSlotRect(rect)
    }

    report()
    const observer = new ResizeObserver(() => report())
    observer.observe(el)
    window.addEventListener('resize', report)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [profile.agentExpandMode, profile.tier])

  const handleSlotRectChange = useCallback((rect: DipRect) => {
    void window.assistant?.dock.updateSlotRect(rect)
  }, [])

  const handleSecondarySlotRectChange = useCallback((rect: DipRect) => {
    void window.assistant?.dock.updateSecondarySlotRect(rect)
  }, [])

  const handleChatSlotRectChange = useCallback((rect: DipRect | null) => {
    void window.assistant?.dock.updateChatSlotRect(rect)
  }, [])

  // Auto-suspend desktop chat window whenever drawers are open or non-desktop mode active
  useEffect(() => {
    void window.assistant?.dock.setChatSuspended('drawer-open', leftDrawer !== 'none')
  }, [leftDrawer])

  useEffect(() => {
    void window.assistant?.dock.setChatSuspended('mode-change', chatState.mode !== 'desktop')
  }, [chatState.mode])

  const handleDiscoverChatWindows = useCallback(async (): Promise<WindowCandidate[]> => {
    if (!window.assistant) return []
    return window.assistant.dock.discover('chat')
  }, [])

  const handleAttachChat = useCallback(
    async (hwnd?: string) => {
      if (!window.assistant) return
      const res = await window.assistant.dock.attachChat(hwnd)
      setDock(res.state)
      if (!res.ok && res.error) showToast(res.error)
      else if (res.warning) showToast(res.warning)
      else showToast('桌面 AI 窗口已吸附对齐')
    },
    [showToast]
  )

  const handleReleaseChat = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.releaseChat()
    setDock(next)
    showToast('已释放桌面 AI 窗口并恢复原状')
  }, [showToast])

  const handleLaunchGemini = useCallback(async () => {
    if (!window.assistant) return
    const res = await window.assistant.dock.launchGemini()
    if (res.ok) showToast('正在唤起 Gemini 桌面端')
    else showToast(res.error ?? '未检测到本机 Gemini 桌面端')
  }, [showToast])

  const handleQuickDockGemini = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.chat.setMode('desktop')
    setChatState(next)
    setLeftDrawer('none')
    // Wait briefly so 'drawer-open' & 'mode-change' suspensions clear and ResizeObserver reports slot rect
    window.setTimeout(() => {
      void handleAttachChat()
    }, 180)
  }, [handleAttachChat])

  const handleSetChatMode = useCallback(async (mode: ChatMode) => {
    if (!window.assistant) return
    const next = await window.assistant.chat.setMode(mode)
    setChatState(next)
  }, [])

  const handleSetActiveChatProfile = useCallback(async (profileId: string) => {
    if (!window.assistant) return
    const next = await window.assistant.chat.setActiveProfile(profileId)
    setChatState(next)
  }, [])

  const handleSetActiveChatWeb = useCallback(async (webSiteId: string) => {
    if (!window.assistant) return
    const next = await window.assistant.chat.setActiveWeb(webSiteId)
    setChatState(next)
  }, [])

  const handleSaveChatProfile = useCallback(
    async (profile: ChatProfileInput) => {
      if (!window.assistant) return
      const next = await window.assistant.chat.saveProfile(profile)
      setChatState(next)
      showToast('AI 渠道已保存')
    },
    [showToast]
  )

  const handleDeleteChatProfile = useCallback(
    async (profileId: string) => {
      if (!window.assistant) return
      const next = await window.assistant.chat.deleteProfile(profileId)
      setChatState(next)
      showToast('已删除 AI 渠道')
    },
    [showToast]
  )

  const handleSetChatKey = useCallback(
    async (profileId: string, apiKey: string): Promise<boolean> => {
      if (!window.assistant) return false
      const res = await window.assistant.chat.setKey(profileId, apiKey)
      setChatState(res.state)
      if (!res.ok) {
        showToast(res.error ?? '保存密钥失败')
        return false
      }
      showToast('API Key 已通过 DPAPI 加密保存')
      return true
    },
    [showToast]
  )

  const handleClearChatKey = useCallback(
    async (profileId: string) => {
      if (!window.assistant) return
      const next = await window.assistant.chat.clearKey(profileId)
      setChatState(next)
      showToast('已清除该渠道加密密钥')
    },
    [showToast]
  )

  const handleTestChatConnection = useCallback(async (profileId: string) => {
    if (!window.assistant) return { ok: false, error: '接口不可用' }
    return window.assistant.chat.testConnection(profileId)
  }, [])

  const handleSendChatMessage = useCallback(
    async (content: string) => {
      if (!window.assistant) return
      const activeProfile =
        chatState.profiles.find((p) => p.id === chatState.activeProfileId) ??
        chatState.profiles[0]
      if (!activeProfile) {
        showToast('请先在设置中配置 AI 渠道')
        return
      }
      if (!activeProfile.hasKey) {
        showToast('当前渠道尚未配置 API Key，请点击设置录入')
        setLeftDrawer('settings')
        return
      }

      const now = Date.now()
      const userMsg: ChatMessage = {
        id: `u-${now}`,
        role: 'user',
        content,
        createdAt: now
      }
      const assistantMsgId = `a-${now}`
      const requestId = `req-${now}-${Math.random().toString(36).slice(2, 7)}`
      const assistantMsg: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: now,
        model: activeProfile.model
      }

      const history = [
        ...chatMessages
          .filter((m) => !m.error && m.content.trim())
          .slice(-14)
          .map((m) => ({ role: m.role, content: m.content })),
        { role: 'user' as const, content }
      ]

      activeStreamMapRef.current.set(requestId, assistantMsgId)
      setStreamingRequestId(requestId)
      setChatMessages((prev) => [...prev, userMsg, assistantMsg])

      const res = await window.assistant.chat.send({
        requestId,
        profileId: activeProfile.id,
        messages: history
      })
      if (!res.ok) {
        activeStreamMapRef.current.delete(requestId)
        setStreamingRequestId(null)
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, error: res.error ?? '请求启动失败' } : m
          )
        )
      }
    },
    [chatMessages, chatState.activeProfileId, chatState.profiles, showToast]
  )

  const handleCancelChatStream = useCallback(async () => {
    if (!window.assistant || !streamingRequestId) return
    await window.assistant.chat.cancel(streamingRequestId)
    activeStreamMapRef.current.delete(streamingRequestId)
    setStreamingRequestId(null)
  }, [streamingRequestId])

  const handleOpenChatExternal = useCallback(async (url: string) => {
    await window.assistant?.chat.openExternal(url)
  }, [])

  const handleDiscover = useCallback(async (kind: 'qq' | 'pip'): Promise<WindowCandidate[]> => {
    if (!window.assistant) return []
    return window.assistant.dock.discover(kind)
  }, [])

  const handleAttach = useCallback(
    async (kind: 'qq' | 'pip', hwnd?: string) => {
      if (!window.assistant) return
      const res = await window.assistant.dock.attach(kind, hwnd)
      setDock(res.state)
      if (!res.ok && res.error) showToast(res.error)
      else if (res.warning) showToast(res.warning)
      else showToast(kind === 'qq' ? 'QQ 已吸附对齐' : '画中画已吸附对齐')
    },
    [showToast]
  )

  const handleAttachAgent = useCallback(
    async (hwnd: string) => {
      if (!window.assistant) return
      setLeftDrawer('none')
      const res = await window.assistant.dock.attachAgent(hwnd)
      setDock(res.state)
      if (!res.ok && res.error) showToast(res.error)
    },
    [showToast]
  )

  const handleCollapseAgent = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.collapseAgent()
    setDock(next)
  }, [])

  const handleReleaseAgent = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.releaseAgent()
    setDock(next)
  }, [])

  const handleRelease = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.release()
    setDock(next)
    showToast('已解锁右侧窗口，可自由拖动')
  }, [showToast])

  const handleRestore = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.restore()
    setDock(next)
    showToast('已恢复窗口至吸附前位置')
  }, [showToast])

  const handleSwitchMode = useCallback(async (mode: 'qq' | 'video') => {
    if (!window.assistant) return
    const next = await window.assistant.dock.setMode(mode)
    setDock(next)
  }, [])

  const handleToggleAutoSnapQq = useCallback(async (enabled: boolean) => {
    if (!window.assistant) return
    const next = await window.assistant.dock.setAutoSnapQq(enabled)
    setDock(next)
  }, [])

  const handleAttachSecondaryQq = useCallback(
    async (hwnd?: string) => {
      if (!window.assistant) return
      const res = await window.assistant.dock.attachSecondaryQq(hwnd)
      setDock(res.state)
      if (!res.ok && res.error) showToast(res.error)
      else if (res.warning) showToast(res.warning)
      else showToast('第二个 QQ 窗口已吸附对齐')
    },
    [showToast]
  )

  const handleReleaseSecondaryQq = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.releaseSecondaryQq()
    setDock(next)
    showToast('已解锁第二个 QQ 窗口')
  }, [showToast])

  const handleSwapQqSlots = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.dock.swapQqSlots()
    setDock(next)
  }, [])

  const handleSetQqDualMode = useCallback(async (enabled: boolean) => {
    if (!window.assistant) return
    const next = await window.assistant.dock.setQqDualMode(enabled)
    setDock(next)
  }, [])

  const handleSetQqDualSplit = useCallback(async (split: QqDualSplit) => {
    if (!window.assistant) return
    const next = await window.assistant.dock.setQqDualSplit(split)
    setDock(next)
  }, [])

  const handleShowQq = useCallback(
    async (hwnd?: string) => {
      if (!window.assistant) return
      const res = await window.assistant.dock.showQq(hwnd)
      if (res.ok) showToast(res.message ?? '已将 QQ 显示到前台')
      else showToast(res.error ?? '未能显示 QQ 窗口')
    },
    [showToast]
  )

  const handleDockPrimaryAction = useCallback(() => {
    const targetKind: 'qq' | 'pip' = dock.mode === 'qq' ? 'qq' : 'pip'
    if (dock.attachedKind === targetKind) {
      void handleRelease()
    } else {
      void handleAttach(targetKind)
    }
  }, [dock.mode, dock.attachedKind, handleAttach, handleRelease])

  const handleToggleEntity = useCallback(
    async (entity: HomeEntity) => {
      if (!window.assistant) return
      setBusyEntities((prev) => new Set(prev).add(entity.id))
      try {
        const action = entity.isOn ? 'turn_off' : 'turn_on'
        const res = await window.assistant.home.execute({ entityRef: entity.id, action })
        if (!res.ok) showToast(`控制失败：${res.error ?? entity.name}`)
        else showToast(`${entity.name} → ${action === 'turn_on' ? '已开启' : '已关闭'}`)
      } finally {
        setBusyEntities((prev) => {
          const next = new Set(prev)
          next.delete(entity.id)
          return next
        })
      }
    },
    [showToast]
  )

  const handleSaveTiles = useCallback(async (tiles: HomeTileConfig[]) => {
    if (!window.assistant) return
    const saved = await window.assistant.home.saveTiles(tiles)
    setHomeState((prev) => ({ ...prev, tiles: saved }))
  }, [])

  const handleConfigureHa = useCallback(
    async (url: string, token?: string) => {
      if (!window.assistant) return
      const next = await window.assistant.home.configureHa({ url, token })
      setHomeState(next)
      showToast(
        next.connection.connected ? 'Home Assistant 已连接' : next.connection.lastError ?? '连接失败'
      )
    },
    [showToast]
  )

  const handleSwitchProvider = useCallback(
    async (provider: SmartHomeProviderId) => {
      if (!window.assistant) return
      const next = await window.assistant.home.switchProvider(provider)
      setHomeState(next)
      showToast(`已切换智能家居数据源：${provider}`)
    },
    [showToast]
  )

  const handleFocusAgent = useCallback(
    async (id: string) => {
      if (!window.assistant) return
      const res = await window.assistant.agents.focus(id)
      if (res.ok) showToast('已聚焦对应窗口')
      else showToast(res.error ?? '未能聚焦目标窗口')
    },
    [showToast]
  )

  const handleCommitUiScale = useCallback(async (scale: number) => {
    const clamped = clampUiScale(scale)
    setLiveUiScale(clamped)
    const next = await window.assistant?.shell.setUiScale(clamped)
    if (next) setShell(next)
  }, [])

  const handleToggleAutoUiScale = useCallback(async (enabled: boolean) => {
    const next = await window.assistant?.shell.setAutoUiScale(enabled)
    if (next) {
      setShell(next)
      setLiveUiScale(next.uiScale)
    }
  }, [])

  const handleSavePreferences = useCallback(
    async (next: AppPreferences) => {
      if (!window.assistant) return
      const saved = await window.assistant.settings.save(next)
      setPreferences(saved)
      showToast('设置已保存并生效')
    },
    [showToast]
  )

  const handleClearHaToken = useCallback(async () => {
    if (!window.assistant) return
    const next = await window.assistant.home.clearHaToken()
    setHomeState(next)
    showToast('已清除本地加密保存的 HA 令牌')
  }, [showToast])

  const handleMedia = useCallback(async (cmd: MediaCommand) => {
    await window.assistant?.media.send(cmd)
  }, [])

  const handleSaveApps = useCallback(async (items: QuickAppItem[]) => {
    if (!window.assistant) return
    const saved = await window.assistant.apps.save(items)
    setQuickApps(saved)
  }, [])

  const handleLaunchApp = useCallback(
    async (id: string) => {
      if (!window.assistant) return
      const target = quickApps.find((a) => a.id === id)
      const res = await window.assistant.apps.launch(id)
      if (res.ok) showToast(`正在启动：${target?.label ?? '应用'}`)
      else showToast(`启动失败：${res.error ?? '请检查路径'}`)
    },
    [quickApps, showToast]
  )

  const handleSaveAgentApps = useCallback(async (items: QuickAppItem[]) => {
    if (!window.assistant) return
    const saved = await window.assistant.agentApps.save(items)
    setAgentApps(saved)
  }, [])

  const handleLaunchAgentApp = useCallback(
    async (id: string) => {
      if (!window.assistant) return
      const target = agentApps.find((a) => a.id === id)
      const res = await window.assistant.agentApps.launch(id)
      if (res.ok) showToast(`正在启动：${target?.label ?? 'AI Agent'}`)
      else showToast(`启动失败：${res.error ?? '请检查路径或网址'}`)
    },
    [agentApps, showToast]
  )

  const haRows = Math.max(1, Math.ceil(homeState.tiles.length / 2))
  const appRows = Math.max(1, Math.ceil(quickApps.length / 2))
  const sharedMaxRows = Math.max(4, profile.sharedMaxRows)
  const sharedUsedRows = haRows + appRows
  const maxHaTiles = Math.max(
    2,
    Math.min(12, (sharedMaxRows - Math.min(sharedMaxRows - 1, appRows)) * 2)
  )
  const maxQuickApps = Math.max(
    2,
    Math.min(12, (sharedMaxRows - Math.min(sharedMaxRows - 1, haRows)) * 2)
  )

  const otherAgentSessions = agents.filter((a) => a.hwnd && a.hwnd !== dock.agentWindow?.hwnd)

  const drawerNode =
    leftDrawer === 'home' ? (
      <HomePickerDrawer
        homeState={homeState}
        maxTiles={maxHaTiles}
        sharedUsedRows={sharedUsedRows}
        sharedMaxRows={sharedMaxRows}
        onClose={() => setLeftDrawer('none')}
        onSaveTiles={(tiles) => void handleSaveTiles(tiles)}
        onRefresh={() => void window.assistant?.home.refresh().then(setHomeState)}
        onConfigureHa={(url, tok) => void handleConfigureHa(url, tok)}
        onSwitchProvider={(p) => void handleSwitchProvider(p)}
      />
    ) : leftDrawer === 'apps' ? (
      <AppLauncherDrawer
        mode="apps"
        items={quickApps}
        maxApps={maxQuickApps}
        sharedUsedRows={sharedUsedRows}
        sharedMaxRows={sharedMaxRows}
        onClose={() => setLeftDrawer('none')}
        onSave={(items) => void handleSaveApps(items)}
        onBrowseFile={() => window.assistant?.apps.browseFile() ?? Promise.resolve(null)}
        onDiscoverShortcuts={() =>
          window.assistant?.apps.discoverShortcuts() ?? Promise.resolve([])
        }
      />
    ) : leftDrawer === 'agentApps' ? (
      <AppLauncherDrawer
        mode="agents"
        items={agentApps}
        maxApps={12}
        sharedUsedRows={0}
        sharedMaxRows={0}
        onClose={() => setLeftDrawer('none')}
        onSave={(items) => void handleSaveAgentApps(items)}
        onBrowseFile={() => window.assistant?.apps.browseFile() ?? Promise.resolve(null)}
        onDiscoverShortcuts={() =>
          window.assistant?.apps.discoverShortcuts() ?? Promise.resolve([])
        }
      />
    ) : leftDrawer === 'settings' ? (
      <SettingsDrawer
        shell={shell}
        dock={dock}
        liveUiScale={liveUiScale}
        homeState={homeState}
        chatState={chatState}
        chatExpanded={chatExpanded}
        preferences={preferences}
        onClose={() => setLeftDrawer('none')}
        onSavePreferences={handleSavePreferences}
        onPreviewUiScale={setLiveUiScale}
        onCommitUiScale={handleCommitUiScale}
        onToggleAutoUiScale={handleToggleAutoUiScale}
        onConfigureHa={handleConfigureHa}
        onClearHaToken={handleClearHaToken}
        onSwitchProvider={handleSwitchProvider}
        onSetChatMode={handleSetChatMode}
        onToggleChatExpanded={() => setChatExpanded((v) => !v)}
        onQuickDockGemini={() => void handleQuickDockGemini()}
        onReleaseChat={() => void handleReleaseChat()}
        onLaunchGemini={() => void handleLaunchGemini()}
        onSaveChatProfile={handleSaveChatProfile}
        onDeleteChatProfile={handleDeleteChatProfile}
        onSetChatKey={handleSetChatKey}
        onClearChatKey={handleClearChatKey}
        onTestChatConnection={handleTestChatConnection}
        onSetDisplay={(id) => void window.assistant?.shell.setDisplay(id)}
        onSetFitMode={(mode) => void window.assistant?.shell.setFitMode(mode)}
        onRestoreAll={() => void handleRestore()}
        onQuit={() => void window.assistant?.shell.quit()}
      />
    ) : null

  const telemetryProps = {
    shell,
    metrics,
    dock,
    onSwitchMode: (m: 'qq' | 'video') => void handleSwitchMode(m),
    onDockPrimaryAction: handleDockPrimaryAction,
    onDockRestore: () => void handleRestore(),
    onToggleQqDualMode: () => void handleSetQqDualMode(!dock.qqDualMode),
    onShowQq: () => void handleShowQq(),
    onMediaCommand: (cmd: MediaCommand) => void handleMedia(cmd),
    onToggleDim: () => void window.assistant?.shell.setDimmed(!shell.dimmed),
    onToggleAlwaysOnTop: () => void window.assistant?.shell.setAlwaysOnTop(!shell.alwaysOnTop),
    onToggleTouchLock: () => void window.assistant?.shell.setTouchLocked(!shell.touchLocked),
    onCycleFitMode: () =>
      void window.assistant?.shell.setFitMode(
        shell.fitMode === 'fullscreen' ? 'workArea' : 'fullscreen'
      ),
    onOpenSettings: () => setLeftDrawer((d) => (d === 'settings' ? 'none' : 'settings')),
    onQuit: () => void window.assistant?.shell.quit()
  }

  const sharedDeckProps = {
    maxRows: profile.sharedMaxRows,
    isShortHeight: profile.isShortHeight,
    homeState,
    quickApps,
    busyEntityIds: busyEntities,
    onToggleEntity: (entity: HomeEntity) => void handleToggleEntity(entity),
    onOpenHomeDrawer: () => setLeftDrawer((d) => (d === 'home' ? 'none' : 'home')),
    onLaunchApp: (id: string) => void handleLaunchApp(id),
    onOpenAppsDrawer: () => setLeftDrawer((d) => (d === 'apps' ? 'none' : 'apps'))
  }

  const agentProps = {
    expandMode: profile.agentExpandMode,
    sessions: agents,
    agentApps,
    activeAgentHwnd: dock.agentWindow?.hwnd ?? null,
    shortcutLabel: shell.shortcuts.agentToggle,
    onDockAgent: (hwnd: string) => void handleAttachAgent(hwnd),
    onFocus: (id: string) => void handleFocusAgent(id),
    onOpenLink: (url: string) => void window.assistant?.agents.openLink(url),
    onLaunchAgentApp: (id: string) => void handleLaunchAgentApp(id),
    onOpenAgentAppsDrawer: () => setLeftDrawer((d) => (d === 'agentApps' ? 'none' : 'agentApps'))
  }

  const rightSlotNode = (extraClass = '') => (
    <RightSlotColumn
      className={extraClass}
      dock={dock}
      expandMode={profile.agentExpandMode}
      shortcuts={shell.shortcuts}
      onSlotRectChange={handleSlotRectChange}
      onSecondarySlotRectChange={handleSecondarySlotRectChange}
      onDiscover={handleDiscover}
      onAttach={(kind, hwnd) => void handleAttach(kind, hwnd)}
      onAttachSecondaryQq={(hwnd) => void handleAttachSecondaryQq(hwnd)}
      onRelease={() => void handleRelease()}
      onReleaseSecondaryQq={() => void handleReleaseSecondaryQq()}
      onSwapQqSlots={() => void handleSwapQqSlots()}
      onSetQqDualMode={(enabled) => void handleSetQqDualMode(enabled)}
      onSetQqDualSplit={(split) => void handleSetQqDualSplit(split)}
      onShowQq={(hwnd) => void handleShowQq(hwnd)}
      onRestore={() => void handleRestore()}
      onCollapseAgent={() => void handleCollapseAgent()}
      onReleaseAgent={() => void handleReleaseAgent()}
      onToggleAutoSnapQq={(enabled) => void handleToggleAutoSnapQq(enabled)}
    />
  )

  const aiChatProps = {
    chatState,
    dock,
    messages: chatMessages,
    streamingRequestId,
    desktopSupported: profile.tier === 'standard',
    onSetMode: (mode: ChatMode) => void handleSetChatMode(mode),
    onSetActiveProfile: (id: string) => void handleSetActiveChatProfile(id),
    onSetActiveWeb: (id: string) => void handleSetActiveChatWeb(id),
    onSendMessage: (text: string) => void handleSendChatMessage(text),
    onCancelStream: () => void handleCancelChatStream(),
    onClearMessages: () => {
      if (streamingRequestId) void handleCancelChatStream()
      setChatMessages([])
    },
    onOpenSettings: () => setLeftDrawer('settings'),
    onOpenExternal: (url: string) => void handleOpenChatExternal(url),
    onChatSlotRectChange: handleChatSlotRectChange,
    onDiscoverChatWindows: handleDiscoverChatWindows,
    onAttachChat: (hwnd?: string) => void handleAttachChat(hwnd),
    onReleaseChat: () => void handleReleaseChat(),
    onLaunchGemini: () => void handleLaunchGemini()
  }

  return (
    <main className={`app-shell tier-${profile.tier} ${shell.dimmed ? 'dimmed' : ''}`}>
      {/* ==================== TIER 1: STANDARD WIDESCREEN (Astra-Consensus 3-Col + Dual Split) ==================== */}
      {profile.tier === 'standard' && (
        <>
          <section className="panel std-left">
            <AgentColumn {...agentProps} variant="list" />
            <div className="divider-line" />
            <TelemetryBlock {...telemetryProps} variant="panel" />
            {drawerNode}
          </section>

          <section className="panel std-center">
            {!chatExpanded && (
              <>
                <SharedControlDeck {...sharedDeckProps} variant="stacked" />
                <div className="divider-line" />
              </>
            )}
            <AiChatPanel
              {...aiChatProps}
              expanded={chatExpanded}
              onToggleExpand={() => setChatExpanded((v) => !v)}
            />
          </section>

          {/* Left + Center Combined Agent Dock Overlay (Side-by-side with QQ) */}
          <section className={`agent-split-overlay ${dock.agentWindow ? 'active' : ''}`}>
            <div className="agent-split-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <button
                  className="touch-btn compact primary"
                  onClick={() => void handleCollapseAgent()}
                >
                  <ArrowLeft size={15} />
                  返回监控与家居 ({shell.shortcuts.agentToggle})
                </button>
                <span className="agent-split-title" title={dock.agentWindow?.title}>
                  {dock.agentWindow?.title ?? 'AI Agent 展开区'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {otherAgentSessions.slice(0, 2).map((s) => (
                  <button
                    key={s.id}
                    className="touch-btn compact"
                    onClick={() => s.hwnd && void handleAttachAgent(s.hwnd)}
                  >
                    {s.project || s.title}
                  </button>
                ))}
                <button
                  className="touch-btn compact amber"
                  onClick={() => void handleReleaseAgent()}
                >
                  <Unlock size={14} /> 解锁
                </button>
                <button className="touch-btn compact" onClick={handleDockPrimaryAction}>
                  <Magnet size={14} />
                  {dock.attachedKind === 'qq' ? '解锁 QQ' : '吸附 QQ'}
                </button>
              </div>
            </div>
            <div className="agent-split-stage" ref={agentStageRef} />
          </section>

          {rightSlotNode('std-right')}
        </>
      )}

      {/* ==================== TIER 2: COMPACT (58 DIP Slim TopBar + Left Deck / Right Protected QQ) ==================== */}
      {profile.tier === 'compact' && (
        <>
          <div className="cmp-top">
            <TelemetryBlock {...telemetryProps} variant="topbar" />
          </div>

          <section className="panel cmp-left">
            <div className="alt-chat-switch-bar">
              <button
                className={`chat-sub-pill ${!altTierChatOpen ? 'active' : ''}`}
                onClick={() => setAltTierChatOpen(false)}
              >
                Agent 与控制
              </button>
              <button
                className={`chat-sub-pill ${altTierChatOpen ? 'active' : ''}`}
                onClick={() => setAltTierChatOpen(true)}
              >
                <Bot size={11} /> 日常 AI 对话
              </button>
            </div>
            {altTierChatOpen ? (
              <AiChatPanel {...aiChatProps} />
            ) : (
              <>
                <div className="cmp-agents-wrap">
                  <AgentColumn {...agentProps} variant="compact-grid" />
                </div>
                <div className="divider-line" />
                <div className="cmp-shared-wrap">
                  <SharedControlDeck {...sharedDeckProps} variant="side-by-side" />
                </div>
              </>
            )}
            {drawerNode}
          </section>

          {rightSlotNode('cmp-right')}
        </>
      )}

      {/* ==================== TIER 3: ULTRABAR (3-Col Horizontal Bar: Agents | Strip+4x2 | Full-Height Slot) ==================== */}
      {profile.tier === 'ultrabar' && (
        <>
          <section className="panel bar-left">
            <AgentColumn {...agentProps} variant="ultrabar" />
            {drawerNode}
          </section>

          <section className="panel bar-center">
            <TelemetryBlock {...telemetryProps} variant="bar-strip" />
            <div className="alt-chat-switch-bar">
              <button
                className={`chat-sub-pill ${!altTierChatOpen ? 'active' : ''}`}
                onClick={() => setAltTierChatOpen(false)}
              >
                家居与快捷打开
              </button>
              <button
                className={`chat-sub-pill ${altTierChatOpen ? 'active' : ''}`}
                onClick={() => setAltTierChatOpen(true)}
              >
                <Bot size={11} /> 日常 AI 对话
              </button>
            </div>
            {altTierChatOpen ? (
              <AiChatPanel {...aiChatProps} />
            ) : (
              <SharedControlDeck {...sharedDeckProps} variant="ultrabar" />
            )}
          </section>

          {rightSlotNode('bar-right')}
        </>
      )}

      {/* ==================== TIER 4: PORTRAIT / SQUARE (TopBar + Upper Full-Width Slot + Lower Dual Deck) ==================== */}
      {profile.tier === 'portrait' && (
        <>
          <div className="prt-top">
            <TelemetryBlock {...telemetryProps} variant="topbar" />
          </div>

          {rightSlotNode('prt-primary')}

          {altTierChatOpen ? (
            <section className="panel prt-chat-full">
              <div className="alt-chat-switch-bar">
                <button className="chat-sub-pill" onClick={() => setAltTierChatOpen(false)}>
                  返回 Agent 与控制
                </button>
                <span className="pill cyan">日常 AI 对话</span>
              </div>
              <AiChatPanel {...aiChatProps} />
            </section>
          ) : (
            <>
              <section className="panel prt-agents">
                <AgentColumn {...agentProps} variant="portrait" />
              </section>

              <section className="panel prt-shared">
                <div className="alt-chat-switch-bar">
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>控制区</span>
                  <button className="chat-sub-pill" onClick={() => setAltTierChatOpen(true)}>
                    <Bot size={11} /> 切到日常 AI 对话
                  </button>
                </div>
                <SharedControlDeck {...sharedDeckProps} variant="stacked" />
              </section>
            </>
          )}

          {drawerNode && <div className="prt-drawer-host">{drawerNode}</div>}
        </>
      )}

      {shell.touchLocked && (
        <div className="touch-lock-overlay">
          <div style={{ fontSize: 22, fontWeight: 700 }}>防误触已锁定</div>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            双击下方按钮解除副屏触控锁定
          </div>
          <button
            className="touch-btn amber"
            style={{ minWidth: 200, minHeight: 56 }}
            onDoubleClick={() => void window.assistant?.shell.setTouchLocked(false)}
          >
            <LockOpen size={18} />
            双击解锁防误触
          </button>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </main>
  )
}
