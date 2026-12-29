import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  Columns2,
  ExternalLink,
  Magnet,
  PictureInPicture2,
  RefreshCw,
  RotateCcw,
  Rows2,
  Unlock
} from 'lucide-react'
import type { DipRect, DockState, QqDualSplit, WindowCandidate } from '@shared/contracts'
import type { AgentExpandMode } from '@shared/layout'

interface RightSlotColumnProps {
  dock: DockState
  expandMode: AgentExpandMode
  shortcuts: { qqToggle: string; pipToggle: string; agentToggle: string }
  className?: string
  onSlotRectChange: (rect: DipRect) => void
  onSecondarySlotRectChange: (rect: DipRect) => void
  onDiscover: (kind: 'qq' | 'pip') => Promise<WindowCandidate[]>
  onAttach: (kind: 'qq' | 'pip', hwnd?: string) => void
  onAttachSecondaryQq: (hwnd?: string) => void
  onRelease: () => void
  onReleaseSecondaryQq: () => void
  onSwapQqSlots: () => void
  onSetQqDualMode: (enabled: boolean) => void
  onSetQqDualSplit: (split: QqDualSplit) => void
  onShowQq: (hwnd?: string) => void
  onRestore: () => void
  onCollapseAgent: () => void
  onReleaseAgent: () => void
  onToggleAutoSnapQq: (enabled: boolean) => void
}

const QUICK_BOOKMARKS = [
  { label: 'B站 · 游戏区攻略', url: 'https://www.bilibili.com/v/game/' },
  { label: 'B站 · 首页精简', url: 'https://www.bilibili.com/' },
  { label: 'YouTube', url: 'https://www.youtube.com/' }
]

function normalizeVideoUrl(raw: string): string {
  const text = raw.trim()
  if (!text) return ''

  const bvMatch = text.match(/BV[0-9A-Za-z]{10}/)
  if (bvMatch) {
    return `https://player.bilibili.com/player.html?bvid=${bvMatch[0]}&high_quality=1&danmaku=0&autoplay=1`
  }

  const ytMatch = text.match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/
  )
  if (ytMatch) {
    return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1&rel=0`
  }

  if (/^https?:\/\//i.test(text)) return text
  return `https://${text}`
}

export const RightSlotColumn: React.FC<RightSlotColumnProps> = ({
  dock,
  expandMode,
  shortcuts,
  className = '',
  onSlotRectChange,
  onSecondarySlotRectChange,
  onDiscover,
  onAttach,
  onAttachSecondaryQq,
  onRelease,
  onReleaseSecondaryQq,
  onSwapQqSlots,
  onSetQqDualMode,
  onSetQqDualSplit,
  onShowQq,
  onRestore,
  onCollapseAgent,
  onReleaseAgent,
  onToggleAutoSnapQq
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const secondaryStageRef = useRef<HTMLDivElement | null>(null)
  const [candidates, setCandidates] = useState<WindowCandidate[]>([])
  const [videoSubMode, setVideoSubMode] = useState<'pip' | 'embed'>('pip')
  const [urlInput, setUrlInput] = useState('')
  const [activeVideoUrl, setActiveVideoUrl] = useState('')
  const [slotSizeText, setSlotSizeText] = useState('--')

  const isAgentOccupyingPrimary =
    expandMode === 'replace-primary-slot' && Boolean(dock.agentWindow)
  const isQqDualActive = !isAgentOccupyingPrimary && dock.mode === 'qq' && dock.qqDualMode
  const isQqDockedSingleFull =
    !isAgentOccupyingPrimary && !dock.qqDualMode && dock.mode === 'qq' && dock.attachedKind === 'qq'
  const isAttachedCurrent =
    !isAgentOccupyingPrimary &&
    (isQqDockedSingleFull || (dock.mode === 'video' && dock.attachedKind === 'pip'))
  const isPrimaryQqAttached = dock.mode === 'qq' && dock.attachedKind === 'qq'
  const isSecondaryQqAttached = Boolean(dock.secondaryQqWindow)
  const dualAttachedCount = Number(isPrimaryQqAttached) + Number(isSecondaryQqAttached)

  // Report primary slot viewport DIP rect
  useEffect(() => {
    const el = stageRef.current
    if (!el) return

    const report = (): void => {
      const r = el.getBoundingClientRect()
      if (r.width < 100 || r.height < 100) return
      const rect: DipRect = {
        kind: 'dip',
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height)
      }
      setSlotSizeText(`${rect.width}×${rect.height} DIP`)
      onSlotRectChange(rect)
    }

    report()
    const observer = new ResizeObserver(() => report())
    observer.observe(el)
    window.addEventListener('resize', report)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [
    onSlotRectChange,
    dock.mode,
    videoSubMode,
    isQqDockedSingleFull,
    isQqDualActive,
    dock.qqDualSplit,
    isAgentOccupyingPrimary
  ])

  // Report secondary QQ slot viewport DIP rect when dual mode is active
  useEffect(() => {
    if (!isQqDualActive) return
    const el = secondaryStageRef.current
    if (!el) return

    const report = (): void => {
      const r = el.getBoundingClientRect()
      if (r.width < 100 || r.height < 100) return
      onSecondarySlotRectChange({
        kind: 'dip',
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height)
      })
    }

    report()
    const observer = new ResizeObserver(() => report())
    observer.observe(el)
    window.addEventListener('resize', report)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [onSecondarySlotRectChange, isQqDualActive, dock.qqDualSplit])

  const refreshCandidates = async (kind: 'qq' | 'pip'): Promise<void> => {
    const list = await onDiscover(kind)
    setCandidates(list)
  }

  useEffect(() => {
    if (isAgentOccupyingPrimary) return
    const kind: 'qq' | 'pip' = dock.mode === 'qq' ? 'qq' : 'pip'
    void refreshCandidates(kind)
  }, [dock.mode, dock.qqDualMode, isAgentOccupyingPrimary])

  const handleLoadUrl = (raw?: string): void => {
    const normalized = normalizeVideoUrl(raw ?? urlInput)
    if (!normalized) return
    setActiveVideoUrl(normalized)
    setVideoSubMode('embed')
  }

  const slot1Candidates = candidates.filter((w) => w.hwnd !== dock.secondaryQqWindow?.hwnd)
  const slot2Candidates = candidates.filter((w) => w.hwnd !== dock.attachedWindow?.hwnd)

  return (
    <section
      className={`panel primary-slot-panel ${className}`}
      style={{
        padding: isQqDockedSingleFull ? 4 : isAgentOccupyingPrimary ? 6 : isQqDualActive ? 6 : 10,
        gap: isQqDockedSingleFull ? 0 : isQqDualActive ? 6 : 8
      }}
    >
      {/* When Agent replaces the primary slot in Compact / UltraBar / Portrait */}
      {isAgentOccupyingPrimary && (
        <div className="panel-header" style={{ padding: '0 4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <button className="touch-btn compact primary" onClick={onCollapseAgent}>
              <ArrowLeft size={14} />
              返回 ({shortcuts.agentToggle})
            </button>
            <span className="agent-split-title" title={dock.agentWindow?.title}>
              {dock.agentWindow?.title}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button className="touch-btn compact amber" onClick={onReleaseAgent}>
              <Unlock size={14} /> 解锁
            </button>
          </div>
        </div>
      )}

      {/* Slim dual-mode control bar */}
      {isQqDualActive && (
        <div className="panel-header" style={{ padding: '0 4px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className={`status-dot ${dualAttachedCount === 2 ? 'emerald' : 'amber'}`} />
            <span className="panel-title">QQ 双开</span>
            <span className={`pill ${dualAttachedCount === 2 ? 'emerald' : 'amber'}`}>
              {dualAttachedCount}/2
            </span>
          </div>

          <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="segmented" style={{ padding: 2, gap: 2 }}>
              <button
                className={`segmented-btn ${dock.qqDualSplit === 'top-bottom' ? 'active' : ''}`}
                style={{ minHeight: 30, padding: '0 8px', fontSize: 12 }}
                onClick={() => onSetQqDualSplit('top-bottom')}
                title="上下平分显示两个 QQ 界面"
              >
                <Rows2 size={13} /> 上下
              </button>
              <button
                className={`segmented-btn ${dock.qqDualSplit === 'left-right' ? 'active' : ''}`}
                style={{ minHeight: 30, padding: '0 8px', fontSize: 12 }}
                onClick={() => onSetQqDualSplit('left-right')}
                title="左右平分显示两个 QQ 界面"
              >
                <Columns2 size={13} /> 左右
              </button>
            </div>

            {dualAttachedCount > 0 && (
              <button
                className="touch-btn compact"
                style={{ minHeight: 34, padding: '0 8px', fontSize: 12 }}
                onClick={onSwapQqSlots}
                title="互换两个 QQ 窗口位置"
              >
                <ArrowLeftRight size={13} /> 互换
              </button>
            )}

            <button
              className="touch-btn compact"
              style={{ minHeight: 34, padding: '0 8px', fontSize: 12 }}
              onClick={() => void refreshCandidates('qq')}
              title="重新扫描 QQ 窗口"
            >
              <RefreshCw size={13} /> 扫描 ({candidates.length})
            </button>

            {dualAttachedCount < 2 && (
              <button
                className="touch-btn compact amber"
                style={{ minHeight: 34, padding: '0 8px', fontSize: 12 }}
                onClick={() => onShowQq()}
                title="将 QQ 窗口显示到前台"
              >
                <ExternalLink size={13} /> 显示 QQ
              </button>
            )}

            <button
              className="touch-btn compact"
              style={{ minHeight: 34, padding: '0 9px', fontSize: 12 }}
              onClick={() => onSetQqDualMode(false)}
              title="退出双开并恢复单 QQ 满屏槽位"
            >
              退出双开
            </button>
          </div>
        </div>
      )}

      {/* Normal header when NOT full-height single QQ, NOT dual QQ, and NOT agent-occupying */}
      {!isQqDockedSingleFull && !isQqDualActive && !isAgentOccupyingPrimary && (
        <div className="panel-header" style={{ flexWrap: 'wrap' }}>
          <div className="panel-title">
            <span
              className={`status-dot ${
                isAttachedCurrent ? 'emerald' : dock.mode === 'qq' ? 'amber' : 'cyan'
              }`}
            />
            {dock.mode === 'qq'
              ? 'QQ 聊天槽位'
              : videoSubMode === 'pip'
                ? isAttachedCurrent
                  ? `画中画已吸附 · ${dock.attachedWindow?.title || 'PiP'}`
                  : '攻略视频 · 画中画槽位'
                : '攻略视频 · 精简播放'}
          </div>

          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {dock.mode === 'qq' && (
              <>
                <button
                  className={`pill ${dock.autoSnapQq ? 'emerald' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onToggleAutoSnapQq(!dock.autoSnapQq)}
                >
                  {dock.autoSnapQq ? '自动吸附：开' : '自动吸附：关'}
                </button>
                <button
                  className="pill cyan"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSetQqDualMode(true)}
                  title="将 QQ 区域平分为两份，同时显示两个不同 QQ 窗口"
                >
                  <Columns2 size={12} /> 双开模式
                </button>
              </>
            )}
            <span className="pill" style={{ fontFamily: 'ui-monospace, monospace' }}>
              {slotSizeText}
            </span>
            {isAttachedCurrent ? (
              <button className="touch-btn compact amber" onClick={onRelease}>
                <Unlock size={14} /> 解锁
              </button>
            ) : (
              <>
                <button
                  className="touch-btn compact primary"
                  onClick={() => onAttach(dock.mode === 'qq' ? 'qq' : 'pip')}
                >
                  <Magnet size={14} />
                  {dock.mode === 'qq' ? '吸附 QQ' : '吸附 PiP'}
                </button>
                {dock.mode === 'qq' && (
                  <button
                    className="touch-btn compact amber"
                    onClick={() => onShowQq()}
                    title="将 QQ 窗口恢复并显示到前台"
                  >
                    <ExternalLink size={14} /> 显示 QQ
                  </button>
                )}
              </>
            )}
            <button
              className="touch-btn compact"
              disabled={!dock.hasSnapshot}
              onClick={onRestore}
              title="恢复窗口至吸附前坐标与状态"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>
      )}

      {dock.sizeWarning && !isQqDockedSingleFull && (
        <div className="pill amber" style={{ borderRadius: 10, justifyContent: 'space-between' }}>
          <span>⚠️ {dock.sizeWarning}</span>
        </div>
      )}

      {/* Primary Stage */}
      {isAgentOccupyingPrimary ? (
        <div className="slot-stage" ref={stageRef} style={{ borderColor: 'rgba(56,189,248,0.3)' }}>
          <div className="slot-guide attached">
            <h3>AI Agent 已在主槽位展开</h3>
            <p>按 {shortcuts.agentToggle} 或点击上方「返回」即可收起并恢复原视图。</p>
          </div>
        </div>
      ) : dock.mode === 'qq' && isQqDualActive ? (
        <div className={`dual-qq-grid ${dock.qqDualSplit}`}>
          {/* Slot 1 */}
          <div className="slot-stage dual-cell" ref={stageRef}>
            <div className={`slot-guide compact-guide ${isPrimaryQqAttached ? 'attached' : ''}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Magnet size={20} color={isPrimaryQqAttached ? '#34d399' : '#38bdf8'} />
                <strong>{isPrimaryQqAttached ? `QQ 1 已对齐 · ${dock.attachedWindow?.title || 'QQ'}` : 'QQ 槽位 1'}</strong>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button className="touch-btn compact primary" onClick={() => onAttach('qq')}>
                  <Magnet size={14} />
                  {isPrimaryQqAttached ? '重对齐' : '吸附 QQ 1'}
                </button>
                {isPrimaryQqAttached ? (
                  <button className="touch-btn compact amber" onClick={onRelease}>
                    <Unlock size={14} /> 解锁
                  </button>
                ) : (
                  <button className="touch-btn compact amber" onClick={() => onShowQq()}>
                    <ExternalLink size={14} /> 显示 QQ
                  </button>
                )}
              </div>

              {!isPrimaryQqAttached && slot1Candidates.length > 0 && (
                <div className="candidate-list compact-candidates">
                  {slot1Candidates.map((win) => (
                    <div key={win.hwnd} className="candidate-row compact-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="cand-title">{win.title || 'QQ 窗口'}</div>
                        <div className="cand-sub">
                          {win.executable} · {win.rectPx.width}×{win.rectPx.height}px
                        </div>
                      </div>
                      <button
                        className="touch-btn compact primary"
                        style={{ minHeight: 32, padding: '0 8px', fontSize: 12 }}
                        onClick={() => onAttach('qq', win.hwnd)}
                      >
                        吸附
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {!isPrimaryQqAttached && slot1Candidates.length === 0 && (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  未检测到可用 QQ 窗口，点「显示 QQ」将其切到前台
                </span>
              )}
            </div>
          </div>

          {/* Slot 2 */}
          <div className="slot-stage dual-cell" ref={secondaryStageRef}>
            <div className={`slot-guide compact-guide ${isSecondaryQqAttached ? 'attached' : ''}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Magnet size={20} color={isSecondaryQqAttached ? '#34d399' : '#38bdf8'} />
                <strong>
                  {isSecondaryQqAttached
                    ? `QQ 2 已对齐 · ${dock.secondaryQqWindow?.title || 'QQ'}`
                    : 'QQ 槽位 2'}
                </strong>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button className="touch-btn compact primary" onClick={() => onAttachSecondaryQq()}>
                  <Magnet size={14} />
                  {isSecondaryQqAttached ? '重对齐' : '吸附 QQ 2'}
                </button>
                {isSecondaryQqAttached ? (
                  <button className="touch-btn compact amber" onClick={onReleaseSecondaryQq}>
                    <Unlock size={14} /> 解锁
                  </button>
                ) : (
                  <button className="touch-btn compact amber" onClick={() => onShowQq()}>
                    <ExternalLink size={14} /> 显示 QQ
                  </button>
                )}
              </div>

              {!isSecondaryQqAttached && slot2Candidates.length > 0 && (
                <div className="candidate-list compact-candidates">
                  {slot2Candidates.map((win) => (
                    <div key={win.hwnd} className="candidate-row compact-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="cand-title">{win.title || 'QQ 窗口'}</div>
                        <div className="cand-sub">
                          {win.executable} · {win.rectPx.width}×{win.rectPx.height}px
                        </div>
                      </div>
                      <button
                        className="touch-btn compact primary"
                        style={{ minHeight: 32, padding: '0 8px', fontSize: 12 }}
                        onClick={() => onAttachSecondaryQq(win.hwnd)}
                      >
                        吸附
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {!isSecondaryQqAttached && slot2Candidates.length === 0 && (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  请再登录/打开第二个 QQ 界面，或点「显示 QQ」唤起前台
                </span>
              )}
            </div>
          </div>
        </div>
      ) : dock.mode === 'qq' ? (
        <div
          className="slot-stage"
          ref={stageRef}
          style={isQqDockedSingleFull ? { border: 'none', borderRadius: 10 } : undefined}
        >
          <div className={`slot-guide ${isAttachedCurrent ? 'attached' : ''}`}>
            <Magnet size={32} color={isAttachedCurrent ? '#34d399' : '#38bdf8'} />
            <h3>{isAttachedCurrent ? 'NTQQ 已全高贴合此区域' : 'QQ 窗口自动吸附槽位'}</h3>
            <p>
              吸附后顶部描述栏将自动收起释放最大高度；按{' '}
              <span className="kbd">{shortcuts.qqToggle}</span> 随时吸附或解锁。
            </p>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="touch-btn primary" onClick={() => onAttach('qq')}>
                <Magnet size={16} />
                {isAttachedCurrent ? '重新对齐 QQ' : '一键吸附 QQ'}
              </button>
              <button className="touch-btn" onClick={() => onSetQqDualMode(true)}>
                <Columns2 size={16} />
                双开平分
              </button>
              <button className="touch-btn" onClick={() => void refreshCandidates('qq')}>
                <RefreshCw size={16} />
                扫描 QQ 窗口 ({candidates.length})
              </button>
              {!isAttachedCurrent && (
                <button className="touch-btn amber" onClick={() => onShowQq()}>
                  <ExternalLink size={16} />
                  显示 QQ
                </button>
              )}
            </div>

            {candidates.length > 0 ? (
              <div className="candidate-list">
                {candidates.map((win) => (
                  <div key={win.hwnd} className="candidate-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="cand-title">{win.title || 'QQ 窗口'}</div>
                      <div className="cand-sub">
                        {win.executable} · {win.rectPx.width}×{win.rectPx.height}px
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        className="touch-btn compact"
                        onClick={() => onShowQq(win.hwnd)}
                      >
                        显示前台
                      </button>
                      <button
                        className="touch-btn compact primary"
                        onClick={() => onAttach('qq', win.hwnd)}
                      >
                        吸附此窗
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                当前未检测到可见 QQ 窗口，点击上方「显示 QQ」可尝试将后台/最小化的 QQ 唤起至前台。
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="slot-stage">
          <div className="video-layout">
            <div className="video-subtabs">
              <div className="segmented" style={{ width: 290 }}>
                <button
                  className={`segmented-btn ${videoSubMode === 'pip' ? 'active' : ''}`}
                  style={{ minHeight: 36, fontSize: 12.5 }}
                  onClick={() => setVideoSubMode('pip')}
                >
                  <PictureInPicture2 size={14} /> 浏览器 PiP 吸附
                </button>
                <button
                  className={`segmented-btn ${videoSubMode === 'embed' ? 'active' : ''}`}
                  style={{ minHeight: 36, fontSize: 12.5 }}
                  onClick={() => {
                    if (dock.attachedKind === 'pip') onRelease()
                    setVideoSubMode('embed')
                  }}
                >
                  <ExternalLink size={14} /> 粘贴链接精简播
                </button>
              </div>
              <button className="touch-btn compact" onClick={() => void refreshCandidates('pip')}>
                <RefreshCw size={14} /> 扫描 ({candidates.length})
              </button>
            </div>

            <div className="video-url-bar">
              <input
                className="text-input"
                style={{ minHeight: 40 }}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLoadUrl()}
                placeholder="粘贴 B站 BV号 / 链接 或 YouTube 链接，回车即精简播放…"
              />
              <button className="touch-btn compact primary" onClick={() => handleLoadUrl()}>
                播放
              </button>
            </div>

            <div className="video-stage" ref={stageRef}>
              {videoSubMode === 'pip' ? (
                <div className={`slot-guide ${isAttachedCurrent ? 'attached' : ''}`}>
                  <PictureInPicture2 size={30} color={isAttachedCurrent ? '#34d399' : '#38bdf8'} />
                  <h3>
                    {isAttachedCurrent ? '浏览器画中画已对齐此视频槽' : '浏览器画中画 (PiP) 吸附槽'}
                  </h3>
                  <p>
                    在 Chrome / Edge 中打开任意攻略视频画中画，按{' '}
                    <span className="kbd">{shortcuts.pipToggle}</span> 即可精准贴合。
                  </p>
                  {candidates.length > 0 && (
                    <div className="candidate-list">
                      {candidates.map((win) => (
                        <div key={win.hwnd} className="candidate-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700 }}>
                              {win.title || '画中画窗口'}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {win.executable} · {win.rectPx.width}×{win.rectPx.height}px
                            </div>
                          </div>
                          <button
                            className="touch-btn compact primary"
                            onClick={() => onAttach('pip', win.hwnd)}
                          >
                            吸附
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : activeVideoUrl ? (
                <webview
                  className="video-webview"
                  src={activeVideoUrl}
                  partition="persist:video-guide"
                />
              ) : (
                <div className="slot-guide">
                  <h3>内置无干扰攻略播放器</h3>
                  <p>粘贴 B站 BV号 / 链接，或直接点击下方常用入口快速打开。</p>
                </div>
              )}
            </div>

            <div className="bookmark-strip">
              {QUICK_BOOKMARKS.map((bm) => (
                <button
                  key={bm.label}
                  className="touch-btn compact"
                  onClick={() => {
                    setUrlInput(bm.url)
                    handleLoadUrl(bm.url)
                  }}
                >
                  {bm.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
