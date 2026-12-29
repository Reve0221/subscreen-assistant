import { screen, type BrowserWindow, type Display, type Rectangle } from 'electron'
import type { DipRect, DisplayFitMode, DisplayInfo, PhysicalRect } from '../../shared/contracts'

function dip(rect: Rectangle): DipRect {
  return { ...rect, kind: 'dip' }
}

// DOM coordinates are relative to the content origin. Round edges once, then
// let Chromium handle both mixed-scale desktop origins and the destination DPI.
export function dipSlotToPhysicalRect(win: BrowserWindow, slot: DipRect): PhysicalRect {
  const origin = win.getContentBounds()
  const x = Math.round(slot.x)
  const y = Math.round(slot.y)
  const px = screen.dipToScreenRect(win, {
    x: origin.x + x, y: origin.y + y,
    width: Math.round(slot.x + slot.width) - x,
    height: Math.round(slot.y + slot.height) - y
  })
  return { ...px, kind: 'physical' }
}

export class DisplayService {
  private preferredId?: number
  fitMode: DisplayFitMode = 'fullscreen'

  get target(): Display {
    const displays = screen.getAllDisplays()
    const primary = screen.getPrimaryDisplay()
    const others = displays.filter(d => d.id !== primary.id)
    return displays.find(d => d.id === this.preferredId)
      ?? others.find(d => d.bounds.y >= primary.bounds.y + primary.bounds.height - 20)
      ?? others[0] ?? primary
  }

  get bounds(): Rectangle {
    return this.fitMode === 'fullscreen' ? this.target.bounds : this.target.workArea
  }

  list(): DisplayInfo[] {
    const primary = screen.getPrimaryDisplay().id
    const target = this.target.id
    return screen.getAllDisplays().map(d => ({
      id: d.id, label: d.label || '显示器 ' + d.id, isPrimary: primary === d.id,
      scaleFactor: d.scaleFactor, bounds: dip(d.bounds), workArea: dip(d.workArea),
      isCurrentTarget: target === d.id
    }))
  }

  setDisplay(id: number): void {
    if (!screen.getAllDisplays().some(d => d.id === id)) throw new Error('显示器已断开')
    this.preferredId = id
  }

  setFitMode(mode: DisplayFitMode): void {
    if (mode !== 'fullscreen' && mode !== 'workArea') throw new Error('无效显示模式')
    this.fitMode = mode
  }
}
