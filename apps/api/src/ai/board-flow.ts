// Starting Board AI flow jobs (ADR-0026): round, more-like-this, try-again, refine and resize
// against a Board's Takes, guarded by an advisory lock per Board so concurrent requests never collide.
import { and, eq, sql } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'

import { pictureAssets, ROUND_CALL, saveJob } from '@dazbee/ai'
import { aiBoardRefines, aiBoardTakes, aiBriefs, aiJobs, assets, type Db, newId, type Tx } from '@dazbee/db'
import {
  AI_PART_TAG,
  type AiFeatureInput,
  type AiFrameState,
  type AiJobRefusal,
  type BoardContent,
  type BoardTake,
  type BrandFacts,
  briefTitle,
  defaultBoardPageId,
  FRAME_GAP,
  type Member,
  parseFeatureJob,
  pictureLayerOf,
  type RoundInput,
  type StartBoardAiJob,
  type StartBoardMoreLikeThis,
  type StartBoardRound,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { findBoard, writeBoard } from '../boards/boards.ts'
import { getBrandKit } from '../brand-kits/brand-kits.ts'
import { boardAiTake, readyTakeForFlow, refuseTakenTakes } from './board-ai.ts'
import { drawReference, kitParts, pictureKeys } from './flow.ts'
import { type Started, type Starter, StartRefused } from './start-job.ts'

/** A job to save on a Board and the tracking rows saved beside it once held. */
type BoardPlan = (tx: Tx) => Promise<{ flow: AiFeatureInput; rows: (job: string) => Promise<void> }>

/** A Take a job fills: which call of the job fills it, and the state it starts in. */
interface TakeCall {
  takeId: string
  callIndex: number
  state: AiFrameState
}

/** Saving refused by `saveJob`, rolling back the transaction. */
class SaveRefused extends Error {
  readonly refusal: AiJobRefusal

  constructor(refusal: AiJobRefusal) {
    super(refusal)
    this.refusal = refusal
  }
}

const NOT_TRIED_AGAIN = 'This take can’t be tried again'

/** Starts `request` on Board `boardId`, enqueuing its pg-boss job on `queue`. */
export async function startBoardFlowJob(
  { db, storage, boss, queue }: { db: Db; storage: Storage; boss: PgBoss; queue: string },
  starter: Starter,
  boardId: string,
  request: StartBoardAiJob,
): Promise<Started> {
  const { workspace, brand } = starter
  const board = await findBoard(db, workspace, brand.id, boardId)
  if (!board) throw new StartRefused('No such board', 404)
  const deps = { db, boss, queue, starter }
  const keys = (ids: string[]) => pictureKeys(db, workspace, brand.id, ids)

  switch (request.kind) {
    case 'round':
    case 'more-like-this': {
      const { input, drawn } = await boardRoundInput({ db, storage }, starter, boardId, request)
      const liked = request.kind === 'more-like-this' ? (await keys([request.likedAssetId]))[0] : undefined
      const flow: AiFeatureInput = liked
        ? { kind: 'more-like-this', input: { ...input, likedKey: liked } }
        : { kind: 'round', input }
      const started = await saveBoardFlow(
        deps,
        boardId,
        async (tx) => ({
          flow,
          rows: async (job) => {
            if (drawn) {
              await storage.put(drawn.key, drawn.bytes, 'image/png')
              await pictureAssets({ workspace, brand: brand.id, name: drawn.name }).record(tx, drawn, AI_PART_TAG)
            }
            await tx.insert(aiBriefs).values({
              id: input.briefId,
              workspaceId: workspace,
              brandId: brand.id,
              boardId,
              sectionId: input.sectionId,
              words: input.words,
              pictureKeys: input.pictures,
              referenceKey: input.referenceKey ?? null,
              logoKey: input.logoKey ?? null,
              likedKey: liked ?? null,
              width: input.size.width,
              height: input.size.height,
              mode: input.mode,
              createdBy: starter.member,
            })
            await tx.insert(aiBoardTakes).values(
              request.takeIds.map((takeId, n) => ({
                boardId,
                takeId,
                briefId: input.briefId,
                jobId: job,
                callIndex: ROUND_CALL.draft(n),
                kind: 'draft' as const,
              })),
            )
            await seedWaitingTakes(
              tx,
              boardId,
              { userId: starter.member, workspaceId: workspace },
              {
                ...(request.pageId ? { pageId: request.pageId } : {}),
                sectionId: input.sectionId,
                sectionTitle: briefTitle(input.words),
                prompt: input.words,
                takes: request.takeIds.map((takeId, n) => ({
                  takeId,
                  name: `Take ${n + 1}`,
                  width: input.size.width,
                  height: input.size.height,
                })),
              },
            )
          },
        }),
        (tx) => refuseTakenTakes(tx, boardId, request.takeIds),
      )
      return started.ok ? { ...started, briefId: input.briefId } : started
    }

    case 'try-again':
      return tryBoardTakeAgain(deps, starter, boardId, request.takeId)

    case 'refine': {
      const take = await readyTakeForFlow(db, workspace, boardId, request.takeId, board.content)
      const [pictureKey, marksKey] = await keys([
        request.pictureAssetId,
        ...(request.marksAssetId ? [request.marksAssetId] : []),
      ])
      if (!pictureKey) throw new StartRefused('No such picture', 400)
      const input = {
        brandId: brand.id,
        boardId,
        ...(take.briefId ? { briefId: take.briefId } : {}),
        frame: { frameId: request.takeId, pictureLayerId: pictureLayerOf(request.takeId) },
        pictureKey,
        message: request.message,
        ...(marksKey ? { marksKey } : {}),
        size: request.size,
        ...(request.mode ? { mode: request.mode } : {}),
      }
      return saveBoardFlow(
        deps,
        boardId,
        async (tx) => ({
          flow: { kind: 'refine', input },
          rows: async (job) => {
            if (request.marksAssetId) {
              await tx
                .update(assets)
                .set({ tags: [AI_PART_TAG] })
                .where(
                  and(
                    eq(assets.id, request.marksAssetId),
                    eq(assets.workspaceId, workspace),
                    eq(assets.brandId, brand.id),
                  ),
                )
            }
            await tx.insert(aiBoardRefines).values({
              id: newId(),
              boardId,
              takeId: request.takeId,
              message: request.message,
              marksKey: marksKey ?? null,
              jobId: job,
            })
          },
        }),
        (tx) => readyTakeForFlow(tx, workspace, boardId, request.takeId),
      )
    }

    case 'resize': {
      const take = await readyTakeForFlow(db, workspace, boardId, request.takeId, board.content)
      const [pictureKey] = await keys([request.pictureAssetId])
      if (!pictureKey) throw new StartRefused('No such picture', 400)
      const targetTakeIds = request.sizes.map((s) => s.takeId)
      const targetPageId = request.pageId ?? take.pageId
      const input = {
        brandId: brand.id,
        boardId,
        ...(take.briefId ? { briefId: take.briefId } : {}),
        sectionId: request.sectionId,
        pictureKey,
        sizes: request.sizes.map((s) => ({
          frameId: s.takeId,
          pictureLayerId: pictureLayerOf(s.takeId),
          width: s.width,
          height: s.height,
        })),
      }
      return saveBoardFlow(
        deps,
        boardId,
        async (tx) => ({
          flow: { kind: 'resize', input },
          rows: async (job) => {
            await tx.insert(aiBoardTakes).values(
              request.sizes.map((size, n) => ({
                boardId,
                takeId: size.takeId,
                briefId: take.briefId,
                jobId: job,
                callIndex: n,
                kind: 'size' as const,
              })),
            )
            await seedWaitingTakes(
              tx,
              boardId,
              { userId: starter.member, workspaceId: workspace },
              {
                ...(targetPageId ? { pageId: targetPageId } : {}),
                sectionId: request.sectionId,
                sectionTitle: 'Other sizes',
                takes: request.sizes.map((size) => ({
                  takeId: size.takeId,
                  name: `${size.width}×${size.height}`,
                  width: size.width,
                  height: size.height,
                })),
              },
            )
          },
        }),
        async (tx) => {
          await readyTakeForFlow(tx, workspace, boardId, request.takeId)
          await refuseTakenTakes(tx, boardId, targetTakeIds)
        },
      )
    }
  }
}

async function tryBoardTakeAgain(
  deps: { db: Db; boss: PgBoss; queue: string; starter: Starter },
  starter: Starter,
  boardId: string,
  takeId: string,
): Promise<Started> {
  const { db } = deps
  const { workspace } = starter
  const take = await boardAiTake(db, workspace, boardId, takeId)
  if (take.state !== 'failed') throw new StartRefused('Only a take that didn’t come out can be tried again', 409)
  const [row] = await db
    .select({ kind: aiJobs.kind, input: aiJobs.input, state: aiJobs.state })
    .from(aiJobs)
    .where(and(eq(aiJobs.id, take.jobId), eq(aiJobs.workspaceId, workspace)))
  if (!row || row.kind === 'calls') throw new StartRefused(NOT_TRIED_AGAIN, 409)
  const failed = parseFeatureJob(row.kind, row.input)

  const save = (flow: AiFeatureInput, targets: TakeCall[]) =>
    saveBoardFlow(
      deps,
      boardId,
      async (tx) => ({
        flow,
        rows: (job) => pointBoardTakes(tx, boardId, { userId: starter.member, workspaceId: workspace }, job, targets),
      }),
      async (tx) => {
        for (const target of targets) {
          const now = await boardAiTake(tx, workspace, boardId, target.takeId)
          if (now.state !== 'failed' || now.jobId !== take.jobId) throw new StartRefused('That take is working', 409)
        }
      },
    )
  const waiting = (id: string, callIndex: number): TakeCall => ({ takeId: id, callIndex, state: 'waiting' })

  switch (failed.kind) {
    case 'round':
    case 'more-like-this': {
      const { input } = failed
      const [brief] = await db
        .select({ plan: aiBriefs.plan })
        .from(aiBriefs)
        .where(and(eq(aiBriefs.id, input.briefId), eq(aiBriefs.workspaceId, workspace)))
      if (!brief) throw new StartRefused('This take’s brief is gone', 409)
      if (!brief.plan && row.state === 'failed') {
        return save(
          failed,
          input.frames.map((f, n) => waiting(f.frameId, ROUND_CALL.draft(n))),
        )
      }
      const draft = take.callIndex - ROUND_CALL.draft(0)
      const target = input.frames[draft]
      if (!target) throw new StartRefused(NOT_TRIED_AGAIN, 409)
      const one = { brandId: input.brandId, boardId, briefId: input.briefId, draft, frame: target }
      return save({ kind: 'try-again', input: one }, [waiting(target.frameId, 0)])
    }
    case 'try-again':
      return save(failed, [waiting(takeId, 0)])
    case 'resize': {
      const size = failed.input.sizes.find((s) => s.frameId === takeId)
      if (!size) throw new StartRefused(NOT_TRIED_AGAIN, 409)
      return save({ kind: 'resize', input: { ...failed.input, sizes: [size] } }, [waiting(size.frameId, 0)])
    }
    default:
      throw new StartRefused(NOT_TRIED_AGAIN, 409)
  }
}

async function saveBoardFlow(
  { db, boss, queue, starter }: { db: Db; boss: PgBoss; queue: string; starter: Starter },
  boardId: string,
  plan: BoardPlan,
  check: (tx: Tx) => Promise<unknown> = async () => {},
): Promise<Started> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ai-board-takes:${boardId}`}))`)
      await check(tx)
      const planned = await plan(tx)
      const saved = await saveJob(tx, boss, {
        workspace: starter.workspace,
        member: starter.member,
        queue,
        ...planned.flow,
      })
      if (!saved.ok) throw new SaveRefused(saved.refusal)
      await planned.rows(saved.job)
      return { ok: true, job: saved.job, briefId: null }
    })
  } catch (refused) {
    if (refused instanceof SaveRefused) return { ok: false, refusal: refused.refusal }
    throw refused
  }
}

async function boardRoundInput(
  { db, storage }: { db: Db; storage: Storage },
  { workspace, brand }: Starter,
  boardId: string,
  request: StartBoardRound | StartBoardMoreLikeThis,
) {
  const pictures = await pictureKeys(db, workspace, brand.id, request.pictures)
  const { colors, fonts, voice, logo } = kitParts(await getBrandKit(db, workspace, brand.id), request.kit)
  const facts: BrandFacts = {
    name: colors.length > 0 || fonts.length > 0 || voice || logo ? brand.name : '',
    colors: colors.map((c) => `${c.name} ${c.value}`),
    fonts: fonts.map((f) => `${f.name}: ${f.family}`),
    voice,
  }
  const [logoKey] = logo ? await pictureKeys(db, workspace, brand.id, [logo], false) : []
  const reference = request.kind === 'round' && request.reference ? request.reference : null
  const drawn =
    reference && 'designId' in reference ? await drawReference(db, storage, workspace, brand, reference) : null
  const [referenceKey = drawn?.key] =
    reference && 'assetId' in reference ? await pictureKeys(db, workspace, brand.id, [reference.assetId]) : []
  const input: RoundInput = {
    brandId: brand.id,
    boardId,
    briefId: newId(),
    sectionId: request.sectionId,
    frames: request.takeIds.map((takeId) => ({ frameId: takeId, pictureLayerId: pictureLayerOf(takeId) })),
    words: request.words,
    pictures,
    size: request.size,
    mode: request.mode,
    brand: facts,
    ...(logoKey ? { logoKey } : {}),
    ...(referenceKey ? { referenceKey } : {}),
  }
  return { input, drawn }
}

async function pointBoardTakes(tx: Tx, boardId: string, member: Member, job: string, targets: TakeCall[]) {
  for (const { takeId, callIndex, state } of targets) {
    await tx
      .update(aiBoardTakes)
      .set({ jobId: job, callIndex, state, updatedAt: new Date() })
      .where(and(eq(aiBoardTakes.boardId, boardId), eq(aiBoardTakes.takeId, takeId)))
  }
  await writeBoard(tx, boardId, member, (content) => {
    const takes = { ...content.takes }
    let changed = false
    for (const { takeId } of targets) {
      const existing = takes[takeId]
      if (!existing || existing.state !== 'failed') continue
      takes[takeId] = { ...existing, state: 'waiting' }
      changed = true
    }
    return changed ? { ...content, takes } : null
  })
}

/**
 * Ensures the target Section and waiting Takes exist in `boards.content` when starting a Board AI
 * job headlessly (e.g. from the Home prompt bar), leaving any client-placed items untouched.
 */
async function seedWaitingTakes(
  tx: Tx,
  boardId: string,
  member: Member,
  seed: {
    pageId?: string
    sectionId: string
    sectionTitle: string
    prompt?: string
    takes: { takeId: string; name: string; width: number; height: number }[]
  },
) {
  await writeBoard(tx, boardId, member, (content) => {
    const missingSection = !content.sections[seed.sectionId]
    const missingTakes = seed.takes.filter((t) => !content.takes[t.takeId])
    if (!missingSection && missingTakes.length === 0) return null

    const fallbackPageId = defaultBoardPageId(content)
    const existingSection = content.sections[seed.sectionId]
    const targetPageId = existingSection
      ? (existingSection.pageId ?? fallbackPageId)
      : seed.pageId && content.pages[seed.pageId]
        ? seed.pageId
        : fallbackPageId

    const sections = { ...content.sections }
    if (missingSection) {
      sections[seed.sectionId] = {
        title: seed.sectionTitle,
        order: nextOrder(Object.values(sections).map((s) => s.order)),
        pageId: targetPageId,
      }
    }

    const takes: Record<string, BoardTake> = { ...content.takes }
    let cursorX = nextRightEdge(content, targetPageId, fallbackPageId)
    let order = nextOrder(stackOrders(content))
    for (const item of missingTakes) {
      takes[item.takeId] = {
        name: item.name,
        x: cursorX,
        y: 0,
        width: item.width,
        height: item.height,
        order,
        pageId: targetPageId,
        sectionId: seed.sectionId,
        state: 'waiting',
        ...(seed.prompt ? { prompt: seed.prompt } : {}),
        versions: [],
      }
      cursorX += item.width + FRAME_GAP
      order = `${order}1`
    }
    return { ...content, sections, takes }
  })
}

function nextRightEdge(content: BoardContent, pageId: string, fallbackPageId: string): number {
  let right = -Infinity
  let any = false
  for (const take of Object.values(content.takes)) {
    if ((take.pageId ?? fallbackPageId) !== pageId) continue
    right = Math.max(right, take.x + take.width)
    any = true
  }
  for (const ref of Object.values(content.refs)) {
    if ((ref.pageId ?? fallbackPageId) !== pageId) continue
    right = Math.max(right, ref.x + ref.width)
    any = true
  }
  for (const note of Object.values(content.notes)) {
    if ((note.pageId ?? fallbackPageId) !== pageId) continue
    right = Math.max(right, note.x + note.width)
    any = true
  }
  return any ? right + FRAME_GAP : 0
}

/** Every picture's and note's order: they stack together, so a new one goes after all of them. */
function stackOrders(content: Pick<BoardContent, 'takes' | 'refs' | 'notes'>): string[] {
  return [content.takes, content.refs, content.notes].flatMap((kind) => Object.values(kind).map((item) => item.order))
}

function nextOrder(existing: string[]): string {
  if (existing.length === 0) return 'a0'
  const sorted = [...existing].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return `${sorted[sorted.length - 1]}1`
}
