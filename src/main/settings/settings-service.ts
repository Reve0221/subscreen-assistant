import type { AppPreferences, LayoutOverride, SmartHomeProviderId } from '../../shared/contracts'
import { clampUiScale } from '../../shared/layout'
import { readJson, writeJson } from '../storage'

const settingsFile = 'app-settings.json'

const validProviders = new Set<SmartHomeProviderId>(['homeassistant', 'mijia', 'mock'])
const validLayouts = new Set<LayoutOverride>(['auto', 'portrait', 'ultrabar', 'standard', 'compact'])

export function defaultPreferences(): AppPreferences {
  return {
    smartHome: {
      provider: 'homeassistant',
      haUrl: '',
      mijiaPythonPath: 'python',
      mijiaAuthPath: ''
    },
    agent: {
      webhookEnabled: true,
      webhookPort: 18421,
      t3McpEndpoint: ''
    },
    dock: {
      autoSnapQq: true,
      layoutOverride: 'auto',
      autoUiScale: true,
      uiScale: 1,
      qqShortcut: 'Ctrl+Alt+Q',
      pipShortcut: 'Ctrl+Alt+V',
      agentShortcut: 'Ctrl+Alt+A'
    }
  }
}

function cleanStr(val: unknown, fallback: string, maxLen = 512): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : fallback
}

function cleanPort(val: unknown, fallback: number): number {
  const n = typeof val === 'number' ? Math.round(val) : Number(val)
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : fallback
}

export class SettingsService {
  private prefs: AppPreferences

  constructor() {
    const saved = readJson<Partial<AppPreferences>>(settingsFile, {})
    this.prefs = this.sanitize(saved)
  }

  private sanitize(raw: Partial<AppPreferences>): AppPreferences {
    const def = defaultPreferences()
    const sh = raw?.smartHome ?? ({} as Partial<AppPreferences['smartHome']>)
    const ag = raw?.agent ?? ({} as Partial<AppPreferences['agent']>)
    const dk = raw?.dock ?? ({} as Partial<AppPreferences['dock']>)

    return {
      smartHome: {
        provider: validProviders.has(sh.provider as SmartHomeProviderId)
          ? (sh.provider as SmartHomeProviderId)
          : def.smartHome.provider,
        haUrl: cleanStr(sh.haUrl, def.smartHome.haUrl, 256),
        mijiaPythonPath: cleanStr(sh.mijiaPythonPath, def.smartHome.mijiaPythonPath, 512) || 'python',
        mijiaAuthPath: cleanStr(sh.mijiaAuthPath, def.smartHome.mijiaAuthPath, 512)
      },
      agent: {
        webhookEnabled:
          typeof ag.webhookEnabled === 'boolean' ? ag.webhookEnabled : def.agent.webhookEnabled,
        webhookPort: cleanPort(ag.webhookPort, def.agent.webhookPort),
        t3McpEndpoint: cleanStr(ag.t3McpEndpoint, def.agent.t3McpEndpoint, 256)
      },
      dock: {
        autoSnapQq: typeof dk.autoSnapQq === 'boolean' ? dk.autoSnapQq : def.dock.autoSnapQq,
        layoutOverride: dk.layoutOverride && validLayouts.has(dk.layoutOverride)
          ? dk.layoutOverride
          : def.dock.layoutOverride,
        autoUiScale: typeof dk.autoUiScale === 'boolean' ? dk.autoUiScale : def.dock.autoUiScale,
        uiScale: typeof dk.uiScale === 'number' ? clampUiScale(dk.uiScale) : def.dock.uiScale,
        qqShortcut: cleanStr(dk.qqShortcut, def.dock.qqShortcut, 40) || def.dock.qqShortcut,
        pipShortcut: cleanStr(dk.pipShortcut, def.dock.pipShortcut, 40) || def.dock.pipShortcut,
        agentShortcut: cleanStr(dk.agentShortcut, def.dock.agentShortcut, 40) || def.dock.agentShortcut
      }
    }
  }

  get(): AppPreferences {
    return this.prefs
  }

  save(next: Partial<AppPreferences>): AppPreferences {
    this.prefs = this.sanitize(next)
    writeJson(settingsFile, this.prefs)
    return this.prefs
  }
}
