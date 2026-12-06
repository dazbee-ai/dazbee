'use client'

// Create from scratch at the top of Home (`mocks/02-home/home-scratch`): the ink-edged button, and
// its menu of the four everyday blank sizes, each with its shape and size, and Template.
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { SIZE_PRESETS } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import { FrameCornersIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { MENU_ITEM } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuHeading, MenuItem } from '@/components/ui/menu.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { BRIEF_SIZES, type BriefSize, sizeText } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** A row of the menu: 38 px, a shape or an icon in a 20 px column, then its words. */
const ROW = cn(MENU_ITEM, 'h-9.5 justify-start gap-3 rounded-[0.625rem] font-medium')
/** The largest side of a size's shape, in mock px. */
const SHAPE = 16

export function CreateScratchMenu({
  workspaceId,
  brandId,
  startBlank,
}: {
  workspaceId: string
  brandId: string
  startBlank: (sizeId: BriefSize) => Promise<void>
}) {
  const t = useMessages()
  const s = t.home.studio
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      label={s.createFromScratch}
      testId="create-from-scratch-menu"
      place={{ side: 'bottom', align: 'end', sideOffset: 7 }}
      className="w-66 p-2"
      trigger={
        <button
          type="button"
          data-testid="create-from-scratch"
          className={cn(buttonStyles({ variant: 'outline', size: 'lg' }), 'ps-3.5 text-body')}
        >
          <FrameCornersIcon className="size-4" aria-hidden />
          <span>{s.createFromScratch}</span>
        </button>
      }
    >
      <MenuHeading className="px-2.5 pt-1.5 pb-1 font-mono text-micro text-muted">{s.createScratchHeading}</MenuHeading>
      {BRIEF_SIZES.map((id) => {
        const preset = SIZE_PRESETS.find((item) => item.id === id)
        if (!preset) return null
        const scale = SHAPE / Math.max(preset.width, preset.height)
        const name = t.editor.sizes.preset[id]
        return (
          <MenuItem
            key={id}
            label={name}
            why={pending ? s.starting : null}
            testId={`start-blank-${id}`}
            onSelect={() => startTransition(() => startBlank(id))}
            className={ROW}
          >
            <span aria-hidden className="grid w-5 shrink-0 place-items-center">
              <span
                className="rounded-[0.125rem] border border-line-strong bg-surface"
                style={{
                  width: `${Math.round(preset.width * scale) / 16}rem`,
                  height: `${Math.round(preset.height * scale) / 16}rem`,
                }}
              />
            </span>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="font-mono text-micro font-normal text-muted tabular-nums">
              {sizeText(preset.width, preset.height)}
            </span>
          </MenuItem>
        )
      })}
      <MenuDivider />
      <MenuItem
        label={t.home.fromTemplate}
        testId="start-template"
        onSelect={() => router.push(brandPath(workspaceId, brandId, 'templates'))}
        className={ROW}
      >
        <span aria-hidden className="grid w-5 shrink-0 place-items-center text-muted">
          <SquaresFourIcon className="size-4" />
        </span>
        <span>{t.home.fromTemplate}</span>
      </MenuItem>
    </Menu>
  )
}
