import React, { useEffect, useMemo, useState } from 'react'
import {
  AppWindow,
  ChevronLeft,
  ChevronRight,
  Code2,
  Fan,
  Gamepad2,
  Globe,
  Lightbulb,
  MessageSquare,
  Music,
  Plug,
  Rocket,
  SlidersHorizontal,
  Snowflake,
  Tv,
  Wrench
} from 'lucide-react'
import type {
  HomeEntity,
  HomeStateSnapshot,
  QuickAppIcon,
  QuickAppItem
} from '@shared/contracts'
import { u } from '../../styles/scale'

export type SharedDeckVariant = 'stacked' | 'side-by-side' | 'ultrabar'

interface SharedControlDeckProps {
  variant: SharedDeckVariant
  maxRows: number
  isShortHeight: boolean
  homeState: HomeStateSnapshot
  quickApps: QuickAppItem[]
  busyEntityIds: Set<string>
  onToggleEntity: (entity: HomeEntity) => void
  onOpenHomeDrawer: () => void
  onLaunchApp: (id: string) => void
  onOpenAppsDrawer: () => void
}

function renderEntityIcon(icon: string, domain?: string): React.ReactNode {
  const key = icon || domain || 'plug'
  if (key === 'light') return <Lightbulb size={16} />
  if (key === 'fan') return <Fan size={16} />
  if (key === 'climate') return <Snowflake size={16} />
  if (key === 'tv' || key === 'media_player') return <Tv size={16} />
  return <Plug size={16} />
}

function renderAppIcon(icon: QuickAppIcon): React.ReactNode {
  if (icon === 'game') return <Gamepad2 size={16} />
  if (icon === 'code') return <Code2 size={16} />
  if (icon === 'browser') return <Globe size={16} />
  if (icon === 'chat') return <MessageSquare size={16} />
  if (icon === 'music') return <Music size={16} />
  if (icon === 'tool') return <Wrench size={16} />
  return <AppWindow size={16} />
}

export const SharedControlDeck: React.FC<SharedControlDeckProps> = ({
  variant,
  maxRows,
  isShortHeight,
  homeState,
  quickApps,
  busyEntityIds,
  onToggleEntity,
  onOpenHomeDrawer,
  onLaunchApp,
  onOpenAppsDrawer
}) => {
  const [confirmEntityId, setConfirmEntityId] = useState<string | null>(null)
  const [haPage, setHaPage] = useState(0)
  const [appPage, setAppPage] = useState(0)

  useEffect(() => {
    if (!confirmEntityId) return
    const t = window.setTimeout(() => setConfirmEntityId(null), 3500)
    return () => window.clearTimeout(t)
  }, [confirmEntityId])

  const entityMap = useMemo(() => {
    const map = new Map<string, HomeEntity>()
    homeState.entities.forEach((e) => map.set(e.id, e))
    return map
  }, [homeState.entities])

  const sortedTiles = useMemo(
    () => [...homeState.tiles].sort((a, b) => a.order - b.order).slice(0, 12),
    [homeState.tiles]
  )
  const sortedApps = useMemo(
    () => [...quickApps].sort((a, b) => a.order - b.order).slice(0, 12),
    [quickApps]
  )

  const handleTileClick = (entity: HomeEntity, confirmFlag?: boolean): void => {
    if (entity.availability === 'offline' || busyEntityIds.has(entity.id)) return
    const requireConfirm = Boolean(confirmFlag || entity.isSensitive)
    if (requireConfirm && confirmEntityId !== entity.id) {
      setConfirmEntityId(entity.id)
      return
    }
    setConfirmEntityId(null)
    onToggleEntity(entity)
  }

  const haTitle =
    homeState.connection.activeProvider === 'homeassistant'
      ? `HA · ${homeState.connection.locationName ?? '智能家居'}`
      : homeState.connection.activeProvider === 'mijia'
        ? '米家'
        : '家居演示'

  /* ==================== VARIANT 1: ULTRABAR (4-col horizontal 2 rows) ==================== */
  if (variant === 'ultrabar') {
    const haEmpty = sortedTiles.length === 0
    const appsEmpty = sortedApps.length === 0
    const haSlice = haEmpty ? [] : sortedTiles.slice(0, appsEmpty ? 8 : 4)
    const appSlice = appsEmpty ? [] : sortedApps.slice(0, haEmpty ? 8 : 4)

    return (
      <div className="shared-deck ultrabar">
        <div className="shared-section" style={{ flex: haEmpty && !appsEmpty ? '0 0 auto' : '1 1 0' }}>
          <div className="panel-header">
            <div className="panel-title">
              <span className={`status-dot ${homeState.connection.connected ? 'emerald' : 'amber'}`} />
              {haTitle}
            </div>
            <button className="pill emerald" style={{ cursor: 'pointer' }} onClick={onOpenHomeDrawer}>
              <SlidersHorizontal size={11} /> 自选
            </button>
          </div>
          <div
            className="adaptive-grid cols-4 half-tiles"
            style={{
              gridAutoRows: `minmax(${u(48)}, ${u(88)})`
            }}
          >
            {haEmpty ? (
              <button className="home-tile empty-slot" style={{ gridColumn: '1 / -1' }} onClick={onOpenHomeDrawer}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>点击自选添加智能开关</span>
              </button>
            ) : (
              haSlice.map((tile) => {
                const entity = entityMap.get(tile.entityRef)
                const offline = !entity || entity.availability === 'offline'
                const isOn = Boolean(entity?.isOn)
                const busy = Boolean(entity && busyEntityIds.has(entity.id))
                const pendingConfirm = Boolean(entity && confirmEntityId === entity.id)
                return (
                  <button
                    key={tile.id}
                    className={`home-tile compact ${isOn ? 'on' : ''} ${offline ? 'offline' : ''} ${busy || pendingConfirm ? 'busy' : ''}`}
                    onClick={() => entity && handleTileClick(entity, tile.confirm)}
                  >
                    <div className="home-tile-top">
                      <span style={{ color: isOn ? '#6ee7b7' : '#9aa4b8' }}>
                        {renderEntityIcon(tile.icon, entity?.domain)}
                      </span>
                      <span className="home-tile-state">
                        {pendingConfirm ? '确认' : busy ? '…' : offline ? '离' : isOn ? '开' : '关'}
                      </span>
                    </div>
                    <div className="home-tile-name compact">{tile.label}</div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        <div className="shared-section" style={{ flex: appsEmpty && !haEmpty ? '0 0 auto' : '1 1 0' }}>
          <div className="panel-header">
            <div className="panel-title">
              <span className="status-dot cyan" />
              快捷打开
            </div>
            <button className="pill cyan" style={{ cursor: 'pointer' }} onClick={onOpenAppsDrawer}>
              <Rocket size={11} /> 管理
            </button>
          </div>
          <div
            className="adaptive-grid cols-4 half-tiles"
            style={{
              gridAutoRows: `minmax(${u(48)}, ${u(88)})`
            }}
          >
            {appsEmpty ? (
              <button className="app-tile empty-slot" style={{ gridColumn: '1 / -1' }} onClick={onOpenAppsDrawer}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>点击管理添加游戏 / 软件</span>
              </button>
            ) : (
              appSlice.map((item) => (
                <button key={item.id} className="app-tile" onClick={() => onLaunchApp(item.id)}>
                  <span className="app-tile-icon">{renderAppIcon(item.icon)}</span>
                  <span className="app-tile-label">{item.label}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    )
  }

  /* ==================== VARIANT 2: SIDE-BY-SIDE (Compact 1280x720 / 672) ==================== */
  if (variant === 'side-by-side') {
    const perPage = isShortHeight ? 2 : 4
    const haTotalPages = Math.max(1, Math.ceil(sortedTiles.length / perPage))
    const appTotalPages = Math.max(1, Math.ceil(sortedApps.length / perPage))
    const safeHaPage = haPage % haTotalPages
    const safeAppPage = appPage % appTotalPages
    const visibleHa = sortedTiles.slice(safeHaPage * perPage, safeHaPage * perPage + perPage)
    const visibleApps = sortedApps.slice(safeAppPage * perPage, safeAppPage * perPage + perPage)

    return (
      <div className="shared-deck side-by-side">
        {/* Left Half: HA Smart Home */}
        <div className="shared-half">
          <div className="panel-header">
            <div className="panel-title">
              <span className={`status-dot ${homeState.connection.connected ? 'emerald' : 'amber'}`} />
              智能家居
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              {haTotalPages > 1 && (
                <>
                  <button
                    className="pill"
                    style={{ cursor: 'pointer', padding: '2px 5px' }}
                    onClick={() => setHaPage((p) => (p - 1 + haTotalPages) % haTotalPages)}
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <button
                    className="pill"
                    style={{ cursor: 'pointer', padding: '2px 5px' }}
                    onClick={() => setHaPage((p) => (p + 1) % haTotalPages)}
                  >
                    <ChevronRight size={12} />
                  </button>
                </>
              )}
              <button className="pill emerald" style={{ cursor: 'pointer' }} onClick={onOpenHomeDrawer}>
                自选
              </button>
            </div>
          </div>

          <div
            className="adaptive-grid half-tiles"
            style={{
              gridTemplateRows: `repeat(${isShortHeight ? 1 : 2}, minmax(${u(46)}, ${u(52)}))`
            }}
          >
            {visibleHa.length === 0 ? (
              <button className="home-tile empty-slot" style={{ gridColumn: '1 / -1' }} onClick={onOpenHomeDrawer}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>点击自选</span>
              </button>
            ) : (
              visibleHa.map((tile) => {
                const entity = entityMap.get(tile.entityRef)
                const offline = !entity || entity.availability === 'offline'
                const isOn = Boolean(entity?.isOn)
                const busy = Boolean(entity && busyEntityIds.has(entity.id))
                const pendingConfirm = Boolean(entity && confirmEntityId === entity.id)
                return (
                  <button
                    key={tile.id}
                    className={`home-tile compact ${isOn ? 'on' : ''} ${offline ? 'offline' : ''} ${busy || pendingConfirm ? 'busy' : ''}`}
                    onClick={() => entity && handleTileClick(entity, tile.confirm)}
                  >
                    <div className="home-tile-top">
                      <span style={{ color: isOn ? '#6ee7b7' : '#9aa4b8' }}>
                        {renderEntityIcon(tile.icon, entity?.domain)}
                      </span>
                      <span className="home-tile-state">
                        {pendingConfirm ? '确认' : busy ? '…' : offline ? '离' : isOn ? '开' : '关'}
                      </span>
                    </div>
                    <div className="home-tile-name compact">{tile.label}</div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Right Half: Quick Apps */}
        <div className="shared-half">
          <div className="panel-header">
            <div className="panel-title">
              <span className="status-dot cyan" />
              快捷打开
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              {appTotalPages > 1 && (
                <>
                  <button
                    className="pill"
                    style={{ cursor: 'pointer', padding: '2px 5px' }}
                    onClick={() => setAppPage((p) => (p - 1 + appTotalPages) % appTotalPages)}
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <button
                    className="pill"
                    style={{ cursor: 'pointer', padding: '2px 5px' }}
                    onClick={() => setAppPage((p) => (p + 1) % appTotalPages)}
                  >
                    <ChevronRight size={12} />
                  </button>
                </>
              )}
              <button className="pill cyan" style={{ cursor: 'pointer' }} onClick={onOpenAppsDrawer}>
                管理
              </button>
            </div>
          </div>

          <div
            className="adaptive-grid half-tiles"
            style={{
              gridTemplateRows: `repeat(${isShortHeight ? 1 : 2}, minmax(${u(46)}, ${u(52)}))`
            }}
          >
            {visibleApps.length === 0 ? (
              <button className="app-tile empty-slot" style={{ gridColumn: '1 / -1' }} onClick={onOpenAppsDrawer}>
                <span style={{ fontSize: u(12), color: 'var(--text-secondary)' }}>点击管理</span>
              </button>
            ) : (
              visibleApps.map((item) => (
                <button key={item.id} className="app-tile" onClick={() => onLaunchApp(item.id)}>
                  <span className="app-tile-icon">{renderAppIcon(item.icon)}</span>
                  <span className="app-tile-label">{item.label}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    )
  }

  /* ==================== VARIANT 3: STACKED (Standard full-height 2x7 & Portrait 2x3) ==================== */
  const haRows = Math.max(1, Math.min(maxRows - 1, Math.ceil(sortedTiles.length / 2)))
  const appRows = Math.max(1, Math.min(maxRows - 1, Math.ceil(sortedApps.length / 2)))
  const haEmpty = sortedTiles.length === 0
  const appsEmpty = sortedApps.length === 0

  return (
    <div className="shared-deck">
      <div
        className="shared-section"
        style={{
          flex: haEmpty && !appsEmpty ? '0 0 auto' : '0 1 auto',
          minHeight: haEmpty ? u(84) : u(96)
        }}
      >
        <div className="panel-header">
          <div className="panel-title">
            <span className={`status-dot ${homeState.connection.connected ? 'emerald' : 'amber'}`} />
            {haTitle}
            <span style={{ fontSize: u(11), color: 'var(--text-muted)', fontWeight: 500 }}>
              2×{haRows}
            </span>
          </div>
          <button
            className="pill emerald"
            style={{ cursor: 'pointer', padding: `${u(3)} ${u(9)}` }}
            onClick={onOpenHomeDrawer}
          >
            <SlidersHorizontal size={11} />
            自选
          </button>
        </div>

        <div
          className="adaptive-grid half-tiles"
          style={{
            gridTemplateRows: haEmpty
              ? `minmax(${u(52)}, ${u(60)})`
              : `repeat(${Math.max(1, Math.ceil(sortedTiles.length / 2))}, ${u(116)})`
          }}
        >
          {haEmpty ? (
            <button className="home-tile empty-slot" style={{ gridColumn: '1 / -1' }} onClick={onOpenHomeDrawer}>
              <span style={{ fontSize: u(12.5), color: 'var(--text-secondary)' }}>
                未选开关（已收缩至 2×1）· 点击自选添加
              </span>
            </button>
          ) : (
            sortedTiles.map((tile) => {
              const entity = entityMap.get(tile.entityRef)
              const offline = !entity || entity.availability === 'offline'
              const isOn = Boolean(entity?.isOn)
              const busy = Boolean(entity && busyEntityIds.has(entity.id))
              const pendingConfirm = Boolean(entity && confirmEntityId === entity.id)
              return (
                <button
                  key={tile.id}
                  className={`home-tile compact ${isOn ? 'on' : ''} ${offline ? 'offline' : ''} ${busy || pendingConfirm ? 'busy' : ''}`}
                  onClick={() => entity && handleTileClick(entity, tile.confirm)}
                >
                  <div className="home-tile-top">
                    <span style={{ color: isOn ? '#6ee7b7' : '#9aa4b8' }}>
                      {renderEntityIcon(tile.icon, entity?.domain)}
                    </span>
                    <span className="home-tile-state">
                      {pendingConfirm ? '再点确认' : busy ? '…' : offline ? '离线' : isOn ? '开' : '关'}
                    </span>
                  </div>
                  <div className="home-tile-name compact" title={entity?.name ?? tile.label}>
                    {tile.label}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>

      <div className="divider-line" />

      <div
        className="shared-section"
        style={{
          flex: appsEmpty && !haEmpty ? '0 0 auto' : '0 1 auto',
          minHeight: appsEmpty ? u(84) : u(96)
        }}
      >
        <div className="panel-header">
          <div className="panel-title">
            <span className="status-dot cyan" />
            快捷打开
            <span style={{ fontSize: u(11), color: 'var(--text-muted)', fontWeight: 500 }}>
              2×{appRows}
            </span>
          </div>
          <button
            className="pill cyan"
            style={{ cursor: 'pointer', padding: `${u(3)} ${u(9)}` }}
            onClick={onOpenAppsDrawer}
          >
            <Rocket size={11} />
            管理
          </button>
        </div>

        <div
          className="adaptive-grid half-tiles"
          style={{
            gridTemplateRows: appsEmpty
              ? `minmax(${u(52)}, ${u(60)})`
              : `repeat(${Math.max(1, Math.ceil(sortedApps.length / 2))}, ${u(116)})`
          }}
        >
          {appsEmpty ? (
            <button className="app-tile empty-slot" style={{ gridColumn: '1 / -1' }} onClick={onOpenAppsDrawer}>
              <span style={{ fontSize: u(12.5), color: 'var(--text-secondary)' }}>
                暂无快捷应用（已收缩至 2×1）· 点击添加游戏 / 软件
              </span>
            </button>
          ) : (
            sortedApps.map((item) => (
              <button
                key={item.id}
                className="app-tile"
                onClick={() => onLaunchApp(item.id)}
                title={`一键打开：${item.target}`}
              >
                <span className="app-tile-icon">{renderAppIcon(item.icon)}</span>
                <span className="app-tile-label">{item.label}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
