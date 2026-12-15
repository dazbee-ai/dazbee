'use client'

// Board item & page mutation helpers shared by `useBoardController`: keeps all sync edit
// payloads in one cohesive module (notes, sections, comments, selection, Board Pages, uploads).
import type { RefObject } from 'react'

import {
  type BoardEngine,
  buildConnectorChanges,
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildDeletePageChanges,
  buildDuplicatePageChanges,
  buildFitSectionChanges,
  buildMoveToPageChanges,
  buildNoteChanges,
  buildPullColoursChanges,
  commentAnchor,
  type ConnectorPatch,
  materializePagesChanges,
  newLinkRecord,
  nextBoardOrder,
  nextStackOrder,
  type NotePatch,
  orderForMove,
  pictureColours,
  sectionHolding,
  sectionSizeAt,
} from '@dazbee/editor/board'
import { toWorld } from '@dazbee/editor/camera'
import {
  type AssetSummary,
  type BoardChange,
  type BoardColour,
  type BoardNote,
  type BoardPageId,
  LinkCard,
  orderedBoardPages,
  type Point,
  sectionTitle,
} from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { format, type Messages } from '@/lib/i18n/index.ts'
import { type AssetUploadOwner, sendAsset } from '@/lib/upload-asset.ts'

/** An asset put on the board: its id, size and the name its picture takes. */
export type PlacedAsset = Pick<AssetSummary, 'id' | 'width' | 'height' | 'name'>

/** The largest a placed picture is wide at first, in world units. */
const PLACED_MOST_WIDTH = 360

/** A placed picture's size: its asset's shape, at most `PLACED_MOST_WIDTH` wide. */
function pictureSize(asset: Pick<PlacedAsset, 'width' | 'height'>): { width: number; height: number } {
  const width = Math.max(1, Math.min(PLACED_MOST_WIDTH, Math.round(asset.width || 280)))
  const height = asset.width && asset.height ? Math.round((width * asset.height) / asset.width) : 280
  return { width, height: Math.max(1, Math.min(8192, height)) }
}

/** Where a placed picture's top-left goes so that its middle sits on `middle`. */
export function pictureCornerFor(asset: Pick<PlacedAsset, 'width' | 'height'>, middle: Point): Point {
  const { width, height } = pictureSize(asset)
  return { x: middle.x - width / 2, y: middle.y - height / 2 }
}

/** The changes that show `card`, read again, in link card `noteId`: its title, site and picture, and a height to fit them. */
export function linkRereadChanges(
  noteId: string,
  note: BoardNote,
  card: LinkCard,
  fit: (note: BoardNote) => number | null,
): BoardChange[] {
  const next: BoardNote = { ...note, text: card.title, site: card.site }
  if (card.assetId) next.assetId = card.assetId
  else delete next.assetId
  const height = fit(next) ?? note.height
  const keys = ['text', 'site', 'assetId', 'height'] as const
  const after = { ...next, height }
  return keys
    .filter((key) => after[key] !== note[key])
    .map((key) => ({
      op: 'set' as const,
      value: { part: 'note' as const, id: noteId, key },
      ...(after[key] === undefined ? {} : { to: after[key] }),
    }))
}

/** How many quarter seconds a new link card waits for the Board's fonts before its height is guessed. */
const LINK_FONT_WAITS = 12

export function createBoardActions({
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
}: {
  /** The addresses whose page is being read now, shared by every render's actions, so a second paste of one waits for the first. */
  readingLinks: Set<string>
  workspaceId: string
  brandId: string
  uploadOwner?: AssetUploadOwner | undefined
  userName: string
  t: Messages
  linkRef: RefObject<BoardLink | null>
  engineRef: RefObject<BoardEngine | null>
  pageIdRef: RefObject<BoardPageId>
  canEdit: boolean
  setOpenCommentId: (id: string | null) => void
  setPendingCommentAt: (at: Point | null) => void
  setToastError: (msg: string | null) => void
}) {
  const b = t.board
  const reading = readingLinks

  /** Reads the page at `url` through the web app into its link card. */
  async function readCard(url: string): Promise<LinkCard> {
    const res = await fetch(brandPath(workspaceId, brandId, 'boards', 'link-card'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    return LinkCard.parse(await readJson(res))
  }

  /** Whether the Board's fonts lay out a link card's title, so its height fits. */
  function fontsHere() {
    return (
      (engineRef.current?.noteFit({ x: 0, y: 0, width: 250, height: 1, order: 'a0', text: 'A', kind: 'link' }) ??
        null) !== null
    )
  }

  /** Puts `asset` on the board as a picture with its top-left at `at`, in the section there. */
  function placeAsset(asset: PlacedAsset, at: Point) {
    const content = linkRef.current?.state().content
    if (!content) return
    const place = { x: Math.round(at.x), y: Math.round(at.y), ...pictureSize(asset) }
    const sectionId = sectionHolding(content, pageIdRef.current, place)
    linkRef.current?.edit([
      ...materializePagesChanges(content),
      {
        op: 'create',
        part: 'picture',
        id: crypto.randomUUID(),
        record: {
          name: asset.name.slice(0, 120) || b.items.pictureName,
          ...place,
          order: nextStackOrder(content),
          assetId: asset.id,
          pageId: pageIdRef.current,
          ...(sectionId ? { sectionId } : {}),
        },
      },
    ])
  }

  return {
    edit: (changes: BoardChange[]) => linkRef.current?.edit(changes),

    /** Drops a formatted sticky note (e.g. an Idea angle via "Put on board") at `at` in world units. */
    addStickyNoteAt: (text: string, at: Point): string | null => {
      const content = linkRef.current?.state().content
      if (!content) return null
      const id = crypto.randomUUID()
      const width = 280
      const baseNote: BoardNote = {
        x: Math.round(at.x - width / 2),
        y: Math.round(at.y - 100),
        width,
        height: 200,
        order: nextStackOrder(content),
        text: text.slice(0, 4000),
        author: userName,
        colour: 'yellow',
        pageId: pageIdRef.current,
      }
      const fitted = engineRef.current?.noteFit(baseNote) ?? null
      const record: BoardNote = fitted ? { ...baseNote, height: Math.max(160, Math.round(fitted)) } : baseNote
      const sent = linkRef.current?.edit([
        ...materializePagesChanges(content),
        { op: 'create', part: 'note', id, record },
      ])
      if (sent === null || sent === undefined) return null
      engineRef.current?.setSelected([id])
      return id
    },

    renameSection: (sectionId: string, title: string) =>
      linkRef.current?.edit([
        { op: 'set', value: { part: 'section', id: sectionId, key: 'title' }, to: sectionTitle(title) },
      ]),

    noteSettings: (noteId: string, patch: NotePatch) => {
      const content = linkRef.current?.state().content
      const changes = content
        ? buildNoteChanges(content, noteId, patch, (note) => engineRef.current?.noteFit(note) ?? null)
        : []
      if (changes.length > 0) linkRef.current?.edit(changes)
    },

    /** Gives connector `connectorId` the values in `patch`, a value left `undefined` clearing it, as one undo step. */
    connectorSettings: (connectorId: string, patch: ConnectorPatch) => {
      const content = linkRef.current?.state().content
      const changes = content ? buildConnectorChanges(content, connectorId, patch) : []
      if (changes.length > 0) linkRef.current?.edit(changes)
    },

    sectionColour: (sectionId: string, colour: BoardColour) =>
      linkRef.current?.edit([{ op: 'set', value: { part: 'section', id: sectionId, key: 'colour' }, to: colour }]),

    fitSection: (sectionId: string) => {
      const content = linkRef.current?.state().content
      const changes = content ? buildFitSectionChanges(content, sectionId) : []
      if (changes.length > 0) linkRef.current?.edit(changes)
    },

    postComment: (at: Point, text: string) => {
      const content = linkRef.current?.state().content
      if (!content) return
      const id = crypto.randomUUID()
      const sent = linkRef.current?.edit([
        ...materializePagesChanges(content),
        {
          op: 'create',
          part: 'comment',
          id,
          record: {
            ...commentAnchor(content, pageIdRef.current, at),
            pageId: pageIdRef.current,
            author: userName,
            text: text.slice(0, 4000),
            createdAt: new Date().toISOString(),
          },
        },
      ])
      if (sent === null || sent === undefined) return
      setPendingCommentAt(null)
      setOpenCommentId(id)
    },

    postReply: (parentId: string, text: string) => {
      const content = linkRef.current?.state().content
      const parent = content?.comments[parentId]
      if (!content || !parent) return
      linkRef.current?.edit([
        ...materializePagesChanges(content),
        {
          op: 'create',
          part: 'comment',
          id: crypto.randomUUID(),
          record: {
            x: parent.x,
            y: parent.y,
            pageId: parent.pageId ?? pageIdRef.current,
            parentId,
            author: userName,
            text,
            createdAt: new Date().toISOString(),
          },
        },
      ])
    },

    toggleResolve: (commentId: string, resolved: boolean) =>
      linkRef.current?.edit([
        { op: 'set', value: { part: 'comment', id: commentId, key: 'resolved' }, to: resolved ? true : undefined },
      ]),

    deleteComment: (commentId: string) => {
      const content = linkRef.current?.state().content
      if (content) linkRef.current?.edit(buildDeleteChanges(content, [commentId]))
    },

    groupInSection: () => {
      const content = linkRef.current?.state().content
      const shown = engineRef.current?.snapshot()
      if (!content || !shown) return
      const id = crypto.randomUUID()
      const title = format(b.items.newSectionName, { n: Object.keys(content.sections).length + 1 })
      const middle = toWorld(shown.camera, { x: shown.viewport.width / 2, y: shown.viewport.height / 2 })
      const size = sectionSizeAt(shown.camera.zoom)
      const sent = linkRef.current?.edit([
        ...materializePagesChanges(content),
        ...buildCreateSectionChanges(content, pageIdRef.current, id, title, shown.selectedIds, middle, size),
      ])
      if (sent !== null && sent !== undefined) engineRef.current?.setSelected([id])
    },

    moveSelectionToPage: (targetPageId: BoardPageId) => {
      const content = linkRef.current?.state().content
      const selectedIds = engineRef.current?.snapshot().selectedIds ?? []
      if (!content) return
      const changes = buildMoveToPageChanges(content, selectedIds, targetPageId)
      if (changes.length > 0) linkRef.current?.edit(changes)
      engineRef.current?.setSelected([])
    },

    toggleStar: (pictureId: string) => {
      const picture = linkRef.current?.state().content.pictures[pictureId]
      if (!picture) return
      linkRef.current?.edit([
        {
          op: 'set',
          value: { part: 'picture', id: pictureId, key: 'starred' },
          to: picture.starred ? undefined : true,
        },
      ])
    },

    makeNewTakeFromVersion: (sourceTakeId: string, assetId: string, versionNumber: number) => {
      const content = linkRef.current?.state().content
      const source = content?.pictures[sourceTakeId]
      if (!content || !source) return
      const newId = crypto.randomUUID()
      const displayW = Math.max(120, Math.min(340, Math.round(source.width)))
      const x = Math.round(source.x + displayW + 28)
      const name = `${source.name} v${versionNumber}`.slice(0, 120)
      const pageId = source.pageId ?? pageIdRef.current
      const place = { x, y: Math.round(source.y), width: source.width, height: source.height }
      const sectionId = sectionHolding(content, pageId, place)
      const sent = linkRef.current?.edit([
        ...materializePagesChanges(content),
        {
          op: 'create',
          part: 'picture',
          id: newId,
          record: {
            name,
            ...place,
            order: nextStackOrder(content),
            pageId,
            ...(sectionId ? { sectionId } : {}),
            assetId,
          },
        },
      ])
      if (sent !== null && sent !== undefined) engineRef.current?.setSelected([newId])
    },

    addPage: () => {
      const content = linkRef.current?.state().content
      if (!content) return
      const pages = orderedBoardPages(content)
      const names = new Set(pages.map((p) => p.page.name))
      let n = pages.length + 1
      while (names.has(format(b.pages.newName, { n }))) n += 1
      const newId = crypto.randomUUID()
      const order = nextBoardOrder(Object.fromEntries(pages.map((p) => [p.id, p.page])))
      const sent = linkRef.current?.edit([
        ...materializePagesChanges(content),
        { op: 'create', part: 'page', id: newId, record: { name: format(b.pages.newName, { n }), order } },
      ])
      if (sent !== null && sent !== undefined) engineRef.current?.setPage(newId)
    },

    renamePage: (pageId: BoardPageId, name: string) => {
      const content = linkRef.current?.state().content
      const trimmed = name.trim().slice(0, 120).trim()
      if (!content || !trimmed) return
      linkRef.current?.edit([
        ...materializePagesChanges(content),
        { op: 'set', value: { part: 'page', id: pageId, key: 'name' }, to: trimmed },
      ])
    },

    duplicatePage: (sourceId: BoardPageId) => {
      const content = linkRef.current?.state().content
      if (!content) return
      const pages = orderedBoardPages(content)
      const idx = pages.findIndex((p) => p.id === sourceId)
      const source = pages[idx]
      if (!source) return
      const newId = crypto.randomUUID()
      const order =
        orderForMove(
          pages.map((p) => ({ id: p.id, order: p.page.order })),
          '__new__',
          pages[idx + 1]?.id ?? null,
        ) ?? nextBoardOrder(Object.fromEntries(pages.map((p) => [p.id, p.page])))
      const copyName = format(b.pages.copyName, { name: source.page.name }).slice(0, 120).trim() || source.page.name
      const sent = linkRef.current?.edit(
        buildDuplicatePageChanges(content, sourceId, newId, copyName, order, () => crypto.randomUUID()),
      )
      if (sent !== null && sent !== undefined) engineRef.current?.setPage(newId)
    },

    reorderPage: (pageId: BoardPageId, beforeId: BoardPageId | null) => {
      const content = linkRef.current?.state().content
      if (!content) return
      const nextOrder = orderForMove(
        orderedBoardPages(content).map((p) => ({ id: p.id, order: p.page.order })),
        pageId,
        beforeId,
      )
      if (!nextOrder) return
      linkRef.current?.edit([
        ...materializePagesChanges(content),
        { op: 'set', value: { part: 'page', id: pageId, key: 'order' }, to: nextOrder },
      ])
    },

    deletePage: (pageId: BoardPageId) => {
      const content = linkRef.current?.state().content
      if (!content) return
      const pages = orderedBoardPages(content)
      if (pages.length <= 1) return
      const changes = buildDeletePageChanges(content, pageId)
      if (changes.length === 0) return
      const fallback = pages.find((p) => p.id !== pageId)?.id
      linkRef.current?.edit(changes)
      if (fallback && engineRef.current?.snapshot().pageId === pageId) engineRef.current.setPage(fallback)
    },

    /** Adds the picture's five main colours as swatches beside it, and picks them. */
    pullColours: async (pictureId: string) => {
      const assetId = linkRef.current?.state().content.pictures[pictureId]?.assetId
      if (!assetId || !canEdit) return
      setToastError(null)
      try {
        const res = await fetch(brandPath(workspaceId, brandId, 'assets', assetId))
        if (!res.ok) throw new Error(`asset ${res.status}`)
        const colours = await pictureColours(new Uint8Array(await res.arrayBuffer()))
        const content = linkRef.current?.state().content
        if (!content || colours.length === 0) throw new Error('no colours')
        const made = buildPullColoursChanges(content, pictureId, colours, () => crypto.randomUUID())
        const sent = linkRef.current?.edit(made.changes)
        if (sent !== null && sent !== undefined) engineRef.current?.setSelected(made.ids)
      } catch {
        setToastError(b.settings.pullFailed)
      }
    },

    /** Shows `file` in the picture in place of its picture, keeping its width and taking the file's shape. */
    replacePicture: async (pictureId: string, file: File) => {
      if (!canEdit) return
      setToastError(null)
      try {
        const asset = await sendAsset(workspaceId, brandId, file, () => {}, uploadOwner)
        const picture = linkRef.current?.state().content.pictures[pictureId]
        if (!picture || picture.locked) return
        const height =
          asset.width && asset.height
            ? Math.max(1, Math.min(8192, Math.round((picture.width * asset.height) / asset.width)))
            : picture.height
        const set = (key: 'assetId' | 'height', to: string | number): BoardChange => ({
          op: 'set',
          value: { part: 'picture', id: pictureId, key },
          to,
        })
        linkRef.current?.edit([set('assetId', asset.id), ...(height !== picture.height ? [set('height', height)] : [])])
      } catch {
        setToastError(b.items.uploadFailed)
      }
    },

    /** Reads the page at `url` and puts its link card on the board centred on `world`, in the section there. */
    addLinkAt: async (url: string, world: Point) => {
      if (!canEdit || reading.has(url)) return
      setToastError(null)
      reading.add(url)
      try {
        const card = await readCard(url)
        // The card's height fits its title once the Board's fonts are here: wait a moment for them.
        for (let wait = 0; wait < LINK_FONT_WAITS && !fontsHere(); wait++)
          await new Promise((resolve) => setTimeout(resolve, 250))
        const content = linkRef.current?.state().content
        const engine = engineRef.current
        if (!content || !engine || linkRef.current?.state().access !== 'edit') return
        const zoom = engine.snapshot().camera.zoom
        const made = newLinkRecord(card, world, zoom, (note) => engine.noteFit(note))
        const record = { ...made, x: Math.round(made.x - made.width / 2), y: Math.round(made.y - made.height / 2) }
        const sectionId = sectionHolding(content, pageIdRef.current, record)
        const id = crypto.randomUUID()
        const sent = linkRef.current.edit([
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
        if (sent !== null && sent !== undefined) engine.setSelected([id])
      } catch {
        setToastError(b.items.linkFailed)
      } finally {
        reading.delete(url)
      }
    },

    /** Reads a link card's page again and shows its title, site and picture as they are now, as one undo step. */
    rereadLink: async (noteId: string) => {
      const before = linkRef.current?.state().content.notes[noteId]
      if (!canEdit || !before?.url || before.locked || reading.has(before.url)) return
      const url = before.url
      setToastError(null)
      reading.add(url)
      try {
        const card = await readCard(url)
        const note = linkRef.current?.state().content.notes[noteId]
        const engine = engineRef.current
        if (!note || note.locked || !engine || linkRef.current?.state().access !== 'edit') return
        linkRef.current.edit(linkRereadChanges(noteId, note, card, (next) => engine.noteFit(next)))
      } catch {
        setToastError(b.items.linkFailed)
      } finally {
        reading.delete(url)
      }
    },

    /** Puts a brand asset on the board as a picture centred on `world`, as one undo step. */
    addAssetAt: (asset: PlacedAsset, world: Point) => {
      if (canEdit) placeAsset(asset, pictureCornerFor(asset, world))
    },

    /** Uploads picture files and puts each on the board centred on `startWorld`, each next one a step down and right. */
    uploadPicturesAt: async (files: readonly File[], startWorld: Point) => {
      if (files.length === 0 || !canEdit) return
      setToastError(null)
      let offset = 0
      for (const file of files) {
        if (linkRef.current?.state().access !== 'edit') break
        try {
          const asset = await sendAsset(workspaceId, brandId, file, () => {}, uploadOwner)
          if (linkRef.current?.state().access !== 'edit') break
          const name = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || b.items.pictureName
          const corner = pictureCornerFor(asset, startWorld)
          placeAsset({ ...asset, name }, { x: corner.x + offset, y: corner.y + offset })
          offset += 32
        } catch {
          setToastError(b.items.uploadFailed)
        }
      }
    },
  }
}
