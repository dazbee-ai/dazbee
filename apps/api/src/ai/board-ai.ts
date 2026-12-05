// A Board's AI takes, refines and live working state (ADR-0026): polling BoardAi, reading a Take's
// refine history, marking arrived pictures written into `boards.content`, and shared take-state guards.
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'

import { readJobs } from '@dazbee/ai'
import { aiBoardRefines, aiBoardTakes, aiBriefs, aiJobs, assets, boards, type Db, type Tx } from '@dazbee/db'
import {
  type AiBoardTakeView,
  type AiBriefView,
  type AiCallView,
  type AiFrameState,
  type AiFrameWritten,
  type AiJobView,
  type AiRefineView,
  type BoardAi,
  type BoardWorking,
  briefTitle,
  type Member,
  REFINE_CALL,
  RefinePlanAnswer,
} from '@dazbee/schema'
import { originalKey } from '@dazbee/storage'

import { writeBoard } from '../boards/boards.ts'
import type { Written } from './ai-frames.ts'
import { StartRefused } from './start-job.ts'

/** Boards of a brand with AI work running right now. */
export async function boardsWorking(db: Db, workspace: string, brand: string): Promise<BoardWorking[]> {
  const rows = await db
    .select({ boardId: aiBoardTakes.boardId })
    .from(aiBoardTakes)
    .innerJoin(aiJobs, eq(aiJobs.id, aiBoardTakes.jobId))
    .innerJoin(boards, eq(boards.id, aiBoardTakes.boardId))
    .where(and(eq(aiJobs.workspaceId, workspace), eq(boards.brandId, brand), isNull(aiJobs.endedAt)))
    .unionAll(
      db
        .select({ boardId: aiBoardRefines.boardId })
        .from(aiBoardRefines)
        .innerJoin(aiJobs, eq(aiJobs.id, aiBoardRefines.jobId))
        .innerJoin(boards, eq(boards.id, aiBoardRefines.boardId))
        .where(and(eq(aiJobs.workspaceId, workspace), eq(boards.brandId, brand), isNull(aiJobs.endedAt))),
    )
  const unique = new Set(rows.map((r) => r.boardId))
  return [...unique].map((boardId) => ({ boardId, work: 'running' as const }))
}

/** A Board's AI takes, jobs, briefs and refines. */
export async function boardAi(db: Db, workspace: string, brand: string, boardId: string): Promise<BoardAi> {
  const rows = await db.select().from(aiBoardTakes).where(eq(aiBoardTakes.boardId, boardId))
  const refines = await db
    .select({
      id: aiBoardRefines.id,
      takeId: aiBoardRefines.takeId,
      jobId: aiBoardRefines.jobId,
      resultAssetId: aiBoardRefines.resultAssetId,
    })
    .from(aiBoardRefines)
    .innerJoin(aiJobs, eq(aiJobs.id, aiBoardRefines.jobId))
    .where(and(eq(aiBoardRefines.boardId, boardId), eq(aiJobs.workspaceId, workspace)))
    .orderBy(asc(aiBoardRefines.createdAt), asc(aiBoardRefines.id))
  const jobs = await readJobs(db, workspace, [...new Set([...rows, ...refines].map((r) => r.jobId))])
  const briefs = await db
    .select()
    .from(aiBriefs)
    .where(and(eq(aiBriefs.boardId, boardId), eq(aiBriefs.workspaceId, workspace)))
    .orderBy(asc(aiBriefs.createdAt))
  const ids = await assetIdsByKeys(
    db,
    workspace,
    brand,
    briefs.flatMap((b) => [...b.pictureKeys, ...(b.referenceKey ? [b.referenceKey] : [])]),
  )
  return {
    takes: rows.map((row) =>
      takeView(
        row,
        jobs.find((j) => j.id === row.jobId),
      ),
    ),
    jobs,
    briefs: briefs.map((b): AiBriefView => ({
      id: b.id,
      sectionId: b.sectionId,
      title: briefTitle(b.words),
      words: b.words,
      pictureAssetIds: b.pictureKeys.flatMap((key) => ids.get(key) ?? []),
      referenceAssetId: (b.referenceKey && ids.get(b.referenceKey)) || null,
      size: { width: b.width, height: b.height },
      mode: b.mode,
      planned: b.plan !== null,
      createdAt: b.createdAt.toISOString(),
    })),
    refines,
  }
}

/** A Board Take's refines, oldest first, each with its job. */
export async function takeRefines(
  db: Db,
  workspace: string,
  brand: string,
  boardId: string,
  takeId: string,
): Promise<AiRefineView[]> {
  const rows = await db
    .select()
    .from(aiBoardRefines)
    .where(and(eq(aiBoardRefines.boardId, boardId), eq(aiBoardRefines.takeId, takeId)))
    .orderBy(asc(aiBoardRefines.createdAt), asc(aiBoardRefines.id))
  const jobs = await readJobs(db, workspace, [...new Set(rows.map((r) => r.jobId))])
  const ids = await assetIdsByKeys(
    db,
    workspace,
    brand,
    rows.flatMap((r) => (r.marksKey ? [r.marksKey] : [])),
  )
  return rows.flatMap((row): AiRefineView[] => {
    const job = jobs.find((j) => j.id === row.jobId)
    if (!job) return []
    return [
      {
        id: row.id,
        message: row.message,
        marksAssetId: (row.marksKey && ids.get(row.marksKey)) || null,
        summary: row.summary ?? refineSummary(job),
        resultAssetId: row.resultAssetId,
        job,
        createdAt: row.createdAt.toISOString(),
      },
    ]
  })
}

/**
 * Marks a Board Take's generated or refined call written and atomically updates `boards.content`
 * so the Take reflects its ready asset (and pushes prior asset into `versions` on refine).
 */
export async function markTakeWritten(
  db: Db,
  workspace: string,
  brand: string,
  boardId: string,
  takeId: string,
  member: Member,
  written: AiFrameWritten,
): Promise<Written> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(aiBoardTakes)
      .where(and(eq(aiBoardTakes.boardId, boardId), eq(aiBoardTakes.takeId, takeId)))
      .for('update')
    if (!row) return 'no-frame'
    const [job] = await readJobs(tx, workspace, [written.jobId])
    if (row.jobId === written.jobId && row.callIndex === written.callIndex) {
      if (row.state !== 'waiting') return 'written'
      const asset = job && madePicture(job.calls, written.callIndex)
      if (!asset) return 'not-made'
      await tx
        .update(aiBoardTakes)
        .set({ state: 'arrived', assetId: asset, updatedAt: new Date() })
        .where(and(eq(aiBoardTakes.boardId, boardId), eq(aiBoardTakes.takeId, takeId)))
      await stampBoardTakeAsset(tx, boardId, member, { takeId, assetId: asset, isRefine: false, summary: null })
      return 'written'
    }
    const [refine] = await tx
      .select()
      .from(aiBoardRefines)
      .where(
        and(
          eq(aiBoardRefines.boardId, boardId),
          eq(aiBoardRefines.takeId, takeId),
          eq(aiBoardRefines.jobId, written.jobId),
        ),
      )
    if (!refine || !job || written.callIndex !== REFINE_CALL.edit) return 'not-its-call'
    if (refine.resultAssetId) return 'written'
    const asset = madePicture(job.calls, REFINE_CALL.edit)
    if (!asset) return 'not-made'
    const summary = refineSummary(job)
    await tx.update(aiBoardRefines).set({ resultAssetId: asset, summary }).where(eq(aiBoardRefines.id, refine.id))
    await tx
      .update(aiBoardTakes)
      .set({ assetId: asset, updatedAt: new Date() })
      .where(and(eq(aiBoardTakes.boardId, boardId), eq(aiBoardTakes.takeId, takeId)))
    await stampBoardTakeAsset(tx, boardId, member, { takeId, assetId: asset, isRefine: true, summary })
    return 'written'
  })
}

/** One AI-tracked Take on a Board, refusing a Take that isn't tracked. */
export async function boardAiTake(
  db: Db | Tx,
  workspace: string,
  boardId: string,
  takeId: string,
): Promise<AiBoardTakeView> {
  const rows = await db
    .select()
    .from(aiBoardTakes)
    .where(and(eq(aiBoardTakes.boardId, boardId), eq(aiBoardTakes.takeId, takeId)))
  const row = rows[0]
  if (!row) throw new StartRefused('That take isn’t an AI take of this board', 404)
  const [job] = await readJobs(db, workspace, [row.jobId])
  return takeView(row, job)
}

/** Reads AI Takes on a Board, refusing any that are missing, duplicated, or currently working. */
export async function idleTakes(
  db: Db | Tx,
  workspace: string,
  boardId: string,
  takeIds: string[],
): Promise<AiBoardTakeView[]> {
  if (new Set(takeIds).size !== takeIds.length) throw new StartRefused('Name each take once', 400)
  const found: AiBoardTakeView[] = []
  for (const takeId of takeIds) {
    const each = await boardAiTake(db, workspace, boardId, takeId)
    if (await takeBusy(db, workspace, boardId, each)) throw new StartRefused('That take is working', 409)
    found.push(each)
  }
  return found
}

/** Refuses Board Takes that already exist in `ai_board_takes` or are named twice. */
export async function refuseTakenTakes(tx: Tx, boardId: string, takeIds: string[]): Promise<void> {
  if (new Set(takeIds).size !== takeIds.length) throw new StartRefused('Name each take once', 400)
  const [taken] = await tx
    .select({ takeId: aiBoardTakes.takeId })
    .from(aiBoardTakes)
    .where(and(eq(aiBoardTakes.boardId, boardId), inArray(aiBoardTakes.takeId, takeIds)))
    .limit(1)
  if (taken) throw new StartRefused('Those takes are AI takes already', 409)
}

async function takeBusy(db: Db | Tx, workspace: string, boardId: string, take: AiBoardTakeView): Promise<boolean> {
  if (take.state === 'waiting' || take.state === 'layering') return true
  const [refining] = await db
    .select({ id: aiBoardRefines.id })
    .from(aiBoardRefines)
    .innerJoin(aiJobs, eq(aiJobs.id, aiBoardRefines.jobId))
    .where(
      and(
        eq(aiBoardRefines.boardId, boardId),
        eq(aiBoardRefines.takeId, take.takeId),
        eq(aiJobs.workspaceId, workspace),
        isNull(aiJobs.endedAt),
      ),
    )
    .limit(1)
  return Boolean(refining)
}

async function stampBoardTakeAsset(
  tx: Tx,
  boardId: string,
  member: Member,
  stamp: { takeId: string; assetId: string; isRefine: boolean; summary: string | null },
) {
  const { takeId, assetId, isRefine, summary } = stamp
  await writeBoard(tx, boardId, member, (content) => {
    const existing = content.takes[takeId]
    if (!existing) return null
    const versions =
      isRefine && existing.assetId && existing.assetId !== assetId
        ? [
            ...existing.versions,
            { assetId: existing.assetId, createdAt: new Date().toISOString(), ...(summary ? { summary } : {}) },
          ]
        : existing.versions
    return { ...content, takes: { ...content.takes, [takeId]: { ...existing, state: 'ready', assetId, versions } } }
  })
}

function takeView(row: typeof aiBoardTakes.$inferSelect, job: AiJobView | undefined): AiBoardTakeView {
  return {
    takeId: row.takeId,
    briefId: row.briefId,
    jobId: row.jobId,
    callIndex: row.callIndex,
    kind: row.kind,
    state: takeState(row.state, row.callIndex, job),
    assetId: row.assetId,
    updatedAt: row.updatedAt.toISOString(),
  }
}

function takeState(stored: AiFrameState, callIndex: number, job: AiJobView | undefined): AiFrameState {
  const call = job?.calls.find((c) => c.index === callIndex)
  const ended = !job || job.endedAt !== null
  if (stored === 'waiting' && (call?.state === 'failed' || (ended && call?.state !== 'done'))) return 'failed'
  return stored
}

function madePicture(calls: AiCallView[], index: number): string | null {
  const call = calls.find((c) => c.index === index)
  if (call?.state !== 'done' || call.output.kind !== 'pictures') return null
  return call.output.pictures[0]?.assetId ?? null
}

function refineSummary(job: AiJobView): string | null {
  const plan = job.calls.find((c) => c.index === REFINE_CALL.plan)
  if (plan?.state !== 'done' || plan.output.kind !== 'text') return null
  const answer = RefinePlanAnswer.safeParse(plan.output.json)
  return answer.success ? answer.data.summary : null
}

async function assetIdsByKeys(db: Db, workspace: string, brand: string, keys: string[]): Promise<Map<string, string>> {
  const prefix = originalKey(workspace, '')
  const bySha = new Map(keys.filter((k) => k.startsWith(prefix)).map((k) => [k.slice(prefix.length), k]))
  if (bySha.size === 0) return new Map()
  const rows = await db
    .select({ id: assets.id, sha256: assets.sha256 })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspace), eq(assets.brandId, brand), inArray(assets.sha256, [...bySha.keys()])))
  return new Map(rows.flatMap((row) => (bySha.has(row.sha256) ? [[bySha.get(row.sha256) ?? '', row.id]] : [])))
}
