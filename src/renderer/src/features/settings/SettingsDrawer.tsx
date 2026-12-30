import React, { useEffect, useState } from 'react'
import { Bot, Check, Globe, KeyRound, Magnet, Maximize2, Minimize2, Monitor, Plus, Power, RefreshCw, Rocket, Shield, Sliders, Trash2, Unlock, X } from 'lucide-react'
import type {
  AppPreferences,
  ChatMode,
  ChatProfileInput,
  ChatProvider,
  ChatStateSnapshot,
  DisplayFitMode,
  DockState,
  HomeStateSnapshot,
  LayoutOverride,
  ShellState,
  SmartHomeProviderId
} from '@shared/contracts'
import { MAX_UI_SCALE, MIN_UI_SCALE } from '@shared/layout'
import { u } from '../../styles/scale'

interface SettingsDrawerProps {
  shell: ShellState
  dock: DockState
  liveUiScale: number
  homeState: HomeStateSnapshot
  chatState: ChatStateSnapshot
  chatExpanded: boolean
  preferences: AppPreferences
  onClose: () => void
  onSavePreferences: (prefs: AppPreferences) => Promise<void>
  onPreviewUiScale: (scale: number) => void
  onCommitUiScale: (scale: number) => Promise<void>
  onToggleAutoUiScale: (enabled: boolean) => Promise<void>
  onConfigureHa: (url: string, token?: string) => Promise<void>
  onClearHaToken: () => Promise<void>
  onSwitchProvider: (provider: SmartHomeProviderId) => Promise<void>
  onSetChatMode: (mode: ChatMode) => Promise<void>
  onToggleChatExpanded: () => void
  onQuickDockGemini: () => void
  onReleaseChat: () => void
  onLaunchGemini: () => void
  onSaveChatProfile: (profile: ChatProfileInput) => Promise<void>
  onDeleteChatProfile: (profileId: string) => Promise<void>
  onSetChatKey: (profileId: string, apiKey: string) => Promise<boolean>
  onClearChatKey: (profileId: string) => Promise<void>
  onTestChatConnection: (profileId: string) => Promise<{ ok: boolean; message?: string; error?: string }>
  onSetDisplay: (displayId: number) => void
  onSetFitMode: (mode: DisplayFitMode) => void
  onRestoreAll: () => void
  onQuit: () => void
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  shell,
  dock,
  liveUiScale,
  homeState,
  chatState,
  chatExpanded,
  preferences,
  onClose,
  onSavePreferences,
  onPreviewUiScale,
  onCommitUiScale,
  onToggleAutoUiScale,
  onConfigureHa,
  onClearHaToken,
  onSwitchProvider,
  onSetChatMode,
  onToggleChatExpanded,
  onQuickDockGemini,
  onReleaseChat,
  onLaunchGemini,
  onSaveChatProfile,
  onDeleteChatProfile,
  onSetChatKey,
  onClearChatKey,
  onTestChatConnection,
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

  // Daily AI Chat Profile Editor state
  const [selectedChatId, setSelectedChatId] = useState<string>(
    chatState.activeProfileId || chatState.profiles[0]?.id || ''
  )
  const [chatName, setChatName] = useState('')
  const [chatProvider, setChatProvider] = useState<ChatProvider>('gemini')
  const [chatBaseUrl, setChatBaseUrl] = useState('https://generativelanguage.googleapis.com')
  const [chatModel, setChatModel] = useState('gemini-2.5-flash')
  const [chatSystemPrompt, setChatSystemPrompt] = useState('')
  const [chatKeyInput, setChatKeyInput] = useState('')
  const [chatTestMsg, setChatTestMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [chatBusy, setChatBusy] = useState(false)

  const selectedChatProfile =
    chatState.profiles.find((p) => p.id === selectedChatId) ?? null

  useEffect(() => {
    if (selectedChatId && !chatState.profiles.some((p) => p.id === selectedChatId)) {
      setSelectedChatId(chatState.profiles[0]?.id ?? '')
    }
  }, [chatState.profiles, selectedChatId])

  useEffect(() => {
    if (!selectedChatProfile) return
    setChatName(selectedChatProfile.name)
    setChatProvider(selectedChatProfile.provider)
    setChatBaseUrl(selectedChatProfile.baseUrl)
    setChatModel(selectedChatProfile.model)
    setChatSystemPrompt(selectedChatProfile.systemPrompt ?? '')
    setChatKeyInput('')
    setChatTestMsg(null)
  }, [
    selectedChatProfile?.id,
    selectedChatProfile?.name,
    selectedChatProfile?.provider,
    selectedChatProfile?.baseUrl,
    selectedChatProfile?.model,
    selectedChatProfile?.systemPrompt
  ])

  const handleStartNewChatProfile = (): void => {
    setSelectedChatId('')
    setChatName('自定义 AI 渠道')
    setChatProvider('openai-compatible')
    setChatBaseUrl('https://openrouter.ai/api/v1')
    setChatModel('google/gemini-2.0-flash-exp:free')
    setChatSystemPrompt('')
    setChatKeyInput('')
    setChatTestMsg(null)
  }

  const handleSaveChat = async (): Promise<void> => {
    if (!chatName.trim() || !chatBaseUrl.trim() || !chatModel.trim()) return
    setChatBusy(true)
    setChatTestMsg(null)
    try {
      await onSaveChatProfile({
        id: selectedChatId || undefined,
        name: chatName.trim(),
        provider: chatProvider,
        baseUrl: chatBaseUrl.trim(),
        model: chatModel.trim(),
        systemPrompt: chatSystemPrompt.trim() || undefined
      })
      if (selectedChatId && chatKeyInput.trim()) {
        const ok = await onSetChatKey(selectedChatId, chatKeyInput.trim())
        if (ok) setChatKeyInput('')
      }
    } finally {
      setChatBusy(false)
    }
  }

  const handleSaveChatKeyOnly = async (): Promise<void> => {
    if (!selectedChatId || !chatKeyInput.trim()) return
    setChatBusy(true)
    try {
      const ok = await onSetChatKey(selectedChatId, chatKeyInput.trim())
      if (ok) {
        setChatKeyInput('')
        setChatTestMsg({ ok: true, text: '密钥已加密保存' })
      }
    } finally {
      setChatBusy(false)
    }
  }

  const handleTestChat = async (): Promise<void> => {
    if (!selectedChatId) return
    setChatBusy(true)
    setChatTestMsg(null)
    try {
      if (chatKeyInput.trim()) {
        await onSetChatKey(selectedChatId, chatKeyInput.trim())
        setChatKeyInput('')
      }
      const res = await onTestChatConnection(selectedChatId)
      setChatTestMsg({
        ok: res.ok,
        text: res.ok ? res.message || '连接测试通过' : res.error || '连接失败'
      })
    } finally {
      setChatBusy(false)
    }
  }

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

        {/* 1. Daily AI Chat Hub Mode & Encrypted API Keys */}
        <div className="settings-group">
          <div className="settings-group-title">
            <span>
              <Bot size={13} style={{ verticalAlign: 'middle', marginRight: u(5) }} />
              日常 AI 对话区（模式与渠道）
            </span>
            <span className={`pill ${chatState.encryptionAvailable ? 'emerald' : 'amber'}`}>
              {chatState.encryptionAvailable ? 'DPAPI 加密就绪' : '加密不可用'}
            </span>
          </div>

          <label className="settings-label">中栏下方显示模式（顶部按钮已移入此处，为桌面吸附释放全高）</label>
          <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr 1fr', padding: 3 }}>
            <button
              className={`segmented-btn ${chatState.mode === 'api' ? 'active' : ''}`}
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={() => void onSetChatMode('api')}
            >
              <Bot size={13} /> API 原生
            </button>
            <button
              className={`segmented-btn ${chatState.mode === 'web' ? 'active' : ''}`}
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={() => void onSetChatMode('web')}
            >
              <Globe size={13} /> 网页版
            </button>
            <button
              className={`segmented-btn ${chatState.mode === 'desktop' ? 'active' : ''}`}
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={() => void onSetChatMode('desktop')}
            >
              <Monitor size={13} /> 桌面吸附
            </button>
          </div>

          <div style={{ display: 'flex', gap: u(6), flexWrap: 'wrap' }}>
            <button
              className="touch-btn compact primary"
              style={{ flex: 1, minHeight: u(34), fontSize: u(12) }}
              onClick={onQuickDockGemini}
              title="切换至桌面模式、关闭设置并直接吸附 Gemini 桌面端主窗"
            >
              <Magnet size={13} />
              切到桌面并吸附 Gemini
            </button>
            {dock.chatWindow && (
              <button
                className="touch-btn compact amber"
                style={{ minHeight: u(34), fontSize: u(12) }}
                onClick={onReleaseChat}
              >
                <Unlock size={13} />
                释放桌面窗
              </button>
            )}
            <button
              className="touch-btn compact"
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={onLaunchGemini}
            >
              <Rocket size={13} />
              启动 Gemini
            </button>
            <button
              className={`touch-btn compact ${chatExpanded ? 'emerald' : ''}`}
              style={{ minHeight: u(34), fontSize: u(12) }}
              onClick={onToggleChatExpanded}
              title="是否将中栏整列交给 AI 对话区"
            >
              {chatExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {chatExpanded ? '还原中栏' : '整列展开'}
            </button>
          </div>

          <div className="divider-line" style={{ margin: `${u(2)} 0` }} />

          <div className="settings-label" style={{ opacity: 0.85 }}>
            Gemini Developer API（AI Studio Key）与 Antigravity 订阅额度完全独立；更换接口地址会自动清除旧 Key。
          </div>

          <div style={{ display: 'flex', gap: u(5), flexWrap: 'wrap' }}>
            {chatState.profiles.map((p) => (
              <button
                key={p.id}
                className={`touch-btn compact ${selectedChatId === p.id ? 'primary' : ''}`}
                style={{ minHeight: u(32), padding: `0 ${u(9)}`, fontSize: u(12) }}
                onClick={() => setSelectedChatId(p.id)}
              >
                <span className={`chat-key-dot ${p.hasKey ? 'ready' : ''}`} />
                {p.name}
              </button>
            ))}
            <button
              className={`touch-btn compact ${selectedChatId === '' ? 'emerald' : ''}`}
              style={{ minHeight: u(32), padding: `0 ${u(8)}`, fontSize: u(12) }}
              onClick={handleStartNewChatProfile}
              title="新增自定义 OpenAI 兼容或 Gemini 渠道"
            >
              <Plus size={12} /> 新增
            </button>
          </div>

          <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr 1fr', padding: 3 }}>
            {(
              [
                ['gemini', 'Gemini 原生'],
                ['deepseek', 'DeepSeek'],
                ['openai-compatible', 'OpenAI 兼容']
              ] as [ChatProvider, string][]
            ).map(([prov, label]) => (
              <button
                key={prov}
                className={`segmented-btn ${chatProvider === prov ? 'active' : ''}`}
                style={{ minHeight: u(32), fontSize: u(11.5) }}
                onClick={() => {
                  setChatProvider(prov)
                  if (prov === 'gemini') {
                    setChatBaseUrl('https://generativelanguage.googleapis.com')
                    setChatModel('gemini-2.5-flash')
                  } else if (prov === 'deepseek') {
                    setChatBaseUrl('https://api.deepseek.com')
                    setChatModel('deepseek-chat')
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: u(6) }}>
            <div>
              <label className="settings-label">渠道名称</label>
              <input
                className="text-input settings-input"
                value={chatName}
                onChange={(e) => setChatName(e.target.value)}
                placeholder="Gemini Flash (AI Studio)"
              />
            </div>
            <div>
              <label className="settings-label">模型 ID</label>
              <input
                className="text-input settings-input"
                value={chatModel}
                onChange={(e) => setChatModel(e.target.value)}
                placeholder="gemini-2.5-flash"
              />
            </div>
          </div>

          <label className="settings-label">API Base URL（默认 HTTPS；本地 Ollama 允许 127.0.0.1）</label>
          <input
            className="text-input settings-input"
            value={chatBaseUrl}
            onChange={(e) => setChatBaseUrl(e.target.value)}
            placeholder="https://generativelanguage.googleapis.com"
          />

          <label className="settings-label">
            <KeyRound size={12} /> API Key（仅加密写入本地，渲染层不回显明文）
          </label>
          <div style={{ display: 'flex', gap: u(6) }}>
            <input
              className="text-input settings-input"
              style={{ flex: 1 }}
              type="password"
              value={chatKeyInput}
              onChange={(e) => setChatKeyInput(e.target.value)}
              placeholder={
                selectedChatProfile?.hasKey
                  ? '已安全加密保存（留空保持不变）'
                  : selectedChatId
                    ? '粘贴 API Key（如 AIza... / sk-...）'
                    : '请先点下方「保存渠道」，再录入密钥'
              }
            />
            {selectedChatId && chatKeyInput.trim() && (
              <button
                className="touch-btn compact emerald"
                style={{ minHeight: u(36), padding: `0 ${u(10)}`, fontSize: u(12) }}
                disabled={chatBusy}
                onClick={() => void handleSaveChatKeyOnly()}
              >
                存 Key
              </button>
            )}
          </div>

          {chatTestMsg && (
            <div style={{ fontSize: u(11.5), color: chatTestMsg.ok ? '#6ee7b7' : '#fbbf24' }}>
              {chatTestMsg.text}
            </div>
          )}

          <div style={{ display: 'flex', gap: u(6), flexWrap: 'wrap' }}>
            <button
              className="touch-btn compact primary"
              style={{ flex: 1, minHeight: u(34), fontSize: u(12) }}
              disabled={chatBusy || !chatName.trim() || !chatBaseUrl.trim() || !chatModel.trim()}
              onClick={() => void handleSaveChat()}
            >
              <Check size={13} />
              {selectedChatId ? '保存渠道' : '创建渠道'}
            </button>
            {selectedChatId && (
              <button
                className="touch-btn compact emerald"
                style={{ minHeight: u(34), fontSize: u(12) }}
                disabled={chatBusy || (!selectedChatProfile?.hasKey && !chatKeyInput.trim())}
                onClick={() => void handleTestChat()}
              >
                <RefreshCw size={13} />
                测试连接
              </button>
            )}
            {selectedChatProfile?.hasKey && (
              <button
                className="touch-btn compact"
                style={{ minHeight: u(34), fontSize: u(12), color: '#fda4af' }}
                disabled={chatBusy}
                onClick={() => void onClearChatKey(selectedChatProfile.id)}
                title="清除该渠道本地加密 Key"
              >
                清 Key
              </button>
            )}
            {selectedChatProfile && chatState.profiles.length > 1 && (
              <button
                className="touch-btn compact"
                style={{ minHeight: u(34), padding: `0 ${u(8)}`, color: '#fda4af' }}
                disabled={chatBusy}
                onClick={() => void onDeleteChatProfile(selectedChatProfile.id)}
                title="删除该渠道"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        {/* 2. Home Assistant API */}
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
