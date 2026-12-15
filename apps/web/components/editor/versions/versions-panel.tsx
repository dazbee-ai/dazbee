'use client'

// The Versions panel: the design's version history in the left panel, opened from its rail button, the save status or
// Quick actions. It lists the versions newest first under their day, Today, Yesterday or the date, below a Now row
// for the design being edited, each with the picture of its first frame, its title, who named it (an automatic one's title says so), its
// time, and its description on one line. A member whose
// role writes saves a version (Save version, or Ctrl+Alt+S), and renames or deletes one from its ⋯;
// a Reviewer only looks. A click on a version views it on the canvas, and its row shows selected
// while it does. The list is read as the card opens, after each change it makes, after a restore and
// when another member restores a version.
import { Fragment, memo, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { VERSION_LIMITS, type VersionSummary } from '@dazbee/schema'

import {
  deleteVersionFromEditor,
  renameVersionFromEditor,
  versionsOf,
} from '@/app/w/[workspaceId]/brands/[brandId]/designs/[designId]/actions.ts'
import { CardMenu } from '@/components/editor/card.tsx'
import { RENAME_IN_ROW } from '@/components/editor/styles.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON, FOCUS_RING } from '@/components/ui/looks.ts'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useValue, type ValueStore } from '@/lib/editor/value-store.ts'
import {
  renamedTo,
  saveBlocked,
  versionClock,
  versionDays,
  versionItems,
  versionTitle,
  versionWho,
} from '@/lib/editor/versions.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { SaveVersionForm } from './save-version-form.tsx'
import {
  historyChanged,
  holdSaveForm,
  listed,
  saveAsked,
  useSaveVersionKey,
  viewing,
  viewVersion,
} from './use-versions.ts'

/** A version's row: rounded, no outline, tinted under the pointer, and lit while its version is viewed. */
const ROW =
  'flex items-center gap-2.5 rounded-xl p-2 transition-colors hover:tint-hover aria-[current]:bg-accent-soft aria-[current]:lit'
/** A day's heading over its versions. */
const DAY_HEADING = 'px-1 pt-1 text-tiny text-muted'
/** A version's time, under who kept it. */
const TIME = 'font-mono text-micro text-muted'

/** One version: its picture, title, byline (wrapping, so the time always shows) and description; its ⋯ renames it in the row or deletes it once asked. */
const VersionRow = memo(function VersionRow({
  version,
  canRename,
  canRemove,
  viewed,
  onView,
  picture,
  onRename,
  onRemove,
}: {
  version: VersionSummary
  canRename: boolean
  canRemove: boolean
  /** Whether the canvas shows this version now. */
  viewed: boolean
  onView: (version: VersionSummary) => void
  picture: string
  onRename: (versionId: string, name: string) => Promise<void>
  onRemove: (versionId: string) => Promise<void>
}) {
  const locale = useLocale()
  const words = useMessages().editor.versions
  const [renaming, setRenaming] = useState(false)
  const [removing, setRemoving] = useState(false)
  // A version with no frame has no picture: its tile stays empty.
  const [pictureShown, setPictureShown] = useState(true)
  const title = versionTitle(version, words)
  const menu = [
    ...(canRename ? [{ label: words.rename, run: () => setRenaming(true) }] : []),
    ...(canRemove ? [{ label: words.remove, danger: true, run: () => setRemoving(true) }] : []),
  ]
  return (
    <li data-version={version.id} className="flex flex-col">
      <div className={ROW} aria-current={viewed ? 'true' : undefined}>
        <span
          aria-hidden
          data-testid="version-thumbnail"
          className="grid size-13 shrink-0 place-items-center overflow-hidden rounded-[0.375rem] bg-well"
        >
          {pictureShown && (
            <img
              src={picture}
              alt=""
              draggable={false}
              onError={() => setPictureShown(false)}
              className="size-full object-cover"
            />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
          {renaming ? (
            <RenameField
              name={title}
              label={words.rename}
              inputName="version-name"
              maxLength={VERSION_LIMITS.nameChars}
              className={RENAME_IN_ROW}
              onDone={(name) => {
                setRenaming(false)
                const next = name === null ? null : renamedTo(version, name, words)
                if (next) void onRename(version.id, next)
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => onView(version)}
              aria-label={format(words.view, { name: title })}
              aria-pressed={viewed}
              data-testid="version-view"
              className={cn(
                'cursor-pointer truncate rounded-[0.25rem] text-start text-small font-medium text-text',
                FOCUS_RING,
              )}
            >
              {title}
            </button>
          )}
          {version.kind === 'named' && (
            <span className="truncate text-tiny text-muted">{versionWho(version, words)}</span>
          )}
          <span className={TIME}>{versionClock(locale, version.takenAt)}</span>
          {version.description && (
            <span title={version.description} className="truncate text-caption text-muted">
              {version.description}
            </span>
          )}
        </span>
        {menu.length > 0 && <CardMenu label={format(words.more, { name: title })} items={menu} />}
      </div>
      {removing && (
        <div role="alertdialog" aria-label={words.remove} className="flex flex-col gap-2 px-1.5 pt-1 pb-2">
          <p className="text-label text-text">{format(words.confirmRemove, { name: title })}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(false)}>
              {words.cancel}
            </Button>
            <Button
              variant="danger"
              data-testid="version-remove"
              onClick={() => {
                setRemoving(false)
                void onRemove(version.id)
              }}
            >
              {words.confirm}
            </Button>
          </div>
        </div>
      )}
    </li>
  )
})

/**
 * The design's versions, read as the card opens, again on `reload`, after a restore and when another
 * member restores one; null until first read. A failure says so until the next change the card makes.
 */
function useVersionList(editor: Editor, workspaceId: string, brandId: string, designId: string) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  const reload = useCallback(async () => {
    try {
      const read = await versionsOf(workspaceId, brandId, designId)
      setVersions(read)
      listed.set(read)
    } catch {
      setFailed(true)
    }
  }, [workspaceId, brandId, designId])
  useEffect(() => {
    void reload()
  }, [reload])
  useEffect(() => historyChanged.subscribe(() => void reload()), [reload])
  useEffect(() => {
    const stop = editor.onNotice((...[notice]) => {
      if (notice === 'restored') void reload()
    })
    return () => {
      stop()
    }
  }, [editor, reload])
  return { versions, failed, setFailed, reload }
}

/** Holds Ctrl+Alt+S, Save version, which opens the Versions panel with its form, while the editor runs. */
export function SaveVersionKey({ editor }: { editor: Editor }) {
  useSaveVersionKey(editor)
  return null
}

export function VersionsPanel({
  editor,
  workspaceId,
  brandId,
  designId,
  status,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  designId: string
  /** The tab's save state: Save version is off while Offline, and waits until Saved. */
  status: ValueStore<string>
}) {
  const asked = useValue(saveAsked)
  // The save form goes with the panel.
  useEffect(() => holdSaveForm(), [])
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1 pb-2">
      <VersionList
        editor={editor}
        workspaceId={workspaceId}
        brandId={brandId}
        designId={designId}
        status={status}
        asked={asked}
      />
    </div>
  )
}

/** Save version or its form, then the versions newest first. */
function VersionList({
  editor,
  workspaceId,
  brandId,
  designId,
  status,
  asked,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  designId: string
  status: ValueStore<string>
  asked: number
}) {
  const locale = useLocale()
  const t = useMessages().editor
  const words = t.versions
  const { versions, failed, setFailed, reload } = useVersionList(editor, workspaceId, brandId, designId)
  const viewed = useValue(viewing)?.version.id
  // What viewing a version said: it couldn't be fetched (for no version), or how many layers the read
  // left out (for the version, said while it shows).
  const [viewNote, setViewNote] = useState<{ text: string; forId: string | null } | null>(null)
  const view = useCallback(
    async (version: VersionSummary) => {
      setViewNote(null)
      const outcome = await viewVersion(editor, version)
      if (outcome === 'stale') return
      if (outcome === 'failed') setViewNote({ text: words.notOpened, forId: null })
      else if (outcome.leftOut > 0)
        setViewNote({ text: counted(locale, t.notices.layersLeftOut, outcome.leftOut), forId: version.id })
    },
    [editor, locale, t.notices.layersLeftOut, words.notOpened],
  )
  // A Reviewer's tab, or one whose link ended, only looks.
  const items = versionItems(!useViewOnly())
  /** Runs a change the card makes, then reads the list again; a failure says so. */
  const change = useCallback(
    async (run: () => Promise<unknown>) => {
      setFailed(false)
      try {
        await run()
      } catch {
        setFailed(true)
      }
      await reload()
    },
    [reload, setFailed],
  )
  const handleView = useCallback((version: VersionSummary) => void view(version), [view])
  const handleRename = useCallback(
    (versionId: string, name: string) =>
      change(() => renameVersionFromEditor(workspaceId, brandId, designId, versionId, name)),
    [change, workspaceId, brandId, designId],
  )
  const handleRemove = useCallback(
    (versionId: string) => change(() => deleteVersionFromEditor(workspaceId, brandId, designId, versionId)),
    [change, workspaceId, brandId, designId],
  )
  const handleSaveDone = useCallback(
    (saved: boolean) => {
      saveAsked.set(0)
      if (saved) void reload()
    },
    [reload],
  )

  return (
    <>
      {items.save && versions && (
        <VersionSaveAction
          workspaceId={workspaceId}
          brandId={brandId}
          designId={designId}
          versions={versions}
          status={status}
          asked={asked}
          onDone={handleSaveDone}
        />
      )}
      {failed && (
        <p role="alert" className="text-tiny text-danger">
          {words.failed}
        </p>
      )}
      {viewNote && (viewNote.forId === null || viewNote.forId === viewed) && (
        <p role="alert" className="text-tiny text-muted">
          {viewNote.text}
        </p>
      )}
      {versions === null ? (
        !failed && <p className="text-label text-subtle">{words.loading}</p>
      ) : (
        <VersionDays
          versions={versions}
          renderRow={(version) => (
            <VersionRow
              key={version.id}
              version={version}
              canRename={items.rename}
              canRemove={items.remove}
              viewed={viewed === version.id}
              onView={handleView}
              picture={brandPath(workspaceId, brandId, 'designs', designId, 'versions', version.id, 'thumbnail')}
              onRename={handleRename}
              onRemove={handleRemove}
            />
          )}
        />
      )}
    </>
  )
}

/** Isolates save-status subscription so the version list skips re-rendering on Saving/Saved transitions. */
function VersionSaveAction({
  workspaceId,
  brandId,
  designId,
  versions,
  status,
  asked,
  onDone,
}: {
  workspaceId: string
  brandId: string
  designId: string
  versions: VersionSummary[]
  status: ValueStore<string>
  asked: number
  onDone: (saved: boolean) => void
}) {
  const words = useMessages().editor.versions
  const saveState = useValue(status)
  const blocked = saveBlocked(saveState, versions)
  if (asked > 0)
    return (
      <SaveVersionForm
        workspaceId={workspaceId}
        brandId={brandId}
        designId={designId}
        versions={versions}
        status={status}
        blocked={blocked}
        asked={asked}
        onDone={onDone}
      />
    )
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        disabled={blocked !== null}
        onClick={() => saveAsked.set(1)}
        data-testid="save-version-open"
        className={cn(DASHED_BUTTON, 'h-10 rounded-xl bg-bg text-small text-text')}
      >
        <PlusIcon size={16} aria-hidden className="shrink-0" />
        <span>{words.save}</span>
      </button>
      {blocked && <p className="text-caption text-subtle">{words[blocked]}</p>}
    </div>
  )
}

/** The versions under their days' headings, the Now row first under Today; an empty history says so after it. */
function VersionDays({
  versions,
  renderRow,
}: {
  versions: readonly VersionSummary[]
  renderRow: (version: VersionSummary) => ReactNode
}) {
  const locale = useLocale()
  const words = useMessages().editor.versions
  const days = useMemo(() => versionDays(locale, versions, new Date(), words), [locale, versions, words])
  const today = days[0]?.heading === words.today ? days[0] : null
  const earlier = today ? days.slice(1) : days
  return (
    <>
      <ol aria-label={words.title} className="flex flex-col gap-0.5" data-testid="versions">
        <li className={DAY_HEADING} aria-hidden>
          {words.today}
        </li>
        <NowRow />
        {today?.versions.map(renderRow)}
        {earlier.map((day) => (
          <Fragment key={day.key}>
            <li className={DAY_HEADING} aria-hidden data-testid="version-day">
              {day.heading}
            </li>
            {day.versions.map(renderRow)}
          </Fragment>
        ))}
      </ol>
      {versions.length === 0 && <EmptyState art="clock" tight {...words.empty} />}
    </>
  )
}

/** The design as it is now, being edited: lit, atop Today. */
function NowRow() {
  const words = useMessages().editor.versions
  return (
    <li data-testid="version-now" className="flex items-center gap-2.5 rounded-xl bg-accent-soft p-2 lit">
      <span aria-hidden className="size-13 shrink-0 rounded-[0.375rem] bg-well" />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
        <span className="text-small font-medium text-text">{words.now}</span>
        <span className={TIME}>{words.editing}</span>
      </span>
    </li>
  )
}
