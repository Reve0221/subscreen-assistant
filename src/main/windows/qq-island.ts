import { BrowserWindow, screen } from 'electron'
import type { DockState, QqDualSplit } from '../../shared/contracts'

export interface QqIslandActions {
  setDualMode: (enabled: boolean) => void
  setDualSplit: (split: QqDualSplit) => void
  swapSlots: () => void
  showQq: () => void
  attachPrimary: () => void
  releasePrimary: () => void
  attachSecondary: () => void
  releaseSecondary: () => void
  restore: () => void
}

interface IslandPayload {
  dual: boolean
  split: QqDualSplit
  primaryAttached: boolean
  secondaryAttached: boolean
  hasSnapshot: boolean
  uiScale: number
  visible: boolean
}

const ISLAND_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: 'Segoe UI Variable', 'Segoe UI', 'Microsoft YaHei UI', system-ui, sans-serif;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 6px;
  }
  .island {
    display: inline-flex;
    align-items: center;
    gap: calc(6px * var(--s, 1));
    padding: calc(5px * var(--s, 1)) calc(9px * var(--s, 1));
    border-radius: 999px;
    background: linear-gradient(180deg, rgba(24, 30, 44, 0.94), rgba(12, 16, 26, 0.94));
    border: 1px solid rgba(255, 255, 255, 0.17);
    box-shadow:
      0 10px 28px rgba(0, 0, 0, 0.58),
      0 2px 6px rgba(0, 0, 0, 0.35),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
    color: #f1f5f9;
    font-size: calc(12px * var(--s, 1));
    font-weight: 600;
    opacity: 0;
    transform: translateY(-14px) scale(0.94);
    transition: opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1),
                transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
    white-space: nowrap;
  }
  .island.show {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 7px 0 4px;
    color: #cbd5e1;
    font-size: 11.5px;
    font-weight: 700;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #34d399;
    box-shadow: 0 0 8px rgba(52, 211, 153, 0.75);
  }
  .dot.amber {
    background: #f59e0b;
    box-shadow: 0 0 8px rgba(245, 158, 11, 0.75);
  }
  .sep {
    width: 1px;
    height: 16px;
    background: rgba(255, 255, 255, 0.13);
  }
  .seg {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.36);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  button {
    appearance: none;
    border: 1px solid transparent;
    background: rgba(255, 255, 255, 0.06);
    color: #e2e8f0;
    height: calc(27px * var(--s, 1));
    padding: 0 calc(10px * var(--s, 1));
    border-radius: 999px;
    font-family: inherit;
    font-size: calc(11.5px * var(--s, 1));
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.08s ease;
  }
  button:hover {
    background: rgba(255, 255, 255, 0.15);
    border-color: rgba(255, 255, 255, 0.2);
    color: #ffffff;
  }
  button:active {
    transform: scale(0.95);
  }
  .seg button {
    height: calc(23px * var(--s, 1));
    padding: 0 calc(9px * var(--s, 1));
    background: transparent;
    color: #94a3b8;
  }
  .seg button.active {
    background: rgba(56, 189, 248, 0.28);
    border-color: rgba(56, 189, 248, 0.45);
    color: #e0f2fe;
  }
  button.primary {
    background: rgba(56, 189, 248, 0.2);
    border-color: rgba(56, 189, 248, 0.38);
    color: #bae6fd;
  }
  button.primary:hover {
    background: rgba(56, 189, 248, 0.32);
  }
  button.amber {
    background: rgba(245, 158, 11, 0.2);
    border-color: rgba(245, 158, 11, 0.42);
    color: #fde68a;
  }
  button.amber:hover {
    background: rgba(245, 158, 11, 0.32);
  }
  button.rose {
    background: rgba(251, 113, 133, 0.16);
    border-color: rgba(251, 113, 133, 0.35);
    color: #fecdd3;
  }
  button.rose:hover {
    background: rgba(251, 113, 133, 0.28);
  }
</style>
</head>
<body>
  <div id="island" class="island"></div>
  <script>
    function act(name) {
      window.location.href = 'island://action/' + name;
    }
    function el(tag, cls, text, onClick) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text) node.textContent = text;
      if (onClick) node.addEventListener('click', onClick);
      return node;
    }
    window.__updateIsland = function(p) {
      var s = Math.min(1.35, Math.max(0.95, Number(p.uiScale) || 1));
      document.documentElement.style.setProperty('--s', String(s));
      var root = document.getElementById('island');
      root.classList.toggle('show', Boolean(p.visible));
      root.innerHTML = '';

      var count = (p.primaryAttached ? 1 : 0) + (p.secondaryAttached ? 1 : 0);
      var badge = el('span', 'badge');
      badge.appendChild(el('span', 'dot' + (p.dual ? (count === 2 ? '' : ' amber') : (p.primaryAttached ? '' : ' amber'))));
      badge.appendChild(document.createTextNode(p.dual ? ('QQ 双开 ' + count + '/2') : 'QQ'));
      root.appendChild(badge);
      root.appendChild(el('span', 'sep'));

      if (p.dual) {
        var seg = el('div', 'seg');
        seg.appendChild(el('button', p.split === 'top-bottom' ? 'active' : '', '上下', function() { act('split-tb'); }));
        seg.appendChild(el('button', p.split === 'left-right' ? 'active' : '', '左右', function() { act('split-lr'); }));
        root.appendChild(seg);

        if (count > 0) {
          root.appendChild(el('button', 'primary', '⇄ 互换', function() { act('swap'); }));
        }
        if (count < 2) {
          root.appendChild(el('button', 'amber', '显示 QQ', function() { act('show-qq'); }));
        }
        root.appendChild(el('button', '', p.primaryAttached ? '解锁 1' : '吸附 1', function() {
          act(p.primaryAttached ? 'release-1' : 'attach-1');
        }));
        root.appendChild(el('button', '', p.secondaryAttached ? '解锁 2' : '吸附 2', function() {
          act(p.secondaryAttached ? 'release-2' : 'attach-2');
        }));
        root.appendChild(el('span', 'sep'));
        root.appendChild(el('button', 'rose', '退出双开', function() { act('dual-off'); }));
      } else {
        root.appendChild(el('button', 'primary', '开启双开', function() { act('dual-on'); }));
        root.appendChild(el('button', 'amber', p.primaryAttached ? '解锁 QQ' : '吸附 QQ', function() {
          act(p.primaryAttached ? 'release-1' : 'attach-1');
        }));
        if (p.hasSnapshot) {
          root.appendChild(el('button', '', '恢复原位', function() { act('restore'); }));
        }
      }
    };
  </script>
</body>
</html>`

export class QqIslandOverlay {
  private islandWin: BrowserWindow | null = null
  private pollTimer?: NodeJS.Timeout
  private hideTimer?: NodeJS.Timeout
  private dockState: DockState | null = null
  private uiScale = 1
  private touchLocked = false
  private shown = false
  private ready = false
  private disposed = false

  private onMainHidden = (): void => {
    this.hideImmediately()
  }

  constructor(
    private mainWin: BrowserWindow,
    private actions: QqIslandActions
  ) {
    this.mainWin.on('hide', this.onMainHidden)
    this.mainWin.on('minimize', this.onMainHidden)
  }

  updateState(dockState: DockState, uiScale: number, touchLocked: boolean): void {
    this.dockState = dockState
    this.uiScale = uiScale
    this.touchLocked = touchLocked
    if (!this.shouldEnable()) {
      this.hideImmediately()
      this.stopPolling()
      return
    }
    this.ensureWindow()
    this.syncBounds()
    this.pushPayload(this.shown)
    this.startPolling()
  }

  private shouldEnable(): boolean {
    if (this.disposed || this.touchLocked || !this.dockState) return false
    if (this.mainWin.isDestroyed() || this.mainWin.isMinimized() || !this.mainWin.isVisible()) return false
    if (this.dockState.mode !== 'qq') return false
    if (!this.dockState.slotRectDip) return false
    return Boolean(this.dockState.qqDualMode || this.dockState.attachedKind === 'qq')
  }

  private getSlotBoundsScreen(): { x: number; y: number; width: number; height: number } | null {
    if (!this.dockState?.slotRectDip || this.mainWin.isDestroyed()) return null
    const wb = this.mainWin.getBounds()
    const s1 = this.dockState.slotRectDip
    const s2 = this.dockState.qqDualMode ? this.dockState.secondarySlotRectDip : null
    const left = s2 ? Math.min(s1.x, s2.x) : s1.x
    const top = s2 ? Math.min(s1.y, s2.y) : s1.y
    const right = s2 ? Math.max(s1.x + s1.width, s2.x + s2.width) : s1.x + s1.width
    const bottom = s2 ? Math.max(s1.y + s1.height, s2.y + s2.height) : s1.y + s1.height
    return {
      x: Math.round(wb.x + left),
      y: Math.round(wb.y + top),
      width: Math.round(right - left),
      height: Math.round(bottom - top)
    }
  }

  private computeIslandRect(): { x: number; y: number; width: number; height: number } | null {
    const slot = this.getSlotBoundsScreen()
    if (!slot) return null
    const scale = Math.min(1.35, Math.max(0.95, this.uiScale || 1))
    const desiredW = Math.round((this.dockState?.qqDualMode ? 600 : 350) * scale)
    const width = Math.min(Math.max(280, slot.width - 12), desiredW)
    const height = Math.round(58 * scale)
    const x = Math.round(slot.x + (slot.width - width) / 2)
    const y = Math.round(slot.y - 2)
    return { x, y, width, height }
  }

  private ensureWindow(): void {
    if (this.islandWin && !this.islandWin.isDestroyed()) return
    const rect = this.computeIslandRect() ?? { x: 0, y: 0, width: 540, height: 56 }
    const win = new BrowserWindow({
      ...rect,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
        zoomFactor: 1
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      event.preventDefault()
      this.handleActionUrl(url)
    })
    win.webContents.on('did-finish-load', () => {
      this.ready = true
      this.pushPayload(this.shown)
    })
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(ISLAND_HTML))
    this.islandWin = win
  }

  private handleActionUrl(url: string): void {
    if (!url.startsWith('island://action/')) return
    const cmd = url.slice('island://action/'.length)
    switch (cmd) {
      case 'split-tb':
        this.actions.setDualSplit('top-bottom')
        break
      case 'split-lr':
        this.actions.setDualSplit('left-right')
        break
      case 'swap':
        this.actions.swapSlots()
        break
      case 'show-qq':
        this.actions.showQq()
        break
      case 'attach-1':
        this.actions.attachPrimary()
        break
      case 'release-1':
        this.actions.releasePrimary()
        break
      case 'attach-2':
        this.actions.attachSecondary()
        break
      case 'release-2':
        this.actions.releaseSecondary()
        break
      case 'dual-on':
        this.actions.setDualMode(true)
        break
      case 'dual-off':
        this.actions.setDualMode(false)
        break
      case 'restore':
        this.actions.restore()
        break
      default:
        break
    }
  }

  private syncBounds(): void {
    if (!this.islandWin || this.islandWin.isDestroyed()) return
    const rect = this.computeIslandRect()
    if (!rect) return
    const cur = this.islandWin.getBounds()
    if (cur.x !== rect.x || cur.y !== rect.y || cur.width !== rect.width || cur.height !== rect.height) {
      this.islandWin.setBounds(rect)
    }
  }

  private pushPayload(visible: boolean): void {
    if (!this.ready || !this.islandWin || this.islandWin.isDestroyed() || !this.dockState) return
    const payload: IslandPayload = {
      dual: Boolean(this.dockState.qqDualMode),
      split: this.dockState.qqDualSplit,
      primaryAttached: this.dockState.mode === 'qq' && this.dockState.attachedKind === 'qq',
      secondaryAttached: Boolean(this.dockState.secondaryQqWindow),
      hasSnapshot: this.dockState.hasSnapshot,
      uiScale: this.uiScale,
      visible
    }
    void this.islandWin.webContents
      .executeJavaScript(`window.__updateIsland && window.__updateIsland(${JSON.stringify(payload)})`)
      .catch(() => {})
  }

  private startPolling(): void {
    if (this.pollTimer) return
    this.pollTimer = setInterval(() => this.pollCursor(), 110)
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = undefined
    }
  }

  private pollCursor(): void {
    if (!this.shouldEnable()) {
      this.hideImmediately()
      return
    }
    const slot = this.getSlotBoundsScreen()
    const islandRect = this.computeIslandRect()
    if (!slot || !islandRect) return

    const pt = screen.getCursorScreenPoint()
    const inTopTrigger =
      pt.x >= slot.x + 12 &&
      pt.x <= slot.x + slot.width - 12 &&
      pt.y >= slot.y - 16 &&
      pt.y <= slot.y + 18

    const inIslandKeep =
      this.shown &&
      pt.x >= islandRect.x - 16 &&
      pt.x <= islandRect.x + islandRect.width + 16 &&
      pt.y >= islandRect.y - 16 &&
      pt.y <= islandRect.y + islandRect.height + 16

    if (inTopTrigger || inIslandKeep) {
      if (this.hideTimer) {
        clearTimeout(this.hideTimer)
        this.hideTimer = undefined
      }
      if (!this.shown) this.showIsland()
    } else if (this.shown && !this.hideTimer) {
      this.hideTimer = setTimeout(() => {
        this.hideTimer = undefined
        this.hideAnimated()
      }, 320)
    }
  }

  private showIsland(): void {
    this.ensureWindow()
    if (!this.islandWin || this.islandWin.isDestroyed()) return
    this.syncBounds()
    this.shown = true
    this.islandWin.setAlwaysOnTop(true, 'screen-saver')
    this.islandWin.showInactive()
    this.pushPayload(true)
  }

  private hideAnimated(): void {
    if (!this.shown) return
    this.shown = false
    this.pushPayload(false)
    setTimeout(() => {
      if (!this.shown && this.islandWin && !this.islandWin.isDestroyed()) {
        this.islandWin.hide()
      }
    }, 180)
  }

  private hideImmediately(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = undefined
    }
    this.shown = false
    if (this.islandWin && !this.islandWin.isDestroyed()) {
      this.islandWin.hide()
    }
  }

  dispose(): void {
    this.disposed = true
    if (!this.mainWin.isDestroyed()) {
      this.mainWin.off('hide', this.onMainHidden)
      this.mainWin.off('minimize', this.onMainHidden)
    }
    this.stopPolling()
    this.hideImmediately()
    if (this.islandWin && !this.islandWin.isDestroyed()) {
      this.islandWin.destroy()
    }
    this.islandWin = null
  }
}
