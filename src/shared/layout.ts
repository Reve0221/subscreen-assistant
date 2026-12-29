/**
 * Unified 4-tier multi-resolution layout engine for 副屏助手 (Subscreen Assistant).
 * Shared by Main (DockManager / Display / Shell) and Renderer (React UI).
 *
 * Priority order (zero gaps, zero overlaps, evaluated on available logical DIP W x H):
 *   1. portrait  : R = W / H <= 1.35
 *   2. ultrabar  : R >= 2.4 && W >= 1400
 *   3. standard  : W >= 1600 && H >= 900
 *   4. compact   : all remaining landscape viewports (incl. 1280x720, 1280x672, 1366x768)
 */

import type { LayoutOverride, LayoutTier } from './contracts'

export type AgentExpandMode = 'split-left-center' | 'replace-primary-slot'

export interface LayoutProfile {
  tier: LayoutTier
  label: string
  widthDip: number
  heightDip: number
  aspectRatio: number
  isShortHeight: boolean
  agentExpandMode: AgentExpandMode
  minTouchDip: number
  minPrimarySlotWidthDip: number
  sharedMaxRows: number
  defaultHaRows: number
  defaultAppRows: number
  sharedColumns: 2 | 4
}

export function detectLayoutTier(widthDip: number, heightDip: number): LayoutTier {
  const w = Math.max(320, widthDip || 1920)
  const h = Math.max(240, heightDip || 1080)
  const ratio = w / h

  if (ratio <= 1.35) return 'portrait'
  if (ratio >= 2.4 && w >= 1400) return 'ultrabar'
  if (w >= 1600 && h >= 900) return 'standard'
  return 'compact'
}

export function resolveLayoutProfile(
  widthDip: number,
  heightDip: number,
  override: LayoutOverride = 'auto'
): LayoutProfile {
  const w = Math.max(320, Math.round(widthDip || 1920))
  const h = Math.max(240, Math.round(heightDip || 1080))
  const aspectRatio = Number((w / h).toFixed(2))
  const tier: LayoutTier = override === 'auto' ? detectLayoutTier(w, h) : override
  const isShortHeight = h <= 680

  switch (tier) {
    case 'portrait':
      return {
        tier,
        label: '竖屏 / 方屏分层',
        widthDip: w,
        heightDip: h,
        aspectRatio,
        isShortHeight,
        agentExpandMode: 'replace-primary-slot',
        minTouchDip: 48,
        minPrimarySlotWidthDip: Math.min(640, Math.max(420, w - 32)),
        sharedMaxRows: h >= 1300 ? 4 : 3,
        defaultHaRows: 2,
        defaultAppRows: 1,
        sharedColumns: 2
      }
    case 'ultrabar':
      return {
        tier,
        label: '超宽条屏横带',
        widthDip: w,
        heightDip: h,
        aspectRatio,
        isShortHeight: true,
        agentExpandMode: 'replace-primary-slot',
        minTouchDip: 44,
        minPrimarySlotWidthDip: 640,
        sharedMaxRows: 2,
        defaultHaRows: 1,
        defaultAppRows: 1,
        sharedColumns: 4
      }
    case 'standard':
      return {
        tier,
        label: '标准宽屏三栏',
        widthDip: w,
        heightDip: h,
        aspectRatio,
        isShortHeight: false,
        agentExpandMode: 'split-left-center',
        minTouchDip: 48,
        minPrimarySlotWidthDip: 640,
        sharedMaxRows: 7,
        defaultHaRows: 4,
        defaultAppRows: 3,
        sharedColumns: 2
      }
    case 'compact':
    default:
      return {
        tier: 'compact',
        label: '紧凑屏顶栏两栏',
        widthDip: w,
        heightDip: h,
        aspectRatio,
        isShortHeight,
        agentExpandMode: 'replace-primary-slot',
        minTouchDip: 44,
        minPrimarySlotWidthDip: 640,
        sharedMaxRows: isShortHeight ? 2 : 4,
        defaultHaRows: isShortHeight ? 1 : 2,
        defaultAppRows: isShortHeight ? 1 : 2,
        sharedColumns: 2
      }
  }
}
