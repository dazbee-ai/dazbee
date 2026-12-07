'use client'

// The "Swap a colour" popover floating beside the Brand panel: compares From → Swap to, offers
// the brand kit's colours in a 6-column swatch grid plus a custom hex input, lets the user scope to
// all frames or the active frame, shows a live count of layers that will change, and runs a single
// `design.swapColours` command.
import * as Popover from '@radix-ui/react-popover'
import { useLayoutEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { type BrandColor, brandRef, type Design, inBrandRoleOrder } from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBesideFlyout } from '@/components/editor/beside-panel.ts'
import { ArrowRightIcon, CheckIcon, XIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { hexOf, hexText, parseHex } from '@/lib/colour.ts'
import { countSwapImpact, type DesignColourUsage } from '@/lib/editor/design-colours.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted } from '@/lib/i18n/index.ts'

interface TargetChoice {
  hex: string
  name: string | null
  token: string | null
}

export function ColourSwapPopover({
  editor,
  design,
  usage,
  kitColors,
  activeFrameId,
  anchor,
  onClose,
}: {
  editor: Editor
  design: Design
  usage: DesignColourUsage
  kitColors: readonly BrandColor[]
  activeFrameId: string | null
  anchor: HTMLElement | null
  onClose: () => void
}) {
  const t = useMessages().editor.brandKit
  const locale = useLocale()
  const beside = useBesideFlyout()
  const orderedKit = inBrandRoleOrder('color', [...kitColors])

  const initialTarget = (): TargetChoice => {
    if (usage.closest) {
      return { hex: usage.closest.hex, name: usage.closest.name, token: usage.closest.token }
    }
    const first = orderedKit.find((c) => hexOf(c.value).toUpperCase() !== usage.hex)
    if (first) {
      return {
        hex: hexOf(first.value).toUpperCase(),
        name: kitEntryName(t.brandRoles, 'color', first),
        token: first.token,
      }
    }
    return { hex: usage.hex, name: null, token: null }
  }

  const [target, setTarget] = useState<TargetChoice>(initialTarget)
  const [hexDraft, setHexDraft] = useState(() => hexText(initialTarget().hex))
  const [allFrames, setAllFrames] = useState(true)

  useLayoutEffect(() => {
    beside.measure(anchor)
  }, [anchor, beside])

  const frameCount = Object.keys(design.frames).length
  const scopeIds = !allFrames && activeFrameId ? [activeFrameId] : undefined
  const impact = countSwapImpact(design, usage.hex, scopeIds)
  const sameColour = target.hex === usage.hex && (target.token ? usage.kitColor?.token === target.token : true)

  const pickKit = (color: BrandColor) => {
    const hex = hexOf(color.value).toUpperCase()
    const name = kitEntryName(t.brandRoles, 'color', color)
    setTarget({ hex, name, token: color.token })
    setHexDraft(hexText(hex))
  }

  const commitHex = (raw: string) => {
    const parsed = parseHex(raw)
    if (!parsed) {
      setHexDraft(hexText(target.hex))
      return
    }
    const hex = hexOf(parsed).toUpperCase()
    const match = orderedKit.find((c) => hexOf(c.value).toUpperCase() === hex)
    setTarget({
      hex,
      name: match ? kitEntryName(t.brandRoles, 'color', match) : null,
      token: match ? match.token : null,
    })
    setHexDraft(hexText(hex))
  }

  const runSwap = () => {
    if (impact === 0) return
    editor.session.run('design.swapColours', {
      swaps: [
        {
          from: usage.hex,
          to: `${target.hex}FF`,
          ...(target.token ? { bind: brandRef(target.token) } : {}),
        },
      ],
      ...(scopeIds ? { frameIds: scopeIds } : {}),
    })
    onClose()
  }

  const virtualRef = useRef<{ getBoundingClientRect: () => DOMRect }>({
    getBoundingClientRect: () =>
      anchor?.getBoundingClientRect() ??
      document.getElementById('editor-flyout')?.getBoundingClientRect() ??
      new DOMRect(340, 140, 0, 0),
  })
  virtualRef.current = {
    getBoundingClientRect: () =>
      anchor?.getBoundingClientRect() ??
      document.getElementById('editor-flyout')?.getBoundingClientRect() ??
      new DOMRect(340, 140, 0, 0),
  }

  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={virtualRef} />
      <Popover.Portal>
        <Popover.Content
          side={beside.side}
          sideOffset={beside.sideOffset}
          align="start"
          collisionPadding={12}
          aria-label={t.swapTitle}
          data-testid="colour-swap-popover"
          className="pop-in z-30 flex w-82.5 max-w-[calc(100vw-24px)] flex-col gap-3.5 rounded-2xl border border-line bg-bg p-4 text-text shadow-panel outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-body font-semibold text-text">{t.swapTitle}</h3>
            <button
              type="button"
              aria-label={t.dismiss}
              onClick={onClose}
              className="grid size-7 cursor-pointer place-items-center rounded-row text-muted hover:bg-hover hover:text-text"
            >
              <XIcon size={13} aria-hidden />
            </button>
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="flex min-w-0 items-center gap-2 rounded-[0.625rem] border border-line bg-surface p-2">
              <span
                style={{ backgroundColor: usage.hex }}
                className="size-7 shrink-0 rounded-[0.4375rem] border border-line-strong"
              />
              <div className="flex min-w-0 flex-col">
                <span className="text-micro text-muted">{t.swapFrom}</span>
                <span className="truncate font-mono text-tiny font-medium text-text">
                  {usage.kitColor ? usage.kitColor.name : hexText(usage.hex)}
                </span>
              </div>
            </div>

            <ArrowRightIcon size={14} aria-hidden className="shrink-0 text-subtle rtl:rotate-180" />

            <div className="flex min-w-0 items-center gap-2 rounded-[0.625rem] border border-line bg-surface p-2">
              <span
                style={{ backgroundColor: target.hex }}
                className="size-7 shrink-0 rounded-[0.4375rem] border border-line-strong"
              />
              <div className="flex min-w-0 flex-col">
                <span className="text-micro text-muted">{t.swapTo}</span>
                <span className="truncate font-mono text-tiny font-medium text-text">
                  {target.name ?? hexText(target.hex)}
                </span>
              </div>
            </div>
          </div>

          {orderedKit.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-tiny font-medium text-muted">{t.swapTo}</span>
              <ul className="grid grid-cols-6 gap-2">
                {orderedKit.map((c) => {
                  const hex = hexOf(c.value).toUpperCase()
                  const name = kitEntryName(t.brandRoles, 'color', c)
                  const selected = target.token === c.token
                  return (
                    <li key={c.token}>
                      <button
                        type="button"
                        aria-label={name}
                        aria-pressed={selected}
                        title={`${name} · ${hexText(hex)}`}
                        onClick={() => pickKit(c)}
                        style={{ backgroundColor: hex }}
                        className={cn(
                          'relative grid aspect-square w-full cursor-pointer place-items-center rounded-[0.5rem] border border-line-strong transition-transform duration-[var(--chrome-fast)] hover:scale-105',
                          selected && 'ring-2 ring-accent ring-offset-2 ring-offset-bg',
                        )}
                      >
                        {selected && (
                          <span className="grid size-4 place-items-center rounded-full bg-bg/85 text-text">
                            <CheckIcon size={10} aria-hidden />
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-2">
            <label className="flex flex-1 items-center gap-2 rounded-[0.625rem] border border-line bg-surface px-2.5 py-1.5 focus-within:border-accent">
              <input
                name="swap-color-picker"
                type="color"
                value={target.hex}
                aria-label={t.swapTo}
                onChange={(e) => commitHex(e.target.value)}
                className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span className="text-micro text-muted">{t.customHex}</span>
              <input
                name="swap-hex"
                value={hexDraft}
                spellCheck={false}
                onChange={(e) => setHexDraft(e.target.value)}
                onBlur={() => commitHex(hexDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitHex(hexDraft)
                }}
                className="min-w-0 flex-1 bg-transparent font-mono text-tiny uppercase text-text outline-none"
              />
            </label>
          </div>

          {frameCount > 1 && activeFrameId && (
            <label className="flex cursor-pointer items-center gap-2 text-small text-text">
              <input
                name="swap-all-frames"
                type="checkbox"
                checked={allFrames}
                onChange={(e) => setAllFrames(e.target.checked)}
                className="size-4 accent-accent"
              />
              <span>{counted(locale, t.swapInAllFrames, frameCount)}</span>
            </label>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <span className="font-mono text-tiny text-muted tabular-nums">
              {impact === 0 ? t.swapNoChanges : counted(locale, t.swapLayersChange, impact)}
            </span>
            <button
              type="button"
              disabled={impact === 0 || sameColour}
              onClick={runSwap}
              data-testid="swap-colour-confirm"
              className="inline-flex h-8.5 cursor-pointer items-center rounded-full bg-accent-solid px-4 text-small font-semibold text-on-accent hover:bg-accent-solid-hover disabled:cursor-default disabled:opacity-40"
            >
              {t.swapAction}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
