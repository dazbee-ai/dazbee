'use client'

// Top-end "Create from scratch" pill on Studio Home (`mocks/01-home`): 44px Studio pill with 1.5px
// ink border and hover lift, opening a popover with the 4 everyday blank sizes + "From template".
import * as Popover from '@radix-ui/react-popover'
import Link from 'next/link'
import { useState, useTransition } from 'react'

import { SIZE_PRESETS } from '@dazbee/schema'

import { FrameCornersIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { BRIEF_SIZES, type BriefSize } from '@/lib/brief.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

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
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid="create-from-scratch"
          className="studio-btn inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-text bg-bg ps-3 pe-3.5 text-[0.8125rem] font-semibold whitespace-nowrap text-text"
        >
          <FrameCornersIcon size={16} aria-hidden />
          <span>{s.createFromScratch}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={8}
          className="pop-in z-40 w-66 rounded-[1rem] border border-line-strong bg-bg p-2 shadow-popover outline-none"
        >
          <p className="px-2.5 pt-1.5 pb-1 font-mono text-[0.6875rem] text-subtle">{s.createScratchHeading}</p>
          <div className="flex flex-col gap-0.5">
            {BRIEF_SIZES.map((id) => {
              const preset = SIZE_PRESETS.find((item) => item.id === id)
              if (!preset) return null
              const scale = 16 / Math.max(preset.width, preset.height)
              const dims = `${preset.width}×${preset.height}`
              return (
                <button
                  key={id}
                  type="button"
                  disabled={pending}
                  data-testid={`start-blank-${id}`}
                  onClick={() => {
                    setOpen(false)
                    startTransition(() => startBlank(id))
                  }}
                  className="studio-ghost flex h-9.5 w-full cursor-pointer items-center gap-3 rounded-[0.625rem] px-2.5 text-start text-[0.8125rem] text-text disabled:opacity-60"
                >
                  <span className="grid size-5 shrink-0 place-items-center">
                    <span
                      aria-hidden
                      className="rounded-[0.125rem] border border-line-strong bg-surface"
                      style={{
                        width: Math.max(6, Math.round(preset.width * scale)),
                        height: Math.max(6, Math.round(preset.height * scale)),
                      }}
                    />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{t.editor.sizes.preset[id]}</span>
                  <span className="font-mono text-[0.6875rem] text-subtle tabular-nums">{dims}</span>
                </button>
              )
            })}
          </div>
          <div className="my-1.5 h-px bg-line" />
          <Link
            href={brandPath(workspaceId, brandId, 'templates')}
            onClick={() => setOpen(false)}
            data-testid="start-template"
            className="studio-ghost flex h-9.5 w-full items-center gap-3 rounded-[0.625rem] px-2.5 text-[0.8125rem] font-medium text-text"
          >
            <span className="grid size-5 shrink-0 place-items-center text-muted">
              <SquaresFourIcon size={16} aria-hidden />
            </span>
            <span>{t.home.fromTemplate}</span>
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
