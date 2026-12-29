import React, { useEffect, useMemo, useState } from 'react'
import {
  Lock,
  MessageSquare,
  Monitor,
  Moon,
  Pin,
  Play,
  RotateCcw,
  Settings,
  SkipBack,
  SkipForward,
  Unlock,
  Video,
  Volume2,
  VolumeX
} from 'lucide-react'
import type { DockState, MediaCommand, MetricsSnapshot, ShellState } from '@shared/contracts'

export type TelemetryVariant = 'panel' | 'topbar' | 'bar-strip'

interface TelemetryBlockProps {
  variant: TelemetryVariant
  shell: ShellState
  metrics: MetricsSnapshot
  dock: DockState
  onSwitchMode: (mode: 'qq' | 'video') => void
  onDockPrimaryAction: () => void
  onDockRestore: () => void
  onMediaCommand: (cmd: MediaCommand) => void
  onToggleDim: () => void
  onToggleAlwaysOnTop: () => void
  onToggleTouchLock: () => void
  onCycleFitMode: () => void
  onOpenSettings: () => void
}

export const TelemetryBlock: React.FC<TelemetryBlockProps> = ({
  variant,
  shell,
  metrics,
  dock,
  onSwitchMode,
  onDockPrimaryAction,
  onDockRestore,
  onMediaCommand,
  onToggleDim,
  onToggleAlwaysOnTop,
  onToggleTouchLock,
  onCycleFitMode,
  onOpenSettings
}) => {
  const [clock, setClock] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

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

  const isAttachedCurrent =
    (dock.mode === 'qq' && dock.attachedKind === 'qq') ||
    (dock.mode === 'video' && dock.attachedKind === 'pip')

  /* ==================== VARIANT 1: SLIM TOPBAR (Compact 58 DIP & Portrait 54 DIP) ==================== */
  if (variant === 'topbar') {
    return (
      <header className="slim-topbar">
        <div className="topbar-left">
          <span className="topbar-clock">{timeText}</span>
          <div className="topbar-metrics">
            <span className="tm-chip">
              <em>CPU</em> {Math.round(metrics.cpuPercent)}%
            </span>
            <span className="tm-chip">
              <em>GPU</em> {metrics.gpuPercent != null ? `${Math.round(metrics.gpuPercent)}%` : '--'}
            </span>
            <span className="tm-chip">
              <em>MEM</em> {Math.round(metrics.memPercent)}%
            </span>
            <span className="tm-chip">
              <em>NET</em> ↓{metrics.netDownMbps.toFixed(1)}M
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="segmented" style={{ padding: 2, gap: 2 }}>
            <button
              className={`segmented-btn ${dock.mode === 'qq' ? 'active' : ''}`}
              style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5 }}
              onClick={() => onSwitchMode('qq')}
            >
              <MessageSquare size={14} /> QQ
            </button>
            <button
              className={`segmented-btn ${dock.mode === 'video' ? 'active' : ''}`}
              style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5 }}
              onClick={() => onSwitchMode('video')}
            >
              <Video size={14} /> 视频
            </button>
          </div>

          <button
            className={`touch-btn compact ${isAttachedCurrent ? 'emerald' : 'primary'}`}
            style={{ minHeight: 38, padding: '0 10px', fontSize: 12.5 }}
            onClick={onDockPrimaryAction}
          >
            {isAttachedCurrent ? <Unlock size={14} /> : <Pin size={14} />}
            {isAttachedCurrent ? '解锁' : '吸附'}
          </button>

          <button
            className="touch-btn compact"
            style={{ minHeight: 38, width: 38, padding: 0 }}
            onClick={() => onMediaCommand('play_pause')}
            title="播放 / 暂停"
          >
            <Play size={14} />
          </button>
          <button
            className={`touch-btn compact ${shell.dimmed ? 'primary' : ''}`}
            style={{ minHeight: 38, width: 38, padding: 0 }}
            onClick={onToggleDim}
            title="暗化防烧屏"
          >
            <Moon size={14} />
          </button>
          <button
            className={`touch-btn compact ${shell.touchLocked ? 'amber' : ''}`}
            style={{ minHeight: 38, width: 38, padding: 0 }}
            onClick={onToggleTouchLock}
            title="防误触锁定"
          >
            <Lock size={14} />
          </button>
          <button
            className="touch-btn compact"
            style={{ minHeight: 38, width: 38, padding: 0 }}
            onClick={onOpenSettings}
            title="应用与 API 设置"
          >
            <Settings size={14} />
          </button>
        </div>
      </header>
    )
  }

  /* ==================== VARIANT 2: ULTRABAR SINGLE-ROW STRIP ==================== */
  if (variant === 'bar-strip') {
    return (
      <div className="bar-telemetry">
        <div className="bar-telemetry-top">
          <span className="topbar-clock" style={{ fontSize: 19 }}>{timeText}</span>
          <div className="bar-metrics-4">
            <span className="tm-chip"><em>C</em> {Math.round(metrics.cpuPercent)}%</span>
            <span className="tm-chip"><em>G</em> {metrics.gpuPercent != null ? `${Math.round(metrics.gpuPercent)}%` : '--'}</span>
            <span className="tm-chip"><em>M</em> {Math.round(metrics.memPercent)}%</span>
            <span className="tm-chip"><em>N</em> {metrics.netDownMbps.toFixed(1)}M</span>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className={`touch-btn compact ${dock.mode === 'qq' ? 'primary' : ''}`}
              style={{ minHeight: 32, padding: '0 8px', fontSize: 12 }}
              onClick={() => onSwitchMode(dock.mode === 'qq' ? 'video' : 'qq')}
            >
              {dock.mode === 'qq' ? 'QQ' : '视频'}
            </button>
            <button
              className={`touch-btn compact ${isAttachedCurrent ? 'emerald' : 'primary'}`}
              style={{ minHeight: 32, padding: '0 8px', fontSize: 12 }}
              onClick={onDockPrimaryAction}
            >
              {isAttachedCurrent ? '解锁' : '吸附'}
            </button>
            <button
              className="touch-btn compact"
              style={{ minHeight: 32, width: 32, padding: 0 }}
              onClick={() => onMediaCommand('play_pause')}
              title="播放 / 暂停"
            >
              <Play size={13} />
            </button>
            <button
              className={`touch-btn compact ${shell.dimmed ? 'primary' : ''}`}
              style={{ minHeight: 32, width: 32, padding: 0 }}
              onClick={onToggleDim}
              title="暗化"
            >
              <Moon size={13} />
            </button>
            <button
              className="touch-btn compact"
              style={{ minHeight: 32, width: 32, padding: 0 }}
              onClick={onOpenSettings}
              title="设置"
            >
              <Settings size={13} />
            </button>
          </div>
        </div>
      </div>
    )
  }

  /* ==================== VARIANT 3: STANDARD PANEL (Left Column Bottom Half — Astra Consensus!) ==================== */
  return (
    <div className="telemetry-panel">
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

      {/* Mode Switch & Dock Row */}
      <div className="segmented" style={{ padding: 3 }}>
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
          className={`touch-btn compact ${isAttachedCurrent ? 'emerald' : 'primary'}`}
          onClick={onDockPrimaryAction}
        >
          {dock.mode === 'qq' ? (
            isAttachedCurrent ? (
              <>
                <Unlock size={15} /> 解锁 QQ ({shell.shortcuts.qqToggle})
              </>
            ) : (
              <>
                <Pin size={15} /> 吸附 QQ ({shell.shortcuts.qqToggle})
              </>
            )
          ) : isAttachedCurrent ? (
            <>
              <Unlock size={15} /> 解锁画中画 ({shell.shortcuts.pipToggle})
            </>
          ) : (
            <>
              <Pin size={15} /> 吸附画中画 ({shell.shortcuts.pipToggle})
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

      {/* Media & System Quick Deck */}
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
            <Moon size={14} /> 暗化
          </button>
          <button
            className={`touch-btn compact ${shell.alwaysOnTop ? 'primary' : ''}`}
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onToggleAlwaysOnTop}
          >
            <Pin size={14} /> 置顶
          </button>
          <button
            className={`touch-btn compact ${shell.touchLocked ? 'amber' : ''}`}
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onToggleTouchLock}
          >
            <Lock size={14} /> 锁定
          </button>
          <button
            className="touch-btn compact"
            style={{ minHeight: 36, padding: '0 6px' }}
            onClick={onOpenSettings}
            title="打开应用与可选 API 设置"
          >
            <Settings size={14} /> 设置
          </button>
        </div>
      </div>
    </div>
  )
}
