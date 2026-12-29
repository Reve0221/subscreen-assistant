import React, { useMemo, useState } from 'react'
import { Bell, BellOff, ExternalLink, Focus, PanelLeftOpen, ShieldAlert } from 'lucide-react'
import type { AgentSession, AgentStatus } from '@shared/contracts'

interface AgentColumnProps {
  sessions: AgentSession[]
  activeAgentHwnd: string | null
  onDockAgent: (hwnd: string) => void
  onFocus: (id: string) => void
  onOpenLink: (url: string) => void
  children?: React.ReactNode
}

const STATUS_PRIORITY: Record<AgentStatus, number> = {
  waiting_approval: 0,
  waiting_input: 1,
  error: 2,
  running: 3,
  completed: 4,
  idle: 5,
  unknown: 6
}

const STATUS_META: Record<AgentStatus, { label: string; pillClass: string }> = {
  waiting_approval: { label: '等待审批', pillClass: 'amber' },
  waiting_input: { label: '等待输入', pillClass: 'amber' },
  running: { label: '运行中', pillClass: 'cyan' },
  completed: { label: '已完成', pillClass: 'emerald' },
  error: { label: '异常', pillClass: 'rose' },
  idle: { label: '空闲', pillClass: '' },
  unknown: { label: '运行中', pillClass: '' }
}

const PROVIDER_TAG: Record<AgentSession['provider'], string> = {
  t3: 'T3 CODE',
  antigravity: 'ANTIGRAVITY',
  codex: 'CODEX',
  claude: 'CLAUDE',
  dsh: 'DSH',
  cursor: 'CURSOR',
  other: 'AGENT'
}

export const AgentColumn: React.FC<AgentColumnProps> = ({
  sessions,
  activeAgentHwnd,
  onDockAgent,
  onFocus,
  onOpenLink,
  children
}) => {
  const [muted, setMuted] = useState(false)

  const sorted = useMemo(() => {
    return [...sessions].sort((a, b) => {
      const diff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]
      if (diff !== 0) return diff
      return b.updatedAt - a.updatedAt
    })
  }, [sessions])

  const pendingCount = useMemo(
    () =>
      sessions.filter((s) => s.status === 'waiting_approval' || s.status === 'waiting_input')
        .length,
    [sessions]
  )

  const primaryCandidate = useMemo(
    () => sorted.find((s) => Boolean(s.hwnd)) ?? sorted[0],
    [sorted]
  )

  return (
    <section className="panel" style={{ gridColumn: 1, gridRow: 1 }}>
      <div className="panel-header">
        <div className="panel-title">
          <span className={`status-dot ${pendingCount > 0 ? 'amber' : 'cyan'}`} />
          AI AGENTS
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {pendingCount > 0 ? (
            <span className="pill amber">{pendingCount} 待处理</span>
          ) : (
            <span className="pill cyan">{sessions.length} 个窗口</span>
          )}
        </div>
      </div>

      <div className="agent-list">
        {sorted.length === 0 ? (
          <div className="agent-card">
            <div className="agent-title">未检测到运行中的 AI Agent 窗口</div>
            <div className="agent-summary">
              打开 T3 Code、Codex、Antigravity、DSH、Claude Code 或 Cursor 后将自动出现在此，点击即可在副屏左侧并排展开。
            </div>
          </div>
        ) : (
          sorted.map((session) => {
            const meta = STATUS_META[session.status]
            const needsAction =
              session.status === 'waiting_approval' || session.status === 'waiting_input'
            const isDocked = Boolean(session.hwnd && session.hwnd === activeAgentHwnd)

            return (
              <div
                key={session.id}
                className={`agent-card ${session.status} clickable`}
                onClick={() => {
                  if (session.hwnd) onDockAgent(session.hwnd)
                  else if (session.deepLink) onOpenLink(session.deepLink)
                }}
              >
                <div className="agent-card-top">
                  <div className="agent-title" title={session.title}>
                    {session.project ? `${session.project}` : session.title}
                  </div>
                  <span className={`pill ${isDocked ? 'emerald' : meta.pillClass}`}>
                    {isDocked ? '已并排展开' : meta.label}
                  </span>
                </div>

                <div className="agent-summary">
                  {session.project && session.title !== session.project
                    ? session.title
                    : session.summary}
                </div>

                <div className="agent-meta-row">
                  <span>{PROVIDER_TAG[session.provider]}</span>
                  <span>{session.hwnd ? '点击卡片在左侧+中栏并排展开' : '事件提醒'}</span>
                </div>

                <div className="agent-actions" onClick={(e) => e.stopPropagation()}>
                  {session.hwnd ? (
                    <button
                      className={`touch-btn ${needsAction ? 'amber' : 'primary'}`}
                      onClick={() => onDockAgent(session.hwnd!)}
                    >
                      <PanelLeftOpen size={16} />
                      副屏展开
                    </button>
                  ) : needsAction && session.deepLink ? (
                    <button
                      className="touch-btn amber"
                      onClick={() => onOpenLink(session.deepLink!)}
                    >
                      <ShieldAlert size={16} />
                      查看并审批
                    </button>
                  ) : null}

                  <button
                    className="touch-btn"
                    disabled={!session.capabilities.focus && !session.deepLink}
                    onClick={() =>
                      session.capabilities.focus
                        ? onFocus(session.id)
                        : session.deepLink && onOpenLink(session.deepLink)
                    }
                  >
                    {session.deepLink && !session.capabilities.focus ? (
                      <ExternalLink size={16} />
                    ) : (
                      <Focus size={16} />
                    )}
                    原屏聚焦
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="left-footer">
        <button
          className="touch-btn primary"
          disabled={!primaryCandidate?.hwnd}
          onClick={() => primaryCandidate?.hwnd && onDockAgent(primaryCandidate.hwnd)}
        >
          <PanelLeftOpen size={17} />
          展开最近 Agent (Ctrl+Alt+A)
        </button>
        <button
          className="touch-btn"
          style={{ width: 52, padding: 0 }}
          onClick={() => setMuted((m) => !m)}
          title={muted ? '已静音提醒' : '开启声音提醒'}
        >
          {muted ? <BellOff size={18} /> : <Bell size={18} />}
        </button>
      </div>

      {children}
    </section>
  )
}
