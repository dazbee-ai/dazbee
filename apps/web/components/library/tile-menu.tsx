'use client'

// A tile's `⋯` menu (`mocks/12-designs` & `mocks/13-templates`): Rename, Duplicate, optional Move
// to project and Snapshot to board (for Designs), and Delete with inline confirmation.
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'

import { type ProjectSummary } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import { CameraIcon, CheckIcon, DotsThreeIcon, FolderIcon } from '@/components/ui/icons.tsx'
import { LIT_ROW, TOUCH_ROW } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

type Step = 'menu' | 'rename' | 'move' | 'delete'

export interface DesignTileExtras {
  workspaceId: string
  brandId: string
  designId: string
  projectId: string | null
  projects: readonly ProjectSummary[]
}

export function TileMenu({
  name,
  rename,
  duplicate,
  remove,
  designExtras,
}: {
  name: string
  rename: (form: FormData) => Promise<void>
  duplicate?: () => Promise<void>
  remove: () => Promise<void>
  /** Optional Design-specific actions (Move to project & Snapshot to board). */
  designExtras?: DesignTileExtras
}) {
  const t = useMessages().library
  const router = useRouter()
  const [step, setStep] = useState<Step | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (step !== 'rename' && step !== 'delete' && step !== 'move') return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setStep(null)
    const onPress = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setStep(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPress)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPress)
    }
  }, [step])

  const flashNote = (msg: string) => {
    setStatusNote(msg)
    window.setTimeout(() => setStatusNote((prev) => (prev === msg ? null : prev)), 3200)
  }

  const handleMoveProject = async (nextProjectId: string | null) => {
    if (!designExtras || busy) return
    setBusy(true)
    try {
      const res = await fetch(
        brandPath(designExtras.workspaceId, designExtras.brandId, 'designs', designExtras.designId, 'data'),
        {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ projectId: nextProjectId }),
        },
      )
      await readJson(res)
      setStep(null)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  const handleSnapshot = () => {
    if (!designExtras || busy) return
    if (!designExtras.projectId) {
      setStep('move')
      flashNote(t.snapshotNeedProject)
      return
    }
    setStep(null)
    router.push(
      `${brandPath(designExtras.workspaceId, designExtras.brandId, 'designs', designExtras.designId)}?snapshot=1`,
    )
  }

  const row = `flex h-9 w-full cursor-pointer items-center gap-2 rounded-row px-3 text-start text-small font-medium ${LIT_ROW} ${TOUCH_ROW}`

  return (
    <div ref={box} className="absolute end-2 top-2 z-10" data-testid="tile-menu">
      <Menu
        trigger={
          <button
            type="button"
            aria-label={format(t.moreFor, { name })}
            className={cn(
              'studio-ghost grid size-8 cursor-pointer place-items-center rounded-full border border-line bg-bg/92 text-text shadow-panel transition-opacity duration-[var(--chrome-fast)]',
              step
                ? 'opacity-100'
                : 'opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100 max-md:opacity-100',
            )}
          >
            <DotsThreeIcon size={17} weight="bold" aria-hidden />
          </button>
        }
        open={step === 'menu'}
        onOpenChange={(to) => {
          if (to) setStep('menu')
          else if (step === 'menu') setStep(null)
        }}
        label={format(t.moreFor, { name })}
        place={{ side: 'bottom', align: 'end', sideOffset: 6, collisionPadding: 12 }}
        className="w-48 p-1"
      >
        <MenuItem label={t.rename} look={row} onSelect={() => setStep('rename')} />
        {duplicate && (
          <MenuItem
            label={t.duplicate}
            look={row}
            keepOpen
            onSelect={() => void duplicate().then(() => setStep(null))}
          />
        )}
        {designExtras && (
          <>
            <MenuItem label={t.moveToProject} look={row} onSelect={() => setStep('move')}>
              <FolderIcon size={14} aria-hidden className="text-muted" />
              <span>{t.moveToProject}</span>
            </MenuItem>
            <MenuItem label={t.snapshotToBoard} look={row} onSelect={handleSnapshot}>
              <CameraIcon size={14} aria-hidden className="text-muted" />
              <span>{t.snapshotToBoard}</span>
            </MenuItem>
          </>
        )}
        <MenuDivider />
        <MenuItem label={t.delete} look={cn(row, 'text-danger')} onSelect={() => setStep('delete')} />
      </Menu>

      {statusNote && (
        <div
          role="status"
          className="pop-in-end absolute end-0 top-full z-20 mt-1.5 w-52 rounded-[0.625rem] border border-line-strong bg-bg px-3 py-2 text-[0.75rem] text-text shadow-popover"
        >
          {statusNote}
        </div>
      )}

      {step === 'move' && designExtras && (
        <div className="pop-in-end absolute end-0 top-full z-20 mt-1.5 flex w-60 flex-col gap-1 rounded-[0.875rem] border border-line-strong bg-bg p-2 shadow-popover">
          <p className="px-2 py-1 font-mono text-[0.6875rem] text-subtle">{t.moveToProject}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleMoveProject(null)}
            className={cn(
              'studio-ghost flex h-8 w-full cursor-pointer items-center justify-between rounded-[0.5rem] px-2 text-start text-[0.78125rem] text-text',
              designExtras.projectId === null && 'bg-surface font-semibold',
            )}
          >
            <span className="truncate">{t.removeFromProject}</span>
            {designExtras.projectId === null && <CheckIcon size={13} aria-hidden className="text-accent-text" />}
          </button>
          {designExtras.projects.map((proj) => {
            const current = designExtras.projectId === proj.id
            return (
              <button
                key={proj.id}
                type="button"
                disabled={busy}
                onClick={() => void handleMoveProject(proj.id)}
                className={cn(
                  'studio-ghost flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[0.5rem] px-2 text-start text-[0.78125rem] text-text',
                  current && 'bg-surface font-semibold',
                )}
              >
                <span className="truncate">{proj.name}</span>
                {current && <CheckIcon size={13} aria-hidden className="shrink-0 text-accent-text" />}
              </button>
            )
          })}
        </div>
      )}

      {step === 'rename' && (
        <form
          action={async (form) => {
            await rename(form)
            setStep(null)
          }}
          className="pop-in-end absolute end-0 top-full z-20 mt-1.5 flex w-64 flex-col gap-2 rounded-[0.875rem] border border-line-strong bg-bg p-3 shadow-popover"
        >
          <label htmlFor="tile-rename" className="text-tiny font-semibold text-muted">
            {t.newName}
          </label>
          <input
            id="tile-rename"
            name="name"
            required
            maxLength={120}
            defaultValue={name}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            className="h-9 min-w-0 rounded-row border border-line bg-prompt-bg px-2.5 text-body outline-none hover:border-line-strong focus:border-accent"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setStep(null)}
              className={cn(buttonStyles({ variant: 'ghost' }), 'h-8 px-3')}
            >
              {t.cancel}
            </button>
            <Submit label={t.save} />
          </div>
        </form>
      )}

      {step === 'delete' && (
        <form
          action={remove}
          className="pop-in-end absolute end-0 top-full z-20 mt-1.5 flex w-64 flex-col gap-3 rounded-[0.875rem] border border-line-strong bg-bg p-3 shadow-popover"
        >
          <p className="text-small leading-snug">{format(t.deleteConfirm, { name })}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setStep(null)}
              className={cn(buttonStyles({ variant: 'ghost' }), 'h-8 px-3')}
            >
              {t.cancel}
            </button>
            <Submit label={t.delete} danger />
          </div>
        </form>
      )}
    </div>
  )
}

function Submit({ label, danger = false }: { label: string; danger?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(buttonStyles({ variant: danger ? 'danger' : 'primary' }), 'h-8 px-3 font-semibold')}
    >
      {label}
    </button>
  )
}
