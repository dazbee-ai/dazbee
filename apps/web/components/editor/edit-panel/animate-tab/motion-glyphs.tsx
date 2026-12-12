'use client'

// Tonal category styles, 14px ClipKindGlyph, 30x24 PresetGlyph wrapper, and 3-bar ChoreographyGlyph.
import type { ChoreographyStyleId, MotionClip } from '@dazbee/schema'

import { cn } from '@/lib/cn.ts'

import { renderPresetArtwork } from './preset-artwork.tsx'

export type ClipAccentKind = MotionClip['kind'] | 'path'

/** Consistent tonal surface, border, and foreground classes for each motion clip category (dark + light). */
export const CLIP_TONE: Record<ClipAccentKind, { chip: string; pill: string; icon: string }> = {
  enter: {
    chip: 'border-clip-enter-line bg-clip-enter-bg text-clip-enter-fg',
    pill: 'border-clip-enter-line bg-clip-enter-bg text-clip-enter-fg',
    icon: 'text-clip-enter-fg',
  },
  loop: {
    chip: 'border-clip-loop-line bg-clip-loop-bg text-clip-loop-fg',
    pill: 'border-clip-loop-line bg-clip-loop-bg text-clip-loop-fg',
    icon: 'text-clip-loop-fg',
  },
  exit: {
    chip: 'border-clip-exit-line bg-clip-exit-bg text-clip-exit-fg',
    pill: 'border-clip-exit-line bg-clip-exit-bg text-clip-exit-fg',
    icon: 'text-clip-exit-fg',
  },
  transform: {
    chip: 'border-clip-transform-line bg-clip-transform-bg text-clip-transform-fg',
    pill: 'border-clip-transform-line bg-clip-transform-bg text-clip-transform-fg',
    icon: 'text-clip-transform-fg',
  },
  path: {
    chip: 'border-clip-path-line bg-clip-path-bg text-clip-path-fg',
    pill: 'border-clip-path-line bg-clip-path-bg text-clip-path-fg',
    icon: 'text-clip-path-fg',
  },
}

/** 14px leading glyph representing a clip's category (used on applied stack rows and timeline pills). */
export function ClipKindGlyph({ kind, className }: { kind: ClipAccentKind; className?: string }) {
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" fill="none" aria-hidden className={cn('shrink-0', className)}>
      {kind === 'enter' && (
        <>
          <rect x="2.25" y="3.25" width="11.5" height="9.5" rx="2.25" stroke="currentColor" strokeWidth="1.35" />
          <path
            d="M5 8h5.25M8.25 5.75 10.5 8l-2.25 2.25"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {kind === 'exit' && (
        <>
          <path
            d="M8.5 3.25H4.5a2.25 2.25 0 0 0-2.25 2.25v5a2.25 2.25 0 0 0 2.25 2.25h4"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <path
            d="M7.25 8h6.25M11.25 5.75 13.5 8l-2.25 2.25"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {kind === 'loop' && (
        <path
          d="M5.4 10.6a2.6 2.6 0 1 1 1.9-4.4l1.4 1.6 1.4 1.6a2.6 2.6 0 1 0 0-3.2L8.7 7.8 7.3 9.4a2.6 2.6 0 0 1-1.9 1.2Z"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {kind === 'transform' && (
        <>
          <rect
            x="2.5"
            y="7"
            width="5.5"
            height="5.5"
            rx="1.25"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeDasharray="1.8 1.6"
          />
          <rect
            x="8"
            y="3.5"
            width="5.5"
            height="5.5"
            rx="1.25"
            fill="currentColor"
            fillOpacity="0.24"
            stroke="currentColor"
            strokeWidth="1.3"
          />
        </>
      )}
      {kind === 'path' && (
        <>
          <path d="M3 12.25C4.5 5 11.5 11 13 3.75" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
          <circle cx="3" cy="12.25" r="1.5" fill="currentColor" />
          <circle cx="13" cy="3.75" r="1.5" fill="currentColor" />
        </>
      )}
    </svg>
  )
}

/** Crisp 30x24 authored preview glyph inside a preset tile in the Animate tab picker. */
export function PresetGlyph({ styleId, active }: { styleId: string; active: boolean }) {
  const tone = active ? 'text-accent-text' : 'text-muted group-hover/tile:text-text'
  return (
    <svg
      width={30}
      height={24}
      viewBox="0 0 32 26"
      fill="none"
      aria-hidden
      className={cn('preset-glyph transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]', tone)}
    >
      {renderPresetArtwork(styleId)}
    </svg>
  )
}

/** Miniature 3-bar cadence glyph for the 6 frame choreography cards. */
export function ChoreographyGlyph({ styleId, active }: { styleId: ChoreographyStyleId; active: boolean }) {
  const bars: Record<ChoreographyStyleId, [number, number, number][]> = {
    energetic: [
      [3, 18, 4],
      [7, 15, 11],
      [11, 11, 18],
    ],
    elegant: [
      [3, 20, 4],
      [5, 16, 11],
      [7, 12, 18],
    ],
    snappy: [
      [3, 14, 4],
      [10, 14, 11],
      [17, 9, 18],
    ],
    editorial: [
      [3, 22, 4],
      [3, 15, 11],
      [3, 10, 18],
    ],
    minimal: [
      [5, 18, 4],
      [5, 18, 11],
      [5, 12, 18],
    ],
    dramatic: [
      [2, 12, 4],
      [8, 18, 11],
      [15, 13, 18],
    ],
  }
  return (
    <svg
      width={28}
      height={24}
      viewBox="0 0 28 24"
      fill="none"
      aria-hidden
      className={cn(
        'preset-glyph transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
        active ? 'text-accent-text' : 'text-muted group-hover/card:text-text',
      )}
    >
      {bars[styleId].map(([x, w, y], index) => (
        <rect
          key={index}
          x={x}
          y={y}
          width={w}
          height={3.25}
          rx={1.6}
          fill="currentColor"
          fillOpacity={index === 0 ? 1 : index === 1 ? 0.65 : 0.35}
        />
      ))}
    </svg>
  )
}
