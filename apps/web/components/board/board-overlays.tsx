'use client'

// The Board's panels that stay HTML over the canvas: a section's name field while it is renamed, the
// open comment's thread card, and the settings bar of what is picked.
import {
  type BoardAction,
  boardItemBounds,
  type ConnectorPatch,
  connectorWorldMiddle,
  itemsOnPage,
  type NotePatch,
  sectionBoxes,
  sectionNameBox,
} from '@dazbee/editor/board'
import { type Camera, toScreen } from '@dazbee/editor/camera'
import {
  type BoardColour,
  type BoardContent,
  type BoardPageId,
  type BoardSection,
  boxAround,
  orderedBoardPages,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { ConnectorSettings } from '@/components/board/settings/connector-settings.tsx'
import { LinkSettings } from '@/components/board/settings/link-settings.tsx'
import { PictureSettings } from '@/components/board/settings/picture-settings.tsx'
import { SectionSettings } from '@/components/board/settings/section-settings.tsx'
import { SettingsBar } from '@/components/board/settings/settings-bar.tsx'
import { SeveralPickedSettings } from '@/components/board/settings/several-picked-settings.tsx'
import { StickySettings } from '@/components/board/settings/sticky-settings.tsx'
import { SwatchSettings } from '@/components/board/settings/swatch-settings.tsx'
import { TextSettings } from '@/components/board/settings/text-settings.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BoardCommentsOverlay } from './board-comments-overlay.tsx'
import { type BoardCameraStore, useBoardCamera } from './use-board-camera.ts'

/** The room a picked picture's name takes above it on screen, which its bar keeps clear of: two lines at most. */
const PICTURE_NAME_ROOM = 40

/** Screen pixels a section's name takes above its box at `camera`. */
function sectionNameLift(section: BoardSection, camera: Camera): number {
  return toScreen(camera, { x: section.x, y: section.y }).y - sectionNameBox(section, camera).y
}

/** The room a picked picture's name takes above it. */
function pictureNameLift(): number {
  return PICTURE_NAME_ROOM
}

/** The height of a connector's label pill, in screen pixels, which its bar sits clear of. */
const CONNECTOR_LABEL_ROOM = 24

/** How many pictures and notes section `sectionId` holds. */
function heldCount(content: BoardContent, sectionId: string): number {
  return [...Object.values(content.pictures), ...Object.values(content.notes)].filter(
    (item) => item.sectionId === sectionId,
  ).length
}

export function BoardOverlays({
  workspaceId,
  brandId,
  content,
  activePageId,
  cameraStore,
  selectedIds,
  canEdit,
  renamingSectionId,
  openCommentId,
  pendingCommentAt,
  onSelectIds,
  onRenameSection,
  onRenamingSection,
  onCloseComment,
  onCancelPendingComment,
  onPostComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
  onGroupInSection,
  onMoveSelectionToPage,
  onToggleStar,
  onPullColours,
  onRereadLink,
  onReplacePicture,
  freshSwatchId,
  onFreshSwatchShown,
  aiBusy,
  onMoreLikeThis,
  onOpenRefine,
  onOpenResize,
  onMakeEditable,
  onSelectVersion,
  dragging,
  run,
  onSectionColour,
  onFitSection,
  onNoteSettings,
  onConnectorSettings,
}: {
  workspaceId: string
  brandId: string
  content: BoardContent
  activePageId: BoardPageId
  cameraStore: BoardCameraStore
  selectedIds: readonly string[]
  canEdit: boolean
  renamingSectionId: string | null
  openCommentId: string | null
  pendingCommentAt: Point | null
  onSelectIds: (ids: string[]) => void
  onRenameSection: (sectionId: string, title: string) => void
  onRenamingSection: (sectionId: string | null) => void
  onCloseComment: () => void
  onCancelPendingComment: () => void
  onPostComment: (at: Point, text: string) => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
  onGroupInSection: () => void
  onMoveSelectionToPage: (targetPageId: BoardPageId) => void
  onToggleStar: (takeId: string) => void
  onPullColours: (pictureId: string) => void
  onRereadLink: (noteId: string) => void
  onReplacePicture: (pictureId: string, file: File) => void
  /** The swatch just made, whose bar opens its colour picker. */
  freshSwatchId: string | null
  onFreshSwatchShown: () => void
  aiBusy: boolean
  onMoreLikeThis: (takeId: string) => void
  onOpenRefine: (takeId: string) => void
  onOpenResize: (takeId: string) => void
  onMakeEditable: (takeIds: string[]) => void
  onSelectVersion: (takeId: string, assetId: string) => void
  /** Whether picked items are being dragged, which hides the bar until they land. */
  dragging: boolean
  run: (action: BoardAction) => void
  onSectionColour: (sectionId: string, colour: BoardColour) => void
  onFitSection: (sectionId: string) => void
  onNoteSettings: (noteId: string, patch: NotePatch) => void
  onConnectorSettings: (connectorId: string, patch: ConnectorPatch) => void
}) {
  const t = useMessages()
  const b = t.board

  const page = itemsOnPage(content, activePageId)
  const pages = orderedBoardPages(content)
  const otherPages = pages.filter((p) => p.id !== activePageId)
  const renamingBox = canEdit && renamingSectionId ? sectionBoxes(page).find((s) => s.id === renamingSectionId) : null

  const only = selectedIds.length === 1 ? selectedIds[0] : undefined
  const onlyPictureRecord = only ? content.pictures[only] : undefined
  const onlyPicture = only && onlyPictureRecord ? { id: only, picture: onlyPictureRecord } : null
  const onlySectionRecord = only ? content.sections[only] : undefined
  const onlySection = only && onlySectionRecord ? { id: only, section: onlySectionRecord } : null
  const onlyNoteRecord = only ? content.notes[only] : undefined
  const onlyNote = only && onlyNoteRecord ? { id: only, note: onlyNoteRecord } : null
  const onlyConnectorRecord = only ? content.connectors[only] : undefined
  const onlyConnector = only && onlyConnectorRecord ? { id: only, connector: onlyConnectorRecord } : null
  // A connector's bar stands at its middle, where its label sits.
  const connectorMiddle = onlyConnector ? connectorWorldMiddle(page, onlyConnector.id, cameraStore.camera()) : null
  const picked = selectedIds.flatMap((id) => {
    const item = content.sections[id] ?? content.pictures[id] ?? content.notes[id]
    return item ? [item] : []
  })
  // Its bar sits under the label's pill, which is LABEL_ROOM screen pixels tall.
  const labelRoom = CONNECTOR_LABEL_ROOM / cameraStore.camera().zoom
  const pickedBox = connectorMiddle
    ? { x: connectorMiddle.x, y: connectorMiddle.y - labelRoom / 2, width: 0, height: labelRoom }
    : boxAround(picked.map((item) => boardItemBounds(item)))
  const allLocked = picked.length > 0 && picked.every((item) => item.locked === true)
  const hasMovableSelection = picked.length > 0
  const readyTakeIds = selectedIds.filter((id) => {
    const picture = content.pictures[id]
    return Boolean(picture?.ai && picture.assetId && picture.ai.state === 'ready')
  })
  const allReadyTakes = selectedIds.length > 1 && readyTakeIds.length === selectedIds.length
  return (
    <div dir="ltr" className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {/* A section's name field while it is renamed, over its name on the canvas */}
      {renamingBox && (
        <SectionNameField
          key={renamingBox.id}
          cameraStore={cameraStore}
          rect={renamingBox.rect}
          title={renamingBox.section.title}
          label={b.pages.rename}
          onDone={(next) => {
            onRenamingSection(null)
            const trimmed = next?.trim()
            if (trimmed && trimmed !== renamingBox.section.title) onRenameSection(renamingBox.id, trimmed)
          }}
        />
      )}

      {/* Pinned comments & threaded replies */}
      <BoardCommentsOverlay
        page={page}
        cameraStore={cameraStore}
        openCommentId={openCommentId}
        pendingCommentAt={pendingCommentAt}
        canEdit={canEdit}
        onCloseComment={onCloseComment}
        onCancelPendingComment={onCancelPendingComment}
        onPostComment={onPostComment}
        onPostReply={onPostReply}
        onToggleResolve={onToggleResolve}
        onDeleteComment={onDeleteComment}
      />

      {/* The settings bar of the picked item, or the several-picked bar */}
      {canEdit && pickedBox && !dragging && (
        <SettingsBar
          key={selectedIds.join(' ')}
          cameraStore={cameraStore}
          box={pickedBox}
          below={(onlyNote !== null && onlyNote.note.kind === undefined) || onlyConnector !== null}
          lift={
            onlySection
              ? (camera) => sectionNameLift(onlySection.section, camera)
              : onlyPicture
                ? pictureNameLift
                : undefined
          }
          label={b.settings.label}
          testId={
            onlySection
              ? 'section-settings'
              : onlyConnector
                ? 'connector-settings'
                : onlyPicture
                  ? 'picture-settings'
                  : onlyNote
                    ? `${onlyNote.note.kind ?? 'sticky'}-settings`
                    : 'several-picked-settings'
          }
        >
          {onlyConnector ? (
            <ConnectorSettings
              key={onlyConnector.id}
              connector={onlyConnector.connector}
              onChange={(patch) => onConnectorSettings(onlyConnector.id, patch)}
              run={run}
            />
          ) : onlyPicture ? (
            <PictureSettings
              workspaceId={workspaceId}
              brandId={brandId}
              takeId={onlyPicture.id}
              take={onlyPicture.picture}
              otherPages={otherPages}
              busy={aiBusy}
              onMoreLikeThis={onMoreLikeThis}
              onOpenRefine={onOpenRefine}
              onOpenResize={onOpenResize}
              onMakeEditable={onMakeEditable}
              onSelectVersion={onSelectVersion}
              onToggleStar={onToggleStar}
              onGroupInSection={onGroupInSection}
              onMoveToPage={onMoveSelectionToPage}
              onPullColours={onPullColours}
              onReplace={onReplacePicture}
              run={run}
            />
          ) : onlyNote?.note.kind === 'swatch' ? (
            <SwatchSettings
              workspaceId={workspaceId}
              brandId={brandId}
              swatch={onlyNote.note}
              openPicker={freshSwatchId === onlyNote.id}
              onPickerShown={onFreshSwatchShown}
              onChange={(patch) => onNoteSettings(onlyNote.id, patch)}
              run={run}
            />
          ) : onlyNote?.note.kind === 'link' ? (
            <LinkSettings card={onlyNote.note} run={run} onReread={() => onRereadLink(onlyNote.id)} />
          ) : onlyNote?.note.kind === 'text' ? (
            <TextSettings note={onlyNote.note} onChange={(patch) => onNoteSettings(onlyNote.id, patch)} run={run} />
          ) : onlyNote ? (
            <StickySettings note={onlyNote.note} onChange={(patch) => onNoteSettings(onlyNote.id, patch)} run={run} />
          ) : onlySection ? (
            <SectionSettings
              section={onlySection.section}
              heldCount={heldCount(content, onlySection.id)}
              onColour={(colour) => onSectionColour(onlySection.id, colour)}
              onFit={() => onFitSection(onlySection.id)}
              onRename={() => onRenamingSection(onlySection.id)}
              run={run}
            />
          ) : (
            <SeveralPickedSettings
              count={selectedIds.length}
              allLocked={allLocked}
              canGroup={hasMovableSelection}
              onGroupInSection={onGroupInSection}
              onClear={() => onSelectIds([])}
              onMakeEditable={allReadyTakes ? () => onMakeEditable(readyTakeIds) : undefined}
              makeEditableBusy={aiBusy}
              run={run}
            />
          )}
        </SettingsBar>
      )}
    </div>
  )
}

/** A section's name field while it is renamed, over its name on the canvas as the camera moves. */
function SectionNameField({
  cameraStore,
  rect,
  title,
  label,
  onDone,
}: {
  cameraStore: BoardCameraStore
  rect: Rect
  title: string
  label: string
  onDone: (next: string | null) => void
}) {
  const box = sectionNameBox(rect, useBoardCamera(cameraStore))
  return (
    <div
      dir="auto"
      style={{ transform: `translate3d(${Math.round(box.x)}px, ${Math.round(box.y + box.height - 24)}px, 0)` }}
      className="pointer-events-auto absolute inset-s-0 top-0"
    >
      <RenameField
        name={title}
        label={label}
        inputName="section-title"
        onDone={onDone}
        className="h-6 rounded-[0.375rem] border border-accent bg-bg px-2 text-caption font-semibold text-text focus:outline-none"
      />
    </div>
  )
}
