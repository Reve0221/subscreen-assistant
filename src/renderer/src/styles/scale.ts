/**
 * Vector UI scale helper — keeps Electron webContents zoomFactor locked at 1
 * so Win32 DipRect / PhysicalRect measurements stay 1:1 exact across all DPIs.
 */
export const u = (px: number): string => `calc(${px}px * var(--s, 1))`
