'use client'

// The Brand flyout's "In this design" tab: off-kit colour banner with one-click Fix both / Fix all,
// solid colours with layer counts, "Close to <brand colour>" amber chips, one-click "Use <name>",
// floating "Swap a colour" popover, gradients section, and fonts used in this design.
import { useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { brandRef } from '@dazbee/schema'

import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useEditorDesign, useSelection } from '@/components/editor/editor-hooks.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { DotsThreeIcon } from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { hexText } from '@/lib/colour.ts'
import { type DesignColourUsage, designColourUsages, designGradientUsages } from '@/lib/editor/design-colours.ts'
import { followedFrame } from '@/lib/editor/frame-stepper.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { ColourSwapPopover } from './colour-swap-popover.tsx'
import { designFonts } from './design-fonts.ts'

export function DesignColoursTab({
  editor,
  workspaceId,
  brandId,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
}) {
  const t = useMessages().editor.brandKit
  const locale = useLocale()
  const viewOnly = useViewOnly()
  const { design } = useEditorDesign(editor)
  const selection = useSelection(editor)
  const kit = useBrandKit(workspaceId, brandId)
  const [swapping, setSwapping] = useState<{ hex: string; anchor: HTMLElement | null } | null>(null)

  const kitColors = kit?.colors ?? []
  const usages = designColourUsages(design, kitColors, t.brandRoles)
  const gradients = designGradientUsages(design)
  const fonts = designFonts(design)

  const offKit = usages.filter((u) => !u.kitColor)
  const fixable = offKit.filter((u) => u.closest !== null)
  const activeFrameId = followedFrame(design, selection, null) ?? editor.middleFrame()
  const swappingUsage = swapping ? (usages.find((u) => u.hex === swapping.hex) ?? null) : null

  const fixAll = () => {
    if (viewOnly || fixable.length === 0) return
    const swaps = fixable.flatMap((u) =>
      u.closest ? [{ from: u.hex, to: u.closest.value, bind: brandRef(u.closest.token) }] : [],
    )
    if (swaps.length > 0) editor.session.run('design.swapColours', { swaps })
  }

  const useClosest = (usage: DesignColourUsage) => {
    if (viewOnly || !usage.closest) return
    editor.session.run('design.swapColours', {
      swaps: [{ from: usage.hex, to: usage.closest.value, bind: brandRef(usage.closest.token) }],
    })
  }

  if (usages.length === 0 && gradients.length === 0 && fonts.length === 0) {
    return <EmptyState art="swatches" tight {...t.designEmpty} />
  }

  const fixLabel = fixable.length === 1 ? t.fixOne : fixable.length === 2 ? t.fixBoth : t.fixAll

  return (
    <div
      ref={overlayScroll}
      data-testid="brand-in-design"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-4"
    >
      {offKit.length > 0 && kitColors.length > 0 && (
        <div
          data-testid="off-kit-banner"
          className="flex items-center justify-between gap-2 rounded-[0.75rem] border border-warn-line bg-warn-soft px-3 py-2 text-tiny text-warn-text"
        >
          <span className="min-w-0 flex-1 font-medium">{counted(locale, t.offKitBanner, offKit.length)}</span>
          {!viewOnly && fixable.length > 0 && (
            <button
              type="button"
              onClick={fixAll}
              data-testid="fix-off-kit"
              className="shrink-0 cursor-pointer rounded-full bg-bg/70 px-2.5 py-1 text-tiny font-semibold text-warn-text hover:bg-bg"
            >
              {fixLabel}
            </button>
          )}
        </div>
      )}

      {usages.length > 0 && (
        <section aria-labelledby="design-colors" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 id="design-colors" className="text-caption font-semibold text-text">
              {t.designColors}
            </h3>
            <span className="font-mono text-micro text-muted tabular-nums">{usages.length}</span>
          </div>

          <ul className="flex flex-col gap-1">
            {usages.map((usage) => {
              const label = usage.kitColor ? usage.kitColor.name : hexText(usage.hex)
              return (
                <li
                  key={usage.hex}
                  data-colour={usage.hex}
                  className="group flex items-center gap-2.5 rounded-[0.625rem] px-1.5 py-1.5 hover:bg-hover"
                >
                  <button
                    type="button"
                    disabled={viewOnly}
                    aria-label={format(t.swapRowAction, { colour: label })}
                    onClick={(e) => !viewOnly && setSwapping({ hex: usage.hex, anchor: e.currentTarget })}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start disabled:cursor-default"
                  >
                    <span
                      style={{ backgroundColor: usage.hex }}
                      className="size-8 shrink-0 rounded-[0.5rem] border border-line-strong"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span
                        className={
                          usage.kitColor
                            ? 'truncate text-small font-medium text-text'
                            : 'truncate font-mono text-small font-medium text-text'
                        }
                      >
                        {label}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-micro text-muted">
                        <span className="tabular-nums">{counted(locale, t.layersCount, usage.layerCount)}</span>
                        {usage.closest && (
                          <span className="rounded-full bg-warn-soft px-1.5 py-0.5 text-micro font-medium text-warn-text">
                            {format(t.closeTo, { name: usage.closest.name })}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>

                  {!viewOnly && (
                    <div className="flex shrink-0 items-center gap-1">
                      {usage.closest && (
                        <button
                          type="button"
                          onClick={() => useClosest(usage)}
                          className="h-7 cursor-pointer rounded-full border border-line bg-bg px-2.5 text-micro font-semibold text-text hover:border-line-strong hover:bg-surface"
                        >
                          {format(t.useColour, { name: usage.closest.name })}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={format(t.swapRowAction, { colour: label })}
                        onClick={(e) => setSwapping({ hex: usage.hex, anchor: e.currentTarget })}
                        className="grid size-7 cursor-pointer place-items-center rounded-row text-muted hover:bg-surface hover:text-text"
                      >
                        <DotsThreeIcon size={14} aria-hidden />
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {gradients.length > 0 && (
        <section aria-labelledby="design-gradients" className="flex flex-col gap-2 border-t border-line pt-3">
          <div className="flex items-center justify-between">
            <h3 id="design-gradients" className="text-caption font-semibold text-text">
              {t.inDesignGradients}
            </h3>
            <span className="font-mono text-micro text-muted tabular-nums">{gradients.length}</span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {gradients.map((grad) => (
              <li
                key={grad.key}
                className="flex items-center gap-2.5 rounded-[0.625rem] border border-line bg-bg px-2 py-2"
              >
                <span
                  style={{ background: grad.css }}
                  className="size-8 shrink-0 rounded-[0.5rem] border border-line-strong"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-mono text-tiny font-medium text-text">
                    {grad.stops.map((s) => hexText(s)).join(' → ')}
                  </span>
                  <span className="text-micro text-muted tabular-nums">
                    {counted(locale, t.layersCount, grad.layerCount)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {fonts.length > 0 && (
        <section aria-labelledby="design-fonts" className="flex flex-col gap-2 border-t border-line pt-3">
          <div className="flex items-center justify-between">
            <h3 id="design-fonts" className="text-caption font-semibold text-text">
              {t.designFonts}
            </h3>
            <span className="font-mono text-micro text-muted tabular-nums">{fonts.length}</span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {fonts.map((family) => (
              <li
                key={family}
                className="truncate rounded-[0.625rem] border border-line bg-bg px-3 py-2 text-small text-text"
                style={{ fontFamily: `"${family}", var(--font-sans)` }}
              >
                {family}
              </li>
            ))}
          </ul>
        </section>
      )}

      {swappingUsage && !viewOnly && (
        <ColourSwapPopover
          key={swappingUsage.hex}
          editor={editor}
          design={design}
          usage={swappingUsage}
          kitColors={kitColors}
          activeFrameId={activeFrameId}
          anchor={swapping?.anchor ?? null}
          onClose={() => setSwapping(null)}
        />
      )}
    </div>
  )
}
