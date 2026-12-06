// What the glass bar above a picked AI frame shows: what the frame can do now (Retry layers on one made editable,
// "Working…" while it waits or its layers are made), where the bar sits over the stage, which frames' layers didn't
// finish, for the notice that tries them again, and what a layering that didn't start says.
import { layeringJobOf } from '@dazbee/editor'
import { type AiFrameView, type AiJobRefusal, type AiJobView, type DesignAi, frameIdOf } from '@dazbee/schema'

/**
 * What the bar offers on an AI frame: "Working…" while it waits for its picture or its layers (`working`), Retry
 * layers once its layers are made (`retry`), or Try again on one whose layers didn't finish (`unfinished`).
 */
export type FrameOffer = 'working' | 'retry' | 'unfinished'

/** Where the bar goes on the stage, its top start corner in pixels from the stage's. */
export interface GlassPlace {
  left: number
  top: number
}

/** Why a layering didn't start, in the words the notice and the bar say it: a refusal, none given, or a lost answer. */
export type StartSaid = 'usedUp' | 'paused' | 'notAllowed' | 'notStarted' | 'unknown'

/** The design as these read it: its frames, and its layers with where each sits. */
type Placed = {
  frames: Readonly<Record<string, unknown>>
  nodes: Readonly<Record<string, { parentId: string }>>
}

/** How long the layer split may take before the bar says it is warming up, in ms: its cold start is 50–55 s. */
export const WARMING_MS = 25_000

/** Pixels the bar keeps from the frame's label, and from the stage's edges and the top islands. */
const GAP = 8

/**
 * What the bar offers on AI frame `frameId` of `design`, as `ai` last read it; null for a frame that isn't one of the
 * design's AI frames, as a copy isn't, and for one that only shows its picture.
 */
export function frameOffer(ai: DesignAi | null, design: Placed, frameId: string | null): FrameOffer | null {
  const frame = frameId === null ? undefined : ai?.frames.find((f) => f.frameId === frameId)
  if (!ai || !frame || !design.frames[frame.frameId]) return null
  if (frame.state === 'waiting' || frame.state === 'layering') return 'working'
  if (didntFinish(ai, frame, layered(design))) return 'unfinished'
  return frame.state === 'editable' ? 'retry' : null
}

/** The design's AI frames whose layers didn't finish, as `ai` last read them, in the order read. */
export function unfinishedFrames(ai: DesignAi | null, design: Placed): string[] {
  if (!ai) return []
  const holding = layered(design)
  return ai.frames.filter((f) => design.frames[f.frameId] && didntFinish(ai, f, holding)).map((f) => f.frameId)
}

/** What a layering that didn't start says: why it was refused, that it wasn't with no reason, or that its answer was lost. */
export function startSaid({ refusal, unknown }: { refusal: AiJobRefusal | null; unknown?: true }): StartSaid {
  if (unknown) return 'unknown'
  switch (refusal) {
    case 'used-up':
      return 'usedUp'
    case 'stopped':
      return 'paused'
    case 'not-allowed':
      return 'notAllowed'
    case null:
      return 'notStarted'
  }
}

/**
 * Where the bar of `width` × `height` goes: centred over the frame spanning `frame` across the stage, above its
 * label, and above the title of the frame's section when the bar would cover it there; kept inside the stage's sides
 * and below the top islands.
 */
export function glassPlace({
  frame,
  label,
  title,
  width,
  height,
  room,
  under,
}: {
  /** The frame's left and right edges on the stage. */
  frame: { left: number; right: number }
  /** The top of the frame's label on the stage. */
  label: number
  /** Where the title of the frame's section is on the stage, if it is drawn. */
  title?: { x: number; y: number; width: number; height: number } | null
  width: number
  height: number
  /** The stage's width. */
  room: number
  /** The bottom of the top islands on the stage. */
  under: number
}): GlassPlace {
  const centre = (frame.left + frame.right) / 2
  const left = Math.round(Math.min(Math.max(centre - width / 2, GAP), Math.max(GAP, room - width - GAP)))
  let top = label - height - GAP
  const covers =
    title &&
    left < title.x + title.width &&
    left + width > title.x &&
    top < title.y + title.height &&
    top + height > title.y
  if (covers) top = title.y - height - GAP
  return { left, top: Math.round(Math.max(top, under + GAP)) }
}

/** Whether a layering job's split is warming up: it has run `WARMING_MS` and made no layers yet. */
export function warmingUp(
  job: Pick<AiJobView, 'kind' | 'state' | 'calls' | 'createdAt'> | undefined,
  now: number,
): boolean {
  if (job?.kind !== 'layering' || (job.state !== 'running' && job.state !== 'waiting')) return false
  const split = job.calls.some((c) => c.function === 'layer-split' && c.state === 'done')
  return !split && now - Date.parse(job.createdAt) >= WARMING_MS
}

/** The frames of the design holding a layer or group a layering placed in them. */
function layered(design: Placed): Set<string> {
  const frames = new Set<string>()
  for (const id of Object.keys(design.nodes)) {
    const frameId = frameIdOf(design, id)
    if (frameId !== undefined && layeringJobOf(id, frameId) !== null) frames.add(frameId)
  }
  return frames
}

/**
 * Whether AI frame `frame`'s layering didn't finish: it failed or ended with its picture back (`arrived` after a
 * layering job), or it ended editable with no layer of any layering in the frame (none of the frames `layered`), as a
 * finish that gave up does.
 */
function didntFinish(ai: DesignAi, frame: AiFrameView, layered: ReadonlySet<string>): boolean {
  if (frame.state === 'arrived') return ai.jobs.find((j) => j.id === frame.jobId)?.kind === 'layering'
  return frame.state === 'editable' && !layered.has(frame.frameId)
}
