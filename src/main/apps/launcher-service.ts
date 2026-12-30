import { app, dialog, shell, type BrowserWindow } from 'electron'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { DiscoveredShortcut, QuickAppIcon, QuickAppItem } from '../../shared/contracts'
import { readJson, writeJson } from '../storage'

const appsFile = 'quick-apps.json'
const agentAppsFile = 'agent-apps.json'
const validIcons = new Set<QuickAppIcon>(['game', 'app', 'code', 'browser', 'chat', 'music', 'tool'])

const DEFAULT_AGENT_PRESETS: {
  label: string
  match: RegExp
  fallbackUrl?: string
  icon: QuickAppIcon
}[] = [
  { label: 'T3 Code', match: /\bt3[\s-]*code\b/i, icon: 'code' },
  { label: 'ChatGPT', match: /\bchatgpt\b/i, fallbackUrl: 'https://chatgpt.com/', icon: 'chat' },
  { label: 'Antigravity', match: /\bantigravity\b/i, icon: 'code' },
  { label: 'Gemini', match: /\bgemini\b/i, fallbackUrl: 'https://gemini.google.com/', icon: 'browser' },
  { label: 'DSH', match: /\b(dsh|deepseek[\s-]*harness)\b/i, icon: 'tool' }
]

function guessIcon(name: string, target: string): QuickAppIcon {
  const s = (name + ' ' + target).toLowerCase()
  if (/steam|epic|wegame|battle\.net|genshin|starrail|game|minecraft|valorant|league|dota|cs2|cyberpunk|elden|wukong|黑神话|游戏/.test(s)) {
    return 'game'
  }
  if (/chrome|edge|firefox|brave|arc|browser/.test(s)) return 'browser'
  if (/code|cursor|t3|terminal|powershell|cmd|git|idea|pycharm|antigravity|codex/.test(s)) return 'code'
  if (/qq|wechat|微信|discord|telegram|slack/.test(s)) return 'chat'
  if (/music|spotify|cloudmusic|网易云|qq音乐|foobar|potplayer|vlc/.test(s)) return 'music'
  if (/obs|powertoys|snipaste|everything|clash|v2ray|sunshine|parsec|uu/.test(s)) return 'tool'
  return 'app'
}

function isProtocolUrl(target: string): boolean {
  return /^(https?|steam|com\.epicgames\.launcher|uplay|battlenet|discord|ms-settings):\/\//i.test(target)
}

function scanShortcutDir(
  dir: string,
  source: 'desktop' | 'startmenu',
  maxDepth: number,
  out: DiscoveredShortcut[],
  seenNames: Set<string>
): void {
  if (!dir || !existsSync(dir)) return
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    if (out.length >= 160) return
    const full = join(dir, name)
    let st
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      if (maxDepth > 0 && !/uninstall|sdk|redist|documentation|维护/i.test(name)) {
        scanShortcutDir(full, source, maxDepth - 1, out, seenNames)
      }
      continue
    }
    const ext = extname(name).toLowerCase()
    if (ext !== '.lnk' && ext !== '.url') continue
    const label = basename(name, ext).trim()
    if (!label || /uninstall|卸载|readme|帮助|help|manual|website|update|更新/i.test(label)) continue
    const key = label.toLowerCase()
    if (seenNames.has(key)) continue
    seenNames.add(key)
    out.push({
      label,
      target: full,
      source,
      suggestedIcon: guessIcon(label, full)
    })
  }
}

export class LauncherService {
  private items: QuickAppItem[]
  private agentItems: QuickAppItem[]

  constructor(private win: BrowserWindow) {
    const discovered = this.discoverShortcuts()
    const saved = readJson<QuickAppItem[] | null>(appsFile, null)
    if (Array.isArray(saved)) {
      this.items = this.sanitize(saved)
    } else {
      // Seed up to 4 real shortcuts (2x2 default) from user's desktop/start menu
      const preferred = [
        ...discovered.filter(d => d.suggestedIcon === 'game'),
        ...discovered.filter(d => d.suggestedIcon === 'browser' || d.suggestedIcon === 'code'),
        ...discovered.filter(d => d.suggestedIcon !== 'game' && d.suggestedIcon !== 'browser' && d.suggestedIcon !== 'code')
      ]
      const unique = new Map<string, DiscoveredShortcut>()
      for (const d of preferred) {
        if (!unique.has(d.target)) unique.set(d.target, d)
        if (unique.size >= 4) break
      }
      this.items = Array.from(unique.values()).map((d, order) => ({
        id: `app-init-${order}`,
        label: d.label,
        target: d.target,
        icon: d.suggestedIcon,
        order
      }))
      writeJson(appsFile, this.items)
    }

    const savedAgents = readJson<QuickAppItem[] | null>(agentAppsFile, null)
    if (Array.isArray(savedAgents)) {
      this.agentItems = this.sanitize(savedAgents)
    } else {
      this.agentItems = this.seedDefaultAgents(discovered)
      writeJson(agentAppsFile, this.agentItems)
    }
  }

  private seedDefaultAgents(discovered: DiscoveredShortcut[]): QuickAppItem[] {
    const seeded: QuickAppItem[] = []
    for (const preset of DEFAULT_AGENT_PRESETS) {
      const hit = discovered.find(d => preset.match.test(d.label))
      const target = hit?.target ?? preset.fallbackUrl
      if (!target) continue
      seeded.push({
        id: `agent-init-${seeded.length}`,
        label: preset.label,
        target,
        icon: preset.icon,
        order: seeded.length
      })
    }
    return seeded
  }

  private sanitize(raw: QuickAppItem[]): QuickAppItem[] {
    if (!Array.isArray(raw)) return []
    const seen = new Set<string>()
    return raw
      .filter(item => {
        if (!item || typeof item.id !== 'string' || typeof item.label !== 'string' || typeof item.target !== 'string') {
          return false
        }
        const t = item.target.trim()
        if (!t || seen.has(item.id)) return false
        seen.add(item.id)
        return true
      })
      .sort((a, b) => (Number.isFinite(a.order) ? a.order : 0) - (Number.isFinite(b.order) ? b.order : 0))
      .slice(0, 12)
      .map((item, order) => ({
        id: item.id.slice(0, 64),
        label: item.label.trim().slice(0, 40) || '快捷应用',
        target: item.target.trim().slice(0, 1024),
        icon: validIcons.has(item.icon) ? item.icon : guessIcon(item.label, item.target),
        order
      }))
  }

  list(): QuickAppItem[] {
    return this.items
  }

  save(items: QuickAppItem[]): QuickAppItem[] {
    this.items = this.sanitize(items)
    writeJson(appsFile, this.items)
    return this.items
  }

  listAgents(): QuickAppItem[] {
    return this.agentItems
  }

  saveAgents(items: QuickAppItem[]): QuickAppItem[] {
    this.agentItems = this.sanitize(items)
    writeJson(agentAppsFile, this.agentItems)
    return this.agentItems
  }

  discoverShortcuts(): DiscoveredShortcut[] {
    const out: DiscoveredShortcut[] = []
    const seen = new Set<string>()
    const userDesktop = app.getPath('desktop')
    const publicDesktop = join(process.env.PUBLIC ?? 'C:\\Users\\Public', 'Desktop')
    const userStart = join(process.env.APPDATA ?? '', 'Microsoft\\Windows\\Start Menu\\Programs')
    const commonStart = join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft\\Windows\\Start Menu\\Programs')

    scanShortcutDir(userDesktop, 'desktop', 0, out, seen)
    scanShortcutDir(publicDesktop, 'desktop', 0, out, seen)
    scanShortcutDir(userStart, 'startmenu', 2, out, seen)
    scanShortcutDir(commonStart, 'startmenu', 2, out, seen)

    return out.sort((a, b) => {
      if (a.source !== b.source) return a.source === 'desktop' ? -1 : 1
      return a.label.localeCompare(b.label, 'zh-CN')
    })
  }

  async browseFile(): Promise<{ label: string; target: string } | null> {
    // Temporarily allow native file dialog to appear cleanly in front
    const wasTop = this.win.isAlwaysOnTop()
    try {
      const res = await dialog.showOpenDialog(this.win, {
        title: '选择要一键打开的游戏、软件或快捷方式',
        properties: ['openFile'],
        filters: [
          { name: '应用程序与快捷方式', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      })
      if (res.canceled || !res.filePaths[0]) return null
      const target = res.filePaths[0]
      const label = basename(target, extname(target))
      return { label, target }
    } finally {
      if (wasTop && !this.win.isDestroyed()) this.win.setAlwaysOnTop(true, 'floating')
    }
  }

  private async openItem(item: QuickAppItem | undefined): Promise<{ ok: boolean; error?: string }> {
    if (!item) return { ok: false, error: '未找到该快捷项' }
    const target = item.target.trim()
    try {
      if (isProtocolUrl(target)) {
        await shell.openExternal(target)
        return { ok: true }
      }
      if (!existsSync(target)) {
        return { ok: false, error: '目标文件不存在：' + target }
      }
      const err = await shell.openPath(target)
      if (err) return { ok: false, error: err }
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : '启动失败' }
    }
  }

  async launch(id: string): Promise<{ ok: boolean; error?: string }> {
    return this.openItem(this.items.find(a => a.id === id))
  }

  async launchAgent(id: string): Promise<{ ok: boolean; error?: string }> {
    return this.openItem(this.agentItems.find(a => a.id === id))
  }
}
