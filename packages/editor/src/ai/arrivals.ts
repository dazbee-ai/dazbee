// AI results arriving in the design (ADR-0004): each picture made for an AI frame that waits for it, written into its
// frame's picture layer, and each new version a refine already running made, written into the layer it changes, as an
// arrival: commands run untracked, one change set that no undo of any tab takes back, so Ctrl+Z never removes paid
// work. Every open tab reads the design's AI frames as it opens, then every 10 s while it
// is shown, or every 3 s while a frame of the design waits for its picture or its layers. Once a picture's arrival is
// stored, the tab marks its call written in the API, and a call marked written is never written again: a version put
// back over it, or a picture dropped on it, stays. The one AI job a tab starts on a design is layering, which makes
// AI frames editable, and runs again on a frame made editable before to retry its layers.
import { NotSaved, type Session } from '@dazbee/doc'
import {
  type AiFrameView,
  type AiFrameWritten,
  type AiJobRefusal,
  type AiRefineLink,
  type DesignAi,
  jobRunning,
  madeCallPicture,
  pictureLayerOf,
  REFINE_CALL,
  type StartAiJob,
} from '@dazbee/schema'

import { pictureState, shownPicture } from './shown-picture.ts'

/**
 * How a job a tab starts came out: saved, or refused with why, the refusal named when saving it was refused; or,
 * with `unknown`, an answer lost on its way, so the job may have been saved.
 */
export type AiStart =
  { ok: true; job: string } | { ok: false; refusal: AiJobRefusal | null; message: string; unknown?: true }

/** What the editor asks of the API for the AI flow, through the app's routes. */
export interface EditorAi {
  /** What Make editable names a layer the layer plan names nothing in, before its number, in the page's words. */
  layerWord: string
  /** The design's AI frames, with their jobs and briefs. */
  read(): Promise<DesignAi>
  /** Starts a job on the design; a refusal comes back as the answer, never thrown. */
  start(job: StartAiJob): Promise<AiStart>
  /** Marks a call written into the design's frame `frameId`. */
  written(frameId: string, written: AiFrameWritten): Promise<void>
  /** Claims, or renews, layering job `jobId`'s finish for `holder`; whether `holder` holds it now. */
  claim(jobId: string, holder: string): Promise<boolean>
  /** Ends layering job `jobId`'s finish held by `holder`: its frames become editable. */
  finished(jobId: string, holder: string): Promise<void>
  /**
   * Keeps a version of the design, as stored now, for layering job `jobId`'s finish held by `holder`, before it swaps
   * an earlier layering's layers out as an arrival; throws when none was kept.
   */
  keepVersion(jobId: string, holder: string): Promise<void>
  /** Split layer `index` of layering job `jobId`, as PNG bytes. */
  file(jobId: string, index: number): Promise<Uint8Array>
  /** Uploads a PNG as a hidden part of the brand, as a piece of a layered picture; its asset's id. */
  part(png: Uint8Array): Promise<string>
}

export interface ArrivalsDeps {
  session: Session
  ai: EditorAi
  designId: string
  /**
   * The id this tab holds layering finishes' leases by, kept across its reloads: a layering it starts names it, so a
   * retry of layers is the tab's to finish while it is open.
   */
  holder: string
  /** Runs `run` after `ms`, giving what cancels it. */
  after: (ms: number, run: () => void) => () => void
  /** Whether the tab is shown now, and when that changes. */
  shown: { now(): boolean; onChange(listener: () => void): () => void }
  /**
   * Whether the tab is connected to the sync server now: a picture is written only then, so no arrival waits in
   * the tab's queue, to land later over what a person chose meanwhile.
   */
  connected: () => boolean
  /**
   * Gets pictures ready to draw in the editor, their bytes here and decoded; settles once they are, or can't be. A
   * picture is written once it is ready, so its layer keeps its waiting fill until the picture can be drawn.
   */
  readyPictures: (assetIds: readonly string[]) => Promise<void>
  /**
   * Whether everything of the tab's is stored on the sync server: a picture the tab's design shows is marked
   * written only then, so a call is never marked for a picture still in the tab's queue.
   */
  synced: () => boolean
  /** Aborted when the editor ends: no read, write or mark starts after it. */
  signal: AbortSignal
}

export interface EditorArrivals {
  /**
   * Makes AI frames editable together, each by a layer plan of its own picture: their layers of the same planned
   * part are linked. On a frame made editable before, its layers are made again from the same picture, the finish
   * swapping the new ones in. A frame showing no picture, even hidden under its layers, starts nothing.
   */
  makeAllEditable(frameIds: readonly string[]): Promise<AiStart>
  /**
   * Makes an AI frame editable: starts a layering job for the picture its picture layer shows; its layers arrive once
   * a tab finishes it. Then reads the design's AI frames. A frame showing no picture starts nothing.
   */
  makeEditable(frameId: string): Promise<AiStart>
  /** The design's AI frames, jobs and briefs as last read, with the frames marked written since; null before the first read. */
  read(): DesignAi | null
  /** Calls back after each read, and each time a frame is marked written. */
  onRead(listener: () => void): () => void
  /** Reads the design's AI frames now and writes the pictures that arrived; the next read is 3 s or 10 s after. */
  poll(): Promise<void>
  /** The AI frames of the design that wait for their picture, as last read, among those the design has with their picture layer. */
  waiting(): string[]
  /** The AI frames made editable, as last read, whose picture layer the design has hidden. */
  editable(): Set<string>
  /**
   * Whether this tab started layering job `jobId`, before a reload too, as the job names it: only the tab that asked
   * for a retry of layers can undo it.
   */
  started(jobId: string): boolean
  /** Settles once every arrival of a picture started so far is stored and marked written, or given up. */
  settled(): Promise<void>
  /**
   * Runs `steps` as one arrival, no undo of any tab taking it back; resolves whether the server stored it ('saved'),
   * or that nothing ran ('none').
   */
  land(steps: () => void): Promise<'saved' | 'none'>
  /**
   * Runs `steps` as one undo step of this tab's, once no gesture of its own is open, as a retry of layers swaps them
   * in; resolves as `land` does.
   */
  landTracked(steps: () => void): Promise<'saved' | 'none'>
}

/** How long a shown tab waits between reads of the design's AI frames. */
export const POLL_MS = 10_000
/** How long it waits while a frame of the design waits for its picture. */
export const POLL_WAITING_MS = 3_000

export function editorArrivals({
  session,
  ai,
  designId,
  holder,
  after,
  shown,
  connected,
  synced,
  readyPictures,
  signal,
}: ArrivalsDeps): EditorArrivals {
  /** The design's AI frames, jobs and briefs as last read; null before the first read. */
  let read: DesignAi | null = null
  /** The read on its way, while one is. */
  let reading: Promise<void> | null = null
  /** Cancels the next read, while one waits. */
  let next: (() => void) | null = null
  /** The arrivals of pictures on their way, by `callKey`: none of them starts again meanwhile. */
  const writing = new Map<string, Promise<void>>()
  /** The calls whose arrival is stored but not yet marked written: they are marked again, never written again. */
  const stored = new Set<string>()
  /** The calls whose arrival the server refused: this tab writes them no more. */
  const refused = new Set<string>()
  /** What hears each read. */
  const readers = new Set<() => void>()
  /** The layering jobs this tab started since it opened. */
  const mine = new Set<string>()

  /**
   * The AI frames the design has that wait, as last read: for their picture, or for their layers while they are made
   * editable, with their picture layer; or for a refine's new version, with the layer it changes.
   */
  function waiting(): string[] {
    const { nodes } = session.design()
    const drafts = (read?.frames ?? []).filter(
      (f) =>
        (f.state === 'waiting' || f.state === 'layering') && nodes[pictureLayerOf(f.frameId)]?.parentId === f.frameId,
    )
    const refines = (read?.refines ?? []).filter(
      (r) =>
        r.resultAssetId === null &&
        jobRunning(read?.jobs.find((j) => j.id === r.jobId)) &&
        nodes[r.pictureLayerId]?.parentId === r.frameId,
    )
    return [...new Set([...drafts, ...refines].map((f) => f.frameId))]
  }

  function editable(): Set<string> {
    const { nodes } = session.design()
    return new Set(
      (read?.frames ?? [])
        .filter((f) => f.state === 'editable' && nodes[pictureLayerOf(f.frameId)]?.props.visible === false)
        .map((f) => f.frameId),
    )
  }

  async function settled() {
    while (writing.size > 0) await Promise.all(writing.values())
  }

  /** The picture layer `layerId` of frame `frameId` in the design now; undefined when the design hasn't it there. */
  function layerIn(layerId: string, frameId: string) {
    const layer = session.design().nodes[layerId]
    return layer?.parentId === frameId ? layer : undefined
  }

  async function makeAllEditable(frameIds: readonly string[]): Promise<AiStart> {
    const frames = frameIds.flatMap((frameId) => {
      const layer = layerIn(pictureLayerOf(frameId), frameId)
      const picture = layer && shownPicture(layer)
      return picture ? [{ frameId, pictureAssetId: picture }] : []
    })
    if (frames.length !== frameIds.length || frames.length === 0)
      return { ok: false, refusal: null, message: 'a frame shows no picture' }
    const started = await ai.start({ kind: 'layering', designId, frames, requester: holder })
    if (started.ok) {
      mine.add(started.job)
      await poll()
    }
    return started
  }

  async function makeEditable(frameId: string): Promise<AiStart> {
    const layer = layerIn(pictureLayerOf(frameId), frameId)
    const picture = layer && shownPicture(layer)
    if (!picture) return { ok: false, refusal: null, message: 'that frame shows no picture' }
    const started = await ai.start({
      kind: 'layering',
      designId,
      frames: [{ frameId, pictureAssetId: picture }],
      requester: holder,
    })
    if (started.ok) {
      mine.add(started.job)
      await poll()
    }
    return started
  }

  function poll(): Promise<void> {
    if (reading) return reading
    next?.()
    next = null
    reading = (async () => {
      try {
        // A Reviewer's tab writes nothing, and the API answers it nothing.
        if (signal.aborted || session.readOnly()) return
        const now = await ai.read()
        if (signal.aborted) return
        read = now
        for (const frame of now.frames) writePicture(now, frame)
        for (const change of now.refines) writeVersion(now, change)
        told()
      } catch {
        // Offline, or the API is away: the next read tries again.
      } finally {
        reading = null
        schedule()
      }
    })()
    return reading
  }

  /** Waits for the next read: 3 s while a frame waits, else 10 s; none while the tab is hidden. */
  function schedule() {
    if (signal.aborted || !shown.now() || reading || next) return
    next = after(waiting().length > 0 ? POLL_WAITING_MS : POLL_MS, () => {
      next = null
      void poll()
    })
  }

  /**
   * Writes the picture of a waiting frame's call into its picture layer, once the call has made it and while the
   * layer still waits, then marks the call written. One the person filled meanwhile is marked and keeps what they
   * put there.
   */
  function writePicture(now: DesignAi, frame: AiFrameView) {
    if (frame.state !== 'waiting') return
    const asset = madeCallPicture(now.jobs, frame.jobId, frame.callIndex)
    if (!asset) return
    writeCall({
      frameId: frame.frameId,
      layerId: pictureLayerOf(frame.frameId),
      call: { jobId: frame.jobId, callIndex: frame.callIndex },
      asset,
      replaces: (holds) => holds === 'waits',
      marked: (was) => ({
        ...was,
        frames: was.frames.map((f) => (f === frame ? { ...f, state: 'arrived', assetId: asset } : f)),
      }),
    })
  }

  /**
   * Writes a refine's new version into the picture layer it changes, once its edit has made it and until it is marked
   * written, whatever the layer shows meanwhile, since the person asked for the change; then marks it written. No tab
   * starts a refine; one running when this tab opened still lands, so its paid picture isn't lost.
   */
  function writeVersion(now: DesignAi, change: AiRefineLink) {
    if (change.resultAssetId !== null) return
    const asset = madeCallPicture(now.jobs, change.jobId, REFINE_CALL.edit)
    if (!asset) return
    writeCall({
      frameId: change.frameId,
      layerId: change.pictureLayerId,
      call: { jobId: change.jobId, callIndex: REFINE_CALL.edit },
      asset,
      replaces: (holds) => holds !== 'shows',
      marked: (was) => ({
        ...was,
        refines: was.refines.map((r) => (r === change ? { ...r, resultAssetId: asset } : r)),
      }),
    })
  }

  /**
   * Writes picture `asset` of call `call` into layer `layerId` of frame `frameId` as an arrival, once it is ready to
   * draw, when what the layer holds is one it `replaces` and the tab is connected; then marks the call written and
   * keeps what `marked` makes of the last read. A layer that shows the picture already, once the tab's queue is
   * stored, or whose arrival this tab stored before, is only marked. A frame or layer the design hasn't, such as one
   * deleted, is left for an undo that brings it back.
   */
  function writeCall({
    frameId,
    layerId,
    call,
    asset,
    replaces,
    marked,
  }: {
    frameId: string
    layerId: string
    call: AiFrameWritten
    asset: string
    replaces: (holds: ReturnType<typeof pictureState>) => boolean
    marked: (was: DesignAi) => DesignAi
  }) {
    const key = `${frameId}/${call.jobId}/${call.callIndex}`
    if (writing.has(key) || refused.has(key) || !layerIn(layerId, frameId)) return
    const done = readyPictures([asset])
      .then(() => {
        // Read again once the picture is ready: the layer may have changed meanwhile.
        const layer = layerIn(layerId, frameId)
        if (!layer || signal.aborted) return 'none' as const
        const holds = pictureState(layer, asset)
        const writes = !stored.has(key) && replaces(holds)
        // Offline, the picture waits for the next read; one the design shows waits until the tab's queue is stored.
        if (writes ? !connected() : holds === 'shows' && !synced()) return 'none' as const
        if (!writes) return 'saved' as const
        return arrive(
          session,
          signal,
          () =>
            session.run('node.update', {
              ids: [layerId],
              patch: { fills: [{ type: 'image', assetId: asset, fit: 'fill' }] },
            }),
          false,
        )
      })
      .then(async (outcome) => {
        if (outcome !== 'saved' || signal.aborted) return
        stored.add(key)
        await ai.written(frameId, call)
        stored.delete(key)
        if (read) {
          read = marked(read)
          told()
        }
        // With no frame left waiting, the next read waits the longer time.
        if (next && waiting().length === 0) {
          next()
          next = null
          schedule()
        }
      })
      .catch((error: unknown) => {
        // Refused by the server, it isn't written again here; lost with the connection, or not marked, the next read tries again.
        if (error instanceof NotSaved && (error.why === 'rejected' || error.why === 'tooBig')) refused.add(key)
      })
      .finally(() => writing.delete(key))
    writing.set(key, done)
  }

  function told() {
    for (const listener of [...readers]) listener()
  }

  function onRead(listener: () => void) {
    readers.add(listener)
    return () => readers.delete(listener)
  }

  const offShown = shown.onChange(() => {
    if (shown.now()) void poll()
    else {
      next?.()
      next = null
    }
  })
  signal.addEventListener('abort', () => {
    offShown()
    next?.()
    next = null
  })
  void poll()

  return {
    makeAllEditable,
    makeEditable,
    read: () => read,
    onRead,
    poll,
    waiting,
    editable,
    started: (jobId) => mine.has(jobId) || read?.jobs.find((job) => job.id === jobId)?.requester === holder,
    settled,
    land: (steps) => arrive(session, signal, steps, false),
    landTracked: (steps) => arrive(session, signal, steps, true),
  }
}

/**
 * Runs `steps` as one arrival: their commands as one gesture, untracked, so no undo of any tab takes them back; or,
 * `tracked`, as one undo step of this tab's. After a gesture of the tab's own still open, it runs once that ends, as
 * `untracked` does; tracked, it runs as a step of its own only once no gesture is open at all, waiting again for any
 * gesture opened before its turn came, so it never joins one. Resolves 'saved' once the sync server has stored it, at once when it changed nothing; 'none' when
 * it ran nothing, in a tab that may only view the design, or once `signal` aborts first. Fails with what `steps`
 * threw, its commands' writes put back, and with `NotSaved` when the server didn't store it.
 */
function arrive(session: Session, signal: AbortSignal, steps: () => void, tracked: boolean): Promise<'saved' | 'none'> {
  return new Promise((resolve, reject) => {
    if (signal.aborted || session.readOnly()) return resolve('none')
    const ended = () => resolve('none')
    signal.addEventListener('abort', ended)
    const run = () => {
      signal.removeEventListener('abort', ended)
      if (signal.aborted) return
      if (session.readOnly()) return resolve('none')
      const step = session.beginGesture(tracked ? 'retryLayers' : null)
      try {
        steps()
      } catch (error) {
        // A refusal leaves the gesture open with what it wrote, which is put back; a fault put it back already.
        step.cancel()
        reject(error)
        return
      }
      step.end()
      try {
        session.whenConfirmed(step).then(resolve, reject)
      } catch (error) {
        // Put back as it ended, by a fault of the step's own.
        reject(error)
      }
    }
    if (!tracked) {
      session.untracked(run)
      return
    }
    // Tracked, outside `untracked`, so it is an undo step: once no gesture is open. One of the tab's own, tracked, is
    // waited for by `untracked`, which runs its callback as it ends; one untracked, which `untracked` doesn't wait for,
    // ends within the task it began in, so the next task finds none.
    const attempt = () => {
      if (signal.aborted) return
      if (session.readOnly()) {
        signal.removeEventListener('abort', ended)
        resolve('none')
        return
      }
      if (!session.inGesture()) return run()
      let now = true
      session.untracked(() => (now ? setTimeout(attempt, 0) : queueMicrotask(attempt)))
      now = false
    }
    queueMicrotask(attempt)
  })
}
