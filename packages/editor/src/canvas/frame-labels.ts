// A frame's label on the stage: its name, a small layers icon before it on an AI frame made editable,
// and, where it has room, its size; lit while the frame is picked, holds the selection or the text typed into, or is lit from
// outside the stage.
import type { EditorSelection } from '../selection.ts'
import type { EditorTyping } from '../text/typing.ts'
import type { Camera } from './camera.ts'
import { type Frame, labelBox } from './frames.ts'
import { px } from './rulers.ts'

/** What a frame's label reads: the selection, the text typed into, the camera, and editable AI frames. */
export interface FrameLabelDeps {
  selection: Pick<EditorSelection, 'current' | 'pickedFrame' | 'litFrame' | 'renamingFrame'>
  typing: Pick<EditorTyping, 'editing'>
  camera: Camera
  /** The AI frames made editable, whose picture is hidden: their labels show the layers icon. */
  editable: ReadonlySet<string>
}

/** Screen pixels a frame's label needs to show the frame's size beside its name. */
const SIZE_LABEL_WIDTH = 120
const SVG = 'http://www.w3.org/2000/svg'
/** Three stacked sheets in a 12 px square: the layers icon. */
const LAYERS_PATH = 'M6 1.5 11 4 6 6.5 1 4zM1 6.3l5 2.5 5-2.5M1 8.5 6 11l5-2.5'

export function frameLabel(frame: Frame, { selection, typing, camera, editable }: FrameLabelDeps) {
  // The page's rename field stands in the label's place.
  if (selection.renamingFrame() === frame.id) return null
  const label = document.createElement('div')
  label.className = 'frame-label'
  label.dataset.frame = frame.id
  const picked = selection.pickedFrame() === frame.id
  if (
    selection.current()?.some((layer) => layer.frameId === frame.id) ||
    typing.editing()?.frameId === frame.id ||
    picked
  )
    label.dataset.active = ''
  else if (selection.litFrame() === frame.id) label.dataset.lit = ''
  // A picked frame shows by its name alone, in the accent.
  if (picked) label.dataset.picked = ''
  // A frame running off the stage's start keeps its label in view, along the part still showing;
  // a narrow frame keeps its name, cut short, and drops its size; only a frame off the stage has none.
  const box = labelBox(frame, camera)
  if (!box) return null
  const { width } = box
  Object.assign(label.style, { left: px(box.x), top: px(box.y), width: px(width) })
  // The name and the star stay on the label's first line together, the name cut short before the star goes.
  const title = document.createElement('span')
  title.className = 'frame-title'
  const name = document.createElement('span')
  name.className = 'frame-name'
  name.textContent = frame.name
  if (editable.has(frame.id)) title.append(layersIcon())
  title.append(name)
  label.append(title)
  if (width >= SIZE_LABEL_WIDTH) {
    const size = document.createElement('span')
    size.className = 'frame-size'
    size.textContent = `${frame.width} × ${frame.height}`
    label.append(size)
  }
  return label
}

/** The layers icon before an editable AI frame's name. */
function layersIcon() {
  const el = document.createElementNS(SVG, 'svg')
  el.setAttribute('class', 'frame-layers')
  el.setAttribute('viewBox', '0 0 12 12')
  el.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', LAYERS_PATH)
  el.append(path)
  return el
}
