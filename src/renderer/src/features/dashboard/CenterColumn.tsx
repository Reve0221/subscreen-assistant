import React, { useEffect, useMemo, useState } from 'react'
import {
  AppWindow,
  Code2,
  Fan,
  Gamepad2,
  Globe,
  Lightbulb,
  Lock,
  MessageSquare,
  Monitor,
  Moon,
  Music,
  Pin,
  Play,
  Plug,
  Rocket,
  RotateCcw,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Snowflake,
  Tv,
  Unlock,
  Video,
  Volume2,
  VolumeX,
  Wrench
} from 'lucide-react'
import type {
  DockState,
  HomeEntity,
  HomeStateSnapshot,
  MediaCommand,
  MetricsSnapshot,
  QuickAppIcon,
  QuickAppItem,
  ShellState
} from '@shared/contracts'

export const SHARED_MAX_ROWS = 7 // 2x7 (14 tiles) shared cleanly on 1080p @ 200% DPI (HA default 2x4 + Apps default 2x2 = 6 rows, 1 spare!)

interface CenterColumnProps {
  shell: ShellState
  metrics: MetricsSnapshot
  dock: DockState
  homeState: HomeStateSnapshot
  quickApps: QuickAppItem[]
  busyEntityIds: Set<string>
  onSwitchMode: (mode: 'qq' | 'video') => void
  onDockPrimaryAction: () => void
  onDockRestore: () => void
  onToggleEntity: (entity: HomeEntity, needsConfirm: boolean) => void
  onOpenHomeDrawer: () => void
  onLaunchApp: (id: string) => void
  onOpenAppsDrawer: () => void
  onOpenSettings: () => void
  onMediaCommand: (cmd: MediaCommand) => void
  onToggleDim: () => void
  onToggleAlwaysOnTop: () => void
  onToggleTouchLock: () => void
  onCycleFitMode: () => void
}

function renderEntityIcon(icon: string, domain?: string): React.ReactNode {
  const key = icon || domain || 'plug'
  if (key === 'light') return <Lightbulb size={16} />
  if (key === 'fan') return <Fan size={16} />
  if (key === 'climate') return <Snowflake size={16} />
  if (key === 'tv' || key === 'media_player') return <Tv size={16} />
  return <Plug size={16} />
}

function renderAppIcon(icon: QuickAppIcon): React.ReactNode {
  if (icon === 'game') return <Gamepad2 size={16} />
  if (icon === 'code') return <Code2 size={16} />
  if (icon === 'browser') return <Globe size={16} />
  if (icon === 'chat') return <MessageSquare size={16} />
  if (icon === 'music') return <Music size={16} />
  if (icon === 'tool') return <Wrench size={16} />
  return <AppWindow size={16} />
}

export const CenterColumn: React.FC<CenterColumnProps> = ({
  shell,
  metrics,
  dock,
  homeState,
  quickApps,
  busyEntityIds,
  onSwitchMode,
  onDockPrimaryAction,
  onDockRestore,
  onToggleEntity,
  onOpenHomeDrawer,
  onLaunchApp,
  onOpenAppsDrawer,
  onOpenSettings,
  onMediaCommand,
  onToggleDim,
  onToggleAlwaysOnTop,
  onToggleTouchLock,
  onCycleFitMode
}) => {
  const [clock, setClock] = useState(() => new Date())
  const [confirmEntityId, setConfirmEntityId] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!confirmEntityId) return
    const timer = window.setTimeout(() => setConfirmEntityId(null), 3500)
    return () => window.clearTimeout(timer)
  }, [confirmEntityId])

  const timeText = useMemo(
    () =>
      clock.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }),
    [clock]
  )

  const currentDisplay = useMemo(
    () => shell.displays.find((d) => d.isCurrentTarget) ?? shell.displays[0],
    [shell.displays]
  )

  const entityMap = useMemo(() => {
    const map = new Map<string, HomeEntity>()
    homeState.entities.forEach((e) => map.set(e.id, e))
    return map
  }, [homeState.entities])

  const sortedTiles = useMemo(
    () => [...homeState.tiles].sort((a, b) => a.order - b.order).slice(0, 12),
    [homeState.tiles]
  )

  const sortedApps = useMemo(
    () => [...quickApps].sort((a, b) => a.order - b.order).slice(0, 12),
    [quickApps]
  )

  // Adaptive row allocation: each section guarantees >= 1 row (2x1),
  // collapses to 1 row when empty, and smoothly shares remaining vertical space!
  const haRows = Math.max(1, Math.ceil(sortedTiles.length / 2))
  const appRows = Math.max(1, Math.ceil(sortedApps.length / 2))
  const haEmpty = sortedTiles.length === 0
  const appsEmpty = sortedApps.length === 0

  const handleTileClick = (entity: HomeEntity, confirmFlag?: boolean): void => {
    if (entity.availability === 'offline' || busyEntityIds.has(entity.id)) return
    const requireConfirm = Boolean(confirmFlag || entity.isSensitive)
    if (requireConfirm && confirmEntityId !== entity.id) {
      setConfirmEntityId(entity.id)
      return
    }
    setConfirmEntityId(null)
    onToggleEntity(entity, false)
  }

  const isQqAttached = dock.mode === 'qq' && dock.attachedKind === 'qq'
  const isPipAttached = dock.mode === 'video' && dock.attachedKind === 'pip'

  return (
    <section className="panel" style={{ gridColumn: 2, gridRow: 1, gap: 9, padding: 12 }}>
      {/* Clock & Target Screen */}
      <div className="clock-strip" style={{ paddingBottom: 7 }}>
        <div className="clock-time" style={{ fontSize: 26 }}>
          {timeText}
        </div>
        <button
          className="pill"
          style={{ cursor: 'pointer' }}
          onClick={onCycleFitMode}
          title="点击切换 全屏覆盖 / 保留任务栏"
        >
          <Monitor size={13} />
          {currentDisplay
            ? `${currentDisplay.bounds.width}×${currentDisplay.bounds.height} · ${
                shell.fitMode === 'fullscreen' ? '全屏' : '工作区'
              }`
            : '副屏常驻'}
        </button>
      </div>

      {/* Compact Real-time Hardware Metrics */}
      <div className="metrics-grid compact">
        <div className="metric-card compact">
          <div className="metric-top">
            <span className="metric-label">CPU</span>
            <span className="metric-value compact">{Math.round(metrics.cpuPercent)}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.min(100, metrics.cpuPercent)}%`, background: '#38bdf8' }}
            />
          </div>
        </div>

        <div className="metric-card compact">
          <div className="metric-top">
            <span className="metric-label">
              GPU {metrics.gpuTempC != null ? `${metrics.gpuTempC}°` : ''}
            </span>
            <span className="metric-value compact">
              {metrics.gpuPercent != null ? `${Math.round(metrics.gpuPercent)}%` : '--'}
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.min(100, metrics.gpuPercent ?? 0)}%`,
                background: '#818cf8'
              }}
            />
          </div>
        </div>

        <div className="metric-card compact">
          <div className="metric-top">
            <span className="metric-label">
              MEM {metrics.memUsedGb.toFixed(0)}/{metrics.memTotalGb.toFixed(0)}G
            </span>
            <span className="metric-value compact">{Math.round(metrics.memPercent)}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.min(100, metrics.memPercent)}%`, background: '#34d399' }}
            />
          </div>
        </div>

        <div className="metric-card compact">
          <div className="metric-top">
            <span className="metric-label">NET</span>
            <span className="metric-sub" style={{ fontFamily: 'ui-monospace, monospace' }}>
              ↓{metrics.netDownMbps.toFixed(1)} ↑{metrics.netUpMbps.toFixed(1)}
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.min(100, Math.max(4, metrics.netDownMbps * 2))}%`,
                background: '#f59e0b'
              }}
            />
          </div>
        </div>
      </div>

      {/* Right Mode Switch + Dock Controls */}
      <div className="segmented" style={{ padding: 4 }}>
        <button
          className={`segmented-btn ${dock.mode === 'qq' ? 'active' : ''}`}
          style={{ minHeight: 40, fontSize: 13.5 }}
          onClick={() => onSwitchMode('qq')}
        >
          <MessageSquare size={15} />
          QQ 聊天
        </button>
        <button
          className={`segmented-btn ${dock.mode === 'video' ? 'active' : ''}`}
          style={{ minHeight: 40, fontSize: 13.5 }}
          onClick={() => onSwitchMode('video')}
        >
          <Video size={15} />
          攻略视频
        </button>
      </div>

      <div className="dock-ctrl-row">
        <button
          className={`touch-btn compact ${isQqAttached || isPipAttached ? 'emerald' : 'primary'}`}
          onClick={onDockPrimaryAction}
        >
          {dock.mode === 'qq' ? (
            isQqAttached ? (
              <>
                <Unlock size={15} />
                解锁 QQ ({shell.shortcuts.qqToggle})
              </>
            ) : (
              <>
                <Pin size={15} />
                吸附 QQ ({shell.shortcuts.qqToggle})
              </>
            )
          ) : isPipAttached ? (
            <>
              <Unlock size={15} />
              解锁画中画 ({shell.shortcuts.pipToggle})
            </>
          ) : (
            <>
              <Pin size={15} />
              吸附画中画 ({shell.shortcuts.pipToggle})
            </>
          )}
        </button>
        <button
          className="touch-btn compact"
          disabled={!dock.hasSnapshot}
          onClick={onDockRestore}
          title="将吸附过的窗口恢复到原始位置与尺寸"
        >
          <RotateCcw size={15} />
        </button>
      </div>

      {/* SHARED ADAPTIVE DECK: HA Smart Home (default 2x4) + Quick Apps/Games (default 2x2) */}
      <div className="shared-deck">
        {/* 1. Smart Home Block */}
        <div
          className="shared-section"
          style={{
            flex: haEmpty && !appsEmpty ? '0 0 auto' : `${haRows} 1 0`,
            minHeight: haEmpty ? 84 : 92
          }}
        >
          <div className="panel-header">
            <div className="panel-title">
              <span
                className={`status-dot ${homeState.connection.connected ? 'emerald' : 'amber'}`}
              />
              {homeState.connection.activeProvider === 'homeassistant'
                ? `HA · ${homeState.connection.locationName ?? '智能家居'}`
                : homeState.connection.activeProvider === 'mijia'
                  ? '米家'
                  : '家居演示'}
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                2×{haRows}
              </span>
            </div>
            <button
              className="pill emerald"
              style={{ cursor: 'pointer', padding: '3px 9px' }}
              onClick={onOpenHomeDrawer}
            >
              <SlidersHorizontal size={11} />
              自选
            </button>
          </div>

          <div
            className="adaptive-grid"
            style={{
              gridTemplateRows: haEmpty
                ? 'minmax(50px, 56px)'
                : `repeat(${haRows}, minmax(50px, 1fr))`
            }}
          >
            {haEmpty ? (
              <button
                className="home-tile empty-slot"
                style={{ gridColumn: '1 / -1' }}
                onClick={onOpenHomeDrawer}
              >
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  未选开关（已收缩至 2×1）· 点击自选添加
                </span>
              </button>
            ) : (
              sortedTiles.map((tile) => {
                const entity = entityMap.get(tile.entityRef)
                const offline = !entity || entity.availability === 'offline'
                const isOn = Boolean(entity?.isOn)
                const busy = Boolean(entity && busyEntityIds.has(entity.id))
                const pendingConfirm = Boolean(entity && confirmEntityId === entity.id)

                return (
                  <button
                    key={tile.id}
                    className={`home-tile compact ${isOn ? 'on' : ''} ${offline ? 'offline' : ''} ${
                      busy || pendingConfirm ? 'busy' : ''
                    }`}
                    onClick={() => entity && handleTileClick(entity, tile.confirm)}
                  >
                    <div className="home-tile-top">
                      <span style={{ color: isOn ? '#6ee7b7' : '#9aa4b8' }}>
                        {renderEntityIcon(tile.icon, entity?.domain)}
                      </span>
                      <span className="home-tile-state">
                        {pendingConfirm
                          ? '再点确认'
                          : busy
                            ? '…'
                            : offline
                              ? '离线'
                              : isOn
                                ? '开'
                                : '关'}
                      </span>
                    </div>
                    <div className="home-tile-name compact" title={entity?.name ?? tile.label}>
                      {tile.label}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* 2. Quick Apps / Games Launcher Block */}
        <div
          className="shared-section"
          style={{
            flex: appsEmpty && !haEmpty ? '0 0 auto' : `${appRows} 1 0`,
            minHeight: appsEmpty ? 84 : 92
          }}
        >
          <div className="panel-header">
            <div className="panel-title">
              <span className="status-dot cyan" />
              快捷打开
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                2×{appRows}
              </span>
            </div>
            <button
              className="pill cyan"
              style={{ cursor: 'pointer', padding: '3px 9px' }}
              onClick={onOpenAppsDrawer}
            >
              <Rocket size={11} />
              管理
            </button>
          </div>

          <div
            className="adaptive-grid"
            style={{
              gridTemplateRows: appsEmpty
                ? 'minmax(50px, 56px)'
                : `repeat(${appRows}, minmax(50px, 1fr))`
            }}
          >
            {appsEmpty ? (
              <button
                className="app-tile empty-slot"
                style={{ gridColumn: '1 / -1' }}
                onClick={onOpenAppsDrawer}
              >
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  暂无快捷应用（已收缩至 2×1）· 点击添加游戏/软件
                </span>
              </button>
            ) : (
              sortedApps.map((item) => (
                <button
                  key={item.id}
                  className="app-tile"
                  onClick={() => onLaunchApp(item.id)}
                  title={`一键打开：${item.target}`}
                >
                  <span className="app-tile-icon">{renderAppIcon(item.icon)}</span>
                  <span className="app-tile-label">{item.label}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Media & System Quick Deck */}
      <div className="sys-deck" style={{ gap: 6 }}>
        <div className="media-row">
          <button
            className="touch-btn compact"
            style={{ padding: 0, minHeight: 36 }}
            onClick={() => onMediaCommand('prev')}
            title="上一首"
          >
            <SkipBack size={15} />
          </button>
          <button
            className="touch-btn compact"
            style={{ padding: 0, minHeight: 36 }}
            onClick={() => onMediaCommand('play_pause')}
            title="播放 / 暂停"
          >
            <Play size={15} />
          </button>
          <button
            className="touch-btn compact"
            style={{ padding: 0, minHeight: 36 }}
            onClick={() => onMediaCommand('next')}
            title="下一首"
          >
            <SkipForward size={15} />
          </button>
          <button
            className="touch-btn compact"
            style={{ padding: 0, minHeight: 36 }}
            onClick={() => onMediaCommand('mute')}
            title="静音"
          >
            <VolumeX size={15} />
          </button>
          <button
            className="touch-btn compact"
            style={{ padding: 0, minHeight: 36 }}
            onClick={() => onMediaCommand('volume_up')}
            title="增大音量"
          >
            <Volume2 size={15} />
          </button>
        </div>

        <div className="sys-row four-cols">
          <button
            className={`touch-btn compact ${shell.dimmed ? 'primary' : ''}`}
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onToggleDim}
          >
            <Moon size={14} />
            暗化
          </button>
          <button
            className={`touch-btn compact ${shell.alwaysOnTop ? 'primary' : ''}`}
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onToggleAlwaysOnTop}
          >
            <Pin size={14} />
            置顶
          </button>
          <button
            className={`touch-btn compact ${shell.touchLocked ? 'amber' : ''}`}
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onToggleTouchLock}
          >
            <Lock size={14} />
            锁定
          </button>
          <button
            className="touch-btn compact"
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onOpenSettings}
            title="打开设置（Home Assistant / mijia-api / Webhook / 快捷键）"
          >
            <Settings size={14} />
            设置
          </button>
        </div>
      </div>
    </section>
  )
}
