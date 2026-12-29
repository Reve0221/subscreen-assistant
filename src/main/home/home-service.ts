import { safeStorage } from 'electron'
import { readFileSync } from 'node:fs'
import WebSocket from 'ws'
import type {
  HomeCommand, HomeCommandResult, HomeDomain, HomeEntity, HomeStateSnapshot,
  HomeTileConfig, SmartHomeProviderId
} from '../../shared/contracts'
import { readJson, writeJson } from '../storage'

const defaultUrl = ''
const secretFile = 'ha-secret.json'
const tilesFile = 'home-tiles.json'
const domains = new Set<HomeDomain>([
  'light', 'switch', 'fan', 'climate', 'cover', 'media_player', 'scene', 'script', 'input_boolean'
])

interface ProviderState {
  connected: boolean
  entities: HomeEntity[]
  locationName?: string
  version?: string
  lastError: string | null
}

export interface SmartHomeProvider {
  readonly id: SmartHomeProviderId
  readonly state: ProviderState
  refresh(): Promise<void>
  execute(command: HomeCommand): Promise<HomeCommandResult>
  stop(): void
}

interface HaState {
  entity_id: string
  state: string
  attributes?: Record<string, unknown>
}

function toEntity(row: HaState): HomeEntity | null {
  if (typeof row?.entity_id !== 'string' || typeof row.state !== 'string') return null
  const domain = row.entity_id.split('.')[0] as HomeDomain
  if (!domains.has(domain) || !/^[a-z_]+\.[a-z0-9_]+$/.test(row.entity_id)) return null
  const a = row.attributes ?? {}
  const name = typeof a.friendly_name === 'string' ? a.friendly_name : row.entity_id
  const rawState = row.state
  const availability = rawState === 'unavailable' ? 'offline' : rawState === 'unknown' ? 'unknown' : 'online'
  const isOn = domain === 'cover' ? ['open', 'opening'].includes(rawState)
    : domain === 'scene' ? false : !['off', 'standby', 'unknown', 'unavailable'].includes(rawState)
  return {
    id: 'ha:' + row.entity_id, provider: 'homeassistant', platformEntityId: row.entity_id,
    name, domain, rawState, isOn, availability,
    room: typeof a.room === 'string' ? a.room : undefined,
    isSensitive: /电脑|主机|HTPC|烘干机|门锁|门禁|加热器|dryer|door_lock|computer|(^|[._ ])pc([._ ]|$)/i.test(name + ' ' + row.entity_id),
    attributes: {
      brightnessPct: typeof a.brightness === 'number' ? Math.round(a.brightness / 255 * 100) : undefined,
      temperature: typeof a.current_temperature === 'number' ? a.current_temperature : undefined,
      targetTemperature: typeof a.temperature === 'number' ? a.temperature : undefined,
      hvacMode: domain === 'climate' ? rawState : undefined
    }
  }
}

function failure(entityRef: string, error: string): HomeCommandResult {
  return { ok: false, entityRef, error }
}

function parseUrl(raw: string): string {
  const url = new URL(raw)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    url.search || url.hash || url.pathname !== '/') throw new Error('无效地址')
  return url.origin
}

function credentials(): { url: string; token: string; error?: string } {
  const saved = readJson<{ url?: string; encrypted?: string }>(secretFile, {})
  let url = defaultUrl
  try {
    if (saved.url) url = parseUrl(saved.url)
    if (saved.encrypted) {
      return { url, token: safeStorage.decryptString(Buffer.from(saved.encrypted, 'base64')) }
    }
    const file = process.env.SUBSCREEN_HA_TOKEN_FILE
    if (file) {
      const envUrl = process.env.SUBSCREEN_HA_URL
      if (envUrl && !url) url = parseUrl(envUrl)
      return { url, token: readFileSync(file, 'utf8').trim() }
    }
  } catch {
    return { url, token: '', error: '无法读取本地 HA 凭据，请重新配置' }
  }
  return { url, token: '' }
}

class HaError extends Error {}

export class HomeAssistantProvider implements SmartHomeProvider {
  readonly id = 'homeassistant'
  state: ProviderState = { connected: false, entities: [], lastError: null }
  private socket?: WebSocket
  private retry?: NodeJS.Timeout
  private heartbeat?: NodeJS.Timeout
  private backoff = 1000
  private stopped = false
  private version = 0
  private pending?: Map<string, HomeEntity | null>
  private abort = new AbortController()

  constructor(private url: string, private token: string, private changed: () => void) {}

  private async request(path: string, entityId?: string) {
    const response = await fetch(this.url + '/api/' + path, {
      method: entityId ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json' },
      body: entityId ? JSON.stringify({ entity_id: entityId }) : undefined,
      redirect: 'error', signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(8000)])
    })
    if (!response.ok) throw new HaError(response.status === 401 || response.status === 403
      ? 'HA 令牌无效或权限不足' : 'HA 请求失败（HTTP ' + response.status + '）')
    return response.json()
  }

  async refresh(): Promise<void> {
    if (this.stopped) return
    if (!this.url) {
      this.state = { connected: false, entities: [], lastError: '尚未配置 Home Assistant 地址，请在「设置」中填写' }
      this.changed()
      return
    }
    if (!this.token) {
      this.state.lastError = '请先配置 Home Assistant 长期访问令牌'
      return
    }
    const version = ++this.version
    // Keep state_changed events received while REST is in flight. An older
    // /states response must not overwrite them (including entity removals).
    const pending = this.pending = new Map<string, HomeEntity | null>()
    try {
      const [config, rows] = await Promise.all([this.request('config'), this.request('states')])
      if (this.stopped || version !== this.version) return
      if (!Array.isArray(rows)) throw new HaError('HA 状态数据格式不正确')
      const entities = new Map<string, HomeEntity>()
      for (const row of rows) {
        const entity = toEntity(row)
        if (entity) entities.set(entity.platformEntityId, entity)
      }
      for (const [id, entity] of pending) {
        if (entity) entities.set(id, entity)
        else entities.delete(id)
      }
      this.state = {
        connected: true, entities: Array.from(entities.values()),
        locationName: typeof config.location_name === 'string' ? config.location_name : undefined,
        version: typeof config.version === 'string' ? config.version : undefined, lastError: null
      }
      if (!this.socket) this.connect()
    } catch (error) {
      if (this.stopped || version !== this.version) return
      this.state.connected = false
      this.state.lastError = error instanceof HaError ? error.message : '无法连接 HA，请检查地址和网络'
      if (!this.socket) this.reconnect()
    } finally {
      if (this.pending === pending) this.pending = undefined
    }
    this.changed()
  }

  private reconnect(): void {
    if (this.stopped || this.retry) return
    this.retry = setTimeout(() => {
      this.retry = undefined
      void this.refresh()
    }, this.backoff)
    this.backoff = Math.min(60000, this.backoff * 2)
  }

  private connect(): void {
    clearTimeout(this.retry)
    this.retry = undefined
    const ws = new WebSocket(this.url.replace(/^http/, 'ws') + '/api/websocket', { handshakeTimeout: 8000 })
    this.socket = ws
    let alive = true
    let subscribed = false
    this.heartbeat = setInterval(() => {
      if (!alive || !subscribed) return ws.terminate()
      alive = false
      if (ws.readyState === WebSocket.OPEN) ws.ping()
    }, 20000)
    ws.on('pong', () => { alive = true })
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearInterval(this.heartbeat)
      this.socket = undefined
      if (this.stopped) return
      this.state.connected = false
      this.state.lastError ??= 'HA 实时连接已断开，正在重连'
      this.changed()
      this.reconnect()
    })
    ws.on('message', data => {
      if (this.stopped || ws.readyState !== WebSocket.OPEN) return
      try {
        const msg = JSON.parse(data.toString())
        if (msg.type === 'auth_required') {
          ws.send(JSON.stringify({ type: 'auth', access_token: this.token }))
        } else if (msg.type === 'auth_ok') {
          ws.send(JSON.stringify({ id: 1, type: 'subscribe_events', event_type: 'state_changed' }))
        } else if (msg.type === 'auth_invalid' || (msg.type === 'result' && !msg.success)) {
          this.state.lastError = 'HA 实时认证或订阅失败'
          ws.terminate()
        } else if (msg.type === 'result' && msg.id === 1 && msg.success) {
          subscribed = true
          this.backoff = 1000
          // Close the gap between the initial REST fetch and the subscription.
          void this.refresh()
        } else if (msg.type === 'event' && msg.event?.event_type === 'state_changed') {
          const { entity_id, new_state } = msg.event.data
          this.apply(entity_id, new_state)
        }
      } catch { /* Ignore malformed events; never log the payload. */ }
    })
  }

  private apply(id: string, row: HaState | null): void {
    if (this.stopped) return
    const entities = this.state.entities
    const i = entities.findIndex(e => e.platformEntityId === id)
    const entity = row ? toEntity(row) : null
    if (entity && entity.platformEntityId === id) {
      this.pending?.set(id, entity)
      if (i >= 0) entities[i] = entity
      else entities.push(entity)
    } else if (row === null) {
      this.pending?.set(id, null)
      if (i < 0) return
      entities.splice(i, 1)
    } else return
    this.changed()
  }

  async execute({ entityRef, action }: HomeCommand): Promise<HomeCommandResult> {
    const entity = this.state.entities.find(e => e.id === entityRef)
    if (!this.state.connected || !entity || entity.availability !== 'online') {
      return failure(entityRef, '设备不存在或不在线')
    }
    const desired = action === 'toggle' ? !entity.isOn : action === 'turn_on'
    if (entity.domain === 'scene' && !desired) return failure(entityRef, '场景仅支持启动')
    const service = entity.domain === 'cover'
      ? desired ? 'open_cover' : 'close_cover'
      : desired ? 'turn_on' : 'turn_off'
    const id = entity.platformEntityId
    try {
      const changed = await this.request('services/' + entity.domain + '/' + service, id)
      const row = Array.isArray(changed) && changed.find(s => s.entity_id === id)
      if (row) this.apply(id, row)
      else {
        try { this.apply(id, await this.request('states/' + id)) }
        catch { return { ok: true, entityRef } } // Accepted; state will arrive via WS.
      }
      return { ok: true, entityRef, newState: this.state.entities.find(e => e.id === entityRef)?.isOn }
    } catch (error) {
      return failure(entityRef, error instanceof HaError ? error.message : '未收到 HA 确认，请刷新设备状态')
    }
  }

  stop(): void {
    this.stopped = true
    this.abort.abort()
    clearTimeout(this.retry)
    clearInterval(this.heartbeat)
    this.socket?.terminate()
  }
}

export class MockSmartHomeProvider implements SmartHomeProvider {
  readonly id = 'mock'
  state: ProviderState = {
    connected: true, locationName: '演示模式', lastError: null,
    entities: ['书桌灯', '客厅主灯', '空气净化器', '氛围灯', '落地扇', '电脑电源'].map((name, i) => ({
      id: 'mock:' + i, provider: 'mock', name, platformEntityId: String(i),
      domain: i === 4 ? 'fan' : name.endsWith('灯') ? 'light' : 'switch',
      rawState: i % 2 ? 'off' : 'on', isOn: !(i % 2), availability: 'online', isSensitive: i === 5
    }))
  }
  async refresh(): Promise<void> {}
  stop(): void {}
  async execute({ entityRef, action }: HomeCommand): Promise<HomeCommandResult> {
    const e = this.state.entities.find(x => x.id === entityRef)
    if (!e) return failure(entityRef, '演示设备不存在')
    e.isOn = action === 'toggle' ? !e.isOn : action === 'turn_on'
    e.rawState = e.isOn ? 'on' : 'off'
    return { ok: true, entityRef, newState: e.isOn }
  }
}

// A future Do1e/mijia-api adapter owns the Python child process and stdio RPC.
// Only normalized entities and commands cross the provider boundary.
export interface MijiaAdapter {
  list(): Promise<HomeEntity[]>
  execute(command: HomeCommand): Promise<HomeCommandResult>
  close(): void
}

export class MijiaApiProvider implements SmartHomeProvider {
  readonly id = 'mijia'
  state: ProviderState = { connected: false, entities: [], lastError: '尚未配置米家 Python 适配器' }
  constructor(private adapter?: MijiaAdapter) {}
  async refresh(): Promise<void> {
    if (!this.adapter) return
    try {
      this.state = { connected: true, entities: await this.adapter.list(), lastError: null }
    } catch { this.state = { connected: false, entities: [], lastError: '米家连接失败' } }
  }
  async execute(command: HomeCommand): Promise<HomeCommandResult> {
    return this.adapter?.execute(command) ?? failure(command.entityRef, '米家尚未配置')
  }
  stop(): void { this.adapter?.close() }
}

type Tiles = Partial<Record<SmartHomeProviderId, HomeTileConfig[]>>

function defaultTiles(entities: HomeEntity[]): HomeTileConfig[] {
  const noise = /指示灯|摄像|摄像头|监控|水印|夜视|侦测|追踪|提示音|宽动态|全彩|物理控制锁|睡眠模式|indicator|camera|ipcam|tracking|watermark|status_led|motion_detect/i
  return entities.filter(e => e.availability === 'online' && !e.isSensitive &&
    (e.domain === 'light' || e.domain === 'switch') && !noise.test(e.name + ' ' + e.platformEntityId))
    .sort((a, b) => Number(b.domain === 'light') - Number(a.domain === 'light'))
    .slice(0, 8).map((e, order) => ({
      id: 'tile-' + e.id, entityRef: e.id, label: e.name, order,
      icon: e.domain === 'light' ? 'light' : 'plug'
    }))
}

export class HomeService {
  private secret = credentials()
  private active: SmartHomeProvider
  private tiles = readJson<Tiles>(tilesFile, {})
  private error: string | null = this.secret.error ?? null

  constructor(private publish: (snapshot: HomeStateSnapshot) => void) {
    this.active = this.create(this.secret.url && this.secret.token ? 'homeassistant' : 'mock')
  }

  private create(id: SmartHomeProviderId): SmartHomeProvider {
    if (id === 'mock') return new MockSmartHomeProvider()
    if (id === 'mijia') return new MijiaApiProvider()
    return new HomeAssistantProvider(this.secret.url, this.secret.token, () => this.changed())
  }

  getState(): HomeStateSnapshot {
    const { state, id } = this.active
    return {
      connection: {
        activeProvider: id, connected: state.connected && !this.error, haUrl: this.secret.url,
        hasToken: !!this.secret.token, locationName: state.locationName, version: state.version,
        entityCount: state.entities.length, lastError: this.error ?? state.lastError,
        mijiaStatus: 'unconfigured'
      },
      entities: state.entities, tiles: this.tiles[id] ?? []
    }
  }

  private changed(): HomeStateSnapshot {
    const { id, state } = this.active
    if (state.connected && !Array.isArray(this.tiles[id])) {
      const defaults = defaultTiles(state.entities)
      if (defaults.length && !this.error) this.storeTiles(defaults)
    }
    const snapshot = this.getState()
    this.publish(snapshot)
    return snapshot
  }

  private storeTiles(tiles: HomeTileConfig[]): void {
    const next = { ...this.tiles, [this.active.id]: tiles }
    try {
      writeJson(tilesFile, next)
      this.tiles = next
      this.error = null
    } catch { this.error = '快捷开关配置保存失败' }
  }

  saveTiles(tiles: HomeTileConfig[]): HomeTileConfig[] {
    const seen = new Set<string>()
    const previous = this.tiles[this.active.id] ?? []
    const known = new Set([...this.active.state.entities.map(e => e.id), ...previous.map(t => t.entityRef)])
    if (!Array.isArray(tiles)) return previous
    const clean = tiles.filter(t => {
      if (!known.has(t?.entityRef) || seen.has(t.entityRef) || typeof t.id !== 'string' ||
        typeof t.label !== 'string' || typeof t.icon !== 'string' || !Number.isFinite(t.order)) return false
      seen.add(t.entityRef)
      return true
    }).sort((a, b) => a.order - b.order).slice(0, 12)
      .map(({ id, entityRef, label, icon, confirm }, order) => ({ id, entityRef, label, icon, order, confirm: !!confirm }))
    this.storeTiles(clean)
    return this.changed().tiles
  }

  async refresh(): Promise<HomeStateSnapshot> {
    await this.active.refresh()
    return this.changed()
  }

  async switchProvider(id: SmartHomeProviderId): Promise<HomeStateSnapshot> {
    if (!['mock', 'homeassistant', 'mijia'].includes(id)) return this.getState()
    this.active.stop()
    this.error = null
    this.active = this.create(id)
    this.changed()
    return this.refresh()
  }

  async configureHa(config: { url: string; token?: string }): Promise<HomeStateSnapshot> {
    let url: string
    try { url = parseUrl(config.url) }
    catch {
      this.error = '请填写有效的 HTTP 或 HTTPS 服务地址'
      return this.changed()
    }
    const token = config.token?.trim() || (url === this.secret.url ? this.secret.token : '')
    if (!token) {
      this.error = '请为此 HA 地址输入访问令牌'
      return this.changed()
    }
    if (config.token?.trim()) {
      try {
        if (!safeStorage.isEncryptionAvailable()) throw new Error()
        writeJson(secretFile, { url, encrypted: safeStorage.encryptString(token).toString('base64') })
      } catch {
        this.error = '无法加密保存 HA 令牌，请检查系统密钥服务'
        return this.changed()
      }
    }
    this.secret = { url, token }
    return this.switchProvider('homeassistant')
  }

  async execute(command: HomeCommand): Promise<HomeCommandResult> {
    if (!command || typeof command.entityRef !== 'string' ||
      !['turn_on', 'turn_off', 'toggle'].includes(command.action)) return failure('', '无效操作')
    const result = await this.active.execute(command)
    if (result.ok) this.changed()
    return result
  }

  clearHaToken(): HomeStateSnapshot {
    this.secret = { url: this.secret.url, token: '' }
    writeJson(secretFile, { url: this.secret.url })
    this.error = null
    if (this.active.id === 'homeassistant') {
      this.active.stop()
      this.active = this.create('homeassistant')
    }
    return this.changed()
  }

  stop(): void { this.active.stop() }
}
