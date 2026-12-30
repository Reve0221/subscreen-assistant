import React, { useMemo, useState } from 'react'
import { Bell, BellOff, ExternalLink, Focus, PanelLeftOpen, Plus, ShieldAlert } from 'lucide-react'
import type { AgentSession, AgentStatus, QuickAppItem } from '@shared/contracts'
import type { AgentExpandMode } from '@shared/layout'
import { u } from '../../styles/scale'

export type AgentColumnVariant = 'list' | 'compact-grid' | 'ultrabar' | 'portrait'

interface AgentColumnProps {
  variant: AgentColumnVariant
  expandMode: AgentExpandMode
  sessions: AgentSession[]
  agentApps: QuickAppItem[]
  activeAgentHwnd: string | null
  shortcutLabel: string
  onDockAgent: (hwnd: string) => void
  onFocus: (id: string) => void
  onOpenLink: (url: string) => void
  onLaunchAgentApp: (id: string) => void
  onOpenAgentAppsDrawer: () => void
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
  variant,
  expandMode,
  sessions,
  agentApps,
  activeAgentHwnd,
  shortcutLabel,
  onDockAgent,
  onFocus,
  onOpenLink,
  onLaunchAgentApp,
  onOpenAgentAppsDrawer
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

  const sortedAgentApps = useMemo(
    () => [...agentApps].sort((a, b) => a.order - b.order),
    [agentApps]
  )

  const isCompactGrid = variant === 'compact-grid'
  const isDense = variant === 'ultrabar' || variant === 'portrait' || isCompactGrid
  const expandHint =
    expandMode === 'split-left-center' ? '点击覆盖左+中栏与 QQ 并排' : '点击切到主槽位展开'

  return (
    <div className={`agent-module variant-${variant}`}>
      <div className="panel-header">
        <div className="panel-title">
          <span className={`status-dot ${pendingCount > 0 ? 'amber' : 'cyan'}`} />
          AI AGENTS
        </div>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          {pendingCount > 0 ? (
            <span className="pill amber">{pendingCount} 待处理</span>
          ) : (
            <span className="pill cyan">{sessions.length} 窗口</span>
          )}
          {!isDense && (
            <button
              className="pill"
              style={{ cursor: 'pointer', padding: '3px 7px' }}
              onClick={() => setMuted((m) => !m)}
              title={muted ? '已静音提醒' : '开启提醒'}
            >
              {muted ? <BellOff size={12} /> : <Bell size={12} />}
            </button>
          )}
        </div>
      </div>

      <div className={`agent-list ${isCompactGrid ? 'grid-2x2' : ''}`}>
        {sorted.length === 0 ? (
          <div className="agent-card" style={isCompactGrid ? { gridColumn: '1 / -1' } : undefined}>
            <div className="agent-title" style={{ fontSize: u(13.5) }}>
              未检测到活跃 AI Agent 窗口
            </div>
            <div className="agent-summary" style={{ fontSize: u(12) }}>
              打开 T3 Code、Codex、Antigravity、DSH、Claude Code 或 Cursor 后自动出现。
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
                className={`agent-card ${session.status} clickable ${isDense ? 'dense' : ''}`}
                onClick={() => {
                  if (session.hwnd) onDockAgent(session.hwnd)
                  else if (session.deepLink) onOpenLink(session.deepLink)
                }}
              >
                <div className="agent-card-top">
                  <div className="agent-title" title={session.title}>
                    {session.project ? session.project : session.title}
                  </div>
                  <span className={`pill ${isDocked ? 'emerald' : meta.pillClass}`}>
                    {isDocked ? '已展开' : meta.label}
                  </span>
                </div>

                {!isCompactGrid && (
                  <div className="agent-summary">
                    {session.project && session.title !== session.project
                      ? session.title
                      : session.summary}
                  </div>
                )}

                <div className="agent-meta-row">
                  <span>{PROVIDER_TAG[session.provider]}</span>
                  <span>{session.hwnd ? (isDense ? '点击展开' : expandHint) : '事件提醒'}</span>
                </div>

                {!isCompactGrid && !isDense && (
                  <div className="agent-actions" onClick={(e) => e.stopPropagation()}>
                    {session.hwnd ? (
                      <button
                        className={`touch-btn compact ${needsAction ? 'amber' : 'primary'}`}
                        style={{ flex: 1 }}
                        onClick={() => onDockAgent(session.hwnd!)}
                      >
                        <PanelLeftOpen size={15} />
                        副屏展开
                      </button>
                    ) : needsAction && session.deepLink ? (
                      <button
                        className="touch-btn compact amber"
                        style={{ flex: 1 }}
                        onClick={() => onOpenLink(session.deepLink!)}
                      >
                        <ShieldAlert size={15} />
                        查看并审批
                      </button>
                    ) : null}

                    <button
                      className="touch-btn compact"
                      style={{ flex: 1 }}
                      disabled={!session.capabilities.focus && !session.deepLink}
                      onClick={() =>
                        session.capabilities.focus
                          ? onFocus(session.id)
                          : session.deepLink && onOpenLink(session.deepLink)
                      }
                    >
                      {session.deepLink && !session.capabilities.focus ? (
                        <ExternalLink size={15} />
                      ) : (
                        <Focus size={15} />
                      )}
                      原屏聚焦
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Compact AI Agent Quick-Launch Pill Strip (same height as select pills) */}
      <div className="agent-launch-strip">
        {sortedAgentApps.map((app) => (
          <button
            key={app.id}
            className="agent-launch-pill"
            onClick={() => onLaunchAgentApp(app.id)}
            title={`快速启动：${app.label}（${app.target}）`}
          >
            {app.label}
          </button>
        ))}
        <button
          className="agent-launch-pill add-pill"
          onClick={onOpenAgentAppsDrawer}
          title="自选扩展 AI Agent 快速启动按钮"
        >
          <Plus size={12} />
        </button>
      </div>

      {!isCompactGrid && (
        <div className="left-footer" style={{ gridTemplateColumns: '1fr' }}>
          <button
            className="touch-btn compact primary"
            disabled={!primaryCandidate?.hwnd}
            onClick={() => primaryCandidate?.hwnd && onDockAgent(primaryCandidate.hwnd)}
          >
            <PanelLeftOpen size={15} />
            展开最近 Agent ({shortcutLabel})
          </button>
        </div>
      )}
    </div>
  )
}
