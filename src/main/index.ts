import {
  app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray
} from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC, type AssistantApi, type ShellState } from '../shared/contracts'
import { clampUiScale, recommendUiScale, resolveLayoutProfile } from '../shared/layout'
import { AgentService } from './agents/agent-service'
import { LauncherService } from './apps/launcher-service'
import { ChatService } from './chat/chat-service'
import { DisplayService } from './display/display-service'
import { HomeService } from './home/home-service'
import { MetricsService } from './metrics/metrics-service'
import { SettingsService } from './settings/settings-service'
import { DockManager } from './windows/dock-manager'
import { QqIslandOverlay } from './windows/qq-island'
import { sendMediaKey } from './windows/win32'

const rendererFile = join(__dirname, '../renderer/index.html')
const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
const rendererUrl = devUrl || pathToFileURL(rendererFile).href
let main: BrowserWindow | undefined
let tray: Tray | undefined

function webUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}

const chatSites = [
  'deepseek.com', 'moonshot.cn', 'kimi.com', 'doubao.com', 'qwen.ai', 'tongyi.aliyun.com',
  'gemini.google.com', 'chatgpt.com', 'claude.ai', 'copilot.microsoft.com'
]
const loginSites = [
  'accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'appleid.apple.com',
  'open.weixin.qq.com', 'open.wechat.com', 'graph.qq.com', 'passport.alibaba.com',
  'passport.aliyun.com', 'account.aliyun.com', 'auth.openai.com', 'auth0.openai.com',
  'passport.douyin.com', 'passport.bytedance.com'
]

function chatWebUrl(value: string): boolean {
  if (!webUrl(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && !url.port &&
    (chatSites.some(host => url.hostname === host || url.hostname.endsWith('.' + host)) ||
      loginSites.includes(url.hostname))
}

function secureContents(win: BrowserWindow): void {
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  contents.on('will-redirect', event => event.preventDefault())
  contents.on('did-finish-load', () => {
    contents.setZoomFactor(1)
    void contents.setVisualZoomLevelLimits(1, 1)
  })
  contents.on('before-input-event', (event, input) => {
    if (input.control && ['+', '=', '-', '0'].includes(input.key)) event.preventDefault()
  })
  const videoPartition = 'persist:video-guide'
  const chatPartition = 'persist:ai-chat'
  const videoSession = session.fromPartition(videoPartition)
  const chatSession = session.fromPartition(chatPartition)
  chatSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  chatSession.setPermissionCheckHandler(() => false)
  chatSession.setDevicePermissionHandler(() => false)
  videoSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'fullscreen')
  })
  videoSession.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen')
  contents.on('will-attach-webview', (event, preferences, params) => {
    const isChat = params.partition === chatPartition
    if (!isChat && params.partition !== videoPartition) return event.preventDefault()
    if (!(isChat ? chatWebUrl : webUrl)(params.src)) return event.preventDefault()
    if (isChat && (preferences.preload || preferences.nodeIntegration || preferences.webviewTag ||
      preferences.nodeIntegrationInWorker || preferences.nodeIntegrationInSubFrames ||
      params.preload || params.nodeintegration || params.webpreferences)) return event.preventDefault()
    delete preferences.preload
    Object.assign(preferences, {
      partition: params.partition,
      contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true,
      allowRunningInsecureContent: false, disableHtmlFullscreenWindowResize: true
    })
  })
  contents.on('did-attach-webview', (_event, guest) => {
    guest.setWindowOpenHandler(() => ({ action: 'deny' }))
    const allowed = guest.session === chatSession ? chatWebUrl : webUrl
    guest.on('will-attach-webview', event => event.preventDefault())
    guest.on('will-navigate', (event, url) => { if (!allowed(url)) event.preventDefault() })
    guest.on('will-redirect', (event, url) => { if (!allowed(url)) event.preventDefault() })
  })
}

// A two-screen tray glyph, also available in packaged builds without a loose icon file.
function trayIcon(): Electron.NativeImage {
  const pixels = Buffer.alloc(32 * 32 * 4)
  for (let y = 2; y < 30; y++) {
    for (let x = 2; x < 30; x++) {
      if (y === 15 || y === 16) continue
      const edge = x < 5 || x > 26 || y < 5 || y > 26 || (y > 11 && y < 20)
      pixels.writeUInt32LE(edge ? 0xfff1f5ff : 0xff2563eb, (y * 32 + x) * 4)
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: 32, height: 32 })
}

type Push =
  | typeof IPC.SHELL_STATE_CHANGED | typeof IPC.DOCK_STATE_CHANGED
  | typeof IPC.CHAT_STATE_CHANGED | typeof IPC.CHAT_STREAM_EVENT
  | typeof IPC.METRICS_UPDATE | typeof IPC.AGENTS_UPDATE | typeof IPC.HOME_STATE_CHANGED
type Request = Exclude<(typeof IPC)[keyof typeof IPC], Push>
type Invoke<F> = F extends (...args: infer P) => Promise<infer R> ? (...args: P) => R | Promise<R> : never
type Handlers = {
  [K in keyof AssistantApi]: {
    [M in keyof AssistantApi[K] as M extends 'onUpdate' | 'onStateChanged' | 'onStreamEvent' ? never : M]: Invoke<AssistantApi[K][M]>
  }
}

function start(): void {
  const display = new DisplayService()
  const win = new BrowserWindow({
    ...display.bounds, show: false, frame: false, transparent: false, backgroundColor: '#0a0c10',
    title: '副屏助手', skipTaskbar: false, resizable: false, maximizable: false, autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false,
      sandbox: false, webviewTag: true, zoomFactor: 1, disableHtmlFullscreenWindowResize: true
    }
  })
  main = win
  win.removeMenu()
  secureContents(win)
  const send = (channel: Push, data: unknown) => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, data)
  }
  const settingsStore = new SettingsService()
  const initialPrefs = settingsStore.get()
  let qqIsland: QqIslandOverlay | undefined
  const dock = new DockManager(win, state => {
    send(IPC.DOCK_STATE_CHANGED, state)
    qqIsland?.updateState(state, settings.uiScale, settings.touchLocked)
  })
  const chat = new ChatService(
    state => send(IPC.CHAT_STATE_CHANGED, state),
    event => send(IPC.CHAT_STREAM_EVENT, event)
  )
  function syncLayout() {
    const { width, height } = display.bounds
    const { layoutOverride } = settingsStore.get().dock
    const profile = resolveLayoutProfile(width, height, layoutOverride)
    dock.setLayoutProfile(profile)
    return { layoutTier: profile.tier, layoutOverride, viewportDip: { width, height } }
  }
  let layout = syncLayout()
  const metrics = new MetricsService(snapshot => send(IPC.METRICS_UPDATE, snapshot))
  const agents = new AgentService(sessions => send(IPC.AGENTS_UPDATE, sessions))
  const home = new HomeService(snapshot => send(IPC.HOME_STATE_CHANGED, snapshot))
  const launcher = new LauncherService(win)
  dock.setAutoSnapQq(initialPrefs.dock.autoSnapQq)
  let shortcuts = dock.registerShortcuts(initialPrefs.dock)
  const settings = {
    dimmed: false,
    touchLocked: false,
    autoUiScale: initialPrefs.dock.autoUiScale,
    recommendedUiScale: recommendUiScale(layout.viewportDip.width, layout.viewportDip.height),
    uiScale: initialPrefs.dock.autoUiScale
      ? recommendUiScale(layout.viewportDip.width, layout.viewportDip.height)
      : clampUiScale(initialPrefs.dock.uiScale)
  }
  qqIsland = new QqIslandOverlay(win, {
    setDualMode: enabled => dock.setQqDualMode(enabled),
    setDualSplit: split => dock.setQqDualSplit(split),
    swapSlots: () => dock.swapQqSlots(),
    showQq: () => { dock.showQq() },
    attachPrimary: () => { void dock.attach('qq') },
    releasePrimary: () => dock.release(),
    attachSecondary: () => { void dock.attachSecondaryQq() },
    releaseSecondary: () => dock.releaseSecondaryQq(),
    restore: () => dock.restore()
  })
  const syncScale = () => {
    const cur = settingsStore.get().dock
    settings.autoUiScale = cur.autoUiScale
    settings.recommendedUiScale = recommendUiScale(layout.viewportDip.width, layout.viewportDip.height)
    settings.uiScale = cur.autoUiScale ? settings.recommendedUiScale : clampUiScale(cur.uiScale)
  }
  const getShell = (): ShellState => ({
    ...settings, ...layout, shortcuts, displays: display.list(), targetDisplayId: display.target.id,
    fitMode: display.fitMode, alwaysOnTop: win.isAlwaysOnTop()
  })
  const changed = () => {
    const state = getShell()
    send(IPC.SHELL_STATE_CHANGED, state)
    qqIsland?.updateState(dock.getState(), state.uiScale, state.touchLocked)
    return state
  }
  function updateTray(): void {
    const target = display.list().find(d => d.isCurrentTarget)
    tray?.setToolTip('副屏助手 · ' + target?.label)
    tray?.setContextMenu(Menu.buildFromTemplate([
      { label: '显示副屏助手', click: () => win.show() },
      { label: '当前屏幕 · ' + target?.label, submenu: display.list().map(d => ({
        label: d.label + ' · ' + d.bounds.width + '×' + d.bounds.height,
        type: 'radio' as const, checked: d.isCurrentTarget,
        click: () => { handlers.shell.setDisplay(d.id) }
      })) },
      { type: 'separator' },
      { label: '全屏贴合', type: 'radio', checked: display.fitMode === 'fullscreen',
        click: () => { handlers.shell.setFitMode('fullscreen') } },
      { label: '保留任务栏', type: 'radio', checked: display.fitMode === 'workArea',
        click: () => { handlers.shell.setFitMode('workArea') } },
      { type: 'separator' },
      { label: '恢复所有吸附窗口', click: () => { dock.restore() } },
      { label: '退出副屏助手', click: () => app.quit() }
    ]))
  }
  function fit(): ShellState {
    win.setBounds(display.bounds)
    layout = syncLayout()
    syncScale()
    updateTray()
    return changed()
  }

  const handlers: Handlers = {
    shell: {
      getState: getShell,
      setDisplay(id) { display.setDisplay(id); return fit() },
      setFitMode(mode) { display.setFitMode(mode); return fit() },
      setAlwaysOnTop(value) {
        const next = value === true
        win.setAlwaysOnTop(next, 'floating')
        dock.raise()
        return changed()
      },
      setDimmed(value) { settings.dimmed = value === true; return changed() },
      setTouchLocked(value) {
        settings.touchLocked = value === true
        dock.setChatSuspended('touch-locked', settings.touchLocked)
        return changed()
      },
      setUiScale(scale) {
        const nextScale = clampUiScale(scale)
        const cur = settingsStore.get()
        settingsStore.save({
          ...cur,
          dock: { ...cur.dock, autoUiScale: false, uiScale: nextScale }
        })
        syncScale()
        return changed()
      },
      setAutoUiScale(enabled) {
        const cur = settingsStore.get()
        settingsStore.save({
          ...cur,
          dock: { ...cur.dock, autoUiScale: enabled === true }
        })
        syncScale()
        return changed()
      },
      quit() {
        setImmediate(() => app.quit())
      }
    },
    dock: {
      getState: () => dock.getState(),
      setMode: mode => dock.setMode(mode),
      setAutoSnapQq: enabled => dock.setAutoSnapQq(enabled),
      setQqDualMode: enabled => dock.setQqDualMode(enabled),
      setQqDualSplit: split => dock.setQqDualSplit(split),
      updateSlotRect: rect => dock.updateSlotRect(rect),
      updateSecondarySlotRect: rect => dock.updateSecondarySlotRect(rect),
      updateAgentSlotRect: rect => dock.updateAgentSlotRect(rect),
      updateChatSlotRect: rect => dock.updateChatSlotRect(rect),
      discover: kind => dock.discover(kind),
      attach: (kind, hwnd) => dock.attach(kind, hwnd),
      attachSecondaryQq: hwnd => dock.attachSecondaryQq(hwnd),
      attachAgent: hwnd => dock.attachAgent(hwnd),
      attachChat: hwnd => dock.attachChat(hwnd),
      release: () => dock.release(),
      releaseSecondaryQq: () => dock.releaseSecondaryQq(),
      swapQqSlots: () => dock.swapQqSlots(),
      showQq: hwnd => dock.showQq(hwnd),
      releaseAgent: () => dock.releaseAgent(),
      collapseAgent: () => dock.collapseAgent(),
      releaseChat: () => dock.releaseChat(),
      setChatSuspended: (reason, suspended) => {
        // 渲染层不能撤销主进程管理的暂停条件。
        if (['agent-overlay', 'layout-tier', 'chat-slot', 'touch-locked', 'workbench-hidden', 'workbench-minimized'].includes(reason)) {
          return dock.getState()
        }
        return dock.setChatSuspended(reason, suspended)
      },
      launchGemini: () => dock.launchGemini(),
      restore: () => dock.restore()
    },
    chat: {
      getState: () => chat.getState(),
      setMode: mode => chat.setMode(mode),
      setActiveProfile: id => chat.setActiveProfile(id),
      setActiveWeb: id => chat.setActiveWeb(id),
      saveProfile: profile => chat.saveProfile(profile),
      deleteProfile: id => chat.deleteProfile(id),
      setKey: (id, key) => chat.setKey(id, key),
      clearKey: id => chat.clearKey(id),
      testConnection: id => chat.testConnection(id),
      send: request => chat.send(request),
      cancel: id => chat.cancel(id),
      openExternal: url => chat.openExternal(url)
    },
    metrics: { getLatest: () => metrics.getLatest() },
    agents: {
      list: () => agents.list(), focus: id => agents.focus(id),
      async openLink(url) {
        if (!webUrl(url)) throw new Error('仅允许打开 HTTP 或 HTTPS 链接')
        await shell.openExternal(new URL(url).href)
      }
    },
    home: {
      getState: () => home.getState(),
      refresh: () => home.refresh(),
      saveTiles: tiles => home.saveTiles(tiles),
      execute: command => home.execute(command),
      configureHa: config => {
        const next = settingsStore.get()
        settingsStore.save({
          ...next,
          smartHome: { ...next.smartHome, provider: 'homeassistant', haUrl: config.url }
        })
        return home.configureHa(config)
      },
      clearHaToken: () => home.clearHaToken(),
      switchProvider: provider => {
        const next = settingsStore.get()
        settingsStore.save({
          ...next,
          smartHome: { ...next.smartHome, provider }
        })
        return home.switchProvider(provider)
      }
    },
    settings: {
      get: () => settingsStore.get(),
      save: prefs => {
        const saved = settingsStore.save(prefs)
        if (saved.dock.layoutOverride !== layout.layoutOverride) layout = syncLayout()
        syncScale()
        agents.reconfigureWebhook(saved.agent.webhookEnabled, saved.agent.webhookPort)
        dock.setAutoSnapQq(saved.dock.autoSnapQq)
        shortcuts = dock.registerShortcuts(saved.dock)
        changed()
        return saved
      }
    },
    apps: {
      list: () => launcher.list(),
      save: items => launcher.save(items),
      launch: id => launcher.launch(id),
      browseFile: () => launcher.browseFile(),
      discoverShortcuts: () => launcher.discoverShortcuts()
    },
    agentApps: {
      list: () => launcher.listAgents(),
      save: items => launcher.saveAgents(items),
      launch: id => launcher.launchAgent(id)
    },
    media: { send: command => ({ ok: sendMediaKey(command) }) }
  }
  const routes = {
    [IPC.SHELL_GET_STATE]: handlers.shell.getState,
    [IPC.SHELL_SET_DISPLAY]: handlers.shell.setDisplay,
    [IPC.SHELL_SET_FIT_MODE]: handlers.shell.setFitMode,
    [IPC.SHELL_SET_ALWAYS_ON_TOP]: handlers.shell.setAlwaysOnTop,
    [IPC.SHELL_SET_DIMMED]: handlers.shell.setDimmed,
    [IPC.SHELL_SET_TOUCH_LOCKED]: handlers.shell.setTouchLocked,
    [IPC.SHELL_SET_UI_SCALE]: handlers.shell.setUiScale,
    [IPC.SHELL_SET_AUTO_UI_SCALE]: handlers.shell.setAutoUiScale,
    [IPC.SHELL_QUIT]: handlers.shell.quit,
    [IPC.DOCK_GET_STATE]: handlers.dock.getState,
    [IPC.DOCK_SET_MODE]: handlers.dock.setMode,
    [IPC.DOCK_SET_AUTO_SNAP_QQ]: handlers.dock.setAutoSnapQq,
    [IPC.DOCK_SET_QQ_DUAL_MODE]: handlers.dock.setQqDualMode,
    [IPC.DOCK_SET_QQ_DUAL_SPLIT]: handlers.dock.setQqDualSplit,
    [IPC.DOCK_UPDATE_SLOT_RECT]: handlers.dock.updateSlotRect,
    [IPC.DOCK_UPDATE_SECONDARY_SLOT_RECT]: handlers.dock.updateSecondarySlotRect,
    [IPC.DOCK_UPDATE_AGENT_SLOT_RECT]: handlers.dock.updateAgentSlotRect,
    [IPC.DOCK_UPDATE_CHAT_SLOT_RECT]: handlers.dock.updateChatSlotRect,
    [IPC.DOCK_DISCOVER]: handlers.dock.discover,
    [IPC.DOCK_ATTACH]: handlers.dock.attach,
    [IPC.DOCK_ATTACH_SECONDARY_QQ]: handlers.dock.attachSecondaryQq,
    [IPC.DOCK_ATTACH_AGENT]: handlers.dock.attachAgent,
    [IPC.DOCK_ATTACH_CHAT]: handlers.dock.attachChat,
    [IPC.DOCK_RELEASE]: handlers.dock.release,
    [IPC.DOCK_RELEASE_SECONDARY_QQ]: handlers.dock.releaseSecondaryQq,
    [IPC.DOCK_SWAP_QQ_SLOTS]: handlers.dock.swapQqSlots,
    [IPC.DOCK_SHOW_QQ]: handlers.dock.showQq,
    [IPC.DOCK_RELEASE_AGENT]: handlers.dock.releaseAgent,
    [IPC.DOCK_COLLAPSE_AGENT]: handlers.dock.collapseAgent,
    [IPC.DOCK_RELEASE_CHAT]: handlers.dock.releaseChat,
    [IPC.DOCK_SET_CHAT_SUSPENDED]: handlers.dock.setChatSuspended,
    [IPC.DOCK_LAUNCH_GEMINI]: handlers.dock.launchGemini,
    [IPC.DOCK_RESTORE]: handlers.dock.restore,
    [IPC.CHAT_GET_STATE]: handlers.chat.getState,
    [IPC.CHAT_SET_MODE]: handlers.chat.setMode,
    [IPC.CHAT_SET_ACTIVE_PROFILE]: handlers.chat.setActiveProfile,
    [IPC.CHAT_SET_ACTIVE_WEB]: handlers.chat.setActiveWeb,
    [IPC.CHAT_SAVE_PROFILE]: handlers.chat.saveProfile,
    [IPC.CHAT_DELETE_PROFILE]: handlers.chat.deleteProfile,
    [IPC.CHAT_SET_KEY]: handlers.chat.setKey,
    [IPC.CHAT_CLEAR_KEY]: handlers.chat.clearKey,
    [IPC.CHAT_TEST_CONNECTION]: handlers.chat.testConnection,
    [IPC.CHAT_SEND]: handlers.chat.send,
    [IPC.CHAT_CANCEL]: handlers.chat.cancel,
    [IPC.CHAT_OPEN_EXTERNAL]: handlers.chat.openExternal,
    [IPC.METRICS_GET_LATEST]: handlers.metrics.getLatest,
    [IPC.AGENTS_LIST]: handlers.agents.list,
    [IPC.AGENTS_FOCUS]: handlers.agents.focus,
    [IPC.AGENTS_OPEN_LINK]: handlers.agents.openLink,
    [IPC.HOME_GET_STATE]: handlers.home.getState,
    [IPC.HOME_REFRESH]: handlers.home.refresh,
    [IPC.HOME_SAVE_TILES]: handlers.home.saveTiles,
    [IPC.HOME_EXECUTE]: handlers.home.execute,
    [IPC.HOME_CONFIGURE_HA]: handlers.home.configureHa,
    [IPC.HOME_CLEAR_HA_TOKEN]: handlers.home.clearHaToken,
    [IPC.HOME_SWITCH_PROVIDER]: handlers.home.switchProvider,
    [IPC.SETTINGS_GET]: handlers.settings.get,
    [IPC.SETTINGS_SAVE]: handlers.settings.save,
    [IPC.APPS_LIST]: handlers.apps.list,
    [IPC.APPS_SAVE]: handlers.apps.save,
    [IPC.APPS_LAUNCH]: handlers.apps.launch,
    [IPC.APPS_BROWSE]: handlers.apps.browseFile,
    [IPC.APPS_DISCOVER]: handlers.apps.discoverShortcuts,
    [IPC.AGENT_APPS_LIST]: handlers.agentApps.list,
    [IPC.AGENT_APPS_SAVE]: handlers.agentApps.save,
    [IPC.AGENT_APPS_LAUNCH]: handlers.agentApps.launch,
    [IPC.MEDIA_COMMAND]: handlers.media.send
  } satisfies Record<Request, (...args: never[]) => unknown>
  const expected = new URL(rendererUrl)
  for (const [channel, handler] of Object.entries(routes)) {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
        throw new Error('拒绝非主页面请求')
      }
      const sender = new URL(event.senderFrame.url)
      if (sender.origin !== expected.origin || sender.protocol !== expected.protocol ||
        (!devUrl && sender.pathname.toLowerCase() !== expected.pathname.toLowerCase())) throw new Error('页面来源不匹配')
      return Reflect.apply(handler, undefined, args)
    })
  }

  tray = new Tray(trayIcon())
  tray.on('double-click', () => win.show())
  updateTray()
  screen.on('display-added', fit)
  screen.on('display-removed', fit)
  screen.on('display-metrics-changed', fit)
  const keepDockedOnTop = (): void => {
    dock.raise()
    setTimeout(() => dock.raise(), 40)
  }
  win.on('focus', keepDockedOnTop)
  win.on('hide', () => dock.setChatSuspended('workbench-hidden', true))
  win.on('minimize', () => dock.setChatSuspended('workbench-minimized', true))
  win.on('show', () => {
    dock.setChatSuspended('workbench-hidden', false)
    keepDockedOnTop()
  })
  win.on('restore', () => {
    void dock.realign()
    dock.setChatSuspended('workbench-minimized', false)
  })
  win.on('moved', () => { void dock.realign() })
  if (process.platform === 'win32') {
    // Re-stack docked window immediately even on repeat clicks when workbench is already focused.
    win.hookWindowMessage(0x0021, keepDockedOnTop) // WM_MOUSEACTIVATE
  }
  win.once('ready-to-show', () => {
    win.setBounds(display.bounds)
    win.setAlwaysOnTop(true, 'floating')
    win.showInactive()
    changed()
  })
  win.webContents.on('did-finish-load', () => {
    changed()
  })
  // Restore synchronously before Electron tears down the window or native services.
  let closing = false
  function cleanup(): void {
    if (closing) return
    closing = true
    screen.off('display-added', fit)
    screen.off('display-removed', fit)
    screen.off('display-metrics-changed', fit)
    globalShortcut.unregisterAll()
    chat.dispose()
    qqIsland?.dispose()
    dock.dispose()
    metrics.stop()
    agents.stop()
    home.stop()
    tray?.destroy()
  }
  app.on('before-quit', cleanup)
  win.on('close', cleanup)
  win.on('closed', () => { cleanup(); main = undefined })
  metrics.start()
  agents.start({
    webhookEnabled: initialPrefs.agent.webhookEnabled,
    webhookPort: initialPrefs.agent.webhookPort
  })
  void home.refresh()
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(rendererFile)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => main?.show())
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(start)
}
