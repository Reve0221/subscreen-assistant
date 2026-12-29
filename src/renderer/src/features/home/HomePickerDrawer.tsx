import React, { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, RefreshCw, Settings2, ShieldAlert, X } from 'lucide-react'
import type {
  HomeEntity,
  HomeStateSnapshot,
  HomeTileConfig,
  SmartHomeProviderId
} from '@shared/contracts'

interface HomePickerDrawerProps {
  homeState: HomeStateSnapshot
  maxTiles: number
  sharedUsedRows: number
  sharedMaxRows: number
  onClose: () => void
  onSaveTiles: (tiles: HomeTileConfig[]) => void
  onRefresh: () => void
  onConfigureHa: (url: string, token?: string) => void
  onSwitchProvider: (provider: SmartHomeProviderId) => void
}

const NOISE_KEYWORDS = ['指示灯', '提示音', '水印', '移动追踪', '移动侦测', '宽动态', '全彩', '物理控制锁', '睡眠模式', 'indicator']

function defaultIconForEntity(entity: HomeEntity): string {
  if (entity.domain === 'light') return 'light'
  if (entity.domain === 'fan') return 'fan'
  if (entity.domain === 'climate') return 'climate'
  if (entity.domain === 'media_player') return 'tv'
  return 'plug'
}

export const HomePickerDrawer: React.FC<HomePickerDrawerProps> = ({
  homeState,
  maxTiles,
  sharedUsedRows,
  sharedMaxRows,
  onClose,
  onSaveTiles,
  onRefresh,
  onConfigureHa,
  onSwitchProvider
}) => {
  const [query, setQuery] = useState('')
  const [hideNoise, setHideNoise] = useState(true)
  const [showHaSettings, setShowHaSettings] = useState(false)
  const [haUrl, setHaUrl] = useState(homeState.connection.haUrl || '')
  const [haToken, setHaToken] = useState('')

  const pinnedMap = useMemo(() => {
    const map = new Map<string, HomeTileConfig>()
    homeState.tiles.forEach((t) => map.set(t.entityRef, t))
    return map
  }, [homeState.tiles])

  const filteredEntities = useMemo(() => {
    const q = query.trim().toLowerCase()
    return homeState.entities.filter((e) => {
      if (hideNoise && !pinnedMap.has(e.id)) {
        if (e.availability === 'offline') return false
        const lowerName = e.name.toLowerCase()
        if (NOISE_KEYWORDS.some((k) => lowerName.includes(k))) return false
      }
      if (!q) return true
      return (
        e.name.toLowerCase().includes(q) ||
        e.platformEntityId.toLowerCase().includes(q) ||
        e.domain.toLowerCase().includes(q)
      )
    })
  }, [homeState.entities, hideNoise, query, pinnedMap])

  const togglePin = (entity: HomeEntity): void => {
    const existing = pinnedMap.get(entity.id)
    if (existing) {
      const next = homeState.tiles
        .filter((t) => t.entityRef !== entity.id)
        .map((t, idx) => ({ ...t, order: idx }))
      onSaveTiles(next)
      return
    }
    if (homeState.tiles.length >= maxTiles) return
    const next: HomeTileConfig[] = [
      ...homeState.tiles,
      {
        id: `tile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        entityRef: entity.id,
        label: entity.name.replace(/\s+(灯|开关|Light)$/i, '').trim() || entity.name,
        icon: defaultIconForEntity(entity),
        order: homeState.tiles.length,
        confirm: Boolean(entity.isSensitive)
      }
    ]
    onSaveTiles(next)
  }

  const moveTile = (entityRef: string, delta: -1 | 1): void => {
    const sorted = [...homeState.tiles].sort((a, b) => a.order - b.order)
    const idx = sorted.findIndex((t) => t.entityRef === entityRef)
    const target = idx + delta
    if (idx < 0 || target < 0 || target >= sorted.length) return
    const copy = [...sorted]
    const [item] = copy.splice(idx, 1)
    copy.splice(target, 0, item)
    onSaveTiles(copy.map((t, i) => ({ ...t, order: i })))
  }

  const handleSaveHa = (): void => {
    onConfigureHa(haUrl.trim(), haToken.trim() || undefined)
    setHaToken('')
    setShowHaSettings(false)
  }

  return (
    <div className="drawer-overlay">
      <div className="panel-header">
        <div className="panel-title">
          <span className="status-dot emerald" />
          自选智能开关 ({homeState.tiles.length}/{maxTiles})
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className="touch-btn compact"
            onClick={() => setShowHaSettings((v) => !v)}
            title="连接配置"
          >
            <Settings2 size={15} />
          </button>
          <button className="touch-btn compact" onClick={onRefresh} title="刷新设备列表">
            <RefreshCw size={15} />
          </button>
          <button className="touch-btn compact emerald" onClick={onClose}>
            <X size={15} />
            完成
          </button>
        </div>
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
        中栏共用空间：{sharedUsedRows} / {sharedMaxRows} 行（与快捷应用自动互补，各自保底 2×1）
      </div>

      {/* Provider Switcher */}
      <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <button
          className={`segmented-btn ${homeState.connection.activeProvider === 'homeassistant' ? 'active' : ''}`}
          style={{ minHeight: 36, fontSize: 12.5 }}
          onClick={() => onSwitchProvider('homeassistant')}
        >
          HA 实时
        </button>
        <button
          className={`segmented-btn ${homeState.connection.activeProvider === 'mijia' ? 'active' : ''}`}
          style={{ minHeight: 36, fontSize: 12.5 }}
          onClick={() => onSwitchProvider('mijia')}
        >
          mijia-api
        </button>
        <button
          className={`segmented-btn ${homeState.connection.activeProvider === 'mock' ? 'active' : ''}`}
          style={{ minHeight: 36, fontSize: 12.5 }}
          onClick={() => onSwitchProvider('mock')}
        >
          演示模式
        </button>
      </div>

      {/* Connection Status / Config */}
      {showHaSettings ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: 10,
            borderRadius: 10,
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.1)'
          }}
        >
          <input
            className="text-input"
            value={haUrl}
            onChange={(e) => setHaUrl(e.target.value)}
            placeholder="http://homeassistant.local:8123"
          />
          <input
            className="text-input"
            type="password"
            value={haToken}
            onChange={(e) => setHaToken(e.target.value)}
            placeholder={
              homeState.connection.hasToken
                ? '已加密保存令牌（留空保持不变）'
                : '输入 HA 长期访问令牌（DPAPI 加密保存）'
            }
          />
          <button className="touch-btn compact primary" onClick={handleSaveHa}>
            保存并重新连接 Home Assistant
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {homeState.connection.connected
              ? `${homeState.connection.locationName ?? '已连接'} · ${homeState.entities.length} 可控实体`
              : homeState.connection.lastError ?? '未连接'}
          </span>
          <button
            className={`pill ${hideNoise ? 'emerald' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => setHideNoise((v) => !v)}
          >
            {hideNoise ? '已过滤杂项/离线' : '显示全部实体'}
          </button>
        </div>
      )}

      <input
        className="text-input"
        style={{ minHeight: 40, fontSize: 13 }}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="搜索设备名或实体 ID（如 书房灯 / 空调）…"
      />

      <div className="drawer-list">
        {filteredEntities.map((entity) => {
          const tile = pinnedMap.get(entity.id)
          const selected = Boolean(tile)
          return (
            <div
              key={entity.id}
              className={`entity-pick-row ${selected ? 'selected' : ''}`}
              onClick={() => togglePin(entity)}
            >
              <div className="entity-pick-info">
                <div className="entity-pick-name">
                  {entity.name}
                  {entity.isSensitive && (
                    <ShieldAlert
                      size={13}
                      style={{ marginLeft: 5, color: '#fbbf24', verticalAlign: 'middle' }}
                    />
                  )}
                </div>
                <div className="entity-pick-sub">
                  {entity.domain} · {entity.availability === 'offline' ? '离线' : entity.isOn ? '已开启' : '已关闭'} ·{' '}
                  {entity.platformEntityId}
                </div>
              </div>

              <div
                style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                onClick={(e) => e.stopPropagation()}
              >
                {selected && (
                  <>
                    <button
                      className="touch-btn compact"
                      style={{ minHeight: 32, padding: '0 7px' }}
                      onClick={() => moveTile(entity.id, -1)}
                      title="前移"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      className="touch-btn compact"
                      style={{ minHeight: 32, padding: '0 7px' }}
                      onClick={() => moveTile(entity.id, 1)}
                      title="后移"
                    >
                      <ArrowDown size={13} />
                    </button>
                  </>
                )}
                <button
                  className={`pill ${selected ? 'emerald' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => togglePin(entity)}
                >
                  {selected ? (
                    <>
                      <Check size={12} /> 已选
                    </>
                  ) : homeState.tiles.length >= maxTiles ? (
                    '已满'
                  ) : (
                    '+ 添加'
                  )}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
