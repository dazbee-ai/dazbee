'use client'

// Preserved Brand kit picker popover for Studio Home: lets a member toggle the brand kit on/off,
// pick specific colours, fonts, logo, and voice, or jump to the Brand kit page to edit it.
import * as Popover from '@radix-ui/react-popover'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import {
  EMPTY_BRAND_KIT,
  inBrandRoleOrder,
  type KitPicks,
  type StoredBrandKit,
} from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { CaretDownIcon, PaletteIcon } from '@/components/ui/icons.tsx'
import { Tick } from '@/components/ui/tick.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export interface HomeKitState {
  useKit: boolean
  picks: KitPicks | null
}

export function useHomeKitState(
  workspaceId: string,
  brandId: string,
  initialKit: StoredBrandKit | null,
) {
  const kit = useBrandKit(workspaceId, brandId, initialKit) ?? initialKit ?? EMPTY_BRAND_KIT
  const kitEmpty =
    kit.colors.length === 0 &&
    kit.fonts.length === 0 &&
    !kit.logoAssetId &&
    !kit.voice.trim()

  const [kitChoice, setKitChoice] = useState<boolean | null>(null)
  const [offColors, setOffColors] = useState(() => new Set<string>())
  const [offFonts, setOffFonts] = useState(() => new Set<string>())
  const [logo, setLogo] = useState(true)
  const [voice, setVoice] = useState(true)

  const useKit = kitChoice ?? !kitEmpty
  const colors = kit.colors.filter((c) => !offColors.has(c.token))
  const fonts = kit.fonts.filter((f) => !offFonts.has(f.token))

  const picks: KitPicks | null = useKit
    ? {
        colors: colors.map((c) => c.token),
        fonts: fonts.map((f) => f.token),
        logo: Boolean(kit.logoAssetId && logo),
        voice: Boolean(kit.voice.trim() && voice),
      }
    : null

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, token: string) =>
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(token)) next.delete(token)
      else next.add(token)
      return next
    })

  return {
    kit,
    kitEmpty,
    useKit,
    picks,
    offColors,
    offFonts,
    logo,
    voice,
    setUseKit: setKitChoice,
    toggleColor: (token: string) => toggleSet(setOffColors, token),
    toggleFont: (token: string) => toggleSet(setOffFonts, token),
    toggleLogo: () => setLogo((prev) => !prev),
    toggleVoice: () => setVoice((prev) => !prev),
  }
}

export function HomeKitPopover({
  workspaceId,
  brandId,
  brandName,
  state,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  state: ReturnType<typeof useHomeKitState>
}) {
  const t = useMessages()
  const k = t.home.kit
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const { kit, kitEmpty, useKit, offColors, offFonts, logo, voice } = state

  const ring =
    kit.colors.length > 0
      ? `conic-gradient(${kit.colors
          .slice(0, 6)
          .map((c, i, all) => `${c.value} ${(i / all.length) * 100}% ${((i + 1) / all.length) * 100}%`)
          .join(', ')})`
      : undefined

  const openKitPage = () => {
    setOpen(false)
    router.push(brandPath(workspaceId, brandId, 'kit'))
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid="home-kit-button"
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-small font-medium transition-colors',
            useKit && !kitEmpty
              ? 'border-line-strong bg-bg text-text hover:border-text'
              : 'border-line bg-bg text-muted hover:border-line-strong hover:text-text',
          )}
        >
          {ring && useKit ? (
            <span
              aria-hidden
              className="size-3.5 shrink-0 rounded-full ring-1 ring-line-strong"
              style={{ background: ring }}
            />
          ) : (
            <PaletteIcon size={14} aria-hidden className="text-muted" />
          )}
          <span className="hidden sm:inline">{t.home.studio.kitLabel}</span>
          <CaretDownIcon size={11} aria-hidden className="text-subtle" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="pop-in z-40 max-h-[min(26rem,calc(100dvh-6rem))] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-[16px] border border-line-strong bg-bg p-2.5 shadow-popover outline-none"
        >
          {kitEmpty ? (
            <div className="flex flex-col gap-2.5 p-1">
              <p className="text-small leading-snug text-muted">{k.empty}</p>
              <button
                type="button"
                onClick={openKitPage}
                className="inline-flex h-8 w-full cursor-pointer items-center justify-center rounded-full bg-accent-solid px-3 text-small font-medium text-on-accent hover:bg-accent-solid-hover"
              >
                {k.setUp}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="shrink-0 text-small font-semibold text-text">
                    {t.home.brandKit}
                  </span>
                  <span className="truncate text-caption text-muted">{brandName}</span>
                </span>
                <button
                  type="button"
                  onClick={() => state.setUseKit(!useKit)}
                  className={cn(
                    'cursor-pointer rounded-full px-2.5 py-0.5 font-mono text-caption transition-colors',
                    useKit ? 'bg-accent-soft text-accent-text' : 'bg-surface text-muted',
                  )}
                >
                  {useKit ? k.on : k.off}
                </button>
              </div>

              {useKit && (
                <>
                  {kit.colors.length > 0 && (
                    <div className="flex flex-col gap-1 pt-1">
                      <span className="px-1 font-mono text-caption text-subtle">{k.colors}</span>
                      <div className="flex flex-col gap-0.5">
                        {inBrandRoleOrder('color', kit.colors).map((color) => {
                          const on = !offColors.has(color.token)
                          return (
                            <button
                              key={color.token}
                              type="button"
                              onClick={() => state.toggleColor(color.token)}
                              className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2 py-1.5 text-start text-small text-text hover:bg-hover"
                            >
                              <Tick on={on} />
                              <span
                                aria-hidden
                                className="size-3.5 shrink-0 rounded-full border border-line-strong"
                                style={{ backgroundColor: color.value }}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {kitEntryName(t.editor.brandKit.brandRoles, 'color', color)}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {kit.fonts.length > 0 && (
                    <div className="flex flex-col gap-1 pt-1">
                      <span className="px-1 font-mono text-caption text-subtle">{k.fonts}</span>
                      <div className="flex flex-col gap-0.5">
                        {inBrandRoleOrder('font', kit.fonts).map((font) => {
                          const on = !offFonts.has(font.token)
                          return (
                            <button
                              key={font.token}
                              type="button"
                              onClick={() => state.toggleFont(font.token)}
                              className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2 py-1.5 text-start text-small text-text hover:bg-hover"
                            >
                              <Tick on={on} />
                              <span className="min-w-0 flex-1 truncate">
                                {kitEntryName(t.editor.brandKit.brandRoles, 'font', font)}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {(kit.logoAssetId || kit.voice.trim()) && (
                    <div className="flex flex-col gap-0.5 border-t border-line pt-1.5">
                      {kit.logoAssetId && (
                        <button
                          type="button"
                          onClick={state.toggleLogo}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2 py-1.5 text-start text-small text-text hover:bg-hover"
                        >
                          <Tick on={logo} />
                          <span>{k.logo}</span>
                        </button>
                      )}
                      {kit.voice.trim() && (
                        <button
                          type="button"
                          onClick={state.toggleVoice}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2 py-1.5 text-start text-small text-text hover:bg-hover"
                        >
                          <Tick on={voice} />
                          <span>{k.voice}</span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              <div className="border-t border-line pt-1.5">
                <button
                  type="button"
                  onClick={openKitPage}
                  className="w-full cursor-pointer rounded-row px-2 py-1.5 text-start text-small font-medium text-accent-text hover:bg-hover"
                >
                  {k.editKit}
                </button>
              </div>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
