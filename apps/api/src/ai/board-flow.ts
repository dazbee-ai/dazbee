// Starting Board AI flow jobs (ADR-0026): round, more-like-this, try-again, refine and resize
// against a Board's Takes, guarded by an advisory lock per Board so concurrent requests never collide.
import { and, eq, sql } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'

import { getBrandKit, pictureAssets, ROUND_CALL, saveJob } from '@dazbee/ai'
import {
  aiBoardRefines,
  aiBoardTakes,
  aiBriefs,
  aiJobs,
  assets,
  brandKits,
  type Db,
  newId,
  projects,
  type Tx,
} from '@dazbee/db'
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import {
  AI_PART_TAG,
  type AiFeatureInput,
  type AiFrameState,
  type AiJobRefusal,
  type BoardContent,
  type BoardPicture,
  type BrandFacts,
  briefTitle,
  defaultBoardPageId,
  grownToFit,
  type Member,
  parseFeatureJob,
  pictureLayerOf,
  type Rect,
  type RoundInput,
  rowInEmptySpace,
  rowInSection,
  type StartBoardAiJob,
  type StartBoardMoreLikeThis,
  type StartBoardRound,
  wholeBox,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { findBoard, writeBoard } from '../boards/boards.ts'
import { boardAiTake, readyTakeForFlow, refuseTakenTakes } from './board-ai.ts'
import { drawReference, kitParts, pictureKeys } from './flow.ts'
import { resolvePickedProduct } from './picked-product.ts'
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
      const { input, drawn } = await boardRoundInput({ db, storage }, starter, boardId, board.projectId, request)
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
              productPhotoKey: input.product?.photoKey ?? null,
              likedKey: liked ?? null,
              width: input.size.width,
              height: input.size.height,
              mode: null,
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
                ...(request.kind === 'more-like-this' && request.besideId ? { besideId: request.besideId } : {}),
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
  projectId: string | null,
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
  const [kitRow] = await db
    .select({ profile: brandKits.profile })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brand.id), eq(brandKits.workspaceId, workspace)))
  const profile = kitRow?.profile ?? undefined
  // Read project brief text automatically on a project's board; never auto-attach project files.
  const [projectRow] = projectId
    ? await db
        .select({ brief: projects.brief })
        .from(projects)
        .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspace), eq(projects.brandId, brand.id)))
    : []
  const projectBrief = projectRow?.brief.trim().slice(0, 4000) || undefined
  const product = request.product ? await resolvePickedProduct(db, workspace, brand.id, request.product) : undefined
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
    ...(request.idea ? { idea: request.idea } : {}),
    ...(projectBrief ? { projectBrief } : {}),
    ...(product ? { product } : {}),
    pictures,
    size: request.size,
    brand: facts,
    ...(profile ? { profile } : {}),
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
    const pictures = { ...content.pictures }
    let changed = false
    for (const { takeId } of targets) {
      const existing = pictures[takeId]
      if (!existing?.ai || existing.ai.state !== 'failed') continue
      pictures[takeId] = { ...existing, ai: { ...existing.ai, state: 'waiting' } }
      changed = true
    }
    return changed ? { ...content, pictures } : null
  })
}

/**
 * Puts a job's waiting AI pictures on the Board. Into section `sectionId` when the Board has it:
 * right of picture `besideId` when that sits in it, otherwise in a row below what it holds, the
 * section growing to fit. Without it, as a new section of that id in empty space right of
 * everything on the page, so it covers nothing. Pictures already on the Board are left alone.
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
    besideId?: string
    takes: { takeId: string; name: string; width: number; height: number }[]
  },
) {
  await writeBoard(tx, boardId, member, (content) => {
    // A picture with no AI part under one of the round's ids is someone's upload or copy: the round
    // would draw over it, so it is refused.
    if (seed.takes.some((t) => content.pictures[t.takeId] && !content.pictures[t.takeId]?.ai))
      throw new StartRefused('Those ids are pictures already', 409)
    const missing = seed.takes.filter((t) => !content.pictures[t.takeId])
    if (missing.length === 0) return null

    const fallbackPageId = defaultBoardPageId(content)
    const existing = content.sections[seed.sectionId]
    const sections = { ...content.sections }
    let pageId: string
    let rects: Rect[]
    if (existing) {
      pageId = existing.pageId ?? fallbackPageId
      const beside = seed.besideId === undefined ? undefined : content.pictures[seed.besideId]
      const besideInSection = beside?.sectionId === seed.sectionId ? beside : undefined
      rects = rowInSection(content, existing, seed.sectionId, missing, besideInSection)
      sections[seed.sectionId] = { ...existing, ...wholeBox(grownToFit(existing, rects)) }
    } else {
      pageId = seed.pageId && content.pages[seed.pageId] ? seed.pageId : fallbackPageId
      const placed = rowInEmptySpace(content, pageId, missing)
      rects = placed.items
      sections[seed.sectionId] = {
        title: seed.sectionTitle,
        ...wholeBox(placed.section),
        order: nextOrder(Object.values(sections).map((s) => s.order)),
        pageId,
      }
    }

    const pictures: Record<string, BoardPicture> = { ...content.pictures }
    let order = nextOrder(stackOrders(content))
    missing.forEach((item, n) => {
      const at = rects[n] ?? { x: 0, y: 0 }
      pictures[item.takeId] = {
        name: item.name,
        x: Math.round(at.x),
        y: Math.round(at.y),
        width: item.width,
        height: item.height,
        order,
        pageId,
        sectionId: seed.sectionId,
        ai: { state: 'waiting', versions: [], ...(seed.prompt ? { prompt: seed.prompt } : {}) },
      }
      order = boardOrderBetween(order, null)
    })
    return { ...content, sections, pictures }
  })
}

/** Every picture's and note's order: they stack together, so a new one goes after all of them. */
function stackOrders(content: Pick<BoardContent, 'pictures' | 'notes'>): string[] {
  return [content.pictures, content.notes].flatMap((kind) => Object.values(kind).map((item) => item.order))
}

function nextOrder(existing: string[]): string {
  if (existing.length === 0) return boardOrderBetween(null, null)
  let last = existing[0] as string
  for (let i = 1; i < existing.length; i += 1) {
    const item = existing[i] as string
    if (item > last) last = item
  }
  return boardOrderBetween(last, null)
}
