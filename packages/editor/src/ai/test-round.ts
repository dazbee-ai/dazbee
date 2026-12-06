// The AI frames the arrivals' tests start from, as the Board's AI flow leaves them in a design: a round's section of
// four waiting frames below everything on the page, or a section of other sizes of a draft, each frame holding one
// picture layer that waits in a plain colour until its picture arrives; placed once the fake API saved the job, as
// one arrival.
import type { Session } from '@dazbee/doc'
import {
  type AiMode,
  type AiSize,
  belowAll,
  briefTitle,
  FRAME_GAP,
  PICTURE_NAME,
  pictureLayerOf,
  planRound,
  type Point,
  type RoundPlan,
  WAITING_FILL,
} from '@dazbee/schema'

import type { AiStart } from './arrivals.ts'
import { shownPicture } from './shown-picture.ts'
import type { FakeAi } from './test-ai.ts'
import type { Tab } from './test-arrivals.ts'

/** A round a test starts on a page: its words, the brand's pictures it names, one size and a mode. */
export interface RoundRequest {
  pageId: string
  words: string
  pictures: string[]
  size: AiSize
  mode: AiMode
  /** Each draft's name, by its place from 0. */
  draftName: (n: number) => string
}

/** A round started: its job and its section; or why the fake API refused it. */
export type RoundStarted = { ok: true; job: string; sectionId: string } | Extract<AiStart, { ok: false }>

export const BRIEF: RoundRequest = {
  pageId: 'p1',
  words: '  Diwali serum sale\nwarm lights, gold tones',
  pictures: [],
  size: { width: 1080, height: 1080 },
  mode: 'fast',
  draftName: (n) => `Draft ${n + 1}`,
}

/** Starts a round on `ai` with ids the tab makes, then places its section and four waiting frames below everything. */
export async function startRound(tab: Tab, ai: FakeAi, request: RoundRequest = BRIEF): Promise<RoundStarted> {
  const plan = planRound(tab.newId)
  const started = await ai.start({
    kind: 'round',
    designId: 'd',
    sectionId: plan.sectionId,
    frames: plan.frames,
    words: request.words,
    pictures: request.pictures,
    size: request.size,
    mode: request.mode,
  })
  if (!started.ok) return started
  const session = tab.editor.session
  await tab.arrivals.land(() => {
    const at = belowAll(session.design().frames, request.pageId, FRAME_GAP)
    place(session, plan, request.pageId, request.words, () => request.size, request.draftName, at)
  })
  await tab.arrivals.poll()
  return { ok: true, job: started.job, sectionId: plan.sectionId }
}

/** Starts other sizes of AI frame `frameId` on `ai`, each with its name, then places them below everything. */
export async function startSizes(
  tab: Tab,
  ai: FakeAi,
  frameId: string,
  sizes: readonly { width: number; height: number; name: string }[],
  title: string,
): Promise<RoundStarted> {
  const frames = sizes.map(() => {
    const id = tab.newId()
    return { frameId: id, pictureLayerId: pictureLayerOf(id) }
  })
  const plan = { sectionId: tab.newId(), frames }
  const shown = tab.editor.session.design().nodes[pictureLayerOf(frameId)]
  const started = await ai.start({
    kind: 'resize',
    designId: 'd',
    frameId,
    pictureAssetId: (shown && shownPicture(shown)) ?? '',
    sectionId: plan.sectionId,
    sizes: frames.map((f, n) => ({ ...f, width: sizes[n]?.width ?? 1, height: sizes[n]?.height ?? 1 })),
  })
  if (!started.ok) return started
  const session = tab.editor.session
  const pageId = session.design().frames[frameId]?.pageId ?? 'p1'
  await tab.arrivals.land(() => {
    const at = belowAll(session.design().frames, pageId, FRAME_GAP)
    place(
      session,
      plan,
      pageId,
      title,
      (n) => sizes[n] ?? { width: 1, height: 1 },
      (n) => sizes[n]?.name ?? title,
      at,
    )
  })
  await tab.arrivals.poll()
  return { ok: true, job: started.job, sectionId: plan.sectionId }
}

/** Places `plan`'s frames in a row at `at`, FRAME_GAP apart, each with its waiting picture layer, then their section. */
function place(
  session: Pick<Session, 'run'>,
  plan: RoundPlan,
  pageId: string,
  words: string,
  sizeOf: (n: number) => AiSize,
  nameOf: (n: number) => string,
  at: Point,
) {
  let x = at.x
  plan.frames.forEach(({ frameId, pictureLayerId }, n) => {
    const size = sizeOf(n)
    session.run('frame.add', { id: frameId, pageId, name: nameOf(n), ...size, x, y: at.y })
    x += size.width + FRAME_GAP
    session.run('node.create', {
      id: pictureLayerId,
      parentId: frameId,
      layer: {
        type: 'graphic',
        name: PICTURE_NAME,
        props: { x: 0, y: 0, ...size, shape: { kind: 'rect' }, fills: [WAITING_FILL] },
      },
    })
  })
  session.run('section.add', {
    pageId,
    id: plan.sectionId,
    title: briefTitle(words),
    frameIds: plan.frames.map((f) => f.frameId),
  })
}
