'use client'

// Controller hook for `BoardStage`: mounts `openBoardLink` + `createBoardEngine`, applies remote
// drag previews over confirmed state, answers the keys of the Board's shortcut tables, and exposes Board Pages & item
// edit commands via `createBoardActions`.
import { type RefObject, useEffect, useRef, useState } from 'react'

import { BoardState } from '@dazbee/doc/board-sync'
import {
  type BoardEngine,
  type BoardEngineSnapshot,
  boardShortcutFor,
  boardViewAction,
  buildCopyChanges,
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildMoveChanges,
  buildMovePreview,
  buildNoteChanges,
  buildResizeChanges,
  buildResizePreview,
  buildRotateChanges,
  buildRotatePreview,
  createBoardEngine,
  materializePagesChanges,
  newNoteRecord,
  nextBoardOrder,
  nextStackOrder,
  sectionHolding,
  sectionSizeAt,
} from '@dazbee/editor/board'
import { isControl } from '@dazbee/editor/dom-input'
import {
  type Access,
  type BoardChange,
  type BoardContent,
  type BoardPageId,
  defaultBoardPageId,
  type Point,
  PRESENCE_SELECTION,
  SyncToken,
} from '@dazbee/schema'

import { defaultUploadOwner } from '@/components/assets/asset-context.ts'
import { fontLoader } from '@/components/brand-kit/font-loader.ts'
import { type BoardLink, type BoardLinkState, openBoardLink } from '@/lib/board/board-link.ts'
import { boardPath, brandPath, readJson } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { createBoardActions } from './board-actions.ts'
import { type BoardCommands, createBoardCommands, notTheBoards } from './board-commands.ts'
import { useBoardCameraStore } from './use-board-camera.ts'

/** What the stage shows of the engine, its camera apart: a zoom or a pan leaves it the same object. */
export type BoardStageSnapshot = Omit<BoardEngineSnapshot, 'camera' | 'viewport'>

/** Applies active remote collaborator drag previews over `base` without mutating confirmed state. */
export function withRemotePreviews(base: BoardContent, previews: BoardLinkState['remotePreviews']): BoardContent {
  if (previews.size === 0) return base
  const state = BoardState.fromRecords(base).overlay()
  const changes: BoardChange[] = []
  for (const list of previews.values()) {
    for (const item of list) {
      if (item[0] === 's') {
        changes.push({ op: 'set', value: { part: item[1], id: item[2], key: item[3] }, to: item[4] })
      }
    }
  }
  if (changes.length === 0) return base
  state.apply(changes, 'lenient')
  return state.toContent()
}

/**
 * The stage as the engine shows it after a change: the same object when only its camera moved, so a
 * zoom or a pan renders nothing of the stage but the panels that follow the camera.
 */
export function stageAfter(shown: BoardStageSnapshot, next: BoardEngineSnapshot): BoardStageSnapshot {
  const same =
    shown.pageId === next.pageId &&
    shown.tool === next.tool &&
    shown.selectedIds === next.selectedIds &&
    shown.ready === next.ready &&
    shown.error === next.error &&
    shown.dragOffset === next.dragOffset
  return same ? shown : next
}

/** Closes the Board's link, writing first what a note's open typing session holds, so none of it is lost. */
export function closeLink(link: Pick<BoardLink, 'destroy'>, engine: Pick<BoardEngine, 'editNote'> | null) {
  engine?.editNote(null)
  link.destroy()
}

export function useBoardController({
  workspaceId,
  brandId,
  boardId,
  projectId,
  initialContent,
  initialAccess,
  syncUrl,
  userName,
  initialSectionId,
  canvasRef,
  onTryAgain,
  onOpenDesign,
  onHoverSection,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  projectId: string | null
  initialContent: BoardContent
  initialAccess: Access
  syncUrl: string
  userName: string
  initialSectionId?: string | undefined
  canvasRef: RefObject<HTMLCanvasElement | null>
  /** A press on a failed take's Try again chip on the canvas. */
  onTryAgain: (takeId: string) => void
  /** A press on a take's Open design chip on the canvas, with the take's design. */
  onOpenDesign: (designId: string) => void
  /** Called when the pointer hovers a section or take on the canvas (null on leave). */
  onHoverSection?: ((sectionId: string | null) => void) | undefined
}) {
  const t = useMessages()
  const b = t.board

  const linkRef = useRef<BoardLink | null>(null)
  const engineRef = useRef<BoardEngine | null>(null)
  const accessRef = useRef<Access>(initialAccess)
  const pointerWorldRef = useRef<Point | null>(null)
  const selectedRef = useRef<readonly string[]>([])
  const pageIdRef = useRef<BoardPageId>(defaultBoardPageId(initialContent))

  const [linkState, setLinkState] = useState<BoardLinkState>({
    status: 'connecting',
    endReason: null,
    access: initialAccess,
    content: initialContent,
    presences: [],
    pendingCount: 0,
    seq: 0,
    remotePreviews: new Map(),
  })

  const cameraStore = useBoardCameraStore({ x: 120, y: 100, zoom: 0.7 })
  const [engineSnap, setEngineSnap] = useState<BoardStageSnapshot>({
    pageId: defaultBoardPageId(initialContent),
    tool: 'select',
    selectedIds: [],
    ready: false,
    error: null,
    dragOffset: null,
  })

  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null)
  const [openCommentId, setOpenCommentId] = useState<string | null>(null)
  const [pendingCommentAt, setPendingCommentAt] = useState<Point | null>(null)
  const [toastError, setToastError] = useState<string | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  // The addresses whose page is being read, kept across renders so a second paste of one waits for the first.
  const [readingLinks] = useState(() => new Set<string>())
  // The swatch just made, whose bar opens its colour picker.
  const [freshSwatchId, setFreshSwatchId] = useState<string | null>(null)
  const commandsRef = useRef<BoardCommands | null>(null)

  const canEdit = linkState.access === 'edit'
  accessRef.current = linkState.access
  const initialContentRef = useRef(initialContent)
  const initialAccessRef = useRef(initialAccess)
  const initialSectionIdRef = useRef(initialSectionId)
  const userNameRef = useRef(userName)
  userNameRef.current = userName
  const onTryAgainRef = useRef(onTryAgain)
  onTryAgainRef.current = onTryAgain
  const onOpenDesignRef = useRef(onOpenDesign)
  onOpenDesignRef.current = onOpenDesign
  const onHoverSectionRef = useRef(onHoverSection)
  onHoverSectionRef.current = onHoverSection
  const newSectionNameRef = useRef(b.items.newSectionName)
  newSectionNameRef.current = b.items.newSectionName
  const noteFieldLabelRef = useRef(b.items.fieldLabel)
  noteFieldLabelRef.current = b.items.fieldLabel

  // Live role downgrade (Editor -> Reviewer): reset tool & close active inline editors cleanly.
  useEffect(() => {
    if (canEdit) return
    engineRef.current?.editNote(null)
    setRenamingSectionId(null)
    setPendingCommentAt(null)
    engineRef.current?.setTool('select')
  }, [canEdit])

  const pushPresence = () => {
    const pt = pointerWorldRef.current
    linkRef.current?.setPresence({
      pointer: pt && Number.isFinite(pt.x) && Number.isFinite(pt.y) ? [Math.round(pt.x), Math.round(pt.y)] : null,
      selection: selectedRef.current.slice(0, PRESENCE_SELECTION),
      pageId: pageIdRef.current,
    })
  }

  useEffect(() => {
    const link = openBoardLink({
      syncUrl,
      boardId,
      initialContent: initialContentRef.current,
      initialAccess: initialAccessRef.current,
      fetchToken: async () => {
        const res = await fetch(boardPath(workspaceId, brandId, boardId, 'sync-token'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        return SyncToken.parse(await readJson(res)).token
      },
      onRejected: () => setToastError(t.projects.hub.saveFailed),
    })
    linkRef.current = link
    setLinkState(link.state())
    const unsub = link.subscribe(() => {
      const next = link.state()
      setLinkState(next)
      engineRef.current?.setContent(withRemotePreviews(next.content, next.remotePreviews))
    })
    return () => {
      unsub()
      closeLink(link, engineRef.current)
      linkRef.current = null
    }
  }, [workspaceId, brandId, boardId, syncUrl, t.projects.hub.saveFailed])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const liveContent = linkRef.current?.state().content ?? initialContentRef.current
    const startSectionId = initialSectionIdRef.current
    const initialSectionPage =
      startSectionId && liveContent.sections[startSectionId]?.pageId
        ? liveContent.sections[startSectionId].pageId
        : defaultBoardPageId(liveContent)

    pageIdRef.current = initialSectionPage

    const engine = createBoardEngine({
      canvas,
      initialContent: liveContent,
      initialPageId: initialSectionPage,
      initialSectionId: startSectionId,
      canEdit: () => accessRef.current === 'edit',
      assetUrl: (assetId) => brandPath(workspaceId, brandId, 'assets', assetId),
      fontSources: fontLoader(workspaceId, brandId),
      noteFieldLabel: noteFieldLabelRef.current,
      onNoteTyped: (noteId, text, left) => {
        const content = linkRef.current?.state().content
        if (!content) return
        // A text item left with no words leaves the board, as part of the step that made it, so undo never brings it back.
        if (left && content.notes[noteId]?.kind === 'text' && text.trim() === '') {
          linkRef.current?.edit(buildDeleteChanges(content, [noteId]), { join: true })
          return
        }
        const changes = buildNoteChanges(content, noteId, { text }, (note) => engineRef.current?.noteFit(note) ?? null)
        if (changes.length > 0) linkRef.current?.edit(changes)
      },
      onTryAgain: (takeId) => onTryAgainRef.current(takeId),
      onOpenDesign: (takeId) => {
        const designId = linkRef.current?.state().content.pictures[takeId]?.ai?.designId
        if (designId) onOpenDesignRef.current(designId)
      },
      onHoverSection: (sectionId) => onHoverSectionRef.current?.(sectionId),
      onDragPreview: (ids, dx, dy, copy) => {
        const content = linkRef.current?.state().content
        if (!content) return
        // A copy shows to other people once it is made.
        linkRef.current?.preview(ids.length > 0 && !copy ? buildMovePreview(content, ids, dx, dy) : [])
      },
      onDragCommit: (ids, dx, dy, copy) => {
        const content = linkRef.current?.state().content
        if (!content) return
        if (copy) {
          const made = buildCopyChanges(content, ids, dx, dy, () => crypto.randomUUID())
          if (made.changes.length === 0) return
          const sent = linkRef.current?.edit([...materializePagesChanges(content), ...made.changes])
          const picked = ids.flatMap((id) => made.copies.get(id) ?? [])
          if (sent !== null && sent !== undefined && picked.length > 0) engine.setSelected(picked)
          return
        }
        const changes = buildMoveChanges(content, ids, dx, dy)
        if (changes.length > 0) linkRef.current?.edit(changes)
      },
      onResizePreview: (part, id, rect, scale) => {
        linkRef.current?.preview(rect ? buildResizePreview(part, id, rect, scale) : [])
      },
      onResizeCommit: (part, id, rect, scale) => {
        const content = linkRef.current?.state().content
        if (!content) return
        // A note's height always fits its words at its new width (and text scale when corner-scaled).
        const note = part === 'note' ? content.notes[id] : undefined
        const fitted = note
          ? engineRef.current?.noteFit({
              ...note,
              width: Math.round(rect.width),
              ...(scale !== undefined ? { scale } : {}),
            })
          : null
        const changes = buildResizeChanges(content, part, id, fitted ? { ...rect, height: fitted } : rect, scale)
        if (changes.length > 0) linkRef.current?.edit(changes)
      },
      onRotatePreview: (part, id, rotation) => {
        linkRef.current?.preview(rotation !== null ? buildRotatePreview(part, id, rotation) : [])
      },
      onRotateCommit: (part, id, rotation) => {
        const content = linkRef.current?.state().content
        if (!content) return
        const changes = buildRotateChanges(content, part, id, rotation)
        if (changes.length > 0) linkRef.current?.edit(changes)
      },
      onCreateNote: (world, zoom, kind) => {
        const content = linkRef.current?.state().content
        if (!content) return
        const id = crypto.randomUUID()
        const record = newNoteRecord(kind, world, zoom, userNameRef.current)
        const sectionId = sectionHolding(content, pageIdRef.current, record)
        const sent = linkRef.current?.edit([
          ...materializePagesChanges(content),
          {
            op: 'create',
            part: 'note',
            id,
            record: {
              ...record,
              order: nextStackOrder(content),
              pageId: pageIdRef.current,
              ...(sectionId ? { sectionId } : {}),
            },
          },
        ])
        if (sent === null || sent === undefined) return
        engine.setSelected([id])
        // A swatch opens its colour picker; typing starts in a note once the press that made it has ended.
        if (kind === 'swatch') setFreshSwatchId(id)
        else requestAnimationFrame(() => engine.editNote(id))
      },
      onCreateSection: (world, selected, zoom) => {
        const content = linkRef.current?.state().content
        if (!content) return
        const id = crypto.randomUUID()
        const title = format(newSectionNameRef.current, {
          n: Object.keys(content.sections).length + 1,
        })
        const sent = linkRef.current?.edit([
          ...materializePagesChanges(content),
          ...buildCreateSectionChanges(content, pageIdRef.current, id, title, selected, world, sectionSizeAt(zoom)),
        ])
        if (sent !== null && sent !== undefined) engine.setSelected([id])
      },
      onCreateConnector: (from, to) => {
        const content = linkRef.current?.state().content
        if (!content) return
        linkRef.current?.edit([
          ...materializePagesChanges(content),
          {
            op: 'create',
            part: 'connector',
            id: crypto.randomUUID(),
            record: {
              from,
              to,
              order: nextBoardOrder(content.connectors),
              pageId: pageIdRef.current,
            },
          },
        ])
      },
      onCreateComment: (world) => {
        setPendingCommentAt(world)
        setOpenCommentId(null)
      },
      onPickComment: (commentId) => {
        setPendingCommentAt(null)
        setOpenCommentId((open) => (open === commentId ? null : commentId))
      },
      onDismissComment: () => {
        setOpenCommentId(null)
        setPendingCommentAt(null)
      },
      onPointerWorld: (world) => {
        pointerWorldRef.current = world
        pushPresence()
      },
      onSelectionChange: (ids) => {
        selectedRef.current = ids
        pushPresence()
      },
      onPageChange: (pageId) => {
        pageIdRef.current = pageId
        setRenamingSectionId(null)
        setOpenCommentId(null)
        setPendingCommentAt(null)
        pushPresence()
      },
    })

    engineRef.current = engine
    const follow = () => {
      const next = engine.snapshot()
      cameraStore.set(next.camera)
      setEngineSnap((shown) => stageAfter(shown, next))
    }
    follow()
    const unsub = engine.subscribe(follow)
    pushPresence()

    return () => {
      unsub()
      engine.destroy()
      engineRef.current = null
    }
  }, [workspaceId, brandId, boardId, canvasRef, cameraStore])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (notTheBoards(event, document)) return
      if (event.code === 'Space') {
        if (!isControl(event.target)) engineRef.current?.setSpaceHeld(true)
        return
      }
      const action = boardShortcutFor(event)
      if (!action || (accessRef.current !== 'edit' && !boardViewAction(action))) return
      // Copy, cut and paste come as the browser's clipboard events, which carry what is copied.
      if (action === 'copy' || action === 'cut' || action === 'paste') return
      if (commandsRef.current?.run(action)) event.preventDefault()
    }
    const onCopy = (event: ClipboardEvent) => {
      if (notTheBoards(event, document, { clipboard: true }) || !event.clipboardData) return
      const cut = event.type === 'cut'
      if (cut && accessRef.current !== 'edit') return
      if (commandsRef.current?.copyTo(event.clipboardData, cut)) event.preventDefault()
    }
    const onPaste = (event: ClipboardEvent) => {
      if (!notTheBoards(event, document) && commandsRef.current?.pasteFrom(event.clipboardData)) event.preventDefault()
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') engineRef.current?.pauseNote()
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') engineRef.current?.setSpaceHeld(false)
    }
    const onBlur = () => engineRef.current?.setSpaceHeld(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('copy', onCopy)
    window.addEventListener('cut', onCopy)
    window.addEventListener('paste', onPaste)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('cut', onCopy)
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const uploadOwner = defaultUploadOwner({ workspaceId, brandId, projectId, boardId })
  const actions = createBoardActions({
    readingLinks,
    workspaceId,
    brandId,
    uploadOwner,
    userName,
    t,
    linkRef,
    engineRef,
    pageIdRef,
    canEdit,
    setOpenCommentId,
    setPendingCommentAt,
    setToastError,
  })
  commandsRef.current = createBoardCommands({
    workspaceId,
    brandId,
    boardId,
    userName,
    engineRef,
    linkRef,
    pageIdRef,
    setOpenCommentId,
    setPendingCommentAt,
    setRenamingSectionId,
    openShortcuts: () => setShortcutsOpen(true),
    pasteFiles: (files, at) => void actions.uploadPicturesAt(files, at),
    pasteLink: (url, at) => void actions.addLinkAt(url, at),
    pngNotCopied: () => setToastError(b.menu.pngNotCopied),
    picturesLeftOut: () => setToastError(b.menu.picturesLeftOut),
  })

  return {
    linkRef,
    engineRef,
    linkState,
    engineSnap,
    cameraStore,
    canEdit,
    renamingSectionId,
    setRenamingSectionId,
    openCommentId,
    setOpenCommentId,
    pendingCommentAt,
    setPendingCommentAt,
    toastError,
    actions,
    commandsRef,
    shortcutsOpen,
    setShortcutsOpen,
    freshSwatchId,
    clearFreshSwatch: () => setFreshSwatchId(null),
  }
}
