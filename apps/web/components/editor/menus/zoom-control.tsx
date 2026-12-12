'use client'

// The zoom at the tool dock's end, as a percent in mono.
// The zoom opens a menu with every zoom and how the stage is shown: rulers, snapping and which platform's
// safe zones, if any. The same zooms are on Ctrl/Cmd+=, Ctrl/Cmd+-, Shift+1, Shift+2 and Ctrl/Cmd+0, the
// rulers on Shift+R.
import { useEffect, useMemo, useState } from 'react'

import { type Editor, zoomPercent } from '@dazbee/editor'
import { ALL_PLATFORMS, SAFE_ZONES, type SafeZoneChoice } from '@dazbee/schema'

import { SWITCH } from '@/components/editor/styles.ts'
import { CheckIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuCheck, MenuDivider, MenuItem, MenuRadio, MenuRadios, MenuSub } from '@/components/ui/menu.tsx'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { keyOf } from '@/lib/shortcut-keys.ts'

import { ShortcutsButton } from './shortcuts-button.tsx'

/** The safe zones' menu row that hides them, beside `ALL_PLATFORMS` and the platforms' names. */
const SAFE_ZONES_OFF = 'off'

const viewOf = (editor: Editor | null) => ({
  rulers: editor?.rulers() ?? false,
  snapping: editor?.snapping() ?? true,
  safeZones: editor?.safeZones() ?? null,
})

/** Whether the rulers and snapping are on and which safe zones show, following Shift+R and the menu. */
function useView(editor: Editor | null) {
  const [view, setView] = useState(() => viewOf(editor))
  useEffect(() => {
    setView(viewOf(editor))
    if (!editor) return
    const stop = editor.onView(() => setView(viewOf(editor)))
    return () => {
      stop()
    }
  }, [editor])
  return view
}

/** The zoom at the dock's end. */
export function ZoomControl({ zoom, editor }: { zoom: number | null; editor: Editor | null }) {
  const t = useMessages()
  const locale = useLocale()
  const percent = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }), [locale])
  const [open, setOpen] = useState(false)
  const view = useView(editor)
  const off = zoom === null || editor === null
  const zooms = [
    { label: t.editor.actions.zoomIn, key: keyOf('zoomIn'), run: () => editor?.zoomIn() },
    { label: t.editor.actions.zoomOut, key: keyOf('zoomOut'), run: () => editor?.zoomOut() },
    { label: t.editor.actions.zoomToFit, key: keyOf('zoomToFit'), run: () => editor?.fitAll() },
    { label: t.editor.actions.zoomToSelection, key: keyOf('zoomToSelection'), run: () => editor?.fitSelection() },
    { label: t.editor.actions.zoomTo100, key: keyOf('zoomTo100'), run: () => editor?.zoomTo(1) },
  ]
  const toggles = [
    { label: t.editor.view.snap, on: view.snapping, flip: () => editor?.setSnapping(!view.snapping) },
    { label: t.editor.view.rulers, on: view.rulers, flip: () => editor?.perform('toggleRulers') },
  ]
  // The bands a platform's interface covers on each 9:16 frame, every platform's together or one's; never
  // exported. The platforms are `SAFE_ZONES`', under their own names.
  const safeZones: { value: string; label: string; choice: SafeZoneChoice | null }[] = [
    { value: SAFE_ZONES_OFF, label: t.editor.view.safeZonesOff, choice: null },
    { value: ALL_PLATFORMS, label: t.editor.view.allPlatforms, choice: ALL_PLATFORMS },
    ...SAFE_ZONES.map((zone) => ({ value: zone.platform, label: zone.platform, choice: zone.platform })),
  ]
  const safeZoneValue = view.safeZones ?? SAFE_ZONES_OFF
  const safeZoneLabel = safeZones.find((row) => row.value === safeZoneValue)?.label ?? t.editor.view.safeZonesOff
  return (
    <span data-zoom className="contents">
      {/* The zoom, opening the menu of zooms and views. */}
      <Menu
        trigger={
          <button
            type="button"
            aria-label={t.editor.zoomMenu}
            disabled={off}
            data-testid="zoom"
            className="flex h-full min-w-12 cursor-pointer items-center justify-center rounded-[inherit] px-2.5 font-mono text-[0.75rem] text-text tabular-nums transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:bg-hover active:bg-pressed disabled:cursor-default disabled:opacity-40"
          >
            {/* The editor's whole percent, which zooming in and out steps from. */}
            {zoom === null ? '' : percent.format(zoomPercent(zoom) / 100)}
          </button>
        }
        tooltip={t.editor.zoomMenu}
        open={open}
        onOpenChange={setOpen}
        label={t.editor.zoomMenu}
        testId="zoom-menu"
        place={{ side: 'bottom', align: 'end', sideOffset: 10, collisionPadding: 12 }}
        className="w-62.5"
      >
        {zooms.map((z) => (
          <MenuItem key={z.label} label={z.label} keys={z.key} onSelect={z.run} />
        ))}
        <MenuDivider />
        {toggles.map((toggle) => (
          <MenuCheck
            key={toggle.label}
            label={toggle.label}
            checked={toggle.on}
            onCheckedChange={toggle.flip}
            mark={<span aria-hidden className={SWITCH} />}
          />
        ))}
        <MenuSub label={t.editor.view.safeZones} value={safeZoneLabel} testId="safe-zones">
          <MenuRadios
            value={safeZoneValue}
            label={t.editor.view.safeZones}
            onValueChange={(value) =>
              editor?.setSafeZones(safeZones.find((row) => row.value === value)?.choice ?? null)
            }
          >
            {safeZones.map((choice) => (
              <MenuRadio
                key={choice.value}
                value={choice.value}
                label={choice.label}
                stayOpen
                data-safe-zones={choice.value}
              >
                {choice.label}
                <CheckIcon size={14} aria-hidden className="invisible shrink-0 group-aria-checked:visible" />
              </MenuRadio>
            ))}
          </MenuRadios>
        </MenuSub>
      </Menu>
      {/* The list of shortcuts opens on ? and from the menus; its button stays out of the dock. */}
      <ShortcutsButton className="hidden" />
    </span>
  )
}
