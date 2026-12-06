'use client'

// A design's or a template's ⋯ menu, as the Designs mock draws it: Rename, Duplicate, then for a
// design Move to project and Snapshot to board, then Delete. Rename and Delete open a small card under
// the button. Move to project lists the brand's projects and Drafts. Snapshot to board puts the
// design's cover frame on its project's board, updating the take it last put there in its section or
// as a new section; a Draft has no board, so the row is greyed and says to move it into a project
// first.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'

import type { ProjectSummary } from '@dazbee/schema'

import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import {
  CameraIcon,
  CheckIcon,
  CopyIcon,
  DotsThreeIcon,
  FolderIcon,
  PencilSimpleIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { POPOVER } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem, MenuSub } from '@/components/ui/menu.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** What a design's menu does beyond a template's, as server actions bound to the design. */
export interface DesignTileActions {
  projectId: string | null
  projects: readonly ProjectSummary[]
  move: (projectId: string | null) => Promise<void>
  /** Snapshots the cover frame onto project `projectId`'s board; gives back the board's address. */
  snapshot: (projectId: string, how: { update: boolean; sectionTitle: string }) => Promise<string>
}

type Step = 'menu' | 'rename' | 'delete'

/** What shows under the button once Snapshot to board is done, or failed. */
type Note = { words: string; board?: string }

/** How long the note after a snapshot stays, in milliseconds. */
const NOTE_FOR = 4000

/** The look of a row of the menu: the mock's 40 px rows with an icon at the start. */
const ROW = 'h-10 justify-start gap-2.5'
const ICON = 'size-4 shrink-0'

export function TileMenu({
  name,
  rename,
  duplicate,
  remove,
  design,
}: {
  name: string
  rename: (form: FormData) => Promise<void>
  duplicate?: () => Promise<void>
  remove: () => Promise<void>
  design?: DesignTileActions
}) {
  const t = useMessages().library
  const [step, setStep] = useState<Step | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const box = useRef<HTMLDivElement>(null)

  // Rename and Delete's cards close on Esc and on a press outside them.
  useEffect(() => {
    if (step !== 'rename' && step !== 'delete') return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setStep(null)
    const onPress = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setStep(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPress)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPress)
    }
  }, [step])

  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), NOTE_FOR)
    return () => window.clearTimeout(timer)
  }, [note])

  const snapshot = (projectId: string, update: boolean) => {
    if (!design) return
    design
      .snapshot(projectId, { update, sectionTitle: t.snapshot.sectionTitle })
      .then((board) => setNote({ words: t.snapshotSent, board }))
      .catch(() => setNote({ words: t.snapshotFailed }))
  }

  return (
    <div ref={box} className="absolute end-2 top-8 z-10" data-testid="tile-menu">
      <Menu
        trigger={
          <button
            type="button"
            aria-label={format(t.moreFor, { name })}
            className={cn(
              'grid size-8 cursor-pointer place-items-center rounded-full bg-bg text-text transition-opacity duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
              step || note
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
        place={{ side: 'bottom', align: 'end', sideOffset: 4, collisionPadding: 12 }}
        className="w-55 p-2"
      >
        <MenuItem label={t.rename} className={ROW} onSelect={() => setStep('rename')}>
          <PencilSimpleIcon aria-hidden className={ICON} />
          {t.rename}
        </MenuItem>
        {duplicate && (
          <MenuItem label={t.duplicate} className={ROW} onSelect={() => void duplicate()}>
            <CopyIcon aria-hidden className={ICON} />
            {t.duplicate}
          </MenuItem>
        )}
        {design && (
          <>
            <MenuSub label={t.moveToProject} testId="tile-move" icon={<FolderIcon aria-hidden className={ICON} />}>
              <MoveRow
                label={t.removeFromProject}
                current={design.projectId === null}
                onSelect={() => void design.move(null)}
              />
              {design.projects.map((project) => (
                <MoveRow
                  key={project.id}
                  label={project.name}
                  current={design.projectId === project.id}
                  onSelect={() => void design.move(project.id)}
                />
              ))}
            </MenuSub>
            {design.projectId ? (
              <MenuSub
                label={t.snapshotToBoard}
                testId="tile-snapshot"
                icon={<CameraIcon aria-hidden className={ICON} />}
              >
                <MenuItem label={t.snapshot.update} onSelect={() => snapshot(design.projectId ?? '', true)} />
                <MenuItem label={t.snapshot.newSection} onSelect={() => snapshot(design.projectId ?? '', false)} />
              </MenuSub>
            ) : (
              <MenuItem label={t.snapshotToBoard} why={t.snapshot.moveFirst} className={ROW}>
                <CameraIcon aria-hidden className={ICON} />
                {t.snapshotToBoard}
              </MenuItem>
            )}
          </>
        )}
        <MenuDivider />
        <MenuItem label={t.delete} className={ROW} onSelect={() => setStep('delete')}>
          <TrashIcon aria-hidden className={ICON} />
          {t.delete}
        </MenuItem>
      </Menu>

      {note && (
        <div
          role="status"
          className={cn(POPOVER, 'absolute end-0 top-full mt-1.5 flex w-60 flex-col gap-1.5 px-3 py-2.5 text-ctl-sm')}
        >
          <span>{note.words}</span>
          {note.board && (
            <Link href={note.board} className="self-start font-semibold text-accent-text hover:underline">
              {t.snapshot.openBoard}
            </Link>
          )}
        </div>
      )}

      {step === 'rename' && (
        <form
          action={async (form) => {
            await rename(form)
            setStep(null)
          }}
          className={cn(POPOVER, 'absolute end-0 top-full mt-1.5 flex w-64 flex-col gap-2 p-3')}
        >
          <label htmlFor="tile-rename" className="text-label font-semibold text-muted">
            {t.newName}
          </label>
          <Field
            id="tile-rename"
            name="name"
            required
            maxLength={120}
            defaultValue={name}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            className="h-9 rounded-[0.625rem] px-2.5 text-body"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setStep(null)}>
              {t.cancel}
            </Button>
            <Submit label={t.save} />
          </div>
        </form>
      )}

      {step === 'delete' && (
        <form action={remove} className={cn(POPOVER, 'absolute end-0 top-full mt-1.5 flex w-64 flex-col gap-3 p-3')}>
          <p className="text-ctl-sm leading-snug">{format(t.deleteConfirm, { name })}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setStep(null)}>
              {t.cancel}
            </Button>
            <Submit label={t.delete} danger />
          </div>
        </form>
      )}
    </div>
  )
}

/** A place Move to project can move the design to, ticked when it is there now. */
function MoveRow({ label, current, onSelect }: { label: string; current: boolean; onSelect: () => void }) {
  return (
    <MenuItem label={label} current={current} onSelect={onSelect}>
      <span className="truncate">{label}</span>
      {current && <CheckIcon aria-hidden className="size-3.5 shrink-0 text-muted" />}
    </MenuItem>
  )
}

function Submit({ label, danger = false }: { label: string; danger?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={buttonStyles({ variant: danger ? 'danger' : 'primary', size: 'sm' })}
    >
      {label}
    </button>
  )
}
