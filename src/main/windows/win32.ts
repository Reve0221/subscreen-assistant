import koffi from 'koffi'
import { win32 as path } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { MediaCommand, PhysicalRect, WindowCandidate } from '../../shared/contracts'

interface Rect { left: number; top: number; right: number; bottom: number }
interface Point { x: number; y: number }
export interface WindowPlacement {
  length: number
  flags: number
  showCmd: number
  ptMinPosition: Point
  ptMaxPosition: Point
  rcNormalPosition: Rect
}

function bind() {
  const user = koffi.load('user32.dll')
  const kernel = koffi.load('kernel32.dll')
  const dwm = koffi.load('dwmapi.dll')
  const point = koffi.struct({ x: 'int32', y: 'int32' })
  const rect = koffi.struct({ left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
  const placement = koffi.struct({
    length: 'uint32', flags: 'uint32', showCmd: 'uint32',
    ptMinPosition: point, ptMaxPosition: point, rcNormalPosition: rect
  })
  const callback = koffi.proto('int __stdcall EnumWindowProc(uintptr_t, intptr_t)')
  return {
    dpiContext: user.func('intptr_t __stdcall SetThreadDpiAwarenessContext(intptr_t)'),
    enumerate: user.func('__stdcall', 'EnumWindows', 'int', [koffi.pointer(callback), 'intptr_t']),
    pid: user.func('uint32 __stdcall GetWindowThreadProcessId(uintptr_t, void *)'),
    visible: user.func('int __stdcall IsWindowVisible(uintptr_t)'),
    iconic: user.func('int __stdcall IsIconic(uintptr_t)'),
    zoomed: user.func('int __stdcall IsZoomed(uintptr_t)'),
    title: user.func('int __stdcall GetWindowTextW(uintptr_t, void *, int)'),
    className: user.func('int __stdcall GetClassNameW(uintptr_t, void *, int)'),
    style: user.func('int32 __stdcall GetWindowLongW(uintptr_t, int)'),
    rect: user.func('__stdcall', 'GetWindowRect', 'int', ['uintptr_t', koffi.out(koffi.pointer(rect))]),
    attr: dwm.func('int32 __stdcall DwmGetWindowAttribute(uintptr_t, uint32, void *, uint32)'),
    placementSize: koffi.sizeof(placement),
    getPlacement: user.func('__stdcall', 'GetWindowPlacement', 'int', [
      'uintptr_t', koffi.inout(koffi.pointer(placement))
    ]),
    setPlacement: user.func('__stdcall', 'SetWindowPlacement', 'int', ['uintptr_t', koffi.pointer(placement)]),
    position: user.func('int __stdcall SetWindowPos(uintptr_t, intptr_t, int, int, int, int, uint32)'),
    getWindow: user.func('uintptr_t __stdcall GetWindow(uintptr_t, uint32)'),
    show: user.func('int __stdcall ShowWindow(uintptr_t, int)'),
    foreground: user.func('int __stdcall SetForegroundWindow(uintptr_t)'),
    allowForeground: user.func('int __stdcall AllowSetForegroundWindow(uint32)'),
    key: user.func('void __stdcall keybd_event(uint8, uint8, uint32, uintptr_t)'),
    open: kernel.func('uintptr_t __stdcall OpenProcess(uint32, int, uint32)'),
    query: kernel.func('int __stdcall QueryFullProcessImageNameW(uintptr_t, uint32, void *, void *)'),
    close: kernel.func('int __stdcall CloseHandle(uintptr_t)')
  }
}

type Native = ReturnType<typeof bind>
let native: Native | null = null
if (process.platform === 'win32') {
  try { native = bind() } catch { /* Native features unavailable. */ }
}

function safe<T>(fallback: T, run: (api: Native) => T): T {
  try { return native ? run(native) : fallback } catch { return fallback }
}

// GetWindowRect can be virtualized while DWM always returns physical pixels.
// Scope the override to a synchronous Win32 call, never across an await.
function geometry<T>(fallback: T, run: (api: Native) => T): T {
  return safe(fallback, api => {
    const previous = api.dpiContext(-4) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    try { return run(api) }
    finally { if (previous) api.dpiContext(previous) }
  })
}

function executable(api: Native, pid: number): string {
  const handle = api.open(0x1000, 0, pid) // PROCESS_QUERY_LIMITED_INFORMATION
  if (!handle) return ''
  try {
    const size = new Uint32Array([32768])
    const name = Buffer.alloc(size[0] * 2)
    return api.query(handle, 0, name, size) ? path.basename(name.toString('utf16le', 0, size[0] * 2)) : ''
  } finally {
    api.close(handle)
  }
}

export function windowPid(hwnd: string): number {
  return safe(0, api => {
    const pid = new Uint32Array(1)
    api.pid(BigInt(hwnd), pid)
    return pid[0]
  })
}

function physical({ left, top, right, bottom }: Rect): PhysicalRect {
  return { kind: 'physical', x: left, y: top, width: right - left, height: bottom - top }
}

export function getWindowRect(hwnd: string): PhysicalRect | null {
  return geometry(null, api => {
    const rect = {} as Rect
    return api.rect(BigInt(hwnd), rect) ? physical(rect) : null
  })
}

export function getExtendedFrameBounds(hwnd: string): PhysicalRect | null {
  return safe(null, api => {
    const edges = new Int32Array(4)
    if (api.attr(BigInt(hwnd), 9, edges, edges.byteLength) !== 0) return null
    const [left, top, right, bottom] = edges
    return right > left && bottom > top ? physical({ left, top, right, bottom }) : null
  })
}

export function enumTopLevelWindows(visibleOnly = false): WindowCandidate[] {
  return safe([], api => {
    const windows: WindowCandidate[] = []
    const names = new Map<number, string>()
    const text = Buffer.alloc(4096)
    api.enumerate((handle: number | bigint) => {
      // A destroyed window must never throw across the native callback boundary.
      return safe(1, () => {
        const hwnd = String(handle)
        const isVisible = !!api.visible(handle)
        if (visibleOnly && !isVisible) return 1
        const pid = windowPid(hwnd)
        const rectPx = getWindowRect(hwnd)
        if (!pid || !rectPx) return 1
        if (!names.has(pid)) names.set(pid, executable(api, pid))
        const title = text.toString('utf16le', 0, api.title(handle, text, 2048) * 2).trim()
        const className = text.toString('utf16le', 0, api.className(handle, text, 2048) * 2)
        windows.push({
          hwnd, pid, title, className, executable: names.get(pid)!, kind: 'other',
          isVisible, isMinimized: !!api.iconic(handle),
          isTopMost: !!(api.style(handle, -20) & 0x8), rectPx
        })
        return 1
      })
    }, 0)
    return windows
  })
}

export function getWindowPlacement(hwnd: string): WindowPlacement | null {
  return geometry(null, api => {
    const placement = { length: api.placementSize } as WindowPlacement
    return api.getPlacement(BigInt(hwnd), placement) ? placement : null
  })
}

export function setWindowPlacement(hwnd: string, placement: WindowPlacement): boolean {
  return geometry(false, api => placement.length === api.placementSize &&
    !!api.setPlacement(BigInt(hwnd), placement))
}

const NO_ACTIVATE = 0x10
const NO_MOVE_SIZE = 0x3
const NO_OWNER_ZORDER = 0x200

export function raiseWindow(hwnd: string, topMost: boolean): boolean {
  return safe(false, api => {
    const handle = BigInt(hwnd)
    const wasTop = !!(api.style(handle, -20) & 8)
    const after = topMost ? -1 : wasTop ? -2 : 0 // TOPMOST, NOTOPMOST, TOP
    return !!api.position(handle, after, 0, 0, 0, 0, NO_ACTIVATE | NO_MOVE_SIZE | NO_OWNER_ZORDER)
  })
}

export function stackAbove(topHwnd: string, belowHwnd: string, topMost: boolean): boolean {
  return stackMultipleAbove([topHwnd], belowHwnd, topMost)
}

export function stackMultipleAbove(
  topHwnds: string[],
  belowHwnd: string,
  topMost: boolean
): boolean {
  return safe(false, api => {
    const validTops = topHwnds.filter(Boolean)
    if (validTops.length === 0) return true
    const flags = NO_ACTIVATE | NO_MOVE_SIZE | NO_OWNER_ZORDER
    let prevTop: bigint | null = null
    let ok = true
    for (const hwndStr of validTops) {
      const handle = BigInt(hwndStr)
      if (!prevTop) {
        const wasTop = !!(api.style(handle, -20) & 8)
        const after = topMost ? -1 : wasTop ? -2 : 0
        ok = !!api.position(handle, after, 0, 0, 0, 0, flags) && ok
      } else {
        if (topMost) {
          api.position(handle, -1, 0, 0, 0, 0, flags)
        }
        ok = !!api.position(handle, prevTop, 0, 0, 0, 0, flags) && ok
      }
      prevTop = handle
    }
    if (prevTop) {
      const below = BigInt(belowHwnd)
      ok = !!api.position(below, prevTop, 0, 0, 0, 0, flags) && ok
    }
    return ok
  })
}

export function isWindowAbove(upperHwnd: string, lowerHwnd: string): boolean {
  return safe(true, api => {
    const target = BigInt(upperHwnd)
    let cur = BigInt(lowerHwnd)
    for (let i = 0; i < 64; i++) {
      const prev = api.getWindow(cur, 3) // GW_HWNDPREV (toward top of Z-order)
      if (!prev) return false
      const prevBig = BigInt(prev)
      if (prevBig === target) return true
      cur = prevBig
    }
    return false
  })
}

export function minimizeWindow(hwnd: string): boolean {
  return safe(false, api => {
    api.show(BigInt(hwnd), 7) // SW_SHOWMINNOACTIVE
    return !!api.iconic(BigInt(hwnd))
  })
}

export function isMinimized(hwnd: string): boolean {
  return safe(false, api => !!api.iconic(BigInt(hwnd)))
}

export function isVisible(hwnd: string): boolean {
  return safe(false, api => !!api.visible(BigInt(hwnd)))
}

export function isResizableStyle(hwnd: string): boolean {
  return safe(false, api => !!(api.style(BigInt(hwnd), -16) & 0x00040000)) // GWL_STYLE / WS_THICKFRAME
}

export function getOwnerWindow(hwnd: string): string | null {
  return safe(null, api => {
    const owner = api.getWindow(BigInt(hwnd), 4) // GW_OWNER
    return owner ? String(owner) : null
  })
}

export function showWindowNoActivate(hwnd: string): boolean {
  return safe(false, api => {
    api.show(BigInt(hwnd), 4) // SW_SHOWNOACTIVATE
    return isVisible(hwnd)
  })
}

export function hideWindow(hwnd: string): boolean {
  return safe(false, api => {
    api.show(BigInt(hwnd), 0) // SW_HIDE
    return !!windowPid(hwnd) && !api.visible(BigInt(hwnd))
  })
}

export async function moveWindowPhysical(
  hwnd: string, target: PhysicalRect,
  options: { noActivate: boolean; topMost?: boolean; valid?: () => boolean } = { noActivate: true }
): Promise<PhysicalRect | null> {
  const pid = windowPid(hwnd)
  const valid = () => pid && windowPid(hwnd) === pid && (options.valid?.() ?? true)
  if (!valid()) return null
  const insertAfter = options.topMost ? -1 : 0
  const moved = () => geometry(false, api => {
    const handle = BigInt(hwnd)
    if (!api.visible(handle)) api.show(handle, options.noActivate ? 4 : 5)
    if (!valid()) return false
    if (api.iconic(handle) || api.zoomed(handle)) {
      api.show(handle, options.noActivate ? 4 : 9) // SW_SHOWNOACTIVATE / SW_RESTORE
    }
    if (!valid()) return false
    const outer = getWindowRect(hwnd)
    if (!outer) return false
    const frame = getExtendedFrameBounds(hwnd) ?? outer
    return !!api.position(handle, insertAfter,
      target.x - (frame.x - outer.x), target.y - (frame.y - outer.y),
      target.width + outer.width - frame.width, target.height + outer.height - frame.height,
      NO_OWNER_ZORDER | (options.noActivate ? NO_ACTIVATE : 0))
  })
  if (!moved()) return null
  await delay(120)
  if (!valid()) return null
  const read = () => getExtendedFrameBounds(hwnd) ?? getWindowRect(hwnd)
  const frame = read()
  if (frame && (['x', 'y', 'width', 'height'] as const).some(k => Math.abs(frame[k] - target[k]) > 1)) {
    if (!moved()) return null
    await delay(120)
  }
  return valid() ? read() : null
}

export function focusWindow(hwnd: string): boolean {
  return safe(false, api => {
    const handle = BigInt(hwnd)
    const pid = windowPid(hwnd)
    if (!pid) return false
    if (!api.visible(handle)) api.show(handle, 5) // SW_SHOW
    if (api.iconic(handle)) api.show(handle, 9) // SW_RESTORE
    if (api.foreground(handle)) return true
    api.allowForeground(pid)
    return !!api.foreground(handle)
  })
}

export function showAndFocusWindow(hwnd: string, topMost?: boolean): boolean {
  return safe(false, api => {
    const handle = BigInt(hwnd)
    const pid = windowPid(hwnd)
    if (!pid) return false
    if (!api.visible(handle)) api.show(handle, 5) // SW_SHOW
    if (api.iconic(handle)) api.show(handle, 9) // SW_RESTORE
    if (topMost) {
      api.position(handle, -1, 0, 0, 0, 0, NO_MOVE_SIZE | NO_OWNER_ZORDER)
    } else {
      api.position(handle, 0, 0, 0, 0, 0, NO_MOVE_SIZE | NO_OWNER_ZORDER)
    }
    api.allowForeground(pid)
    const fg = !!api.foreground(handle)
    return fg || !!api.visible(handle)
  })
}

const keys: Record<MediaCommand, number> = {
  play_pause: 0xb3, next: 0xb0, prev: 0xb1, volume_up: 0xaf, volume_down: 0xae, mute: 0xad
}

export function sendMediaKey(command: MediaCommand): boolean {
  return safe(false, api => {
    if (!Object.hasOwn(keys, command)) return false
    api.key(keys[command], 0, 1, 0)
    api.key(keys[command], 0, 3, 0) // KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP
    return true
  })
}
