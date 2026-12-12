// Type contracts for `pointer.ts` (split out to keep `pointer.ts` under the file-length ceiling).
import type { Session } from '@dazbee/doc'
import type { Point } from '@dazbee/schema'

import type { Frame } from '../canvas/frames.ts'
import type { EditorView } from '../canvas/view.ts'
import type { EditorBoxes } from '../layers/boxes.ts'
import type { Box } from '../layers/transform.ts'
import type { EditorSelection } from '../selection.ts'
import type { EditorTyping } from '../text/typing.ts'
import type { EditorTools } from '../tools.ts'
import type { EditorColourPick } from './colour-pick.ts'
import type { CropDrag, EditorCropping } from './crop/cropping.ts'
import type { EditorDragStart } from './drag-start.ts'
import type { EditorDrawing, FrameDrag, ImageBoxDrag, ShapeDrag, TextBoxDrag } from './drawing/drawing.ts'
import type { EditorGuideDrag, GuideDrag } from './guides/guide-drag.ts'
import type { EditorHeldKeys } from './held-keys.ts'
import type { EditorHold } from './hold.ts'
import type { KeyInput, PointerAnswer, PointerInput } from './inputs.ts'
import type { EditorMeasuring } from './measuring.ts'
import type { EditorMotionPathDrag, MotionPathDragGesture } from './motion-path/motion-path-drag.ts'
import type { EditorPen, PathDrag } from './pen/pen.ts'
import type { EditorAutoLayoutDrag, ReorderDrag } from './select/auto-layout-drag.ts'
import type { EditorFrameResize, FrameGesture } from './select/frame-resize.ts'
import type { MoveDrag } from './select/move-drag.ts'
import type { EditorSectionMove, SectionMoveDrag } from './select/section-move.ts'
import type { EditorSelectPress } from './select/select-press.ts'
import type { EditorTransformDrag, HandleDrag, MarqueeDrag } from './select/transform-drag.ts'

/** What a drag on the stage is doing, from pointer down to up. */
export type Gesture =
  | MoveDrag
  | HandleDrag
  | ReorderDrag
  | MarqueeDrag
  | { kind: 'textSelect'; frame: Frame; around: Box[] }
  | TextBoxDrag
  | ImageBoxDrag
  | CropDrag
  | ShapeDrag
  | FrameDrag
  | FrameGesture
  | SectionMoveDrag
  | PathDrag
  | GuideDrag
  | MotionPathDragGesture

export interface PointerDeps {
  /** The press in progress, told of each press and asked on each move whether it has become a drag. */
  dragStart: EditorDragStart
  /** Holds the pointer from a press, and says after each pointer input whether one asked for it. */
  hold: EditorHold
  session: Pick<Session, 'design' | 'readOnly'>
  view: Pick<EditorView, 'camera' | 'design' | 'redraw' | 'setCamera' | 'stopGlide' | 'viewport' | 'zoomTo' | 'pointOn'>
  tools: Pick<EditorTools, 'tool' | 'setTool' | 'imageToPlace' | 'snapping'>
  selection: Pick<
    EditorSelection,
    | 'current'
    | 'hover'
    | 'hovered'
    | 'cropping'
    | 'pathEditing'
    | 'enter'
    | 'select'
    | 'selectKeepingModes'
    | 'held'
    | 'restore'
    | 'editPath'
  >
  boxes: Pick<
    EditorBoxes,
    'pickable' | 'selectionBox' | 'target' | 'lockedAt' | 'pickAt' | 'layersAt' | 'deepAt' | 'drawnBoxOf'
  >
  typing: Pick<EditorTyping, 'editing' | 'caretFromPoint' | 'caretTo' | 'selectText' | 'start' | 'stop'>
  pen: Pick<EditorPen, 'drawing' | 'down' | 'move' | 'up' | 'pressPoints' | 'pointsAt' | 'dragPoints' | 'releasePoints'>
  cropping: Pick<EditorCropping, 'start' | 'cursorAt' | 'press' | 'drag' | 'release'>
  drawing: Pick<EditorDrawing, 'pressShape' | 'pressImage' | 'pressText' | 'pressFrame' | 'drag' | 'release'>
  transformDrag: Pick<
    EditorTransformDrag,
    | 'handleUnder'
    | 'sawPointer'
    | 'hoverDot'
    | 'marquee'
    | 'drag'
    | 'release'
    | 'clearSnapLines'
    | 'setAlt'
    | 'carries'
    | 'copiesUnmoved'
  >
  autoLayoutDrag: Pick<EditorAutoLayoutDrag, 'drag' | 'setAlt' | 'cancel' | 'release'>
  frameResize: Pick<EditorFrameResize, 'drag' | 'release' | 'handleUnder'>
  sectionMove: Pick<EditorSectionMove, 'drag' | 'release'>
  /** Guides: a press on a ruler or a guide, its drag and release, the guide under the pointer and its cursor. */
  guideDrag: Pick<EditorGuideDrag, 'press' | 'drag' | 'release' | 'hover' | 'cursorAt'>
  /** Motion paths & Transform/Slide ghost handles on canvas. */
  motionPathDrag?: Pick<
    EditorMotionPathDrag,
    'press' | 'drag' | 'release' | 'cancel' | 'doubleClick' | 'cursorAt' | 'clearSelection'
  >
  /** Called on quick Space tap without dragging (toggles playback when animated or timeline is open). */
  onSpaceTap?: () => void
  /** Called before starting a layer edit press on canvas so live playback returns to settled edit mode. */
  onLayerEditStart?: () => void
  /** Called on Escape when no drag or colour pick is active, returning true if live mode exited to edit. */
  onEscapeLive?: () => boolean
  /** What the select tool's press picks, and what it selects once it ends as a click. */
  selectPress: EditorSelectPress
  /** Picking a colour, which takes the pointer's inputs while it is on, but a pan's and the wheel. */
  colourPick: Pick<EditorColourPick, 'route' | 'stop' | 'picking'>
  /** Asks the page to rename a frame in place, after a double click on its label, and a section, after one on its title. */
  renameFrame: (frameId: string) => void
  renameSection: (sectionId: string) => void
  /** Whether this computer is Apple's, whose deep key is ⌘ and where Ctrl with a click is the right-click. */
  onMac: () => boolean
  /** Tells that what is shown changed. */
  shownChanged: () => void
}

/** A layer that shows under a point of the stage, in its frame, how many groups, boxes and booleans deep. */
export interface LayerAt {
  id: string
  frameId: string
  depth: number
}

export interface EditorPointer {
  /**
   * Takes one pointer input and sends it to what it is for. Answers whether it was the editor's
   * alone, a press that pans or a turn of the wheel, and whether the pointer is to be held from it.
   */
  route(e: PointerInput): PointerAnswer
  /** The drag on the stage, from its press until it ends, or null. */
  gesture(): Gesture | null
  /** Where the pointer last was over the stage, as a stage point, or null. */
  pointerAt(): Point | null
  /** What Alt measures (see `EditorMeasuring`). */
  measured: EditorMeasuring['measured']
  /** Whether a drag runs or Alt shows a measure: when the small menu by the selection keeps out of the way. */
  busy(): boolean
  /** Outlines the layer under the pointer, as a move there does; returns whether the hover changed. */
  rehover(): boolean
  /** Shows the cursor for the tool, a pan, a move that copies, or the handle under the pointer. */
  showCursor(): void
  /** The cursor the stage shows now, as CSS names it; empty for the browser's own. */
  cursor(): string
  /** Adds a listener told the cursor each time it changes; returns the function that stops it. */
  onCursor(listener: (cursor: string) => void): () => void
  /** Ends the drag on the stage, as a pointerup does. */
  endDrag(): void
  /**
   * Picks what a right-click at a stage point acts on: the selection when the point is on it, else
   * the layer there, selected, locked or not. Returns the selected layers.
   */
  selectAt(stage: Point): string[]
  /**
   * Every layer that shows at a stage point, front-most first, each before the layers it holds
   * there, locked ones too, as the right-click's Select layer lists them; none off every frame.
   */
  layersAt(stage: Point): LayerAt[]
  /**
   * Drops the drag held, if one is: all its step wrote is put back, leaving no undo step, with the
   * selection as the press found it, and no drop, snap lines or click. Returns whether one was held.
   */
  dropDrag(): boolean
  /**
   * Escape while a colour is picked ends picking, and while a drag is held drops it (`dropDrag`).
   * Returns whether there was either, whose key it then is and nothing else's.
   */
  cancelOnEscape(e: KeyInput): boolean
  /**
   * The keys and the window's blur that hold and let go of Space's pan, the deep key and Alt (see
   * `EditorHeldKeys`); each key answers whether it is the editor's alone.
   */
  keyDown: EditorHeldKeys['keyDown']
  followKey: EditorHeldKeys['followKey']
  keyUp: EditorHeldKeys['keyUp']
  blur: EditorHeldKeys['blur']
}
