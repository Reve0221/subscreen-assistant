import React, { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, FolderOpen, Plus, Trash2, X } from 'lucide-react'
import type { DiscoveredShortcut, QuickAppIcon, QuickAppItem } from '@shared/contracts'
import { u } from '../../styles/scale'

interface AppLauncherDrawerProps {
  mode?: 'apps' | 'agents'
  items: QuickAppItem[]
  maxApps: number
  sharedUsedRows: number
  sharedMaxRows: number
  onClose: () => void
  onSave: (items: QuickAppItem[]) => void
  onBrowseFile: () => Promise<{ label: string; target: string } | null>
  onDiscoverShortcuts: () => Promise<DiscoveredShortcut[]>
}

const ICON_OPTIONS: { value: QuickAppIcon; label: string }[] = [
  { value: 'game', label: '游戏' },
  { value: 'app', label: '软件' },
  { value: 'code', label: '开发' },
  { value: 'browser', label: '浏览器' },
  { value: 'chat', label: '社交' },
  { value: 'music', label: '影音' },
  { value: 'tool', label: '工具' }
]

export const AppLauncherDrawer: React.FC<AppLauncherDrawerProps> = ({
  mode = 'apps',
  items,
  maxApps,
  sharedUsedRows,
  sharedMaxRows,
  onClose,
  onSave,
  onBrowseFile,
  onDiscoverShortcuts
}) => {
  const isAgents = mode === 'agents'
  const [discovered, setDiscovered] = useState<DiscoveredShortcut[]>([])
  const [query, setQuery] = useState('')
  const [showCustomForm, setShowCustomForm] = useState(false)
  const [customLabel, setCustomLabel] = useState('')
  const [customTarget, setCustomTarget] = useState('')
  const [customIcon, setCustomIcon] = useState<QuickAppIcon>(isAgents ? 'code' : 'game')

  useEffect(() => {
    void onDiscoverShortcuts().then(setDiscovered)
  }, [onDiscoverShortcuts])

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => a.order - b.order),
    [items]
  )

  const addedTargets = useMemo(
    () => new Set(items.map((i) => i.target.toLowerCase())),
    [items]
  )

  const filteredDiscovered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return discovered.filter((d) => {
      if (!q) return true
      return d.label.toLowerCase().includes(q) || d.target.toLowerCase().includes(q)
    })
  }, [discovered, query])

  const addItem = (label: string, target: string, icon: QuickAppIcon): void => {
    if (items.length >= maxApps) return
    const next: QuickAppItem[] = [
      ...sortedItems,
      {
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim() || '快捷启动',
        target: target.trim(),
        icon,
        order: sortedItems.length
      }
    ]
    onSave(next)
  }

  const removeItem = (id: string): void => {
    const next = sortedItems
      .filter((i) => i.id !== id)
      .map((i, idx) => ({ ...i, order: idx }))
    onSave(next)
  }

  const moveItem = (id: string, delta: -1 | 1): void => {
    const idx = sortedItems.findIndex((i) => i.id === id)
    const target = idx + delta
    if (idx < 0 || target < 0 || target >= sortedItems.length) return
    const copy = [...sortedItems]
    const [picked] = copy.splice(idx, 1)
    copy.splice(target, 0, picked)
    onSave(copy.map((i, order) => ({ ...i, order })))
  }

  const handleBrowse = async (): Promise<void> => {
    if (items.length >= maxApps) return
    const picked = await onBrowseFile()
    if (!picked) return
    addItem(picked.label, picked.target, 'app')
  }

  const handleAddCustom = (): void => {
    if (!customTarget.trim() || items.length >= maxApps) return
    addItem(customLabel || customTarget, customTarget, customIcon)
    setCustomLabel('')
    setCustomTarget('')
    setShowCustomForm(false)
  }

  return (
    <div className="drawer-overlay">
      <div className="panel-header">
        <div className="panel-title">
          <span className="status-dot cyan" />
          {isAgents
            ? `自选 AI Agent 快捷启动 (${items.length}/${maxApps})`
            : `快捷应用 / 游戏 (${items.length}/${maxApps})`}
        </div>
        <button className="touch-btn compact primary" onClick={onClose}>
          <X size={15} />
          完成
        </button>
      </div>

      <div style={{ fontSize: u(12), color: 'var(--text-secondary)' }}>
        {isAgents
          ? '显示在左侧「展开最近 Agent」上方的小按钮条，支持本地软件与网页链接（如 ChatGPT / Gemini / Claude）。'
          : `中栏共用空间：${sharedUsedRows} / ${sharedMaxRows} 行（与智能家居自动互补，各自保底 2×1）`}
      </div>

      <div style={{ display: 'flex', gap: u(6) }}>
        <button
          className="touch-btn compact primary"
          style={{ flex: 1 }}
          disabled={items.length >= maxApps}
          onClick={() => void handleBrowse()}
        >
          <FolderOpen size={15} />
          浏览 EXE / 快捷方式
        </button>
        <button
          className="touch-btn compact"
          disabled={items.length >= maxApps}
          onClick={() => setShowCustomForm((v) => !v)}
        >
          <Plus size={15} />
          {isAgents ? '网址 / 协议' : 'Steam / 协议'}
        </button>
      </div>

      {showCustomForm && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: u(6),
            padding: u(10),
            borderRadius: u(10),
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.1)'
          }}
        >
          <input
            className="text-input"
            style={{ minHeight: u(38), fontSize: u(13) }}
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder={isAgents ? '显示名称（如 Claude / DeepSeek）' : '显示名称（如 游戏 / 软件）'}
          />
          <input
            className="text-input"
            style={{ minHeight: u(38), fontSize: u(13) }}
            value={customTarget}
            onChange={(e) => setCustomTarget(e.target.value)}
            placeholder={
              isAgents
                ? '网址或协议（如 https://claude.ai/）'
                : '路径或协议（如 steam://rungameid/...）'
            }
          />
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {ICON_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={`pill ${customIcon === opt.value ? 'cyan' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => setCustomIcon(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button className="touch-btn compact primary" onClick={handleAddCustom}>
            确认添加
          </button>
        </div>
      )}

      {/* Currently Pinned Shortcuts */}
      {sortedItems.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>
            已固定到中栏（支持排序/删除）
          </div>
          {sortedItems.map((item) => (
            <div key={item.id} className="entity-pick-row selected" style={{ padding: '8px 10px' }}>
              <div className="entity-pick-info">
                <div className="entity-pick-name">{item.label}</div>
                <div className="entity-pick-sub">{item.target}</div>
              </div>
              <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                <button
                  className="touch-btn compact"
                  style={{ minHeight: 30, padding: '0 6px' }}
                  onClick={() => moveItem(item.id, -1)}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  className="touch-btn compact"
                  style={{ minHeight: 30, padding: '0 6px' }}
                  onClick={() => moveItem(item.id, 1)}
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  className="touch-btn compact"
                  style={{ minHeight: 30, padding: '0 6px', color: '#fda4af' }}
                  onClick={() => removeItem(item.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <input
        className="text-input"
        style={{ minHeight: 38, fontSize: 13 }}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="搜索本机桌面 / 开始菜单游戏与软件快捷方式…"
      />

      <div className="drawer-list">
        {filteredDiscovered.map((sc) => {
          const added = addedTargets.has(sc.target.toLowerCase())
          return (
            <div
              key={sc.target}
              className={`entity-pick-row ${added ? 'selected' : ''}`}
              onClick={() => !added && addItem(sc.label, sc.target, sc.suggestedIcon)}
            >
              <div className="entity-pick-info">
                <div className="entity-pick-name">{sc.label}</div>
                <div className="entity-pick-sub">
                  {sc.source === 'desktop' ? '桌面' : '开始菜单'} · {sc.target}
                </div>
              </div>
              <span className={`pill ${added ? 'cyan' : ''}`}>
                {added ? '已添加' : items.length >= maxApps ? '已满' : '+ 添加'}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
