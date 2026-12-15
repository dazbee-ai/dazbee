'use client'

// The Solid tab of the floating colour picker: 2D saturation/brightness area, eyedropper, hue and
// opacity sliders, Hex/RGB/HSL readout, WCAG contrast check, brand kit swatches with Add to kit,
// colours in this design, and recent colours.
import { useEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { alphaOf, BRAND_KIT_LIMITS, inBrandRoleOrder, withAlpha } from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { changeKit, saveWaitingKit, useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { EyedropperButton } from '@/components/editor/edit-panel/eyedropper.tsx'
import { clamp, NumberField, useDraft } from '@/components/editor/edit-panel/number-field.tsx'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { CheckIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { hexOf, typedHexChange } from '@/lib/colour.ts'
import {
  bestTextContrast,
  hexToHsl,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  parseHslInput,
  parseRgbInput,
} from '@/lib/editor/colour-math.ts'
import { designColours } from '@/lib/editor/design-colours.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { rememberColour, useShownRecent } from './recent-swatches.tsx'

type Format = 'hex' | 'rgb' | 'hsl'

const SAMPLE_AA = 'Aa'
const HUE_GRADIENT = 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)'

/** Formats `#RRGGBB` in the chosen colour format for the editable readout. */
function formatValue(hex: string, mode: Format): string {
  if (mode === 'hex') return hex.replace(/^#/, '').toUpperCase()
  if (mode === 'rgb') {
    const { r, g, b } = hexToRgb(hex)
    return `${r}, ${g}, ${b}`
  }
  const { h, s, l } = hexToHsl(hex)
  return `${h}, ${s}%, ${l}%`
}

/** Parses an edited colour string in `mode` into a colour updater, or null when invalid. */
function parseValue(text: string, mode: Format): ((now: string) => string) | null {
  if (mode === 'hex') {
    const change = typedHexChange(text)
    return change ? (now) => change(now) : null
  }
  const hex = mode === 'rgb' ? parseRgbInput(text) : parseHslInput(text)
  return hex ? (now) => withAlpha(hex, alphaOf(now)) : null
}

/** Unique brand-kit token for a newly added colour. */
function nextColorToken(existing: ReadonlySet<string>, hex: string): string {
  const base = `color-${hex.replace(/^#/, '').toLowerCase()}`
  if (!existing.has(base)) return base
  for (let i = 2; i < 100; i++) {
    const next = `${base}-${i}`
    if (!existing.has(next)) return next
  }
  return `color-${Date.now()}`
}

export function SolidPicker({
  color,
  workspaceId,
  brandId,
  editor,
  onSet,
  onBrand,
}: {
  color: string
  workspaceId: string
  brandId: string
  editor: Editor
  onSet: (to: (now: string) => string) => void
  onBrand?: ((token: string, hex: string) => void) | undefined
}) {
  const t = useMessages().editor
  const c = t.bar.colourPanel
  const roles = t.brandKit.brandRoles
  const viewOnly = useViewOnly()
  const kit = useBrandKit(workspaceId, brandId)
  const kitColors = inBrandRoleOrder('color', kit?.colors ?? [])
  const recent = useShownRecent(workspaceId, brandId)
  const inDesign = designColours(editor.design())

  const hex = hexOf(color).toUpperCase()
  const alpha = alphaOf(color)
  const hsv = hexToHsv(hex)
  // Keep hue stable while saturation or brightness reaches 0 so dragging to black/white doesn't snap hue to 0.
  const [hue, setHue] = useState(hsv.h)
  if (hsv.s > 0.01 && hsv.v > 0.01 && Math.abs(hsv.h - hue) > 1.5) setHue(hsv.h)

  const [mode, setMode] = useState<Format>('hex')
  const [draft, setDraft, typedNow] = useDraft()

  const gesture = useRef<(() => void) | null>(null)
  const dragBox = useRef<DOMRect | null>(null)
  const pendingMove = useRef<{ raf: number; run: (() => void) | null }>({ raf: 0, run: null })
  const flushMove = () => {
    const p = pendingMove.current
    if (p.raf) {
      cancelAnimationFrame(p.raf)
      p.raf = 0
    }
    if (p.run) {
      const fn = p.run
      p.run = null
      fn()
    }
  }
  const scheduleMove = (run: () => void) => {
    const p = pendingMove.current
    p.run = run
    if (!p.raf) p.raf = requestAnimationFrame(flushMove)
  }
  useEffect(
    () => () => {
      if (pendingMove.current.raf) cancelAnimationFrame(pendingMove.current.raf)
      gesture.current?.()
    },
    [],
  )
  const endGesture = () => {
    flushMove()
    dragBox.current = null
    gesture.current?.()
    gesture.current = null
  }

  const writeHex = (nextHex: string, record = false) => {
    const upper = hexOf(nextHex).toUpperCase()
    if (record) rememberColour(brandId, upper)
    onSet((now) => withAlpha(upper, alphaOf(now)))
  }

  const writeAlpha = (next: number) => {
    const clamped = clamp(next, 0, 1)
    onSet((now) => withAlpha(hexOf(now), clamped))
  }

  const commitText = (text: string) => {
    const typed = typedNow.current !== null
    setDraft(null)
    const change = parseValue(text, mode)
    if (!change) return
    const next = change(color)
    if (typed) rememberColour(brandId, hexOf(next))
    if (next !== color) onSet(change)
  }

  const inKit = kitColors.some((entry) => hexOf(entry.value).toUpperCase() === hex)
  const canAddToKit = !viewOnly && kit !== null && !inKit && kit.colors.length < BRAND_KIT_LIMITS.color
  const addToKit = () => {
    if (!canAddToKit || !kit) return
    const used = new Set([
      ...kit.colors.map((x) => x.token),
      ...kit.fonts.map((x) => x.token),
      ...kit.textStyles.map((x) => x.token),
    ])
    const entry = { token: nextColorToken(used, hex), name: hex, value: `${hex}FF` }
    changeKit(workspaceId, brandId, { ...kit, colors: [...kit.colors, entry] })
    saveWaitingKit(brandId)
  }

  const contrast = bestTextContrast(
    hex,
    kitColors.map((entry) => {
      const name = kitEntryName(roles, 'color', entry)
      return { name: name.toLowerCase() === 'text' ? c.ink : name, value: entry.value }
    }),
    { white: c.white, dark: c.ink },
  )
  const contrastLabel = format(
    contrast.level === 'good' ? c.contrastGood : contrast.level === 'ok' ? c.contrastOk : c.contrastPoor,
    { name: contrast.fgName },
  )
  const ratioText = `${contrast.ratio.toFixed(1)}:1`
  const hueHex = hsvToHex({ h: hue, s: 1, v: 1 })
  const displayed = draft ?? formatValue(hex, mode)

  return (
    <div className="flex flex-col gap-3" data-testid="solid-picker">
      {/* 2D Saturation / Brightness area */}
      <div
        dir="ltr"
        role="group"
        aria-label={c.colourArea}
        data-testid="colour-area"
        onPointerDown={(event) => {
          if (viewOnly || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.current = editor.beginGesture()
          const box = event.currentTarget.getBoundingClientRect()
          dragBox.current = box
          const s = clamp((event.clientX - box.left) / box.width, 0, 1)
          const v = clamp(1 - (event.clientY - box.top) / box.height, 0, 1)
          writeHex(hsvToHex({ h: hue, s, v }))
        }}
        onPointerMove={(event) => {
          const box = dragBox.current
          if (!event.currentTarget.hasPointerCapture(event.pointerId) || !box) return
          const { clientX, clientY } = event
          scheduleMove(() => {
            const s = clamp((clientX - box.left) / box.width, 0, 1)
            const v = clamp(1 - (clientY - box.top) / box.height, 0, 1)
            writeHex(hsvToHex({ h: hue, s, v }))
          })
        }}
        onPointerUp={() => {
          flushMove()
          rememberColour(brandId, hex)
          endGesture()
        }}
        onPointerCancel={endGesture}
        onLostPointerCapture={endGesture}
        className="relative h-42 w-full cursor-crosshair touch-none overflow-hidden rounded-xl border border-line"
        style={{
          background: `linear-gradient(0deg,#000,transparent),linear-gradient(90deg,#fff,${hueHex})`,
        }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute size-4 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.3),0_2px_6px_rgb(0_0_0/0.25)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }}
        />
      </div>

      {/* Eyedropper + Hue & Opacity sliders */}
      <div className="flex items-center gap-2.5">
        <div className="grid size-9 shrink-0 place-items-center rounded-[0.625rem] border border-line bg-bg">
          <EyedropperButton editor={editor} onPick={(picked) => writeHex(picked, true)} />
        </div>
        <div dir="ltr" className="flex min-w-0 flex-1 flex-col gap-3">
          <div
            role="slider"
            tabIndex={viewOnly ? -1 : 0}
            aria-label={c.hue}
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(hue)}
            data-testid="colour-hue"
            onPointerDown={(event) => {
              if (viewOnly || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              gesture.current = editor.beginGesture()
              const box = event.currentTarget.getBoundingClientRect()
              dragBox.current = box
              const nextHue = clamp((event.clientX - box.left) / box.width, 0, 1) * 360
              setHue(nextHue)
              writeHex(hsvToHex({ h: nextHue, s: hsv.s, v: hsv.v }))
            }}
            onPointerMove={(event) => {
              const box = dragBox.current
              if (!event.currentTarget.hasPointerCapture(event.pointerId) || !box) return
              const { clientX } = event
              scheduleMove(() => {
                const nextHue = clamp((clientX - box.left) / box.width, 0, 1) * 360
                setHue(nextHue)
                writeHex(hsvToHex({ h: nextHue, s: hsv.s, v: hsv.v }))
              })
            }}
            onPointerUp={endGesture}
            onPointerCancel={endGesture}
            onLostPointerCapture={endGesture}
            onKeyDown={(event) => {
              if (viewOnly) return
              const step = event.shiftKey ? 15 : 3
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              event.stopPropagation()
              const nextHue = (hue + (event.key === 'ArrowRight' ? step : -step) + 360) % 360
              setHue(nextHue)
              writeHex(hsvToHex({ h: nextHue, s: hsv.s, v: hsv.v }))
            }}
            className={cn('relative h-3 w-full cursor-pointer touch-none rounded-full', FOCUS_RING)}
            style={{ background: HUE_GRADIENT }}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 size-4.5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)]"
              style={{ left: `${(hue / 360) * 100}%`, backgroundColor: hueHex }}
            />
          </div>
          <div
            role="slider"
            tabIndex={viewOnly ? -1 : 0}
            aria-label={t.props.opacity}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(alpha * 100)}
            data-testid="colour-alpha"
            onPointerDown={(event) => {
              if (viewOnly || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              gesture.current = editor.beginGesture()
              const box = event.currentTarget.getBoundingClientRect()
              dragBox.current = box
              writeAlpha((event.clientX - box.left) / box.width)
            }}
            onPointerMove={(event) => {
              const box = dragBox.current
              if (!event.currentTarget.hasPointerCapture(event.pointerId) || !box) return
              const { clientX } = event
              scheduleMove(() => writeAlpha((clientX - box.left) / box.width))
            }}
            onPointerUp={endGesture}
            onPointerCancel={endGesture}
            onLostPointerCapture={endGesture}
            onKeyDown={(event) => {
              if (viewOnly) return
              const step = event.shiftKey ? 0.1 : 0.01
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              event.stopPropagation()
              writeAlpha(alpha + (event.key === 'ArrowRight' ? step : -step))
            }}
            className={cn('checker relative h-3 w-full cursor-pointer touch-none rounded-full', FOCUS_RING)}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{ background: `linear-gradient(90deg,transparent,${hex})` }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 size-4.5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)]"
              style={{ left: `${alpha * 100}%`, backgroundColor: hex }}
            />
          </div>
        </div>
      </div>

      {/* Format select + Hex/RGB/HSL input + Opacity */}
      <div className="flex items-center gap-1.5">
        <div className="w-[4.75rem] shrink-0">
          <Select
            name="colour-format"
            label={c.format}
            value={mode}
            options={(['hex', 'rgb', 'hsl'] as const).map((id) => ({ value: id, label: c.formats[id] }))}
            onChange={(next) => {
              setDraft(null)
              setMode(next as Format)
            }}
            className="h-9 rounded-[0.625rem] border border-line bg-bg px-2.5 text-small"
            testId="colour-format"
          />
        </div>
        <input
          name="colour-value"
          dir="ltr"
          aria-label={c.formats[mode]}
          value={displayed}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => typedNow.current !== null && commitText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitText(event.currentTarget.value)
            event.stopPropagation()
          }}
          className="h-9 min-w-0 flex-1 rounded-[0.625rem] border border-line bg-bg px-2.5 font-mono text-small text-text outline-none focus:border-accent"
        />
        <div className="w-[4rem] shrink-0">
          <NumberField
            label=""
            name={t.props.opacity}
            value={Math.round(alpha * 100) / 100}
            scale={100}
            min={0}
            max={1}
            unit="%"
            line={false}
            showFill={false}
            editor={editor}
            className="h-9 bg-bg"
            onSet={writeAlpha}
            onEach={(change) => writeAlpha(change(alpha))}
          />
        </div>
      </div>

      {/* WCAG contrast bar */}
      <div
        data-testid="colour-contrast"
        className="flex items-center gap-2 rounded-[0.625rem] bg-surface px-2.5 py-2 text-caption"
      >
        <span
          aria-hidden
          className="grid h-5 w-6.5 shrink-0 place-items-center rounded-[5px] text-micro font-bold shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]"
          style={{ backgroundColor: hex, color: contrast.fgHex }}
        >
          {SAMPLE_AA}
        </span>
        <span className="min-w-0 flex-1 truncate text-text">{contrastLabel}</span>
        <span
          className={cn(
            'shrink-0 font-mono text-caption font-medium tabular-nums',
            contrast.level === 'good' ? 'text-success' : contrast.level === 'ok' ? 'text-warning' : 'text-danger',
          )}
        >
          {ratioText}
        </span>
      </div>

      {/* Brand kit swatches + Add to kit */}
      {(kitColors.length > 0 || canAddToKit) && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-semibold text-text">{c.brandKit}</span>
            {canAddToKit ? (
              <button
                type="button"
                data-testid="add-to-kit"
                onClick={addToKit}
                className="inline-flex cursor-pointer items-center gap-1 text-caption font-semibold text-text hover:text-accent-text"
              >
                <PlusIcon size={12} aria-hidden />
                {c.addToKit}
              </button>
            ) : (
              inKit && <span className="text-caption text-muted">{c.addedToKit}</span>
            )}
          </div>
          {kitColors.length > 0 && (
            <div role="group" aria-label={c.brandKit} className="grid grid-cols-6 gap-1.5">
              {kitColors.map((entry) => {
                const entryHex = hexOf(entry.value).toUpperCase()
                const active = entryHex === hex
                const entryName = kitEntryName(roles, 'color', entry)
                const checkColor = bestTextContrast(entryHex, [], { white: c.white, dark: c.ink }).fgHex
                return (
                  <button
                    key={entry.token}
                    type="button"
                    aria-label={entryName}
                    aria-pressed={active}
                    title={`${entryName} · ${entryHex}`}
                    onClick={() => (onBrand ? onBrand(entry.token, entryHex) : writeHex(entryHex, true))}
                    className="group flex min-w-0 cursor-pointer flex-col items-center gap-1 text-center"
                  >
                    <span
                      className={cn(
                        'grid h-8.5 w-full place-items-center rounded-[9px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform duration-[var(--chrome-fast)] group-hover:scale-105',
                        active && 'outline-2 outline-offset-2 outline-accent',
                      )}
                      style={{ backgroundColor: entryHex, color: checkColor }}
                    >
                      {active && <CheckIcon size={13} weight="bold" aria-hidden />}
                    </span>
                    <span className="w-full truncate text-micro text-muted">{entryName}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* In this design */}
      {inDesign.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-semibold text-text">{c.inDesign}</span>
            <span className="font-mono text-caption text-muted tabular-nums">{inDesign.length}</span>
          </div>
          <div role="group" aria-label={c.inDesign} className="flex flex-wrap gap-1.5">
            {inDesign.map((swatchHex) => (
              <button
                key={swatchHex}
                type="button"
                aria-label={swatchHex}
                title={swatchHex}
                onClick={() => writeHex(swatchHex, true)}
                className={cn(
                  'size-6.5 cursor-pointer rounded-[7px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform duration-[var(--chrome-fast)] hover:scale-105',
                  FOCUS_RING,
                  swatchHex === hex && 'outline-2 outline-offset-1 outline-accent',
                )}
                style={{ backgroundColor: swatchHex }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Recent */}
      {recent.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-semibold text-text">{c.recent}</span>
          <div role="group" aria-label={c.recent} className="flex flex-wrap gap-1.5">
            {recent.map((swatchHex) => (
              <button
                key={swatchHex}
                type="button"
                aria-label={swatchHex}
                title={swatchHex}
                onClick={() => writeHex(swatchHex)}
                className={cn(
                  'size-6.5 cursor-pointer rounded-[7px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform duration-[var(--chrome-fast)] hover:scale-105',
                  FOCUS_RING,
                  swatchHex === hex && 'outline-2 outline-offset-1 outline-accent',
                )}
                style={{ backgroundColor: swatchHex }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
