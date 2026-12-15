// Board motion choreography state (Spec B, #493): tracks newly arriving AI sections, staggered
// waiting placeholders, blur-up take landings, connector draw-ins, section completion pulses,
// and bidirectional Chat <-> Board hover dimming — with full `prefers-reduced-motion` support
// and zero idle rAF ticks once animations settle.
import { type BoardContent, type BoardPageId, defaultBoardPageId, type TakeState } from '@dazbee/schema'

/** Exact motion timings in ms from the Spec B board-motion prototype (`index.html`). */
export const BOARD_MOTION = {
  outline: 260,
  stagger: 70,
  fade: 220,
  land: 420,
  connector: 380,
  pulse: 700,
  glide: 520,
  idle: 3000,
} as const

export function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value
}

export function easeOutCubic(p: number): number {
  const t = clamp01(p)
  return 1 - (1 - t) * (1 - t) * (1 - t)
}

export function easeInOutCubic(p: number): number {
  const t = clamp01(p)
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/** Per-frame motion readout consumed by CanvasKit draw routines. */
export interface BoardMotionFrame {
  readonly now: number
  readonly reducedMotion: boolean
  readonly highlightId: string | null
  readonly highlightAmount: number
  readonly active: boolean
  /** Opacity multiplier for a section (or item inside it): 1 when active, smoothly dims to 0.4 when another section is highlighted. */
  dimOf(sectionId: string | undefined): number
  /** 0..1 outline draw-in progress for a newly created section (1 once settled). */
  sectionOutlineProgress(sectionId: string): number
  /** 0..1 done pulse progress when all takes in a section settle; null when idle or reducedMotion. */
  sectionDonePulse(sectionId: string): number | null
  /** 0..1 draw-in progress for a newly created connector (starts after outline); 1 once settled. */
  connectorProgress(connectorId: string): number
  /** 0..1 staggered entrance opacity for a newly created waiting take (1 once settled). */
  takeEntranceAlpha(takeId: string): number
  /** 0..1 blur-up / fade-in progress for a take that just transitioned to ready/failed (1 once settled). */
  takeLandProgress(takeId: string): number
  /** Left-to-right slot index of a take inside its section for stagger & shimmer phase offset. */
  takeSlotIndex(takeId: string): number
}

export interface BoardMotionController {
  syncContent(content: BoardContent, now: number): void
  setHighlight(sectionId: string | null, source: 'chat' | 'board'): void
  highlightId(): string | null
  step(
    content: BoardContent,
    pageId: BoardPageId,
    now: number,
    reducedMotion: boolean,
    failedTakeIds?: ReadonlySet<string>,
  ): BoardMotionFrame
}

interface TakeBirth {
  bornAt: number
  slotIndex: number
}

export function createBoardMotion(initialContent: BoardContent): BoardMotionController {
  const knownSections = new Set(Object.keys(initialContent.sections))
  const knownConnectors = new Set(Object.keys(initialContent.connectors))
  const knownPictureStates = new Map<string, TakeState | 'static'>()
  for (const [id, pic] of Object.entries(initialContent.pictures)) {
    knownPictureStates.set(id, pic.ai?.state ?? 'static')
  }

  const sectionBornAt = new Map<string, number>()
  const sectionDoneAt = new Map<string, number>()
  const connectorBornAt = new Map<string, number>()
  const takeBornAt = new Map<string, TakeBirth>()
  const takeLandedAt = new Map<string, number>()
  const takeSlots = new Map<string, number>()

  let hlTarget: string | null = null
  let hlSource: 'chat' | 'board' | null = null
  let hlLast: string | null = null
  let hlAmount = 0

  function refreshSlots(content: BoardContent) {
    const bySection = new Map<string, { id: string; x: number }[]>()
    for (const [id, pic] of Object.entries(content.pictures)) {
      if (!pic.sectionId) continue
      const list = bySection.get(pic.sectionId) ?? []
      list.push({ id, x: pic.x })
      bySection.set(pic.sectionId, list)
    }
    takeSlots.clear()
    for (const list of bySection.values()) {
      list.sort((a, b) => a.x - b.x)
      list.forEach((entry, idx) => takeSlots.set(entry.id, idx))
    }
  }
  refreshSlots(initialContent)

  function syncContent(content: BoardContent, now: number) {
    refreshSlots(content)

    for (const id of Object.keys(content.sections)) {
      if (!knownSections.has(id)) {
        knownSections.add(id)
        sectionBornAt.set(id, now)
      }
    }
    for (const id of [...knownSections]) {
      if (!content.sections[id]) {
        knownSections.delete(id)
        sectionBornAt.delete(id)
        sectionDoneAt.delete(id)
      }
    }

    for (const id of Object.keys(content.connectors)) {
      if (!knownConnectors.has(id)) {
        knownConnectors.add(id)
        connectorBornAt.set(id, now)
      }
    }
    for (const id of [...knownConnectors]) {
      if (!content.connectors[id]) {
        knownConnectors.delete(id)
        connectorBornAt.delete(id)
      }
    }

    const sectionsWithNewlySettled = new Set<string>()
    for (const [id, pic] of Object.entries(content.pictures)) {
      const nextState: TakeState | 'static' = pic.ai?.state ?? 'static'
      const prevState = knownPictureStates.get(id)
      if (prevState === undefined) {
        knownPictureStates.set(id, nextState)
        if (nextState === 'waiting' || nextState === 'running') {
          takeBornAt.set(id, { bornAt: now, slotIndex: takeSlots.get(id) ?? 0 })
        } else if (pic.ai && pic.sectionId && sectionBornAt.has(pic.sectionId)) {
          takeLandedAt.set(id, now)
        }
      } else if (prevState !== nextState) {
        knownPictureStates.set(id, nextState)
        if ((prevState === 'waiting' || prevState === 'running') && (nextState === 'ready' || nextState === 'failed')) {
          takeLandedAt.set(id, now)
          if (pic.sectionId) sectionsWithNewlySettled.add(pic.sectionId)
        }
      }
    }
    for (const id of [...knownPictureStates.keys()]) {
      if (!content.pictures[id]) {
        knownPictureStates.delete(id)
        takeBornAt.delete(id)
        takeLandedAt.delete(id)
      }
    }

    // Trigger done pulse ring once every AI take in a section has settled.
    for (const secId of sectionsWithNewlySettled) {
      const secTakes = Object.values(content.pictures).filter((p) => p.sectionId === secId && p.ai)
      if (secTakes.length > 0 && secTakes.every((p) => p.ai?.state === 'ready' || p.ai?.state === 'failed')) {
        sectionDoneAt.set(secId, now)
      }
    }
  }

  function setHighlight(sectionId: string | null, source: 'chat' | 'board') {
    if (!sectionId && hlSource !== source) return
    hlTarget = sectionId
    hlSource = sectionId ? source : null
    if (sectionId) hlLast = sectionId
  }

  function step(
    content: BoardContent,
    pageId: BoardPageId,
    now: number,
    reducedMotion: boolean,
    failedTakeIds?: ReadonlySet<string>,
  ): BoardMotionFrame {
    const targetAmt = hlTarget ? 1 : 0
    if (reducedMotion) {
      hlAmount = targetAmt
    } else {
      hlAmount += (targetAmt - hlAmount) * 0.16
      if (Math.abs(targetAmt - hlAmount) < 0.005) hlAmount = targetAmt
    }
    if (hlAmount === 0 && !hlTarget) hlLast = null

    let active = hlAmount !== targetAmt

    // Prune settled one-shot timelines and detect whether any animation is still running.
    for (const [id, born] of [...sectionBornAt.entries()]) {
      const maxDur = reducedMotion ? BOARD_MOTION.fade : BOARD_MOTION.outline + 220
      if (now - born >= maxDur) sectionBornAt.delete(id)
      else active = true
    }

    for (const [id, done] of [...sectionDoneAt.entries()]) {
      if (reducedMotion || now - done >= BOARD_MOTION.pulse) sectionDoneAt.delete(id)
      else active = true
    }

    for (const [id, born] of [...connectorBornAt.entries()]) {
      const maxDur = reducedMotion ? BOARD_MOTION.fade : BOARD_MOTION.outline + BOARD_MOTION.connector + 220
      if (now - born >= maxDur) connectorBornAt.delete(id)
      else active = true
    }

    for (const [id, birth] of [...takeBornAt.entries()]) {
      const start =
        birth.bornAt + (reducedMotion ? 0 : BOARD_MOTION.outline * 0.7 + birth.slotIndex * BOARD_MOTION.stagger)
      if (now - start >= BOARD_MOTION.fade) takeBornAt.delete(id)
      else active = true
    }

    for (const [id, landed] of [...takeLandedAt.entries()]) {
      if (now - landed >= BOARD_MOTION.land) takeLandedAt.delete(id)
      else active = true
    }

    // Keep animating at 60fps while any actively waiting/running take on the active page shows spinner/shimmer.
    if (!active && !reducedMotion) {
      const fallback = defaultBoardPageId(content)
      for (const [id, pic] of Object.entries(content.pictures)) {
        if ((pic.pageId ?? fallback) !== pageId) continue
        if (failedTakeIds?.has(id) && !pic.assetId) continue
        if (pic.ai?.state === 'waiting' || pic.ai?.state === 'running') {
          active = true
          break
        }
      }
    }

    const currentHlId = hlLast
    const currentHlAmt = hlAmount

    return {
      now,
      reducedMotion,
      highlightId: currentHlId,
      highlightAmount: currentHlAmt,
      active,
      dimOf(sectionId) {
        if (!currentHlId || currentHlAmt <= 0.01) return 1
        return sectionId === currentHlId ? 1 : 1 - 0.6 * currentHlAmt
      },
      sectionOutlineProgress(sectionId) {
        const born = sectionBornAt.get(sectionId)
        if (born === undefined) return 1
        const dur = reducedMotion ? BOARD_MOTION.fade : BOARD_MOTION.outline
        return clamp01((now - born) / Math.max(1, dur))
      },
      sectionDonePulse(sectionId) {
        if (reducedMotion) return null
        const done = sectionDoneAt.get(sectionId)
        if (done === undefined) return null
        const p = (now - done) / BOARD_MOTION.pulse
        return p >= 0 && p < 1 ? p : null
      },
      connectorProgress(connectorId) {
        const born = connectorBornAt.get(connectorId)
        if (born === undefined) return 1
        if (reducedMotion) return clamp01((now - born) / BOARD_MOTION.fade)
        const start = born + BOARD_MOTION.outline
        return clamp01((now - start) / BOARD_MOTION.connector)
      },
      takeEntranceAlpha(takeId) {
        const birth = takeBornAt.get(takeId)
        if (!birth) return 1
        const start =
          birth.bornAt + (reducedMotion ? 0 : BOARD_MOTION.outline * 0.7 + birth.slotIndex * BOARD_MOTION.stagger)
        return clamp01((now - start) / BOARD_MOTION.fade)
      },
      takeLandProgress(takeId) {
        const landed = takeLandedAt.get(takeId)
        if (landed === undefined) return 1
        return clamp01((now - landed) / BOARD_MOTION.land)
      },
      takeSlotIndex(takeId) {
        return takeSlots.get(takeId) ?? 0
      },
    }
  }

  return {
    syncContent,
    setHighlight,
    highlightId: () => hlTarget,
    step,
  }
}
