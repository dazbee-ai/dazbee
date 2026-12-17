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
import {
  AI_PART_TAG,
  type AiFeatureInput,
  type AiFrameState,
  type AiJobRefusal,
  type BrandFacts,
  briefTitle,
  hasLooksOn,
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
import { boardAiTake, readyTakeForFlow, refuseTakenTakes } from './board-ai.ts'
import { formatSizesConnectorLabel, seedWaitingTakes } from './board-flow-seed.ts'
import { drawReference, kitParts, logoPictureKey, pictureKeys } from './flow.ts'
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
                ...(request.kind === 'more-like-this' && request.besideId
                  ? {
                      besideId: request.besideId,
                      parentTakeId: request.besideId,
                      connectorLabel: 'More like this',
                    }
                  : {}),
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
                parentTakeId: request.takeId,
                connectorLabel: formatSizesConnectorLabel(request.sizes),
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
  // A logo that can't be read or is missing from storage is left out, so it never fails a whole round.
  const logoKey = logo ? await logoPictureKey(db, storage, workspace, brand.id, logo) : undefined
  const [kitRow] = await db
    .select({ profile: brandKits.profile, looks: brandKits.looks })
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
    // A brief with its kit off plans with no looks either.
    ...(request.kit !== null && hasLooksOn(kitRow?.looks) ? { looks: true } : {}),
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
