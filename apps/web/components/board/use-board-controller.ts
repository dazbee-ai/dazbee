'use client'

// Controller hook for `BoardStage`: mounts `openBoardLink` + `createBoardEngine`, applies remote
// drag previews over confirmed state, answers the keys of the Board's shortcut tables, and exposes Board Pages & item
// edit commands via `createBoardActions`.
import { type RefObject, useEffect, useRef, useState } from 'react'

import { BoardState } from '@dazbee/doc/board-sync'
import {
  BOARD_TOOL_ACTIONS,
  type BoardAction,
  type BoardEngine,
  type BoardEngineSnapshot,
  boardShortcutFor,
  boardViewAction,
  buildCopyChanges,
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildMoveChanges,
  buildMovePreview,
  buildResizeChanges,
  buildResizePreview,
  buildStackChanges,
  createBoardEngine,
  itemsOnPage,
  materializePagesChanges,
  nextBoardOrder,
  nextStackOrder,
  noteSizeAt,
  sectionHolding,
  sectionSizeAt,
} from '@dazbee/editor/board'
import { isControl } from '@dazbee/editor/dom-input'
import { NUDGES, type ShortcutAction } from '@dazbee/editor/shortcuts'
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

import { fontLoader } from '@/components/brand-kit/font-loader.ts'
import { type BoardLink, type BoardLinkState, openBoardLink } from '@/lib/board/board-link.ts'
import { boardPath, brandPath, readJson } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { createBoardActions } from './board-actions.ts'
import { useBoardCameraStore } from './use-board-camera.ts'

/** How far Duplicate puts the copies from what they copy, in board pixels, right and down. */
const DUPLICATE_OFFSET = 24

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
  initialContent,
  initialAccess,
  syncUrl,
  userName,
  initialSectionId,
  canvasRef,
  onRequestPicturePicker,
  onTryAgain,
  onOpenDesign,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  initialContent: BoardContent
  initialAccess: Access
  syncUrl: string
  userName: string
  initialSectionId?: string | undefined
  canvasRef: RefObject<HTMLCanvasElement | null>
  onRequestPicturePicker: (world: Point) => void
  /** A press on a failed take's Try again chip on the canvas. */
  onTryAgain: (takeId: string) => void
  /** A press on a take's Open design chip on the canvas, with the take's design. */
  onOpenDesign: (designId: string) => void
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

  const canEdit = linkState.access === 'edit'
  accessRef.current = linkState.access
  const initialContentRef = useRef(initialContent)
  const initialAccessRef = useRef(initialAccess)
  const initialSectionIdRef = useRef(initialSectionId)
  const userNameRef = useRef(userName)
  userNameRef.current = userName
  const onRequestPicturePickerRef = useRef(onRequestPicturePicker)
  onRequestPicturePickerRef.current = onRequestPicturePicker
  const onTryAgainRef = useRef(onTryAgain)
  onTryAgainRef.current = onTryAgain
  const onOpenDesignRef = useRef(onOpenDesign)
  onOpenDesignRef.current = onOpenDesign
  const newSectionNameRef = useRef(b.items.newSectionName)
  newSectionNameRef.current = b.items.newSectionName
  const noteFieldLabelRef = useRef(b.items.newNotePlaceholder)
  noteFieldLabelRef.current = b.items.newNotePlaceholder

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
      onNoteTyped: (noteId, text) =>
        linkRef.current?.edit([{ op: 'set', value: { part: 'note', id: noteId, key: 'text' }, to: text }]),
      onTryAgain: (takeId) => onTryAgainRef.current(takeId),
      onOpenDesign: (takeId) => {
        const designId = linkRef.current?.state().content.pictures[takeId]?.ai?.designId
        if (designId) onOpenDesignRef.current(designId)
      },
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
      onResizePreview: (part, id, rect) => {
        linkRef.current?.preview(rect ? buildResizePreview(part, id, rect) : [])
      },
      onResizeCommit: (part, id, rect) => {
        const content = linkRef.current?.state().content
        if (!content) return
        const changes = buildResizeChanges(content, part, id, rect)
        if (changes.length > 0) linkRef.current?.edit(changes)
      },
      onCreateNote: (world, zoom) => {
        const content = linkRef.current?.state().content
        if (!content) return
        const id = crypto.randomUUID()
        const size = noteSizeAt(zoom)
        const place = {
          x: Math.round(world.x - size.width / 2),
          y: Math.round(world.y - size.height / 2),
          width: size.width,
          height: size.height,
        }
        const sectionId = sectionHolding(content, pageIdRef.current, place)
        const sent = linkRef.current?.edit([
          ...materializePagesChanges(content),
          {
            op: 'create',
            part: 'note',
            id,
            record: {
              ...place,
              order: nextStackOrder(content),
              text: '',
              author: userNameRef.current,
              pageId: pageIdRef.current,
              ...(sectionId ? { sectionId } : {}),
            },
          },
        ])
        if (sent === null || sent === undefined) return
        engine.setSelected([id])
        // Typing starts once the press that made the note has ended.
        requestAnimationFrame(() => engine.editNote(id))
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
      onRequestPictureUpload: (world) => onRequestPicturePickerRef.current(world),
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
    const isTextField = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
    }
    /** Does what a key of the Board's tables asks; whether it took the key. */
    const runKey = (action: BoardAction): boolean => {
      const engine = engineRef.current
      const link = linkRef.current
      if (!engine || !link) return false
      const tool = BOARD_TOOL_ACTIONS[action]
      if (tool) {
        engine.setTool(tool)
        return true
      }
      const content = link.state().content
      const selected = engine.snapshot().selectedIds
      const nudge = NUDGES[action as ShortcutAction]
      if (nudge) {
        const changes = selected.length > 0 ? buildMoveChanges(content, selected, nudge[0], nudge[1]) : []
        if (changes.length > 0) link.edit(changes)
        return selected.length > 0
      }
      switch (action) {
        case 'undo':
          link.undo()
          return true
        case 'redo':
          link.redo()
          return true
        case 'deselect':
          setOpenCommentId(null)
          setPendingCommentAt(null)
          engine.setTool('select')
          engine.setSelected([])
          return true
        case 'selectAll': {
          const page = itemsOnPage(content, pageIdRef.current)
          engine.setSelected([...page.sections, ...page.pictures, ...page.notes].map(([id]) => id))
          return true
        }
        case 'delete': {
          if (selected.length === 0) return false
          const changes = buildDeleteChanges(content, selected)
          if (changes.length > 0) link.edit(changes)
          engine.setSelected([])
          return true
        }
        case 'duplicate': {
          const made = buildCopyChanges(content, selected, DUPLICATE_OFFSET, DUPLICATE_OFFSET, () =>
            crypto.randomUUID(),
          )
          if (made.changes.length === 0) return selected.length > 0
          if (link.edit([...materializePagesChanges(content), ...made.changes]) !== null)
            engine.setSelected(selected.flatMap((id) => made.copies.get(id) ?? []))
          return true
        }
        case 'bringToFront':
        case 'sendToBack': {
          const changes = buildStackChanges(content, selected, action === 'bringToFront' ? 'front' : 'back')
          if (changes.length > 0) link.edit(changes)
          return selected.length > 0
        }
        case 'zoomIn':
          engine.zoomIn()
          return true
        case 'zoomOut':
          engine.zoomOut()
          return true
        case 'zoomToFit':
          engine.fitPage()
          return true
        case 'zoomTo100':
          engine.zoomTo(1)
          return true
        default:
          return false
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTextField(event.target)) return
      if (event.code === 'Space') {
        if (!isControl(event.target)) engineRef.current?.setSpaceHeld(true)
        return
      }
      const action = boardShortcutFor(event)
      if (!action || (accessRef.current !== 'edit' && !boardViewAction(action))) return
      if (runKey(action)) event.preventDefault()
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') engineRef.current?.pauseNote()
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') engineRef.current?.setSpaceHeld(false)
    }
    const onBlur = () => engineRef.current?.setSpaceHeld(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const actions = createBoardActions({
    workspaceId,
    brandId,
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
  }
}
