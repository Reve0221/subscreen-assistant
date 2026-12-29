import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, LockOpen, Magnet, Unlock } from 'lucide-react'
import type {
  AgentSession,
  AppPreferences,
  DipRect,
  DockState,
  HomeEntity,
  HomeStateSnapshot,
  HomeTileConfig,
  MediaCommand,
  MetricsSnapshot,
  QuickAppItem,
  ShellState,
  SmartHomeProviderId,
  WindowCandidate
} from '@shared/contracts'
import { AgentColumn } from './features/agents/AgentColumn'
import { AppLauncherDrawer } from './features/apps/AppLauncherDrawer'
import { CenterColumn, SHARED_MAX_ROWS } from './features/dashboard/CenterColumn'
import { RightSlotColumn } from './features/dock/RightSlotColumn'
import { HomePickerDrawer } from './features/home/HomePickerDrawer'
import { SettingsDrawer } from './features/settings/SettingsDrawer'

const DEFAULT_SHELL: ShellState = {
  displays: [],
  targetDisplayId: 0,
  fitMode: 'fullscreen',
  alwaysOnTop: true,
  dimmed: false,
  touchLocked: false,
  uiScale: 1,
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
  agentWindow: null,
  hasSnapshot: false,
  slotRectDip: null,
  agentSlotRectDip: null,
  autoSnapQq: true,
  lastMessage: null,
  lastError: null,
  sizeWarning: null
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
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFS)
  const [leftDrawer, setLeftDrawer] = useState<'none' | 'home' | 'apps' | 'settings'>('none')
  const [busyEntities, setBusyEntities] = useState<Set<string>>(() => new Set())
  const [toast, setToast] = useState<string | null>(null)
  const agentStageRef = useRef<HTMLDivElement | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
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
      api.home.onStateChanged(setHomeState)
    ]

    return () => {
      unsubs.forEach((fn) => fn())
    }
  }, [showToast])

  // Continuously measure Left+Center combined Agent slot rect (below the slim 46px return bar)
  useEffect(() => {
    const el = agentStageRef.current
    if (!el) return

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
  }, [])

  const handleSlotRectChange = useCallback((rect: DipRect) => {
    void window.assistant?.dock.updateSlotRect(rect)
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
      else showToast(kind === 'qq' ? 'QQ 已吸附对齐右侧槽位' : '画中画已吸附对齐')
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
        if (!res.ok) {
          showToast(`控制失败：${res.error ?? entity.name}`)
        } else {
          showToast(`${entity.name} → ${action === 'turn_on' ? '已开启' : '已关闭'}`)
        }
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

  const haRows = Math.max(1, Math.ceil(homeState.tiles.length / 2))
  const appRows = Math.max(1, Math.ceil(quickApps.length / 2))
  const sharedUsedRows = haRows + appRows
  const maxHaTiles = Math.max(2, Math.min(12, (SHARED_MAX_ROWS - Math.min(SHARED_MAX_ROWS - 1, appRows)) * 2))
  const maxQuickApps = Math.max(2, Math.min(12, (SHARED_MAX_ROWS - Math.min(SHARED_MAX_ROWS - 1, haRows)) * 2))

  const otherAgentSessions = agents.filter(
    (a) => a.hwnd && a.hwnd !== dock.agentWindow?.hwnd
  )

  return (
    <main className={`app-shell ${shell.dimmed ? 'dimmed' : ''}`}>
      <AgentColumn
        sessions={agents}
        activeAgentHwnd={dock.agentWindow?.hwnd ?? null}
        onDockAgent={(hwnd) => void handleAttachAgent(hwnd)}
        onFocus={(id) => void handleFocusAgent(id)}
        onOpenLink={(url) => void window.assistant?.agents.openLink(url)}
      >
        {leftDrawer === 'home' && (
          <HomePickerDrawer
            homeState={homeState}
            maxTiles={maxHaTiles}
            sharedUsedRows={sharedUsedRows}
            sharedMaxRows={SHARED_MAX_ROWS}
            onClose={() => setLeftDrawer('none')}
            onSaveTiles={(tiles) => void handleSaveTiles(tiles)}
            onRefresh={() => void window.assistant?.home.refresh().then(setHomeState)}
            onConfigureHa={(url, tok) => void handleConfigureHa(url, tok)}
            onSwitchProvider={(p) => void handleSwitchProvider(p)}
          />
        )}
        {leftDrawer === 'apps' && (
          <AppLauncherDrawer
            items={quickApps}
            maxApps={maxQuickApps}
            sharedUsedRows={sharedUsedRows}
            sharedMaxRows={SHARED_MAX_ROWS}
            onClose={() => setLeftDrawer('none')}
            onSave={(items) => void handleSaveApps(items)}
            onBrowseFile={() => window.assistant?.apps.browseFile() ?? Promise.resolve(null)}
            onDiscoverShortcuts={() =>
              window.assistant?.apps.discoverShortcuts() ?? Promise.resolve([])
            }
          />
        )}
        {leftDrawer === 'settings' && (
          <SettingsDrawer
            shell={shell}
            homeState={homeState}
            preferences={preferences}
            onClose={() => setLeftDrawer('none')}
            onSavePreferences={handleSavePreferences}
            onConfigureHa={handleConfigureHa}
            onClearHaToken={handleClearHaToken}
            onSwitchProvider={handleSwitchProvider}
            onSetDisplay={(id) => void window.assistant?.shell.setDisplay(id)}
            onSetFitMode={(mode) => void window.assistant?.shell.setFitMode(mode)}
            onRestoreAll={() => void handleRestore()}
          />
        )}
      </AgentColumn>

      <CenterColumn
        shell={shell}
        metrics={metrics}
        dock={dock}
        homeState={homeState}
        quickApps={quickApps}
        busyEntityIds={busyEntities}
        onSwitchMode={(m) => void handleSwitchMode(m)}
        onDockPrimaryAction={handleDockPrimaryAction}
        onDockRestore={() => void handleRestore()}
        onToggleEntity={(entity) => void handleToggleEntity(entity)}
        onOpenHomeDrawer={() => setLeftDrawer((d) => (d === 'home' ? 'none' : 'home'))}
        onLaunchApp={(id) => void handleLaunchApp(id)}
        onOpenAppsDrawer={() => setLeftDrawer((d) => (d === 'apps' ? 'none' : 'apps'))}
        onOpenSettings={() => setLeftDrawer((d) => (d === 'settings' ? 'none' : 'settings'))}
        onMediaCommand={(cmd) => void handleMedia(cmd)}
        onToggleDim={() => void window.assistant?.shell.setDimmed(!shell.dimmed)}
        onToggleAlwaysOnTop={() => void window.assistant?.shell.setAlwaysOnTop(!shell.alwaysOnTop)}
        onToggleTouchLock={() => void window.assistant?.shell.setTouchLocked(!shell.touchLocked)}
        onCycleFitMode={() =>
          void window.assistant?.shell.setFitMode(
            shell.fitMode === 'fullscreen' ? 'workArea' : 'fullscreen'
          )
        }
      />

      {/* Left + Center Combined Agent Dock Overlay (covers cols 1-2, side-by-side with QQ in col 3!) */}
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
              title="停止跟随，允许自由拖动 Agent 窗口"
            >
              <Unlock size={14} />
              解锁
            </button>
            <button
              className="touch-btn compact"
              onClick={handleDockPrimaryAction}
              title="切换右侧 QQ 吸附/解锁"
            >
              <Magnet size={14} />
              {dock.attachedKind === 'qq' ? '解锁 QQ' : '吸附 QQ'}
            </button>
          </div>
        </div>

        <div className="agent-split-stage" ref={agentStageRef} />
      </section>

      <RightSlotColumn
        dock={dock}
        shortcuts={shell.shortcuts}
        onSlotRectChange={handleSlotRectChange}
        onDiscover={handleDiscover}
        onAttach={(kind, hwnd) => void handleAttach(kind, hwnd)}
        onRelease={() => void handleRelease()}
        onRestore={() => void handleRestore()}
        onToggleAutoSnapQq={(enabled) => void handleToggleAutoSnapQq(enabled)}
      />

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
