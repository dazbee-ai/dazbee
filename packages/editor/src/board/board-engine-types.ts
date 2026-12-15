// Public types for the Board canvas engine (`createBoardEngine`): its snapshot, mount options, and imperative handle.
import type { BoardContent, BoardNote, BoardPageId, Point, Rect } from '@dazbee/schema'

import type { Camera, Insets, Viewport } from '../canvas/camera.ts'
import type { FontSources } from '../font-loads.ts'
import type { BoardShown } from './board-draw.ts'
import type { GestureCallbacks, ResizablePart, RotatablePart } from './board-gestures.ts'
import type { BoardTool } from './board-layout.ts'

export interface BoardEngineSnapshot {
  pageId: BoardPageId
  camera: Camera
  viewport: Viewport
  tool: BoardTool
  selectedIds: readonly string[]
  ready: boolean
  error: string | null
  dragOffset: { ids: readonly string[]; dx: number; dy: number; copy: boolean } | null
}

export interface BoardEngineBaseOptions {
  initialContent: BoardContent
  initialPageId?: BoardPageId
  initialSectionId?: string | undefined
  canEdit: () => boolean
  assetUrl: (assetId: string) => string
  /** Where the Board's font comes from: the brand's font catalog. */
  fontSources: FontSources
  insets?: Insets
  /** The picked items moving by `(dx, dy)`, or with `copy` a copy of them; no ids when the drag ends. */
  onDragPreview?: (ids: readonly string[], dx: number, dy: number, copy: boolean) => void
  onDragCommit?: (ids: readonly string[], dx: number, dy: number, copy: boolean) => void
  /** An item resizing to `rect` (and optional text `scale`); null when the resize ends. */
  onResizePreview?: (part: ResizablePart, id: string, rect: Rect | null, scale?: number) => void
  onResizeCommit?: (part: ResizablePart, id: string, rect: Rect, scale?: number) => void
  /** A picture or note rotating to `rotation` degrees; null when the rotation ends. */
  onRotatePreview?: (part: RotatablePart, id: string, rotation: number | null) => void
  onRotateCommit?: (part: RotatablePart, id: string, rotation: number) => void
  /** Makes a sticky note, or with `text` a text item, at a world point. */
  onCreateNote?: (world: Point, zoom: number, kind: Parameters<GestureCallbacks['onCreateNote']>[1]) => void
  onCreateSection?: (world: Point, selectedIds: readonly string[], zoom: number) => void
  onCreateConnector?: (fromId: string, toId: string) => void
  onCreateComment?: (world: Point) => void
  onPickComment?: (commentId: string) => void
  onDismissComment?: () => void
  /** A press on a failed take's Try again chip. */
  onTryAgain?: (takeId: string) => void
  /** A press on a take's Open design chip. */
  onOpenDesign?: (takeId: string) => void
  /** A typing session in a note, or a burst of it ended by a pause, left new words, to write as one undo step. */
  onNoteTyped?: (noteId: string, text: string, left: boolean) => void
  /** The name of the field a note is typed through, for a screen reader. */
  noteFieldLabel?: string
  onPointerWorld?: (world: Point | null) => void
  onHoverSection?: (sectionId: string | null) => void
  onSelectionChange?: (ids: readonly string[]) => void
  onPageChange?: (pageId: BoardPageId) => void
}

export interface BoardEngine {
  snapshot(): BoardEngineSnapshot
  subscribe(listener: () => void): () => void
  setContent(content: BoardContent): void
  setTool(tool: BoardTool): void
  setSelected(ids: readonly string[]): void
  /** Sets what the board shows beside its content: other people, a take's progress, what is open, and its words. */
  setShown(shown: Partial<BoardShown>): void
  setPage(pageId: BoardPageId): void
  setCamera(camera: Camera): void
  fitPage(): void
  fitSection(sectionId: string): void
  /** Smoothly glides to `sectionId` (and its parent for child branches), respecting the 3s user-idle gate on arrivals (#493). */
  focusSection(sectionId: string, options?: { reason?: 'arrival' | 'user' }): 'glided' | 'deferred' | 'missing'
  /** Highlights a section from outside the canvas (e.g. hovering a chat job card) and dims others to 0.4 opacity. */
  setHighlightedSection(sectionId: string | null): void
  fitRect(rect: Rect): void
  /** The height `note` fits its words in, laid out in the Board's fonts; null while they load. */
  noteFit(note: BoardNote): number | null
  zoomIn(): void
  zoomOut(): void
  zoomTo(zoom: number): void
  worldFromClient(clientX: number, clientY: number): Point
  /**
   * Starts typing in a note on the canvas, with the caret at a client point in it; again in the
   * note typed in, selects the word there. With null, ends the typing session.
   */
  editNote(noteId: string | null, client?: Point): void
  /** Writes the words typed so far in a note and keeps typing, as a pause does: the tab was hidden. */
  pauseNote(): void
  setSpaceHeld(held: boolean): void
  destroy(): void
}
