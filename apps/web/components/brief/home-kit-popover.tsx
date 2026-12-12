'use client'

// The Home brief's Brand kit picker (`mocks/02-home/home-kit`): the whole kit, each colour, font, the
// logo and the voice ticked or not, an on/off chip for the kit as a whole, and Edit brand kit.
import { useRouter } from 'next/navigation'
import { type Dispatch, type ReactNode, type SetStateAction, useState } from 'react'

import { EMPTY_BRAND_KIT, inBrandRoleOrder, type KitPicks, type StoredBrandKit } from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { Button } from '@/components/ui/button.tsx'
import { chipStyles } from '@/components/ui/chip.tsx'
import { CaretDownIcon, PaletteIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, MENU_DIVIDER, MENU_ITEM } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { PICKER, PICKER_PLACE } from '@/components/ui/round-size-popover.tsx'
import { Tick } from '@/components/ui/tick.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** A row of the kit picker: 32 px, a tick, then what it picks. */
const KIT_ROW = cn(MENU_ITEM, 'h-8 justify-start')
/** A short mono line over a group of the kit's parts. */
const KIT_HEADING = 'px-2.5 pt-2 pb-0.5 font-mono text-micro text-muted'

/** The kit's parts a round uses: all of it, or what was unticked taken out, or none while it is off. */
export function useHomeKitState(workspaceId: string, brandId: string, initialKit: StoredBrandKit | null) {
  const kit = useBrandKit(workspaceId, brandId, initialKit) ?? initialKit ?? EMPTY_BRAND_KIT
  const kitEmpty = kit.colors.length === 0 && kit.fonts.length === 0 && !kit.logoAssetId && !kit.voice.trim()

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

  const toggleSet = (setter: Dispatch<SetStateAction<Set<string>>>, token: string) =>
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
  const roles = t.editor.brandKit.brandRoles
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const { kit, kitEmpty, useKit, offColors, offFonts, logo, voice } = state

  // The kit's colours as slices of one dot, as the mock's button shows them.
  const dot =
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
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={t.home.brandKit}
      testId="home-kit-popover"
      place={PICKER_PLACE}
      className="flex w-84 flex-col p-2.5"
      trigger={
        <button
          type="button"
          data-testid="home-kit-button"
          aria-label={t.home.studio.kitLabel}
          className={cn(PICKER, 'gap-1.5 border-line-strong px-2.5', !(useKit && !kitEmpty) && 'text-muted')}
        >
          {dot && useKit && !kitEmpty ? (
            <span
              aria-hidden
              className="size-3.5 shrink-0 rounded-full ring-1 ring-line-strong"
              style={{ background: dot }}
            />
          ) : (
            <PaletteIcon className="size-3.5 shrink-0 text-muted" aria-hidden />
          )}
          <span className="hidden @min-[52rem]:inline">{t.home.studio.kitLabel}</span>
          <CaretDownIcon className="size-3.5 shrink-0 text-muted" aria-hidden />
        </button>
      }
    >
      {kitEmpty ? (
        <div className="flex flex-col gap-3 p-1.5">
          <p className="text-muted">{k.empty}</p>
          <Button variant="primary" size="md" className="w-full" onClick={openKitPage}>
            {k.setUp}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 px-1 pt-0.5 pb-1">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="shrink-0 font-semibold">{t.home.brandKit}</span>
              <span className="truncate text-label text-muted" title={brandName}>
                {brandName}
              </span>
            </span>
            <button
              type="button"
              aria-pressed={useKit}
              data-testid="home-kit-on"
              onClick={() => state.setUseKit(!useKit)}
              className={cn(
                chipStyles({ tone: useKit ? 'accent' : 'quiet', mono: true }),
                'h-5.5 cursor-pointer px-2.5 text-micro font-normal transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
                FOCUS_RING,
              )}
            >
              {useKit ? k.on : k.off}
            </button>
          </div>

          {useKit && kit.colors.length > 0 && (
            <>
              <p className={KIT_HEADING}>{k.colors}</p>
              {inBrandRoleOrder('color', kit.colors).map((color) => (
                <KitRow
                  key={color.token}
                  on={!offColors.has(color.token)}
                  onToggle={() => state.toggleColor(color.token)}
                >
                  <span
                    aria-hidden
                    className="size-3.5 shrink-0 rounded-full ring-1 ring-line-strong"
                    style={{ backgroundColor: color.value }}
                  />
                  <span className="min-w-0 flex-1 truncate">{kitEntryName(roles, 'color', color)}</span>
                </KitRow>
              ))}
            </>
          )}

          {useKit && kit.fonts.length > 0 && (
            <>
              <p className={KIT_HEADING}>{k.fonts}</p>
              {inBrandRoleOrder('font', kit.fonts).map((font) => (
                <KitRow key={font.token} on={!offFonts.has(font.token)} onToggle={() => state.toggleFont(font.token)}>
                  <span className="min-w-0 flex-1 truncate">{kitEntryName(roles, 'font', font)}</span>
                </KitRow>
              ))}
            </>
          )}

          {useKit && (kit.logoAssetId || kit.voice.trim()) && (
            <>
              <div role="separator" className={MENU_DIVIDER} />
              {kit.logoAssetId && (
                <KitRow on={logo} onToggle={state.toggleLogo}>
                  <span>{k.logo}</span>
                </KitRow>
              )}
              {kit.voice.trim() && (
                <KitRow on={voice} onToggle={state.toggleVoice}>
                  <span>{k.voice}</span>
                </KitRow>
              )}
            </>
          )}

          <div role="separator" className={MENU_DIVIDER} />
          <button type="button" onClick={openKitPage} className={cn(KIT_ROW, 'h-9 font-medium text-accent-text')}>
            {k.editKit}
          </button>
        </>
      )}
    </Popover>
  )
}

/** A part of the kit the round uses or not: a checkbox row with a tick at its start. */
function KitRow({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onToggle} className={KIT_ROW}>
      <Tick on={on} look="ink" />
      {children}
    </button>
  )
}
