import React, { useEffect, useState } from 'react'
import { Check, KeyRound, Monitor, Power, RefreshCw, Shield, Sliders, Trash2, X } from 'lucide-react'
import type {
  AppPreferences,
  DisplayFitMode,
  HomeStateSnapshot,
  LayoutOverride,
  ShellState,
  SmartHomeProviderId
} from '@shared/contracts'
import { MAX_UI_SCALE, MIN_UI_SCALE } from '@shared/layout'
import { u } from '../../styles/scale'

interface SettingsDrawerProps {
  shell: ShellState
  liveUiScale: number
  homeState: HomeStateSnapshot
  preferences: AppPreferences
  onClose: () => void
  onSavePreferences: (prefs: AppPreferences) => Promise<void>
  onPreviewUiScale: (scale: number) => void
  onCommitUiScale: (scale: number) => Promise<void>
  onToggleAutoUiScale: (enabled: boolean) => Promise<void>
  onConfigureHa: (url: string, token?: string) => Promise<void>
  onClearHaToken: () => Promise<void>
  onSwitchProvider: (provider: SmartHomeProviderId) => Promise<void>
  onSetDisplay: (displayId: number) => void
  onSetFitMode: (mode: DisplayFitMode) => void
  onRestoreAll: () => void
  onQuit: () => void
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  shell,
  liveUiScale,
  homeState,
  preferences,
  onClose,
  onSavePreferences,
  onPreviewUiScale,
  onCommitUiScale,
  onToggleAutoUiScale,
  onConfigureHa,
  onClearHaToken,
  onSwitchProvider,
  onSetDisplay,
  onSetFitMode,
  onRestoreAll,
  onQuit
}) => {
  const [draft, setDraft] = useState<AppPreferences>(preferences)
  const [haUrl, setHaUrl] = useState(homeState.connection.haUrl || preferences.smartHome.haUrl || '')
  const [haToken, setHaToken] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmQuit, setConfirmQuit] = useState(false)

  useEffect(() => {
    if (!confirmQuit) return
    const timer = window.setTimeout(() => setConfirmQuit(false), 3500)
    return () => window.clearTimeout(timer)
  }, [confirmQuit])

  useEffect(() => {
    setDraft(preferences)
  }, [preferences])

  useEffect(() => {
    if (homeState.connection.haUrl) {
      setHaUrl(homeState.connection.haUrl)
    }
  }, [homeState.connection.haUrl])

  const handleSaveHa = async (): Promise<void> => {
    setSaving(true)
    try {
      await onConfigureHa(haUrl.trim(), haToken.trim() || undefined)
      setHaToken('')
    } finally {
      setSaving(false)
    }
  }

  const handleSavePrefs = async (): Promise<void> => {
    setSaving(true)
    try {
      await onSavePreferences({
        ...draft,
        smartHome: {
          ...draft.smartHome,
          haUrl: haUrl.trim()
        }
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="drawer-overlay">
      <div className="panel-header">
        <div className="panel-title">
          <Shield size={14} color="#38bdf8" />
          应用与可选 API 设置
        </div>
        <button className="touch-btn compact primary" onClick={onClose}>
          <X size={15} />
          关闭
        </button>
      </div>

      <div className="drawer-list" style={{ gap: u(12) }}>
        {/* 0. High-DPI UI Scale Slider */}
        <div className="settings-group">
          <div className="settings-group-title">
            <span>
              <Sliders size={13} style={{ verticalAlign: 'middle', marginRight: u(5) }} />
              UI 缩放与高 DPI 适配
            </span>
            <span className={`pill ${shell.autoUiScale ? 'emerald' : 'cyan'}`}>
              {liveUiScale.toFixed(2)}×{shell.autoUiScale ? ' 自动' : ''}
            </span>
          </div>

          <div className="settings-label" style={{ justifyContent: 'space-between' }}>
            <span>
              当前屏幕：{shell.viewportDip.width}×{shell.viewportDip.height} DIP
            </span>
            <span>高 DPI 建议：{shell.recommendedUiScale.toFixed(2)}×</span>
          </div>

          <div className="scale-slider-row">
            <span className="settings-label">{MIN_UI_SCALE.toFixed(2)}×</span>
            <input
              type="range"
              className="scale-slider"
              min={MIN_UI_SCALE}
              max={MAX_UI_SCALE}
              step={0.05}
              value={liveUiScale}
              onChange={(e) => {
                const v = Number(e.target.value)
                onPreviewUiScale(v)
                setDraft((prev) => ({
                  ...prev,
                  dock: { ...prev.dock, autoUiScale: false, uiScale: v }
                }))
              }}
              onPointerUp={(e) => {
                void onCommitUiScale(Number((e.target as HTMLInputElement).value))
              }}
              onKeyUp={(e) => {
                void onCommitUiScale(Number((e.target as HTMLInputElement).value))
              }}
            />
            <span className="settings-label">{MAX_UI_SCALE.toFixed(2)}×</span>
          </div>

          <div className="scale-presets">
            {[1, 1.25, 1.5, 1.75, 2].map((val) => (
              <button
                key={val}
                className={`touch-btn compact ${!shell.autoUiScale && Math.abs(liveUiScale - val) < 0.03 ? 'primary' : ''}`}
                style={{ minHeight: u(34), padding: `0 ${u(4)}`, fontSize: u(12) }}
                onClick={() => {
                  onPreviewUiScale(val)
                  setDraft((prev) => ({
                    ...prev,
                    dock: { ...prev.dock, autoUiScale: false, uiScale: val }
                  }))
                  void onCommitUiScale(val)
                }}
              >
                {val.toFixed(2).replace(/\.00$/, '.0')}×
              </button>
            ))}
            <button
              className={`touch-btn compact ${shell.autoUiScale ? 'emerald' : ''}`}
              style={{ minHeight: u(34), padding: `0 ${u(4)}`, fontSize: u(12) }}
              onClick={() => {
                setDraft((prev) => ({
                  ...prev,
                  dock: { ...prev.dock, autoUiScale: !shell.autoUiScale }
                }))
                void onToggleAutoUiScale(!shell.autoUiScale)
              }}
            >
              自动
            </button>
          </div>
          <div className="settings-label" style={{ opacity: 0.85 }}>
            矢量独立缩放，不影响右侧 QQ / 画中画 / Agent 的 1:1 物理像素吸附精度；亦可用 Ctrl + +/-/0 快捷微调。
          </div>
        </div>

        {/* 1. Home Assistant API */}
        <div className="settings-group">
          <div className="settings-group-title">
            <span>Home Assistant API（可选）</span>
            <span className={`pill ${homeState.connection.connected ? 'emerald' : ''}`}>
              {homeState.connection.connected ? '已连接' : '未连接'}
            </span>
          </div>

          <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr 1fr', padding: 3 }}>
            {(['homeassistant', 'mijia', 'mock'] as const).map((p) => (
              <button
                key={p}
                className={`segmented-btn ${homeState.connection.activeProvider === p ? 'active' : ''}`}
                style={{ minHeight: u(34), fontSize: u(12) }}
                onClick={() => void onSwitchProvider(p)}
              >
                {p === 'homeassistant' ? 'Home Assistant' : p === 'mijia' ? 'mijia-api' : '本地演示'}
              </button>
            ))}
          </div>

          <label className="settings-label">服务地址（留空则不启用）</label>
          <input
            className="text-input settings-input"
            value={haUrl}
            onChange={(e) => setHaUrl(e.target.value)}
            placeholder="http://homeassistant.local:8123"
          />

          <label className="settings-label">
            <KeyRound size={12} /> 长期访问令牌（Windows DPAPI 本地加密保存）
          </label>
          <input
            className="text-input settings-input"
            type="password"
            value={haToken}
            onChange={(e) => setHaToken(e.target.value)}
            placeholder={
              homeState.connection.hasToken
                ? '已安全保存令牌（留空保持不变）'
                : '在 HA 个人资料 → 安全 → 长期访问令牌中创建'
            }
          />

          {homeState.connection.lastError && (
            <div style={{ fontSize: 11.5, color: '#fbbf24' }}>{homeState.connection.lastError}</div>
          )}

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="touch-btn compact emerald"
              style={{ flex: 1 }}
              disabled={saving || !haUrl.trim()}
              onClick={() => void handleSaveHa()}
            >
              <RefreshCw size={14} />
              保存并测试连接
            </button>
            {homeState.connection.hasToken && (
              <button
                className="touch-btn compact"
                style={{ color: '#fda4af' }}
                disabled={saving}
                onClick={() => void onClearHaToken()}
                title="清除本地加密存储的 HA 令牌"
              >
                <Trash2 size={14} />
                清除令牌
              </button>
            )}
          </div>
        </div>

        {/* 2. MiHome / mijia-api Optional Adapter Config */}
        <div className="settings-group">
          <div className="settings-group-title">
            <span>米家 mijia-api 适配器（可选预留）</span>
            <span className="pill">预留接口</span>
          </div>
          <label className="settings-label">Python 可执行路径</label>
          <input
            className="text-input settings-input"
            value={draft.smartHome.mijiaPythonPath}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                smartHome: { ...prev.smartHome, mijiaPythonPath: e.target.value }
              }))
            }
            placeholder="python"
          />
          <label className="settings-label">mijia-api 认证文件路径（可选）</label>
          <input
            className="text-input settings-input"
            value={draft.smartHome.mijiaAuthPath}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                smartHome: { ...prev.smartHome, mijiaAuthPath: e.target.value }
              }))
            }
            placeholder="默认 ~/.config/mijia-api/auth.json"
          />
        </div>

        {/* 3. AI Agent Webhook & Optional External MCP */}
        <div className="settings-group">
          <div className="settings-group-title">
            <span>AI Agent 状态接口（可选）</span>
            <button
              className={`pill ${draft.agent.webhookEnabled ? 'cyan' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  agent: { ...prev.agent, webhookEnabled: !prev.agent.webhookEnabled }
                }))
              }
            >
              {draft.agent.webhookEnabled ? 'Webhook 已开启' : 'Webhook 已关闭'}
            </button>
          </div>
          <label className="settings-label">本地 Webhook 端口（仅绑定 127.0.0.1）</label>
          <input
            className="text-input settings-input"
            type="number"
            min={1024}
            max={65535}
            value={draft.agent.webhookPort}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                agent: { ...prev.agent, webhookPort: Number(e.target.value) || 18421 }
              }))
            }
          />
          <label className="settings-label">外部 T3 Code / MCP 端点地址（可选）</label>
          <input
            className="text-input settings-input"
            value={draft.agent.t3McpEndpoint}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                agent: { ...prev.agent, t3McpEndpoint: e.target.value }
              }))
            }
            placeholder="http://127.0.0.1:xxxx/mcp（留空仅扫描本机窗口）"
          />
        </div>

        {/* 4. Display & Global Shortcuts */}
        <div className="settings-group">
          <div className="settings-group-title">
            <span>
              <Monitor size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
              副屏与全局快捷键
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {shell.displays.map((d) => (
              <button
                key={d.id}
                className={`touch-btn compact ${d.isCurrentTarget ? 'primary' : ''}`}
                style={{ justifyContent: 'space-between', fontSize: 12.5 }}
                onClick={() => onSetDisplay(d.id)}
              >
                <span>
                  {d.label} {d.isPrimary ? '(主屏)' : ''}
                </span>
                <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11.5 }}>
                  {d.bounds.width}×{d.bounds.height} @ {Math.round(d.scaleFactor * 100)}%
                </span>
              </button>
            ))}
          </div>

          <div className="segmented" style={{ padding: 3 }}>
            <button
              className={`segmented-btn ${shell.fitMode === 'fullscreen' ? 'active' : ''}`}
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={() => onSetFitMode('fullscreen')}
            >
              全屏覆盖任务栏
            </button>
            <button
              className={`segmented-btn ${shell.fitMode === 'workArea' ? 'active' : ''}`}
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={() => onSetFitMode('workArea')}
            >
              保留任务栏工作区
            </button>
          </div>

          <label className="settings-label">
            多分辨率布局档位（当前生效：{shell.layoutTier.toUpperCase()} · {shell.viewportDip.width}×
            {shell.viewportDip.height} DIP）
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
            {(
              [
                ['auto', '自动'],
                ['standard', '宽屏'],
                ['compact', '紧凑'],
                ['ultrabar', '条屏'],
                ['portrait', '竖屏']
              ] as [LayoutOverride, string][]
            ).map(([val, text]) => (
              <button
                key={val}
                className={`touch-btn compact ${draft.dock.layoutOverride === val ? 'primary' : ''}`}
                style={{ minHeight: u(34), padding: `0 ${u(4)}`, fontSize: u(12) }}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    dock: { ...prev.dock, layoutOverride: val }
                  }))
                }
              >
                {text}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
            <div>
              <label className="settings-label">QQ 吸附键</label>
              <input
                className="text-input settings-input"
                value={draft.dock.qqShortcut}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    dock: { ...prev.dock, qqShortcut: e.target.value }
                  }))
                }
              />
            </div>
            <div>
              <label className="settings-label">画中画键</label>
              <input
                className="text-input settings-input"
                value={draft.dock.pipShortcut}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    dock: { ...prev.dock, pipShortcut: e.target.value }
                  }))
                }
              />
            </div>
            <div>
              <label className="settings-label">Agent 展开键</label>
              <input
                className="text-input settings-input"
                value={draft.dock.agentShortcut}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    dock: { ...prev.dock, agentShortcut: e.target.value }
                  }))
                }
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`touch-btn compact ${draft.dock.autoSnapQq ? 'emerald' : ''}`}
              style={{ flex: 1 }}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  dock: { ...prev.dock, autoSnapQq: !prev.dock.autoSnapQq }
                }))
              }
            >
              QQ 自动吸附：{draft.dock.autoSnapQq ? '开' : '关'}
            </button>
            <button className="touch-btn compact" onClick={onRestoreAll}>
              恢复所有吸附窗
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          className="touch-btn primary"
          style={{ flex: 1 }}
          disabled={saving}
          onClick={() => void handleSavePrefs()}
        >
          <Check size={16} />
          保存设置并应用
        </button>
        <button
          className={`touch-btn ${confirmQuit ? 'amber' : ''}`}
          style={{ color: confirmQuit ? undefined : '#fda4af', borderColor: confirmQuit ? undefined : 'rgba(251,113,133,0.35)' }}
          onClick={() => {
            if (!confirmQuit) {
              setConfirmQuit(true)
              return
            }
            onQuit()
          }}
          title="退出副屏助手并自动恢复所有吸附窗口"
        >
          <Power size={16} />
          {confirmQuit ? '再点确认退出' : '退出工作台'}
        </button>
      </div>
    </div>
  )
}
