import { globalShortcut, screen, shell, type BrowserWindow } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type {
  DipRect,
  DockResult,
  DockState,
  DockTargetKind,
  PhysicalRect,
  QqDualSplit,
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
  wasVisible?: boolean
  wasMinimized?: boolean
}

type Slot = 'right' | 'secondary' | 'agent' | 'chat'
type PopupGroup = 'qq' | 'agent' | 'chat'
interface Overflow {
  action: 'warn' | 'detached'
  message: string
}

const file = 'dock-snapshot.json'
const pipTitle = /画中画|picture[\s-]+in[\s-]+picture/i
const browsers = /^(chrome|msedge|firefox|brave|arc)\.exe$/i
const agentPattern = /\b(t3[\s-]*code|antigravity|codex|claude|dsh|cursor|windsurf|trae|kiro|opencode)\b/i
const label = { qq: 'QQ', pip: '画中画', agent: 'AI Agent', chat: '桌面对话' } as const
const modeFor = { qq: 'qq', pip: 'video' } as const
const chatSizeWarning = '当前区域不足以容纳该窗口，可点击「整列展开」或切换 API/网页模式'

function chatCandidate(w: WindowCandidate): boolean {
  if (w.pid === process.pid || w.rectPx.width <= 0 || w.rectPx.height <= 0) return false
  if (/^gemini\.exe$/i.test(w.executable)) {
    return w.className === 'Chrome_WidgetWin_1' && win32.isResizableStyle(w.hwnd) &&
      !/^google gemini$/i.test(w.title)
  }
  if (!w.isVisible || !/^(chatgpt|claude|doubao|deepseek|aihub)\.exe$/i.test(w.executable)) return false
  const normal = w.isMinimized && win32.getWindowPlacement(w.hwnd)?.rcNormalPosition
  return normal ? normal.right - normal.left >= 260 && normal.bottom - normal.top >= 200
    : w.rectPx.width >= 260 && w.rectPx.height >= 200
}

function fitsChatSlot(frame: PhysicalRect, target: PhysicalRect): boolean {
  const dx = frame.x - target.x
  const dy = frame.y - target.y
  return [dx, dy, dx + frame.width - target.width, dy + frame.height - target.height]
    .every(offset => Math.abs(offset) <= 8)
}

function kindOf(w: WindowCandidate): DockTargetKind | null {
  if (!w.isVisible || w.pid === process.pid) return null
  if (
    /^subscreenassistant\.exe$/i.test(w.executable) ||
    /^副屏助手(\s*·\s*Subscreen Assistant)?$/i.test(w.title.trim())
  ) {
    return null
  }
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
  if (w.kind === 'chat') return Number(/^gemini\.exe$/i.test(w.executable)) * 2 + Number(w.isVisible && !w.isMinimized)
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
  private promotedPopups = new Map<string, { pid: number; group: PopupGroup; wasTopMost: boolean }>()
  private disposed = false
  private chatRevision = 0
  private chatSuspendReasons = new Set<string>()
  private chatSuspendedByHelper = false
  private lastChatFrame: PhysicalRect | null = null
  private rightRevision = 0
  private secondaryRevision = 0
  private agentRevision = 0
  private followTimer?: NodeJS.Timeout
  private lastRightFrame: PhysicalRect | null = null
  private lastSecondaryFrame: PhysicalRect | null = null
  private lastAgentFrame: PhysicalRect | null = null
  private lastAgentHwnd: string | null = null
  private userReleasedQq = false
  private profile?: LayoutProfile
  private displacedRight: { kind: 'qq' | 'pip'; hwnd: string } | null = null
  private displacedSecondaryQq: string | null = null
  private overflow: Partial<Record<Slot, Overflow>> = {}
  private state: DockState = {
    mode: 'qq',
    attachedKind: null,
    attachedWindow: null,
    secondaryQqWindow: null,
    agentWindow: null,
    chatWindow: null,
    chatSlotRectDip: null,
    chatStatus: 'idle',
    chatSuspendReasons: [],
    chatWarning: null,
    hasSnapshot: false,
    slotRectDip: null,
    secondarySlotRectDip: null,
    agentSlotRectDip: null,
    autoSnapQq: true,
    qqDualMode: false,
    qqDualSplit: 'top-bottom',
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
    if (profile.tier !== 'standard') this.setChatSuspended('layout-tier', true)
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
    // 恢复会自行定位，放在全局重排之后，避免重复移动。
    if (profile.tier === 'standard') this.setChatSuspended('layout-tier', false)
  }

  private getWorkbenchHwnd(): string | null {
    if (this.win.isDestroyed()) return null
    const buf = this.win.getNativeWindowHandle()
    if (buf.length >= 8) return buf.readBigUInt64LE(0).toString()
    if (buf.length >= 4) return buf.readUInt32LE(0).toString()
    return null
  }

  private update(patch: Partial<DockState>): DockState {
    // Moves can finish independently. A successful move must not hide another slot's error.
    const { right, secondary, agent } = this.overflow
    const issue = [agent, right, secondary].find(o => o?.action === 'detached') ?? right ?? secondary ?? agent
    this.state = {
      ...this.state,
      lastMessage: null,
      lastError: issue?.action === 'detached' ? issue.message : null,
      ...patch,
      chatSuspendReasons: [...this.chatSuspendReasons],
      overflowAction: issue?.action ?? 'none',
      sizeWarning: issue?.message ?? null,
      hasSnapshot: !!this.snapshots.size
    }
    this.publish(this.state)
    return this.state
  }

  private ensureFollowTimer(): void {
    const active = !this.disposed && Boolean(this.state.attachedWindow || this.state.secondaryQqWindow ||
      this.state.agentWindow || this.activeChat)
    if (active && !this.followTimer) {
      this.followTimer = setInterval(() => this.follow(), 200)
    } else if (!active && this.followTimer) {
      clearInterval(this.followTimer)
      this.followTimer = undefined
    }
  }

  private clearPromotedPopups(group?: PopupGroup, keep?: Set<string>): void {
    for (const [hwnd, popup] of this.promotedPopups) {
      if ((group && popup.group !== group) || keep?.has(hwnd)) continue
      if (win32.windowPid(hwnd) === popup.pid) win32.raiseWindow(hwnd, popup.wasTopMost)
      this.promotedPopups.delete(hwnd)
    }
  }

  private collectAuxiliaryPopups(): string[] {
    const topMost = this.win.isAlwaysOnTop()
    if (!topMost) {
      this.clearPromotedPopups()
      return []
    }
    const qqDocked = (this.state.attachedKind === 'qq' ? this.state.attachedWindow : null) || this.state.secondaryQqWindow
    const agentDocked = this.state.agentWindow
    const chat = this.activeChat
    if (!qqDocked && !agentDocked && !chat) return []

    const dockedHwnds = new Set<string>()
    if (this.state.attachedWindow) dockedHwnds.add(this.state.attachedWindow.hwnd)
    if (this.state.secondaryQqWindow) dockedHwnds.add(this.state.secondaryQqWindow.hwnd)
    if (agentDocked) dockedHwnds.add(agentDocked.hwnd)
    if (this.state.chatWindow) dockedHwnds.add(this.state.chatWindow.hwnd)

    const livePopups: string[] = []
    const seen = new Set<string>()
    for (const w of win32.enumTopLevelWindows(true)) {
      if (w.pid === process.pid || dockedHwnds.has(w.hwnd) || w.isMinimized) continue
      if (w.rectPx.width < 100 || w.rectPx.height < 80) continue
      const isQqPopup = Boolean(qqDocked && /^qq\.exe$/i.test(w.executable))
      const isChatPopup = chat && win32.getOwnerWindow(w.hwnd) === chat.hwnd
      const isAgentPopup = agentDocked && w.pid === agentDocked.pid && w.pid !== this.state.chatWindow?.pid
      const group = isChatPopup ? 'chat' : isQqPopup ? 'qq' : isAgentPopup ? 'agent' : null
      if (!group) continue
      seen.add(w.hwnd)
      livePopups.push(w.hwnd)
      const previous = this.promotedPopups.get(w.hwnd)
      if (previous && previous.pid !== w.pid) this.promotedPopups.delete(w.hwnd)
      if (!w.isTopMost && win32.raiseWindow(w.hwnd, true)) {
        this.promotedPopups.set(w.hwnd, { pid: w.pid, group, wasTopMost: w.isTopMost })
      }
    }

    this.clearPromotedPopups(undefined, seen)

    return livePopups
  }

  discover(kind?: DockTargetKind): WindowCandidate[] {
    const result: WindowCandidate[] = []
    const { attachedWindow, secondaryQqWindow, agentWindow, chatWindow } = this.state
    for (const w of win32.enumTopLevelWindows(kind !== 'chat')) {
      if (kind === 'chat') {
        if (![attachedWindow, secondaryQqWindow, agentWindow].some(c => c?.hwnd === w.hwnd) &&
          chatCandidate(w)) result.push({ ...w, kind })
        continue
      }
      if (w.hwnd === chatWindow?.hwnd) continue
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
      wasTopMost: w.isTopMost,
      wasVisible: w.isVisible,
      wasMinimized: w.isMinimized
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
    const ok = this.applySnapshot(s)
    if (ok) {
      this.snapshots.delete(hwnd)
      this.persist()
      return true
    }
    if (minimizeFallback) return win32.minimizeWindow(hwnd)
    return false
  }

  private applySnapshot(s: WindowSnapshot): boolean {
    const { hwnd } = s
    const placed = win32.setWindowPlacement(hwnd, s.placement)
    if (win32.windowPid(hwnd) !== s.pid) return false
    const raised = win32.raiseWindow(hwnd, s.wasTopMost)
    const minimized = !s.wasMinimized || win32.isMinimized(hwnd) || win32.minimizeWindow(hwnd)
    const hidden = s.wasVisible !== false || win32.hideWindow(hwnd)
    return placed && raised && minimized && hidden
  }

  private displaceRight(): void {
    const { attachedKind: kind, attachedWindow: w, secondaryQqWindow: sw } = this.state
    if (kind && w) {
      this.displacedRight = { kind, hwnd: w.hwnd }
      this.detachRight(true)
    }
    if (sw) {
      this.displacedSecondaryQq = sw.hwnd
      this.detachSecondary(true)
    }
  }

  private resumeDisplacedRight(): boolean {
    let resumed = false
    const displaced = this.displacedRight
    if (displaced && !this.state.attachedWindow) {
      this.displacedRight = null
      const { kind, hwnd } = displaced
      const snapshot = this.snapshots.get(hwnd)
      if (!snapshot || win32.windowPid(hwnd) !== snapshot.pid) {
        this.snapshots.delete(hwnd)
        this.persist()
      } else {
        const w = win32.enumTopLevelWindows().find(c => c.hwnd === hwnd && c.pid === snapshot.pid)
        if (w && w.executable === snapshot.executable) {
          this.state = { ...this.state, attachedKind: kind, attachedWindow: { ...w, kind } }
          resumed = true
        }
      }
    }
    const displacedSec = this.displacedSecondaryQq
    if (displacedSec && !this.state.secondaryQqWindow && this.state.qqDualMode) {
      this.displacedSecondaryQq = null
      const snapshot = this.snapshots.get(displacedSec)
      if (!snapshot || win32.windowPid(displacedSec) !== snapshot.pid) {
        this.snapshots.delete(displacedSec)
        this.persist()
      } else {
        const w = win32.enumTopLevelWindows().find(c => c.hwnd === displacedSec && c.pid === snapshot.pid)
        if (w && w.executable === snapshot.executable) {
          this.state = { ...this.state, secondaryQqWindow: { ...w, kind: 'qq' } }
          resumed = true
        }
      }
    }
    if (resumed) this.ensureFollowTimer()
    return resumed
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
      if (/^qq\.exe$/i.test(w.executable) && !this.state.secondaryQqWindow) {
        this.clearPromotedPopups('qq')
      }
      if (minimize && win32.minimizeWindow(w.hwnd)) {
        this.ensureFollowTimer()
        return title + ' 已最小化并解锁'
      }
    }
    this.ensureFollowTimer()
    return title + ' 已解锁，可自由拖动'
  }

  private detachSecondary(minimize: boolean): string {
    ++this.secondaryRevision
    delete this.overflow.secondary
    this.lastSecondaryFrame = null
    const w = this.state.secondaryQqWindow
    this.state = { ...this.state, secondaryQqWindow: null }
    if (w && win32.windowPid(w.hwnd) === w.pid) {
      const original = this.snapshots.get(w.hwnd)
      if (original) win32.raiseWindow(w.hwnd, original.wasTopMost)
      if (this.state.attachedKind !== 'qq') {
        this.clearPromotedPopups('qq')
      }
      if (minimize && win32.minimizeWindow(w.hwnd)) {
        this.ensureFollowTimer()
        return 'QQ 窗口 2 已最小化并解锁'
      }
    }
    this.ensureFollowTimer()
    return 'QQ 窗口 2 已解锁，可自由拖动'
  }

  private detachAgent(action: 'release' | 'collapse'): string {
    this.clearPromotedPopups('agent')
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
    this.setChatSuspended('agent-overlay', false)
    if (this.resumeDisplacedRight()) {
      void this.realignRight()
      void this.realignSecondary()
    }
    return message
  }

  release(): DockState {
    if (this.state.attachedKind === 'qq') this.userReleasedQq = true
    return this.update({ lastMessage: this.detachRight(false) })
  }

  releaseSecondaryQq(): DockState {
    return this.update({ lastMessage: this.detachSecondary(false) })
  }

  setQqDualMode(enabled: boolean): DockState {
    const next = Boolean(enabled)
    if (next && this.agentOccupiesPrimary) {
      return this.update({ lastError: '请先收起占用主槽位的 AI Agent 窗口' })
    }
    if (next === this.state.qqDualMode && (!next || this.state.mode === 'qq')) {
      return this.state
    }
    if (next) {
      this.userReleasedQq = false
      if (this.state.mode !== 'qq' && this.state.attachedWindow) {
        this.detachRight(true)
      }
      const state = this.update({
        mode: 'qq',
        qqDualMode: true,
        lastMessage: '已开启 QQ 双开分屏模式'
      })
      setTimeout(() => {
        if (!this.state.qqDualMode || this.state.mode !== 'qq') return
        if (!this.state.attachedWindow && this.state.slotRectDip) {
          void this.tryAutoSnapQq()
        }
        if (!this.state.secondaryQqWindow && this.state.secondarySlotRectDip) {
          void this.tryAutoSnapSecondaryQq()
        }
      }, 90)
      return state
    }
    this.displacedSecondaryQq = null
    this.detachSecondary(false)
    return this.update({
      qqDualMode: false,
      secondarySlotRectDip: null,
      lastMessage: '已退出 QQ 双开模式，恢复单窗口显示'
    })
  }

  setQqDualSplit(split: QqDualSplit): DockState {
    if (split !== 'top-bottom' && split !== 'left-right') return this.state
    if (this.state.qqDualSplit === split) return this.state
    return this.update({
      qqDualSplit: split,
      lastMessage: split === 'top-bottom' ? 'QQ 双开已切换为上下平分' : 'QQ 双开已切换为左右平分'
    })
  }

  swapQqSlots(): DockState {
    const primary = this.state.attachedKind === 'qq' ? this.state.attachedWindow : null
    const secondary = this.state.secondaryQqWindow
    if (!primary && !secondary) return this.state
    const prevRightFrame = this.lastRightFrame
    const prevSecFrame = this.lastSecondaryFrame
    const prevRightOverflow = this.overflow.right
    const prevSecOverflow = this.overflow.secondary
    this.lastRightFrame = prevSecFrame
    this.lastSecondaryFrame = prevRightFrame
    if (prevSecOverflow) this.overflow.right = prevSecOverflow
    else delete this.overflow.right
    if (prevRightOverflow) this.overflow.secondary = prevRightOverflow
    else delete this.overflow.secondary
    this.state = {
      ...this.state,
      attachedKind: secondary ? 'qq' : null,
      attachedWindow: secondary ? { ...secondary, kind: 'qq' } : null,
      secondaryQqWindow: primary ? { ...primary, kind: 'qq' } : null
    }
    void this.realignRight()
    void this.realignSecondary()
    return this.update({ lastMessage: '已互换两个 QQ 窗口位置' })
  }

  showQq(hwnd?: string): { ok: boolean; error?: string; message?: string } {
    const dockedHwnds = new Set<string>()
    if (this.state.attachedKind === 'qq' && this.state.attachedWindow) {
      dockedHwnds.add(this.state.attachedWindow.hwnd)
    }
    if (this.state.secondaryQqWindow) {
      dockedHwnds.add(this.state.secondaryQqWindow.hwnd)
    }

    // 1. Prefer visible QQ candidates (when no specific hwnd is requested, prefer an undocked QQ)
    const visibleList = this.discover('qq')
    let target = hwnd !== undefined
      ? visibleList.find(w => w.hwnd === hwnd)
      : (visibleList.find(w => !dockedHwnds.has(w.hwnd)) ?? visibleList[0])

    // 2. Fallback to hidden / tray-minimized qq.exe windows
    if (!target) {
      const allQq = win32
        .enumTopLevelWindows(false)
        .filter(w => {
          if (w.pid === process.pid || !/^qq\.exe$/i.test(w.executable)) return false
          if (hwnd !== undefined) return w.hwnd === hwnd
          if (/^(nt)?qq$/i.test(w.title)) return true
          if (!w.title || /设置|更新|登录|status|tooltip|menu|shadow/i.test(w.title)) return false
          const norm = w.isMinimized ? win32.getWindowPlacement(w.hwnd)?.rcNormalPosition : null
          const width = norm ? norm.right - norm.left : w.rectPx.width
          const height = norm ? norm.bottom - norm.top : w.rectPx.height
          return width >= 260 && height >= 180
        })
        .sort((a, b) => Number(/^(nt)?qq$/i.test(b.title)) - Number(/^(nt)?qq$/i.test(a.title)))
      target = hwnd !== undefined
        ? allQq[0]
        : (allQq.find(w => !dockedHwnds.has(w.hwnd)) ?? allQq[0])
    }

    if (!target) {
      return { ok: false, error: '未检测到 QQ 窗口，请先启动 QQ 或从系统托盘打开' }
    }

    // Check if QQ overlaps our workbench display so we raise it above the TopMost workbench
    const wbBounds = this.win.isDestroyed() ? null : this.win.getBounds()
    const onSameDisplay = (() => {
      if (!wbBounds) return false
      try {
        const display = screen.getDisplayMatching(wbBounds)
        const centerDip = screen.screenToDipPoint({
          x: Math.round(target.rectPx.x + target.rectPx.width / 2),
          y: Math.round(target.rectPx.y + target.rectPx.height / 2)
        })
        const winDisplay = screen.getDisplayNearestPoint(centerDip)
        return winDisplay.id === display.id
      } catch {
        return false
      }
    })()

    const promoteTopMost = onSameDisplay && this.win.isAlwaysOnTop()
    const ok = win32.showAndFocusWindow(target.hwnd, promoteTopMost)
    if (!ok) return { ok: false, error: '未能将 QQ 窗口切到前台，请检查权限' }
    if (promoteTopMost && this.state.attachedWindow?.hwnd !== target.hwnd && this.state.secondaryQqWindow?.hwnd !== target.hwnd) {
      const wbHwnd = this.getWorkbenchHwnd()
      if (wbHwnd) win32.stackMultipleAbove([target.hwnd], wbHwnd, true)
    }
    return { ok: true, message: `已将 QQ 窗口（${target.title || 'QQ'}）显示到前台` }
  }

  releaseAgent(): DockState {
    return this.update({ lastMessage: this.finishAgent('release') })
  }

  collapseAgent(): DockState {
    return this.update({ lastMessage: this.finishAgent('collapse') })
  }

  async launchGemini(): Promise<{ ok: boolean; error?: string }> {
    const local = process.env.LOCALAPPDATA
    const path = local && join(local, 'Google', 'Gemini', 'Gemini.exe')
    if (!path || !existsSync(path)) return { ok: false, error: '未找到 Gemini 桌面版，请先安装或手动启动' }
    try {
      if (!await shell.openPath(path)) return { ok: true }
    } catch { /* 不向界面暴露本机安装路径 */ }
    return { ok: false, error: '启动 Gemini 失败，请尝试手动启动' }
  }

  private get chatSlot(): DipRect | null {
    const slot = this.state.chatSlotRectDip
    return slot && slot.width >= 260 && slot.height >= 240 ? slot : null
  }

  private get activeChat(): WindowCandidate | null {
    return !this.disposed && !this.chatSuspendReasons.size && !this.chatSuspendedByHelper && this.chatSlot
      ? this.state.chatWindow : null
  }

  updateChatSlotRect(rect: DipRect | null): void {
    if (rect !== null && (rect?.kind !== 'dip' ||
      ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
      rect.width < 0 || rect.height < 0 || rect.x < 0 || rect.y < 0 ||
      rect.x + rect.width > 32768 || rect.y + rect.height > 32768)) return
    if (rect ? sameRect(this.state.chatSlotRectDip, rect) : !this.state.chatSlotRectDip) return
    this.state = { ...this.state, chatSlotRectDip: rect }
    // 切换布局时 DOM 可能先卸载，再报告新区域。等待有效尺寸后再恢复。
    const wait = !!this.state.chatWindow && !this.chatSlot
    if (this.chatSuspendReasons.has('chat-slot') !== wait) {
      this.setChatSuspended('chat-slot', wait)
      return
    }
    this.update({})
    if (this.activeChat) void this.realignChat()
  }

  setChatSuspended(reason: string, suspended: boolean): DockState {
    if (this.disposed || typeof reason !== 'string' || !reason.trim() || typeof suspended !== 'boolean' ||
      this.chatSuspendReasons.has(reason) === suspended) return this.state
    if (suspended) this.chatSuspendReasons.add(reason)
    else this.chatSuspendReasons.delete(reason)
    const w = this.state.chatWindow
    if (this.chatSuspendReasons.size) {
      ++this.chatRevision
      this.lastChatFrame = null
      this.clearPromotedPopups('chat')
      if (w && !this.chatSuspendedByHelper) {
        if (!this.chatVisible(w)) return this.forgetChat(w)
        this.chatSuspendedByHelper = win32.minimizeWindow(w.hwnd)
        if (!this.chatSuspendedByHelper) return this.restoreChat('error', '无法暂停桌面对话，已取消吸附')
      }
      this.ensureFollowTimer()
      return this.update({ chatStatus: 'suspended', chatWarning: null })
    }
    if (!w) return this.update({ chatStatus: 'idle', chatWarning: null })
    if (!this.chatSuspendedByHelper || !this.chatSlot) return this.update({})
    if (win32.windowPid(w.hwnd) !== w.pid) return this.forgetChat(w)
    this.chatSuspendedByHelper = false
    this.update({ chatStatus: 'attaching', chatWarning: null })
    void this.realignChat(true)
    return this.state
  }

  private chatVisible(w: WindowCandidate): boolean {
    return win32.windowPid(w.hwnd) === w.pid && win32.isVisible(w.hwnd) && !win32.isMinimized(w.hwnd)
  }

  private detachChat(): void {
    ++this.chatRevision
    this.lastChatFrame = null
    this.chatSuspendedByHelper = false
    this.chatSuspendReasons.delete('chat-slot')
    this.clearPromotedPopups('chat')
    this.state = { ...this.state, chatWindow: null, chatStatus: 'idle', chatWarning: null }
    this.ensureFollowTimer()
  }

  // 用户手动收起或关闭时只撤销置顶，避免退出助手时再次唤醒窗口。
  private forgetChat(w: WindowCandidate): DockState {
    this.detachChat()
    const original = this.snapshots.get(w.hwnd)
    if (original && win32.windowPid(w.hwnd) === w.pid) win32.raiseWindow(w.hwnd, original.wasTopMost)
    this.snapshots.delete(w.hwnd)
    this.persist()
    return this.update({})
  }

  private restoreChat(chatStatus: DockState['chatStatus'], chatWarning: string | null): DockState {
    const w = this.state.chatWindow
    this.detachChat()
    if (w && !this.restoreSingleWindow(w.hwnd) && win32.windowPid(w.hwnd) === w.pid) {
      win32.minimizeWindow(w.hwnd)
      chatWarning = (chatWarning ?? '') + ' 恢复原位失败，请检查权限后重试恢复快照'
      if (chatStatus === 'idle') chatStatus = 'error'
    }
    return this.update({ chatStatus, chatWarning })
  }

  releaseChat(): DockState {
    return this.restoreChat('idle', null)
  }

  async attachChat(hwnd?: string): Promise<DockResult> {
    const fail = (error: string, status: DockState['chatStatus'] = 'error'): DockResult => ({
      ok: false, error,
      state: this.update({ chatStatus: this.activeChat ? this.state.chatStatus : status, chatWarning: error })
    })
    if (this.disposed || this.chatSuspendReasons.size || this.win.isDestroyed() ||
      this.win.isMinimized() || !this.win.isVisible()) {
      return fail('桌面对话已暂停，请先恢复工作台、标准布局并收起 Agent', 'suspended')
    }
    if (!this.chatSlot) return fail(chatSizeWarning, 'incompatible')
    const w = this.discover('chat').find(c => hwnd === undefined || c.hwnd === hwnd)
    if (!w || win32.windowPid(w.hwnd) !== w.pid) return fail('未找到可吸附的桌面对话主窗口，请先启动 Gemini 等应用')
    if (this.state.chatWindow && this.state.chatWindow.hwnd !== w.hwnd) this.releaseChat()
    if (!this.saveSnapshot(w)) return fail('无法保存桌面对话窗口快照，已取消吸附')
    this.update({ chatWindow: w, chatStatus: 'attaching', chatWarning: null })
    await this.realignChat(true)
    if (this.state.chatWindow?.hwnd !== w.hwnd || this.state.chatStatus !== 'attached') {
      return { ok: false, state: this.state, error: this.state.chatWarning ?? '桌面对话吸附已中断' }
    }
    return { ok: true, state: this.state }
  }

  private async realignChat(wake = false): Promise<void> {
    const w = this.activeChat
    const slot = this.chatSlot
    if (!w || !slot || this.win.isDestroyed() || this.win.isMinimized() || !this.win.isVisible()) return
    const revision = ++this.chatRevision
    this.lastChatFrame = null
    if (wake && win32.windowPid(w.hwnd) === w.pid && !this.chatVisible(w)) {
      if (!win32.showWindowNoActivate(w.hwnd)) {
        this.restoreChat('error', '无法唤醒桌面对话窗口，请先手动打开')
        return
      }
    }
    const valid = () => revision === this.chatRevision && this.chatVisible(w)
    if (!valid()) {
      this.forgetChat(w)
      return
    }
    const target = dipSlotToPhysicalRect(this.win, slot)
    const topMost = this.win.isAlwaysOnTop() || !!this.snapshots.get(w.hwnd)?.wasTopMost
    const frame = await win32.moveWindowPhysical(w.hwnd, target, { noActivate: true, topMost, valid })
    if (revision !== this.chatRevision) return
    if (!valid()) {
      this.forgetChat(w)
      return
    }
    if (!frame || !fitsChatSlot(frame, target)) {
      if (frame) this.restoreChat('incompatible', chatSizeWarning)
      else this.restoreChat('error', '桌面对话窗口无法移动，请检查窗口权限')
      return
    }
    this.lastChatFrame = frame
    this.update({
      chatWindow: { ...w, isVisible: true, isMinimized: false, rectPx: win32.getWindowRect(w.hwnd) ?? frame },
      chatStatus: 'attached', chatWarning: null
    })
    this.ensureFollowTimer()
    this.raise()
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
    if (this.disposed || !this.state.autoSnapQq || this.userReleasedQq) return
    if (this.agentOccupiesPrimary) return
    if (this.state.mode !== 'qq' || this.state.attachedWindow || !this.state.slotRectDip) return
    const candidate = this.discover('qq').find(w => w.hwnd !== this.state.secondaryQqWindow?.hwnd)
    if (!candidate) return
    await this.attach('qq', candidate.hwnd)
  }

  private async tryAutoSnapSecondaryQq(): Promise<void> {
    if (this.disposed || !this.state.autoSnapQq || this.userReleasedQq) return
    if (this.agentOccupiesPrimary) return
    if (
      this.state.mode !== 'qq' ||
      !this.state.qqDualMode ||
      this.state.secondaryQqWindow ||
      !this.state.secondarySlotRectDip
    ) {
      return
    }
    const candidate = this.discover('qq').find(w => w.hwnd !== this.state.attachedWindow?.hwnd)
    if (!candidate) return
    await this.attachSecondaryQq(candidate.hwnd)
  }

  setMode(mode: DockState['mode']): DockState {
    if (mode !== 'qq' && mode !== 'video') throw new Error('无效窗口模式')
    if (this.state.mode === mode) return this.state
    if (this.agentOccupiesPrimary) {
      return this.update({ lastError: '请先收起占用主槽位的 AI Agent 窗口' })
    }
    const message = this.state.attachedWindow ? this.detachRight(true) : null
    if (this.state.secondaryQqWindow) {
      this.detachSecondary(true)
    }
    const next = this.update({ mode, lastMessage: message })
    if (mode === 'qq' && this.state.autoSnapQq && !this.userReleasedQq) {
      setTimeout(() => {
        void this.tryAutoSnapQq()
        if (this.state.qqDualMode) void this.tryAutoSnapSecondaryQq()
      }, 80)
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

  updateSecondarySlotRect(rect: DipRect): void {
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
    const hadRect = Boolean(this.state.secondarySlotRectDip)
    if (sameRect(this.state.secondarySlotRectDip, rect)) return
    this.update({ secondarySlotRectDip: rect })
    if (this.state.secondaryQqWindow && this.state.qqDualMode) {
      void this.realignSecondary()
    } else if (
      !hadRect &&
      this.state.mode === 'qq' &&
      this.state.qqDualMode &&
      this.state.autoSnapQq &&
      !this.userReleasedQq
    ) {
      void this.tryAutoSnapSecondaryQq()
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
    if (this.disposed || this.win.isDestroyed()) return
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
    if (
      this.state.secondaryQqWindow &&
      win32.windowPid(this.state.secondaryQqWindow.hwnd) === this.state.secondaryQqWindow.pid
    ) {
      activeHwnds.push(this.state.secondaryQqWindow.hwnd)
    }
    const chat = this.activeChat
    if (chat && this.chatVisible(chat)) activeHwnds.push(chat.hwnd)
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
    const chat = this.activeChat
    if (chat) {
      if (!this.chatVisible(chat)) this.forgetChat(chat)
      else if (this.lastChatFrame) {
        if (wbHwnd && !win32.isWindowAbove(chat.hwnd, wbHwnd)) needsRaise = true
        const frame = win32.getExtendedFrameBounds(chat.hwnd) ?? win32.getWindowRect(chat.hwnd)
        if (frame && !sameRect(this.lastChatFrame, frame)) void this.realignChat()
      }
    }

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

    const sw = this.state.secondaryQqWindow
    if (sw) {
      if (win32.windowPid(sw.hwnd) !== sw.pid) {
        this.detachSecondary(false)
        this.snapshots.delete(sw.hwnd)
        this.persist()
        this.update({ lastError: '第二个 QQ 窗口已关闭' })
      } else if (this.lastSecondaryFrame && !win32.isMinimized(sw.hwnd)) {
        if (wbHwnd && !win32.isWindowAbove(sw.hwnd, wbHwnd)) needsRaise = true
        const frame = win32.getExtendedFrameBounds(sw.hwnd) ?? win32.getWindowRect(sw.hwnd)
        if (frame && !sameRect(this.lastSecondaryFrame, frame)) void this.realignSecondary()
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
    await Promise.all([this.realignRight(), this.realignSecondary(), this.realignAgent(), this.realignChat()])
  }

  private resetOverflowForAttach(slot: Slot): void {
    delete this.overflow[slot]
    // A new attachment dismisses previous detach notices, but not live warnings.
    for (const key of ['right', 'secondary', 'agent'] as const) {
      if (key !== slot && this.overflow[key]?.action === 'detached') {
        delete this.overflow[key]
      }
    }
  }

  private checkOverflow(slot: Exclude<Slot, 'chat'>, w: WindowCandidate, frame: PhysicalRect, target: PhysicalRect): boolean {
    const extraW = frame.width - target.width
    const extraH = frame.height - target.height
    if (extraW <= 16 && extraH <= 16) {
      delete this.overflow[slot]
      return true
    }
    const title = slot === 'secondary' ? 'QQ 2' : w.kind === 'other' ? '窗口' : label[w.kind]
    const detail = [extraW > 16 && `宽度超出 ${extraW} 像素`, extraH > 16 && `高度超出 ${extraH} 像素`]
      .filter(Boolean).join('，')
    const reason = `${title} 实测最小尺寸 ${frame.width}×${frame.height} 像素超出当前槽位 ${target.width}×${target.height} 像素（${detail}）`
    if (extraW <= 220 && extraH <= 220) {
      this.overflow[slot] = { action: 'warn', message: reason + '，已保留吸附，请增大槽位或解锁窗口' }
      return true
    }

    if (slot === 'agent') this.detachAgent('release')
    else if (slot === 'secondary') this.detachSecondary(false)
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
    if (slot === 'agent') this.setChatSuspended('agent-overlay', false)
    if (slot === 'agent' && this.resumeDisplacedRight()) {
      void this.realignRight()
      void this.realignSecondary()
    }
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

  async realignSecondary(): Promise<void> {
    const w = this.state.secondaryQqWindow
    const slot = this.state.secondarySlotRectDip
    if (!w || !slot || !this.state.qqDualMode || this.win.isDestroyed() || this.win.isMinimized()) return
    const revision = ++this.secondaryRevision
    const valid = () => revision === this.secondaryRevision && win32.windowPid(w.hwnd) === w.pid
    this.lastSecondaryFrame = null
    if (!valid()) return
    const target = dipSlotToPhysicalRect(this.win, slot)
    const topMost = this.win.isAlwaysOnTop() || !!this.snapshots.get(w.hwnd)?.wasTopMost
    const frame = await win32.moveWindowPhysical(w.hwnd, target, {
      noActivate: true,
      topMost,
      valid
    })
    if (revision !== this.secondaryRevision) return
    if (!frame) {
      this.detachSecondary(false)
      this.update({ lastError: 'QQ 窗口 2 已失效或无法移动，请检查窗口权限' })
      return
    }
    if (!this.checkOverflow('secondary', w, frame, target)) return
    this.raise()
    this.lastSecondaryFrame = frame
    this.update({
      secondaryQqWindow: { ...w, rectPx: win32.getWindowRect(w.hwnd) ?? frame, isMinimized: false }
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
    const candidate = this.discover(kind).find(w =>
      hwnd !== undefined ? w.hwnd === hwnd : !(kind === 'qq' && w.hwnd === this.state.secondaryQqWindow?.hwnd)
    )
    if (!candidate) return fail(kind === 'qq' ? '请先打开 QQ 聊天窗口' : '请先打开浏览器画中画窗口')
    const w = candidate
    if (this.state.agentWindow?.hwnd === w.hwnd) return fail('该窗口已在 AI Agent 区域展开')
    if (kind === 'qq' && this.state.secondaryQqWindow?.hwnd === w.hwnd) {
      this.detachSecondary(false)
    }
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

  async attachSecondaryQq(hwnd?: string): Promise<DockResult> {
    const fail = (error: string): DockResult => ({
      ok: false,
      state: this.update({ lastError: error }),
      error
    })
    if (this.agentOccupiesPrimary) return fail('请先收起占用主槽位的 AI Agent 窗口')
    if (!this.state.qqDualMode) this.setQqDualMode(true)
    if (!this.state.secondarySlotRectDip) return fail('等待界面报告第二个 QQ 槽位大小，请稍后再试')
    const candidate = this.discover('qq').find(w =>
      hwnd !== undefined ? w.hwnd === hwnd : w.hwnd !== this.state.attachedWindow?.hwnd
    )
    if (!candidate) return fail('未检测到第二个 QQ 窗口，请再登录或打开一个 QQ 界面')
    const w = candidate
    if (this.state.agentWindow?.hwnd === w.hwnd) return fail('该窗口已在 AI Agent 区域展开')
    if (this.state.attachedWindow?.hwnd === w.hwnd) return fail('该窗口已在 QQ 槽位 1 中吸附')
    if (win32.windowPid(w.hwnd) !== w.pid) return fail('窗口已失效')
    if (!this.saveSnapshot(w)) return fail('无法保存恢复快照，已取消吸附')
    if (this.state.secondaryQqWindow && this.state.secondaryQqWindow.hwnd !== w.hwnd) {
      this.detachSecondary(true)
    }
    this.resetOverflowForAttach('secondary')
    this.update({ secondaryQqWindow: w, lastMessage: 'QQ 窗口 2 已吸附' })
    this.ensureFollowTimer()
    await this.realignSecondary()
    if (this.state.secondaryQqWindow?.hwnd !== w.hwnd) {
      return { ok: false, state: this.state, error: this.state.lastError ?? '吸附已取消' }
    }
    return { ok: true, state: this.state, warning: this.overflow.secondary?.message }
  }

  async attachAgent(hwnd: string): Promise<DockResult> {
    const fail = (error: string): DockResult => ({
      ok: false,
      state: this.update({ lastError: error }),
      error
    })
    if (!this.agentSlot) return fail('等待界面报告 AI Agent 展开区域大小，请稍后再试')
    if (hwnd === this.state.chatWindow?.hwnd) return fail('该窗口已用于桌面对话吸附')
    if (
      this.state.attachedWindow?.hwnd === hwnd ||
      this.state.secondaryQqWindow?.hwnd === hwnd ||
      this.displacedRight?.hwnd === hwnd ||
      this.displacedSecondaryQq === hwnd
    ) {
      return fail('该窗口已用于 QQ 或画中画吸附')
    }
    const w = win32
      .enumTopLevelWindows(true)
      .find(c => c.hwnd === hwnd && c.pid !== process.pid)
    if (!w || win32.windowPid(w.hwnd) !== w.pid) return fail('未找到目标 AI Agent 窗口')
    if (!this.saveSnapshot(w)) return fail('无法保存 Agent 窗口恢复快照')
    this.setChatSuspended('agent-overlay', true)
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

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.restore()
  }

  restore(): DockState {
    this.clearPromotedPopups()
    this.detachChat()
    this.chatSuspendReasons.delete('agent-overlay')
    this.displacedRight = null
    this.displacedSecondaryQq = null
    this.detachRight(false)
    this.detachSecondary(false)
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
      if (!this.applySnapshot(s)) continue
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
