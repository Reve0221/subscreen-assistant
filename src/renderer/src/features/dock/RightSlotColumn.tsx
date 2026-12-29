import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink, Magnet, PictureInPicture2, RefreshCw, RotateCcw, Unlock } from 'lucide-react'
import type { DipRect, DockState, DockTargetKind, WindowCandidate } from '@shared/contracts'

interface RightSlotColumnProps {
  dock: DockState
  shortcuts: { qqToggle: string; pipToggle: string }
  onSlotRectChange: (rect: DipRect) => void
  onDiscover: (kind: 'qq' | 'pip') => Promise<WindowCandidate[]>
  onAttach: (kind: 'qq' | 'pip', hwnd?: string) => void
  onRelease: () => void
  onRestore: () => void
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
  shortcuts,
  onSlotRectChange,
  onDiscover,
  onAttach,
  onRelease,
  onRestore,
  onToggleAutoSnapQq
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [candidates, setCandidates] = useState<WindowCandidate[]>([])
  const [videoSubMode, setVideoSubMode] = useState<'pip' | 'embed'>('pip')
  const [urlInput, setUrlInput] = useState('')
  const [activeVideoUrl, setActiveVideoUrl] = useState('')
  const [slotSizeText, setSlotSizeText] = useState('--')

  const isQqDockedFull = dock.mode === 'qq' && dock.attachedKind === 'qq'
  const isAttachedCurrent =
    isQqDockedFull || (dock.mode === 'video' && dock.attachedKind === 'pip')

  // Report live DOM DipRect of the right slot stage to Main DockManager.
  // When QQ is docked, the top header collapses so the stage expands upward automatically.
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
  }, [onSlotRectChange, dock.mode, videoSubMode, isQqDockedFull])

  const refreshCandidates = async (kind: 'qq' | 'pip'): Promise<void> => {
    const list = await onDiscover(kind)
    setCandidates(list)
  }

  useEffect(() => {
    const kind: 'qq' | 'pip' = dock.mode === 'qq' ? 'qq' : 'pip'
    void refreshCandidates(kind)
  }, [dock.mode])

  const handleLoadUrl = (raw?: string): void => {
    const normalized = normalizeVideoUrl(raw ?? urlInput)
    if (!normalized) return
    setActiveVideoUrl(normalized)
    setVideoSubMode('embed')
  }

  return (
    <section
      className="panel"
      style={{
        gridColumn: 3,
        gridRow: 1,
        padding: isQqDockedFull ? 4 : 12,
        gap: isQqDockedFull ? 0 : 10
      }}
    >
      {/* Auto-collapse top header when QQ is docked so QQ gets maximum vertical space */}
      {!isQqDockedFull && (
        <div className="panel-header">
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

          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {dock.mode === 'qq' && (
              <button
                className={`pill ${dock.autoSnapQq ? 'emerald' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => onToggleAutoSnapQq(!dock.autoSnapQq)}
                title="开启后，打开或切回 QQ 模式时自动吸附并最大化右栏空间"
              >
                {dock.autoSnapQq ? '自动吸附：开' : '自动吸附：关'}
              </button>
            )}
            <span className="pill" style={{ fontFamily: 'ui-monospace, monospace' }}>
              {slotSizeText}
            </span>
            {isAttachedCurrent ? (
              <button className="touch-btn compact amber" onClick={onRelease}>
                <Unlock size={14} />
                解锁
              </button>
            ) : (
              <button
                className="touch-btn compact primary"
                onClick={() => onAttach(dock.mode === 'qq' ? 'qq' : 'pip')}
              >
                <Magnet size={14} />
                {dock.mode === 'qq' ? '吸附 QQ' : '吸附 PiP'}
              </button>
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

      {dock.sizeWarning && !isQqDockedFull && (
        <div className="pill amber" style={{ borderRadius: 10, justifyContent: 'space-between' }}>
          <span>⚠️ {dock.sizeWarning}</span>
        </div>
      )}

      {/* QQ DOCK SLOT */}
      {dock.mode === 'qq' ? (
        <div
          className="slot-stage"
          ref={stageRef}
          style={isQqDockedFull ? { border: 'none', borderRadius: 10 } : undefined}
        >
          <div className={`slot-guide ${isAttachedCurrent ? 'attached' : ''}`}>
            <Magnet size={34} color={isAttachedCurrent ? '#34d399' : '#38bdf8'} />
            <h3>{isAttachedCurrent ? 'NTQQ 已全高贴合此区域' : 'QQ 窗口自动吸附槽位'}</h3>
            <p>
              吸附后顶部描述栏将自动收起以释放最大纵向空间；按{' '}
              <span className="kbd">{shortcuts.qqToggle}</span> 可随时一键吸附或解锁。
            </p>

            <div style={{ display: 'flex', gap: 10 }}>
              <button className="touch-btn primary" onClick={() => onAttach('qq')}>
                <Magnet size={16} />
                {isAttachedCurrent ? '重新对齐 QQ' : '一键吸附 QQ'}
              </button>
              <button className="touch-btn" onClick={() => void refreshCandidates('qq')}>
                <RefreshCw size={16} />
                扫描 QQ 窗口 ({candidates.length})
              </button>
            </div>

            {candidates.length > 0 && (
              <div className="candidate-list">
                {candidates.map((win) => (
                  <div key={win.hwnd} className="candidate-row">
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {win.title || 'QQ 窗口'}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {win.executable} · {win.rectPx.width}×{win.rectPx.height}px
                      </div>
                    </div>
                    <button
                      className="touch-btn compact primary"
                      onClick={() => onAttach('qq', win.hwnd)}
                    >
                      吸附此窗
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* VIDEO PIP + EMBED MODE */
        <div className="slot-stage">
          <div className="video-layout">
            <div className="video-subtabs">
              <div className="segmented" style={{ width: 320 }}>
                <button
                  className={`segmented-btn ${videoSubMode === 'pip' ? 'active' : ''}`}
                  style={{ minHeight: 38, fontSize: 13 }}
                  onClick={() => setVideoSubMode('pip')}
                >
                  <PictureInPicture2 size={15} />
                  浏览器 PiP 吸附
                </button>
                <button
                  className={`segmented-btn ${videoSubMode === 'embed' ? 'active' : ''}`}
                  style={{ minHeight: 38, fontSize: 13 }}
                  onClick={() => {
                    if (dock.attachedKind === 'pip') onRelease()
                    setVideoSubMode('embed')
                  }}
                >
                  <ExternalLink size={15} />
                  粘贴链接精简播
                </button>
              </div>
              <button className="touch-btn compact" onClick={() => void refreshCandidates('pip')}>
                <RefreshCw size={14} />
                扫描画中画 ({candidates.length})
              </button>
            </div>

            <div className="video-url-bar">
              <input
                className="text-input"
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
                  <PictureInPicture2 size={32} color={isAttachedCurrent ? '#34d399' : '#38bdf8'} />
                  <h3>
                    {isAttachedCurrent ? '浏览器画中画已对齐此视频槽' : '浏览器画中画 (PiP) 吸附槽'}
                  </h3>
                  <p>
                    在 Chrome / Edge 中打开任意 B站或攻略视频的画中画，按{' '}
                    <span className="kbd">{shortcuts.pipToggle}</span> 即可精准贴合至此区域。
                  </p>
                  {candidates.length > 0 && (
                    <div className="candidate-list">
                      {candidates.map((win) => (
                        <div key={win.hwnd} className="candidate-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                              {win.title || '画中画窗口'}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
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
                  <p>在上方粘贴 B站 BV号 / 链接，或直接点击下方常用入口快速打开。</p>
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
