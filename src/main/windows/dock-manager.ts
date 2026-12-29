import { globalShortcut, screen, type BrowserWindow } from 'electron'
import type {
  DipRect,
  DockResult,
  DockState,
  DockTargetKind,
  PhysicalRect,
  ShellState,
  WindowCandidate
} from '../../shared/contracts'
import type { LayoutProfile } from '../../shared/layout'
import { dipSlotToPhysicalRect } from '../display/display-service'
import { readJson, writeJson } from '../storage'
import * as win32 from './win32'

interface WindowSnapshot {
  hwnd: string
  pid: number
  executable: string
  placement: win32.WindowPlacement
  originalRectPx: PhysicalRect
  wasTopMost: boolean
}

type Slot = 'right' | 'agent'
interface Overflow {
  action: 'warn' | 'detached'
  message: string
}

const file = 'dock-snapshot.json'
const pipTitle = /画中画|picture[\s-]+in[\s-]+picture/i
const browsers = /^(chrome|msedge|firefox|brave|arc)\.exe$/i
const agentPattern = /\b(t3[\s-]*code|antigravity|codex|claude|dsh|cursor|windsurf|trae|kiro|opencode)\b/i
const label = { qq: 'QQ', pip: '画中画', agent: 'AI Agent' } as const
const modeFor = { qq: 'qq', pip: 'video' } as const

function kindOf(w: WindowCandidate): DockTargetKind | null {
  if (!w.isVisible || w.pid === process.pid) return null
  if (w.title.includes('副屏助手')) return null
  let { x, y, width, height } = w.rectPx
  if (w.isMinimized) {
    const rect = win32.getWindowPlacement(w.hwnd)?.rcNormalPosition
    if (!rect) return null
    x = rect.left
    y = rect.top
    width = rect.right - x
    height = rect.bottom - y
  }
  if (/^qq\.exe$/i.test(w.executable)) {
    return w.title && width >= 260 && height >= 180 ? 'qq' : null
  }
  if (browsers.test(w.executable) && (w.isTopMost || pipTitle.test(w.title))) {
    const display = screen.getDisplayNearestPoint(
      screen.screenToDipPoint({
        x: Math.round(x + width / 2),
        y: Math.round(y + height / 2)
      })
    )
    const area = display.bounds.width * display.bounds.height * display.scaleFactor ** 2
    if (width >= 120 && height >= 70 && width * height < area * 0.6) return 'pip'
  }
  if (w.title && (agentPattern.test(w.executable) || agentPattern.test(w.title))) {
    return width >= 280 && height >= 200 ? 'agent' : null
  }
  return null
}

function priority(w: WindowCandidate): number {
  if (w.kind === 'pip') return Number(pipTitle.test(w.title)) * 2 + Number(w.isTopMost)
  if (w.kind === 'agent') return Number(/t3[\s-]*code/i.test(w.executable)) * 2 + Number(!w.isMinimized)
  return (
    Number(/^(nt)?qq$/i.test(w.title)) * 2 +
    Number(!w.isMinimized) -
    Number(/设置|文件管理|图片查看|消息管理|更新|登录/.test(w.title)) * 4
  )
}

function sameRect(a: DipRect | PhysicalRect | null, b: DipRect | PhysicalRect): boolean {
  return (
    !!a &&
    a.kind === b.kind &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  )
}

export class DockManager {
  private snapshots = new Map<string, WindowSnapshot>()
  private promotedPopups = new Map<string, number>() // hwnd -> pid for QQ/Agent child popups (image viewer, chat history, etc.)
  private rightRevision = 0
  private agentRevision = 0
  private followTimer?: NodeJS.Timeout
  private lastRightFrame: PhysicalRect | null = null
  private lastAgentFrame: PhysicalRect | null = null
  private lastAgentHwnd: string | null = null
  private userReleasedQq = false
  private profile?: LayoutProfile
  private displacedRight: { kind: 'qq' | 'pip'; hwnd: string } | null = null
  private overflow: Partial<Record<Slot, Overflow>> = {}
  private state: DockState = {
    mode: 'qq',
    attachedKind: null,
    attachedWindow: null,
    agentWindow: null,
    hasSnapshot: false,
    slotRectDip: null,
    agentSlotRectDip: null,
    autoSnapQq: true,
    overflowAction: 'none',
    lastMessage: null,
    lastError: null,
    sizeWarning: null
  }

  constructor(
    private win: BrowserWindow,
    private publish: (state: DockState) => void
  ) {
    const saved = readJson<WindowSnapshot[]>(file, [])
    if (Array.isArray(saved)) {
      for (const s of saved) {
        if (s?.hwnd && s.pid && s.placement?.length === 44 && s.originalRectPx?.kind === 'physical') {
          this.snapshots.set(s.hwnd, s)
        }
      }
    }
    if (this.snapshots.size) {
      this.state.hasSnapshot = true
      this.state.lastMessage = '上次会话留有窗口快照，可选择恢复原位'
    }
  }

  getState(): DockState {
    return this.state
  }

  private get replacePrimary(): boolean {
    return this.profile?.agentExpandMode === 'replace-primary-slot'
  }

  private get agentSlot(): DipRect | null {
    return this.replacePrimary ? this.state.slotRectDip : this.state.agentSlotRectDip
  }

  private get agentOccupiesPrimary(): boolean {
    return !!this.state.agentWindow && (this.replacePrimary || !this.agentSlot)
  }

  setLayoutProfile(profile: LayoutProfile): void {
    const wasReplacing = this.replacePrimary
    this.profile = profile
    if (this.state.agentWindow && wasReplacing !== this.replacePrimary) {
      // Invalidate the old move even if the renderer hasn't measured the new slot yet.
      ++this.agentRevision
      this.lastAgentFrame = null
      if (this.replacePrimary) this.displaceRight()
      else if (this.agentSlot) this.resumeDisplacedRight()
      this.update({})
    }
    // Display origin or DPI may have changed even with identical DIP dimensions.
    void this.realign()
  }

  private getWorkbenchHwnd(): string | null {
    if (this.win.isDestroyed()) return null
    const buf = this.win.getNativeWindowHandle()
    if (buf.length >= 8) return buf.readBigUInt64LE(0).toString()
    if (buf.length >= 4) return buf.readUInt32LE(0).toString()
    return null
  }

  private update(patch: Partial<DockState>): DockState {
    // Both moves can finish independently. A successful move must not hide the other slot's error.
    const { right, agent } = this.overflow
    const issue = agent?.action === 'detached' ? agent : right ?? agent
    this.state = {
      ...this.state,
      lastMessage: null,
      lastError: issue?.action === 'detached' ? issue.message : null,
      ...patch,
      overflowAction: issue?.action ?? 'none',
      sizeWarning: issue?.message ?? null,
      hasSnapshot: !!this.snapshots.size
    }
    this.publish(this.state)
    return this.state
  }

  private ensureFollowTimer(): void {
    const active = Boolean(this.state.attachedWindow || this.state.agentWindow)
    if (active && !this.followTimer) {
      this.followTimer = setInterval(() => this.follow(), 200)
    } else if (!active && this.followTimer) {
      clearInterval(this.followTimer)
      this.followTimer = undefined
    }
  }

  private clearPromotedPopups(onlyExe?: string): void {
    for (const [hwnd, pid] of Array.from(this.promotedPopups.entries())) {
      if (win32.windowPid(hwnd) === pid) {
        if (onlyExe) {
          const w = win32.enumTopLevelWindows(false).find(c => c.hwnd === hwnd)
          if (w && w.executable.toLowerCase() !== onlyExe.toLowerCase()) continue
        }
        win32.raiseWindow(hwnd, false)
      }
      this.promotedPopups.delete(hwnd)
    }
  }

  private collectAuxiliaryPopups(): string[] {
    const topMost = this.win.isAlwaysOnTop()
    if (!topMost) return []
    const qqDocked = this.state.attachedKind === 'qq' ? this.state.attachedWindow : null
    const agentDocked = this.state.agentWindow
    if (!qqDocked && !agentDocked) return []

    const dockedHwnds = new Set<string>()
    if (this.state.attachedWindow) dockedHwnds.add(this.state.attachedWindow.hwnd)
    if (agentDocked) dockedHwnds.add(agentDocked.hwnd)

    const livePopups: string[] = []
    const seen = new Set<string>()
    for (const w of win32.enumTopLevelWindows(true)) {
      if (w.pid === process.pid || dockedHwnds.has(w.hwnd) || w.isMinimized) continue
      if (w.rectPx.width < 100 || w.rectPx.height < 80) continue
      const isQqPopup = Boolean(qqDocked && /^qq\.exe$/i.test(w.executable))
      const isAgentPopup = Boolean(agentDocked && w.pid === agentDocked.pid)
      if (!isQqPopup && !isAgentPopup) continue
      seen.add(w.hwnd)
      livePopups.push(w.hwnd)
      if (!this.promotedPopups.has(w.hwnd)) {
        this.promotedPopups.set(w.hwnd, w.pid)
        if (!w.isTopMost) {
          win32.raiseWindow(w.hwnd, true)
        }
      }
    }

    // Prune closed or hidden popups from tracking map
    for (const hwnd of Array.from(this.promotedPopups.keys())) {
      if (!seen.has(hwnd)) this.promotedPopups.delete(hwnd)
    }

    return livePopups
  }

  discover(kind?: DockTargetKind): WindowCandidate[] {
    const result: WindowCandidate[] = []
    for (const w of win32.enumTopLevelWindows(true)) {
      const actual = kindOf(w)
      if (actual && (!kind || actual === kind)) result.push({ ...w, kind: actual })
    }
    return result.sort((a, b) => priority(b) - priority(a))
  }

  private persist(): boolean {
    try {
      writeJson(file, Array.from(this.snapshots.values()))
      return true
    } catch {
      return false
    }
  }

  private saveSnapshot(w: WindowCandidate): boolean {
    const old = this.snapshots.get(w.hwnd)
    if (old && old.pid === w.pid && old.executable === w.executable) return true
    const placement = win32.getWindowPlacement(w.hwnd)
    if (!placement) return false
    this.snapshots.set(w.hwnd, {
      hwnd: w.hwnd,
      pid: w.pid,
      executable: w.executable,
      placement,
      originalRectPx: w.rectPx,
      wasTopMost: w.isTopMost
    })
    if (!this.persist()) {
      this.snapshots.delete(w.hwnd)
      return false
    }
    return true
  }

  private restoreSingleWindow(hwnd: string, minimizeFallback = false): boolean {
    const s = this.snapshots.get(hwnd)
    if (!s || win32.windowPid(hwnd) !== s.pid) {
      this.snapshots.delete(hwnd)
      this.persist()
      return false
    }
    const ok = win32.setWindowPlacement(hwnd, s.placement) && win32.raiseWindow(hwnd, s.wasTopMost)
    if (ok) {
      this.snapshots.delete(hwnd)
      this.persist()
      return true
    }
    if (minimizeFallback) return win32.minimizeWindow(hwnd)
    return false
  }

  private displaceRight(): void {
    const { attachedKind: kind, attachedWindow: w } = this.state
    if (!kind || !w) return
    this.displacedRight = { kind, hwnd: w.hwnd }
    this.detachRight(true)
  }

  private resumeDisplacedRight(): boolean {
    const displaced = this.displacedRight
    if (!displaced || this.state.attachedWindow) return false
    this.displacedRight = null
    const { kind, hwnd } = displaced
    const snapshot = this.snapshots.get(hwnd)
    if (!snapshot || win32.windowPid(hwnd) !== snapshot.pid) {
      this.snapshots.delete(hwnd)
      this.persist()
      return false
    }
    // A minimized PiP may no longer match discovery's size or topmost filters.
    const w = win32.enumTopLevelWindows().find(c => c.hwnd === hwnd && c.pid === snapshot.pid)
    if (!w || w.executable !== snapshot.executable) return false
    this.state = { ...this.state, attachedKind: kind, attachedWindow: { ...w, kind } }
    this.ensureFollowTimer()
    return true
  }

  private detachRight(minimize: boolean): string {
    ++this.rightRevision
    delete this.overflow.right
    this.lastRightFrame = null
    const w = this.state.attachedWindow
    const title = this.state.attachedKind ? label[this.state.attachedKind] : '窗口'
    this.state = { ...this.state, attachedWindow: null, attachedKind: null }
    if (w && win32.windowPid(w.hwnd) === w.pid) {
      const original = this.snapshots.get(w.hwnd)
      if (original) win32.raiseWindow(w.hwnd, original.wasTopMost)
      if (/^qq\.exe$/i.test(w.executable)) this.clearPromotedPopups('qq.exe')
      if (minimize && win32.minimizeWindow(w.hwnd)) {
        this.ensureFollowTimer()
        return title + ' 已最小化并解锁'
      }
    }
    this.ensureFollowTimer()
    return title + ' 已解锁，可自由拖动'
  }

  private detachAgent(action: 'release' | 'collapse'): string {
    ++this.agentRevision
    delete this.overflow.agent
    this.lastAgentFrame = null
    const w = this.state.agentWindow
    this.state = { ...this.state, agentWindow: null }
    if (w && win32.windowPid(w.hwnd) === w.pid) {
      if (action === 'collapse') {
        const restored = this.restoreSingleWindow(w.hwnd, true)
        this.ensureFollowTimer()
        return restored ? `${w.title} 已收起并返回原屏` : `${w.title} 已最小化收起`
      }
      const original = this.snapshots.get(w.hwnd)
      if (original) win32.raiseWindow(w.hwnd, original.wasTopMost)
    }
    this.ensureFollowTimer()
    return 'AI Agent 窗口已解锁'
  }

  private finishAgent(action: 'release' | 'collapse'): string {
    const message = this.detachAgent(action)
    if (this.resumeDisplacedRight()) void this.realignRight()
    return message
  }

  release(): DockState {
    if (this.state.attachedKind === 'qq') this.userReleasedQq = true
    return this.update({ lastMessage: this.detachRight(false) })
  }

  releaseAgent(): DockState {
    return this.update({ lastMessage: this.finishAgent('release') })
  }

  collapseAgent(): DockState {
    return this.update({ lastMessage: this.finishAgent('collapse') })
  }

  setAutoSnapQq(enabled: boolean): DockState {
    const next = Boolean(enabled)
    if (next) this.userReleasedQq = false
    const state = this.update({
      autoSnapQq: next,
      lastMessage: next ? '已开启 QQ 自动吸附' : '已关闭 QQ 自动吸附'
    })
    if (next && this.state.mode === 'qq' && !this.state.attachedWindow && this.state.slotRectDip) {
      void this.tryAutoSnapQq()
    }
    return state
  }

  private async tryAutoSnapQq(): Promise<void> {
    if (!this.state.autoSnapQq || this.userReleasedQq) return
    if (this.agentOccupiesPrimary) return
    if (this.state.mode !== 'qq' || this.state.attachedWindow || !this.state.slotRectDip) return
    const candidate = this.discover('qq')[0]
    if (!candidate) return
    await this.attach('qq', candidate.hwnd)
  }

  setMode(mode: DockState['mode']): DockState {
    if (mode !== 'qq' && mode !== 'video') throw new Error('无效窗口模式')
    if (this.state.mode === mode) return this.state
    if (this.agentOccupiesPrimary) {
      return this.update({ lastError: '请先收起占用主槽位的 AI Agent 窗口' })
    }
    const message = this.state.attachedWindow ? this.detachRight(true) : null
    const next = this.update({ mode, lastMessage: message })
    if (mode === 'qq' && this.state.autoSnapQq && !this.userReleasedQq) {
      setTimeout(() => void this.tryAutoSnapQq(), 80)
    }
    return next
  }

  updateSlotRect(rect: DipRect): void {
    if (
      rect?.kind !== 'dip' ||
      ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
      rect.width < 1 ||
      rect.height < 1 ||
      rect.x < 0 ||
      rect.y < 0 ||
      rect.x + rect.width > 32768 ||
      rect.y + rect.height > 32768
    ) {
      return
    }
    const hadRect = Boolean(this.state.slotRectDip)
    if (sameRect(this.state.slotRectDip, rect)) return
    this.update({ slotRectDip: rect })
    if (this.replacePrimary && this.state.agentWindow) {
      void this.realignAgent()
    } else if (this.state.attachedWindow) {
      void this.realignRight()
    } else if (!hadRect && this.state.mode === 'qq' && this.state.autoSnapQq && !this.userReleasedQq) {
      void this.tryAutoSnapQq()
    }
  }

  updateAgentSlotRect(rect: DipRect): void {
    if (
      rect?.kind !== 'dip' ||
      ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
      rect.width < 1 ||
      rect.height < 1 ||
      rect.x < 0 ||
      rect.y < 0 ||
      rect.x + rect.width > 32768 ||
      rect.y + rect.height > 32768
    ) {
      return
    }
    if (sameRect(this.state.agentSlotRectDip, rect)) return
    if (!this.replacePrimary && this.resumeDisplacedRight()) void this.realignRight()
    this.update({ agentSlotRectDip: rect })
    if (!this.replacePrimary && this.state.agentWindow) {
      void this.realignAgent()
    }
  }

  raise(): void {
    const activeHwnds: string[] = []
    const popups = this.collectAuxiliaryPopups()
    for (const p of popups) activeHwnds.push(p)
    if (this.state.agentWindow && win32.windowPid(this.state.agentWindow.hwnd) === this.state.agentWindow.pid) {
      activeHwnds.push(this.state.agentWindow.hwnd)
    }
    if (
      this.state.attachedWindow &&
      win32.windowPid(this.state.attachedWindow.hwnd) === this.state.attachedWindow.pid
    ) {
      activeHwnds.push(this.state.attachedWindow.hwnd)
    }
    if (!activeHwnds.length) return
    const topMost = this.win.isAlwaysOnTop()
    const wbHwnd = this.getWorkbenchHwnd()
    if (wbHwnd) {
      win32.stackMultipleAbove(activeHwnds, wbHwnd, topMost)
    } else {
      for (const h of activeHwnds) win32.raiseWindow(h, topMost)
    }
  }

  private follow(): void {
    if (this.win.isDestroyed() || this.win.isMinimized() || !this.win.isVisible()) return
    const wbHwnd = this.getWorkbenchHwnd()
    let needsRaise = false

    // Promote newly opened QQ / Agent auxiliary popups (image viewer, chat history, dialogs)
    // so they appear cleanly above the TopMost workbench.
    const popups = this.collectAuxiliaryPopups()
    if (wbHwnd && popups.some(p => !win32.isWindowAbove(p, wbHwnd))) {
      needsRaise = true
    }

    const rw = this.state.attachedWindow
    if (rw) {
      if (win32.windowPid(rw.hwnd) !== rw.pid) {
        this.detachRight(false)
        this.snapshots.delete(rw.hwnd)
        this.persist()
        this.update({ lastError: '右侧吸附窗口已关闭' })
      } else if (this.lastRightFrame && !win32.isMinimized(rw.hwnd)) {
        if (wbHwnd && !win32.isWindowAbove(rw.hwnd, wbHwnd)) needsRaise = true
        const frame = win32.getExtendedFrameBounds(rw.hwnd) ?? win32.getWindowRect(rw.hwnd)
        if (frame && !sameRect(this.lastRightFrame, frame)) void this.realignRight()
      }
    }

    const aw = this.state.agentWindow
    if (aw) {
      if (win32.windowPid(aw.hwnd) !== aw.pid) {
        this.finishAgent('release')
        this.snapshots.delete(aw.hwnd)
        this.persist()
        this.update({ lastError: 'AI Agent 窗口已关闭' })
      } else if (this.lastAgentFrame && !win32.isMinimized(aw.hwnd)) {
        if (wbHwnd && !win32.isWindowAbove(aw.hwnd, wbHwnd)) needsRaise = true
        const frame = win32.getExtendedFrameBounds(aw.hwnd) ?? win32.getWindowRect(aw.hwnd)
        if (frame && !sameRect(this.lastAgentFrame, frame)) void this.realignAgent()
      }
    }

    if (needsRaise) this.raise()
  }

  async realign(): Promise<void> {
    await Promise.all([this.realignRight(), this.realignAgent()])
  }

  private resetOverflowForAttach(slot: Slot): void {
    delete this.overflow[slot]
    // A new attachment dismisses previous detach notices, but not live warnings.
    const other = slot === 'right' ? 'agent' : 'right'
    if (this.overflow[other]?.action === 'detached') delete this.overflow[other]
  }

  private checkOverflow(slot: Slot, w: WindowCandidate, frame: PhysicalRect, target: PhysicalRect): boolean {
    const extraW = frame.width - target.width
    const extraH = frame.height - target.height
    if (extraW <= 16 && extraH <= 16) {
      delete this.overflow[slot]
      return true
    }
    const title = w.kind === 'other' ? '窗口' : label[w.kind]
    const detail = [extraW > 16 && `宽度超出 ${extraW} 像素`, extraH > 16 && `高度超出 ${extraH} 像素`]
      .filter(Boolean).join('，')
    const reason = `${title} 实测最小尺寸 ${frame.width}×${frame.height} 像素超出当前槽位 ${target.width}×${target.height} 像素（${detail}）`
    if (extraW <= 220 && extraH <= 220) {
      this.overflow[slot] = { action: 'warn', message: reason + '，已保留吸附，请增大槽位或解锁窗口' }
      return true
    }

    if (slot === 'agent') this.detachAgent('release')
    else this.detachRight(false)
    let message = reason + '，已自动取消吸附'
    if (this.restoreSingleWindow(w.hwnd)) {
      message += '并恢复原位'
    } else if (win32.windowPid(w.hwnd) === w.pid && win32.minimizeWindow(w.hwnd)) {
      message += '，未能恢复原位，已暂时最小化并保留快照'
    } else {
      message += '，未能恢复原位，请检查窗口状态及权限'
    }
    this.overflow[slot] = { action: 'detached', message }
    if (slot === 'agent' && this.resumeDisplacedRight()) void this.realignRight()
    this.update({ lastError: message })
    return false
  }

  async realignRight(): Promise<void> {
    const { attachedWindow: w, slotRectDip: slot } = this.state
    if (!w || !slot || this.win.isDestroyed() || this.win.isMinimized()) return
    const revision = ++this.rightRevision
    const valid = () => revision === this.rightRevision && win32.windowPid(w.hwnd) === w.pid
    this.lastRightFrame = null
    if (!valid()) return
    const target = dipSlotToPhysicalRect(this.win, slot)
    const topMost = this.win.isAlwaysOnTop() || !!this.snapshots.get(w.hwnd)?.wasTopMost
    const frame = await win32.moveWindowPhysical(w.hwnd, target, {
      noActivate: true,
      topMost,
      valid
    })
    if (revision !== this.rightRevision) return
    if (!frame) {
      this.detachRight(false)
      this.update({ lastError: '窗口已失效或无法移动，请检查窗口权限' })
      return
    }
    if (!this.checkOverflow('right', w, frame, target)) return
    this.raise()
    this.lastRightFrame = frame
    this.update({
      attachedWindow: { ...w, rectPx: win32.getWindowRect(w.hwnd) ?? frame, isMinimized: false }
    })
  }

  async realignAgent(): Promise<void> {
    const w = this.state.agentWindow
    const slot = this.agentSlot
    if (!w || !slot || this.win.isDestroyed() || this.win.isMinimized()) return
    const revision = ++this.agentRevision
    const valid = () => revision === this.agentRevision && win32.windowPid(w.hwnd) === w.pid
    this.lastAgentFrame = null
    if (!valid()) return
    const target = dipSlotToPhysicalRect(this.win, slot)
    const topMost = this.win.isAlwaysOnTop() || !!this.snapshots.get(w.hwnd)?.wasTopMost
    const frame = await win32.moveWindowPhysical(w.hwnd, target, {
      noActivate: false,
      topMost,
      valid
    })
    if (revision !== this.agentRevision) return
    if (!frame) {
      this.finishAgent('release')
      this.update({ lastError: 'AI Agent 窗口已失效或无法移动' })
      return
    }
    if (!this.checkOverflow('agent', w, frame, target)) return
    this.raise()
    this.lastAgentFrame = frame
    this.update({
      agentWindow: { ...w, rectPx: win32.getWindowRect(w.hwnd) ?? frame, isMinimized: false }
    })
  }

  async attach(kind: 'qq' | 'pip', hwnd?: string): Promise<DockResult> {
    const fail = (error: string): DockResult => ({
      ok: false,
      state: this.update({ lastError: error }),
      error
    })
    if (kind !== 'qq' && kind !== 'pip') return fail('无效窗口类型')
    if (this.agentOccupiesPrimary) return fail('请先收起占用主槽位的 AI Agent 窗口')
    if (kind === 'qq') this.userReleasedQq = false
    if (this.state.mode !== modeFor[kind]) {
      this.setMode(modeFor[kind])
    }
    if (!this.state.slotRectDip) return fail('等待界面报告槽位大小，请稍后再试')
    const candidate = this.discover(kind).find(w => hwnd === undefined || w.hwnd === hwnd)
    if (!candidate) return fail(kind === 'qq' ? '请先打开 QQ 聊天窗口' : '请先打开浏览器画中画窗口')
    const w = candidate
    if (this.state.agentWindow?.hwnd === w.hwnd) return fail('该窗口已在 AI Agent 区域展开')
    if (win32.windowPid(w.hwnd) !== w.pid) return fail('窗口已失效')
    if (!this.saveSnapshot(w)) return fail('无法保存恢复快照，已取消吸附')
    if (this.state.attachedWindow && this.state.attachedWindow.hwnd !== w.hwnd) {
      this.detachRight(true)
    }
    this.resetOverflowForAttach('right')
    this.update({ attachedKind: kind, attachedWindow: w, lastMessage: label[kind] + ' 已吸附' })
    this.ensureFollowTimer()
    await this.realignRight()
    if (this.state.attachedWindow?.hwnd !== w.hwnd) {
      return { ok: false, state: this.state, error: this.state.lastError ?? '吸附已取消' }
    }
    return { ok: true, state: this.state, warning: this.overflow.right?.message }
  }

  async attachAgent(hwnd: string): Promise<DockResult> {
    const fail = (error: string): DockResult => ({
      ok: false,
      state: this.update({ lastError: error }),
      error
    })
    if (!this.agentSlot) return fail('等待界面报告 AI Agent 展开区域大小，请稍后再试')
    if (this.state.attachedWindow?.hwnd === hwnd || this.displacedRight?.hwnd === hwnd) {
      return fail('该窗口已用于 QQ 或画中画吸附')
    }
    const w = win32
      .enumTopLevelWindows(true)
      .find(c => c.hwnd === hwnd && c.pid !== process.pid)
    if (!w || win32.windowPid(w.hwnd) !== w.pid) return fail('未找到目标 AI Agent 窗口')
    if (!this.saveSnapshot(w)) return fail('无法保存 Agent 窗口恢复快照')
    if (this.state.agentWindow && this.state.agentWindow.hwnd !== w.hwnd) {
      this.detachAgent('collapse')
    }
    if (this.replacePrimary) this.displaceRight()
    this.resetOverflowForAttach('agent')
    const tagged: WindowCandidate = { ...w, kind: 'agent' }
    this.lastAgentHwnd = tagged.hwnd
    const area = this.replacePrimary ? '主槽位' : '副屏左侧'
    this.update({ agentWindow: tagged, lastMessage: `${tagged.title} 已在${area}展开` })
    this.ensureFollowTimer()
    await this.realignAgent()
    if (this.state.agentWindow?.hwnd !== tagged.hwnd) {
      return { ok: false, state: this.state, error: this.state.lastError ?? '展开已取消' }
    }
    return { ok: true, state: this.state, warning: this.overflow.agent?.message }
  }

  restore(): DockState {
    this.clearPromotedPopups()
    this.displacedRight = null
    this.detachRight(false)
    this.detachAgent('release')
    if (!this.snapshots.size) return this.update({ lastMessage: '没有待恢复的窗口' })
    const windows = win32.enumTopLevelWindows()
    let restored = 0
    let skipped = 0
    for (const [hwnd, s] of this.snapshots) {
      const w = windows.find(c => c.hwnd === hwnd)
      if (win32.windowPid(hwnd) !== s.pid) {
        this.snapshots.delete(hwnd)
        ++skipped
        continue
      }
      if (!w || w.pid !== s.pid || w.executable !== s.executable) continue
      if (!win32.setWindowPlacement(hwnd, s.placement) || !win32.raiseWindow(hwnd, s.wasTopMost)) {
        continue
      }
      this.snapshots.delete(hwnd)
      ++restored
    }
    const saved = this.persist()
    return this.update({
      lastMessage:
        '已恢复 ' + restored + ' 个窗口' + (skipped ? '，跳过已失效窗口 ' + skipped + ' 个' : ''),
      lastError: !saved
        ? '无法更新快照文件'
        : this.snapshots.size
          ? '部分窗口未能恢复，已保留快照'
          : null
    })
  }

  registerShortcuts(config?: {
    qqShortcut?: string
    pipShortcut?: string
    agentShortcut?: string
  }): ShellState['shortcuts'] {
    globalShortcut.unregisterAll()
    const qqToggle = config?.qqShortcut || 'Ctrl+Alt+Q'
    const pipToggle = config?.pipShortcut || 'Ctrl+Alt+V'
    const agentToggle = config?.agentShortcut || 'Ctrl+Alt+A'
    const registerRight = (key: string, kind: 'qq' | 'pip') => {
      try {
        return globalShortcut.register(key, () => {
          if (this.state.attachedKind === kind) this.release()
          else void this.attach(kind)
        })
      } catch {
        return false
      }
    }
    let agentRegistered = false
    try {
      agentRegistered = globalShortcut.register(agentToggle, () => {
        if (this.state.agentWindow) {
          this.collapseAgent()
        } else {
          const target = this.lastAgentHwnd ?? this.discover('agent')[0]?.hwnd
          if (target) void this.attachAgent(target)
        }
      })
    } catch {
      agentRegistered = false
    }
    return {
      qqToggle,
      pipToggle,
      agentToggle,
      qqRegistered: registerRight(qqToggle, 'qq'),
      pipRegistered: registerRight(pipToggle, 'pip'),
      agentRegistered
    }
  }
}
