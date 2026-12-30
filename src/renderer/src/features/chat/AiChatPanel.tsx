import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Magnet,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Rocket,
  Send,
  Settings,
  Square,
  Trash2,
  Unlock
} from 'lucide-react'
import type {
  ChatMessage,
  ChatMode,
  ChatStateSnapshot,
  DipRect,
  DockState,
  WindowCandidate
} from '@shared/contracts'
import { u } from '../../styles/scale'
import { MarkdownLite } from './MarkdownLite'

interface AiChatPanelProps {
  chatState: ChatStateSnapshot
  dock: DockState
  messages: ChatMessage[]
  streamingRequestId: string | null
  desktopSupported: boolean
  expanded?: boolean
  onToggleExpand?: () => void
  onSetMode: (mode: ChatMode) => void
  onSetActiveProfile: (profileId: string) => void
  onSetActiveWeb: (webSiteId: string) => void
  onSendMessage: (content: string) => void
  onCancelStream: () => void
  onClearMessages: () => void
  onOpenSettings: () => void
  onOpenExternal: (url: string) => void
  onChatSlotRectChange: (rect: DipRect | null) => void
  onDiscoverChatWindows: () => Promise<WindowCandidate[]>
  onAttachChat: (hwnd?: string) => void
  onReleaseChat: () => void
  onLaunchGemini: () => void
}

const SUSPEND_LABELS: Record<string, string> = {
  'agent-overlay': 'Agent 展开中',
  'drawer-open': '设置/配置抽屉已打开',
  'layout-tier': '当前非宽屏三栏档位',
  'workbench-hidden': '工作台已最小化或隐藏',
  'touch-lock': '防误触已锁定',
  'mode-change': '已切换其他对话模式',
  'slot-hidden': '桌面吸附槽位未显示'
}

export const AiChatPanel: React.FC<AiChatPanelProps> = ({
  chatState,
  dock,
  messages,
  streamingRequestId,
  desktopSupported,
  expanded = false,
  onToggleExpand,
  onSetMode,
  onSetActiveProfile,
  onSetActiveWeb,
  onSendMessage,
  onCancelStream,
  onClearMessages,
  onOpenSettings,
  onOpenExternal,
  onChatSlotRectChange,
  onDiscoverChatWindows,
  onAttachChat,
  onReleaseChat,
  onLaunchGemini
}) => {
  const [input, setInput] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [webReloadNonce, setWebReloadNonce] = useState(0)
  const [candidates, setCandidates] = useState<WindowCandidate[]>([])
  const [slotSize, setSlotSize] = useState<{ width: number; height: number } | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)

  const activeProfile = useMemo(
    () =>
      chatState.profiles.find((p) => p.id === chatState.activeProfileId) ??
      chatState.profiles[0] ??
      null,
    [chatState.profiles, chatState.activeProfileId]
  )

  const activeBookmark = useMemo(
    () =>
      chatState.webBookmarks.find((b) => b.id === chatState.activeWebSiteId) ??
      chatState.webBookmarks[0] ??
      null,
    [chatState.webBookmarks, chatState.activeWebSiteId]
  )

  // Auto-scroll message stream
  useEffect(() => {
    if (chatState.mode === 'api') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' })
    }
  }, [messages, chatState.mode])

  // Measure unzoomed DIP rect for desktop window embedding
  useEffect(() => {
    if (chatState.mode !== 'desktop' || !desktopSupported) {
      onChatSlotRectChange(null)
      setSlotSize(null)
      return
    }
    const el = stageRef.current
    if (!el) return

    const report = (): void => {
      const r = el.getBoundingClientRect()
      const width = Math.round(r.width)
      const height = Math.round(r.height)
      setSlotSize({ width, height })
      if (width < 120 || height < 120) {
        onChatSlotRectChange(null)
        return
      }
      onChatSlotRectChange({
        kind: 'dip',
        x: Math.round(r.left),
        y: Math.round(r.top),
        width,
        height
      })
    }

    report()
    const observer = new ResizeObserver(() => report())
    observer.observe(el)
    window.addEventListener('resize', report)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
      onChatSlotRectChange(null)
    }
  }, [chatState.mode, desktopSupported, expanded, onChatSlotRectChange])

  // Refresh desktop chat candidates when entering desktop mode idle
  const refreshCandidates = async (): Promise<void> => {
    const list = await onDiscoverChatWindows()
    setCandidates(list)
  }

  useEffect(() => {
    if (chatState.mode === 'desktop' && desktopSupported && !dock.chatWindow) {
      void refreshCandidates()
    }
  }, [chatState.mode, desktopSupported, dock.chatWindow])

  const handleSubmit = (): void => {
    const trimmed = input.trim()
    if (!trimmed || streamingRequestId) return
    onSendMessage(trimmed)
    setInput('')
  }

  const handleCopyMessage = (msg: ChatMessage): void => {
    void navigator.clipboard?.writeText(msg.content)
    setCopiedId(msg.id)
    window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1500)
  }

  const isDesktopAttached = Boolean(dock.chatWindow) && dock.chatStatus === 'attached'
  const isDesktopSuspended = Boolean(dock.chatWindow) && dock.chatStatus === 'suspended'
  const isTightHeight = Boolean(slotSize && slotSize.height > 0 && slotSize.height < 484)

  const suspendSummary = dock.chatSuspendReasons
    .map((r) => SUSPEND_LABELS[r] ?? r)
    .join('、')

  return (
    <div className="chat-panel">
      {/* Mode switcher & expand controls live in SettingsDrawer so desktop mode gets 100% height */}

      {/* ==================== MODE 1: NATIVE API CHAT ==================== */}
      {chatState.mode === 'api' && (
        <div className="chat-api-body">
          <div className="chat-subbar">
            <div className="chat-pill-strip">
              {chatState.profiles.map((p) => {
                const isActive = p.id === activeProfile?.id
                return (
                  <button
                    key={p.id}
                    className={`chat-sub-pill ${isActive ? 'active' : ''}`}
                    onClick={() => onSetActiveProfile(p.id)}
                    title={`${p.name} · ${p.model}`}
                  >
                    <span className={`chat-key-dot ${p.hasKey ? 'ready' : ''}`} />
                    {p.name}
                  </button>
                )
              })}
            </div>
            <div className="chat-toolbar-actions">
              {activeProfile && !activeProfile.hasKey && (
                <button
                  className="chat-sub-pill warn"
                  onClick={onOpenSettings}
                  title="前往设置填写 API Key（本地 DPAPI 加密）"
                >
                  <KeyRound size={11} />
                  配 Key
                </button>
              )}
              {messages.length > 0 && (
                <button
                  className="chat-icon-btn"
                  onClick={onClearMessages}
                  title="清空当前会话"
                >
                  <Trash2 size={12} />
                </button>
              )}
              <button
                className="chat-icon-btn"
                onClick={onOpenSettings}
                title="切换模式 / 配置 AI 渠道"
              >
                <Settings size={12} />
              </button>
            </div>
          </div>

          <div className="chat-messages">
            {messages.length === 0 ? (
              <div className="chat-empty-state">
                <Bot size={22} color="#38bdf8" />
                <div className="chat-empty-title">
                  {activeProfile ? activeProfile.name : '日常 AI 助手'}
                </div>
                <div className="chat-empty-desc">
                  {activeProfile?.hasKey
                    ? `模型：${activeProfile.model} · 输入问题回车发送（Shift+Enter 换行）。`
                    : '尚未配置 API Key。Gemini AI Studio 免费/独立 Key 与 Antigravity 订阅额度完全独立，点击右上角设置即可加密保存。'}
                </div>
                {activeProfile && !activeProfile.hasKey && (
                  <button
                    className="touch-btn compact primary"
                    style={{ minHeight: u(34), fontSize: u(12) }}
                    onClick={onOpenSettings}
                  >
                    <KeyRound size={13} />
                    去配置 API Key
                  </button>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`chat-bubble ${msg.role} ${msg.error ? 'error' : ''}`}>
                  <div className="chat-bubble-meta">
                    <span>{msg.role === 'user' ? '你' : msg.model || activeProfile?.name || 'AI'}</span>
                    {msg.role === 'assistant' && msg.content && (
                      <button
                        className="md-copy-btn"
                        onClick={() => handleCopyMessage(msg)}
                        title="复制回复"
                      >
                        {copiedId === msg.id ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    )}
                  </div>
                  {msg.role === 'assistant' ? (
                    msg.error ? (
                      <div className="chat-error-text">{msg.error}</div>
                    ) : (
                      <MarkdownLite
                        text={msg.content || (streamingRequestId ? '思考中…' : '')}
                        onOpenExternal={onOpenExternal}
                      />
                    )
                  ) : (
                    <div className="chat-user-text">{msg.content}</div>
                  )}
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="chat-composer">
            <textarea
              className="chat-input"
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  handleSubmit()
                }
              }}
              placeholder={
                activeProfile?.hasKey
                  ? `向 ${activeProfile.name} 提问…`
                  : '请先点右上角设置配置 API Key，或切到「网页 / 桌面」模式…'
              }
            />
            {streamingRequestId ? (
              <button
                className="chat-send-btn stop"
                onClick={onCancelStream}
                title="停止生成"
              >
                <Square size={14} />
              </button>
            ) : (
              <button
                className="chat-send-btn"
                disabled={!input.trim()}
                onClick={handleSubmit}
                title="发送 (Enter)"
              >
                <Send size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODE 2: ISOLATED WEBVIEW CHAT ==================== */}
      {chatState.mode === 'web' && (
        <div className="chat-web-body">
          <div className="chat-subbar">
            <div className="chat-pill-strip">
              {chatState.webBookmarks.map((bm) => (
                <button
                  key={bm.id}
                  className={`chat-sub-pill ${bm.id === activeBookmark?.id ? 'active' : ''}`}
                  onClick={() => onSetActiveWeb(bm.id)}
                >
                  {bm.label}
                </button>
              ))}
            </div>
            <div className="chat-toolbar-actions">
              {activeBookmark && (
                <>
                  <button
                    className="chat-icon-btn"
                    onClick={() => setWebReloadNonce((n) => n + 1)}
                    title="重新加载网页"
                  >
                    <RefreshCw size={12} />
                  </button>
                  <button
                    className="chat-icon-btn"
                    onClick={() => onOpenExternal(activeBookmark.url)}
                    title="在系统默认浏览器打开"
                  >
                    <ExternalLink size={12} />
                  </button>
                </>
              )}
              <button
                className="chat-icon-btn"
                onClick={onOpenSettings}
                title="切换模式 / AI 设置"
              >
                <Settings size={12} />
              </button>
            </div>
          </div>
          <div className="chat-webview-stage">
            {activeBookmark ? (
              <webview
                key={`${activeBookmark.id}-${webReloadNonce}`}
                className="chat-webview"
                src={activeBookmark.url}
                partition="persist:ai-chat"
              />
            ) : (
              <div className="chat-empty-state">
                <Globe size={22} color="#38bdf8" />
                <div className="chat-empty-desc">暂无可用网页书签</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODE 3: DESKTOP WINDOW EMBED (GEMINI / OTHER) ==================== */}
      {chatState.mode === 'desktop' && (
        <div className="chat-dock-stage" ref={stageRef}>
          {!desktopSupported ? (
            <div className="chat-dock-guide">
              <Monitor size={22} color="#f59e0b" />
              <div className="chat-empty-title">当前档位已暂停桌面外窗吸附</div>
              <div className="chat-empty-desc">
                为保护右侧 QQ 槽位宽度，桌面端外窗吸附仅在标准宽屏三栏模式下启用；当前可直接切回「API / 网页」模式或点下方唤起 Gemini 桌面端。
              </div>
              <button
                className="touch-btn compact primary"
                style={{ minHeight: u(34), fontSize: u(12) }}
                onClick={onLaunchGemini}
              >
                <Rocket size={13} />
                唤起 Gemini 桌面端
              </button>
            </div>
          ) : isDesktopAttached ? (
            <div className="chat-dock-guide attached">
              <Magnet size={22} color="#34d399" />
              <div className="chat-empty-title">
                已吸附：{dock.chatWindow?.title || 'Gemini 桌面端'}
              </div>
              <div className="chat-empty-desc">
                {slotSize ? `${slotSize.width} × ${slotSize.height} DIP` : ''} · 展开 Agent 或打开抽屉时将自动无感暂避。
              </div>
              <button
                className="touch-btn compact amber"
                style={{ minHeight: u(34), fontSize: u(12) }}
                onClick={onReleaseChat}
              >
                <Unlock size={13} />
                释放并恢复原位
              </button>
            </div>
          ) : isDesktopSuspended ? (
            <div className="chat-dock-guide">
              <Monitor size={22} color="#f59e0b" />
              <div className="chat-empty-title">桌面窗口已自动暂避</div>
              <div className="chat-empty-desc">
                原因：{suspendSummary || '临时避让'}；关闭覆盖后将自动无感恢复，不会抢焦点。
              </div>
            </div>
          ) : (
            <div className="chat-dock-guide">
              <Monitor size={22} color="#38bdf8" />
              <div className="chat-empty-title">Gemini 桌面端 / 外部 AI 吸附槽</div>
              <div className="chat-empty-desc">
                当前槽位：{slotSize ? `${slotSize.width} × ${slotSize.height} DIP` : '测量中…'}（Gemini 主窗最小 375×484 DIP）。
                桌面版使用当前 Google 账号的 Gemini Apps 权益；如需独立于 Antigravity 的额度请使用「API」模式。
              </div>

              {(isTightHeight || dock.chatWarning) && (
                <div className="chat-dock-warn">
                  <span>
                    {dock.chatWarning || '当前剩余高度略低于 Gemini 最小高度 484 DIP，建议整列展开。'}
                  </span>
                  {onToggleExpand && !expanded && (
                    <button
                      className="chat-sub-pill warn"
                      onClick={onToggleExpand}
                    >
                      整列展开
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: u(6), flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  className="touch-btn compact primary"
                  style={{ minHeight: u(34), fontSize: u(12) }}
                  onClick={() => onAttachChat()}
                >
                  <Magnet size={13} />
                  一键吸附 Gemini 主窗
                </button>
                <button
                  className="touch-btn compact"
                  style={{ minHeight: u(34), fontSize: u(12) }}
                  onClick={onLaunchGemini}
                >
                  <Rocket size={13} />
                  启动 Gemini
                </button>
                <button
                  className="touch-btn compact"
                  style={{ minHeight: u(34), fontSize: u(12) }}
                  onClick={() => void refreshCandidates()}
                  title="重新扫描桌面 AI 窗口"
                >
                  <RefreshCw size={13} />
                  刷新
                </button>
              </div>

              {candidates.length > 0 && (
                <div className="chat-cand-list">
                  {candidates.slice(0, 4).map((w) => (
                    <div key={w.hwnd} className="chat-cand-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="cand-title">
                          {w.title || w.executable}
                          {!w.isVisible ? '（托盘后台）' : ''}
                        </div>
                        <div className="cand-sub">
                          {w.executable} · {w.rectPx.width}×{w.rectPx.height}px
                        </div>
                      </div>
                      <button
                        className="touch-btn compact primary"
                        style={{ minHeight: u(30), padding: `0 ${u(10)}`, fontSize: u(11.5) }}
                        onClick={() => onAttachChat(w.hwnd)}
                      >
                        吸附
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
