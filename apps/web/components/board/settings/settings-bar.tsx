'use client'

// The settings bar: one HTML bar at a fixed size on screen, floating above the picked item, or below
// it when above would leave the screen. It follows the item as the camera moves by setting its own
// place between frames, so a pan or a zoom redraws none of the bar's contents.
import { type ReactNode, useEffect, useRef } from 'react'

import type { Camera } from '@dazbee/editor/camera'
import { BOARD_COLOURS, type BoardColour, type Rect } from '@dazbee/schema'

import type { BoardCameraStore } from '@/components/board/use-board-camera.ts'
import { CaretDownIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'

import { settingsBarPlace } from './settings-bar-place.ts'

export function SettingsBar({
  cameraStore,
  box,
  lift,
  below,
  label,
  testId,
  children,
}: {
  cameraStore: BoardCameraStore
  /** The picked item's box, or the box around the picked items, in world units. */
  box: Rect
  /** Screen pixels a name drawn over the item takes at a camera, which the bar keeps clear of. */
  lift?: ((camera: Camera) => number) | undefined
  /** Places the bar under its item first, as a sticky note's. */
  below?: boolean
  label: string
  testId: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const { x, y, width, height } = box

  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    const place = () => {
      const parent = bar.offsetParent as HTMLElement | null
      const camera = cameraStore.camera()
      const at = settingsBarPlace(
        { x, y, width, height },
        camera,
        lift?.(camera) ?? 0,
        { width: bar.offsetWidth, height: bar.offsetHeight },
        { width: parent?.clientWidth ?? window.innerWidth, height: parent?.clientHeight ?? window.innerHeight },
        below,
      )
      if (at) bar.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`
      bar.style.visibility = at ? 'visible' : 'hidden'
    }
    place()
    const sized = new ResizeObserver(place)
    sized.observe(bar)
    const unsubscribe = cameraStore.subscribe(place)
    return () => {
      unsubscribe()
      sized.disconnect()
    }
  }, [cameraStore, x, y, width, height, lift, below])

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      dir="auto"
      data-testid={testId}
      onPointerDown={(event) => event.stopPropagation()}
      style={{ visibility: 'hidden' }}
      className="pointer-events-auto absolute inset-s-0 top-0 z-20 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-0.5 rounded-[0.625rem] border border-line bg-side p-1 shadow-panel"
    >
      {children}
    </div>
  )
}

/** A thin upright line between groups of a settings bar. */
export function BarDivider() {
  return <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-line" />
}

/** A settings bar's text button, with an icon before its words. */
/** A bar button that opens a list, showing what is chosen. */
export function dropTrigger(label: string, testId: string) {
  return (
    <button
      type="button"
      data-testid={testId}
      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md ps-2 pe-1.5 text-caption font-semibold whitespace-nowrap text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed"
    >
      <span>{label}</span>
      <CaretDownIcon size={12} aria-hidden className="text-muted" />
    </button>
  )
}

export function BarButton({
  icon,
  label,
  onClick,
  disabled,
  pressed,
  testId,
  iconOnly,
}: {
  icon: ReactNode
  label: string
  onClick: () => void
  disabled?: boolean | undefined
  pressed?: boolean
  testId?: string
  iconOnly?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={iconOnly ? label : undefined}
      aria-pressed={pressed}
      title={iconOnly ? label : undefined}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md text-caption font-medium whitespace-nowrap transition-colors duration-[var(--chrome-fast)] disabled:cursor-default disabled:opacity-40',
        iconOnly ? 'w-7 justify-center' : 'px-2.5',
        pressed ? 'bg-accent-soft text-accent-text' : 'text-text hover:bg-hover hover:text-text active:bg-pressed',
      )}
    >
      {icon}
      {!iconOnly && <span>{label}</span>}
    </button>
  )
}

/** The Board's six colours as round buttons, the one in use ringed. */
export function BarColours({
  value,
  names,
  inks,
  onPick,
}: {
  value: BoardColour | undefined
  names: Record<BoardColour, string>
  /** Each colour's own ink, as a connector's line shows it; left out, the Board's note colours. */
  inks?: Readonly<Record<BoardColour, string>> | undefined
  onPick: (colour: BoardColour) => void
}) {
  return (
    <span className="flex items-center gap-1 px-1">
      {BOARD_COLOURS.map((colour) => (
        <button
          key={colour}
          type="button"
          aria-label={names[colour]}
          aria-pressed={value === colour}
          title={names[colour]}
          data-testid={`bar-colour-${colour}`}
          onClick={() => onPick(colour)}
          style={{ background: inks?.[colour] ?? `var(--board-${colour})` }}
          className={`size-5.5 cursor-pointer rounded-full border border-line-strong ${
            value === colour ? 'outline-2 outline-offset-2 outline-text' : ''
          }`}
        />
      ))}
    </span>
  )
}
