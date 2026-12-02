// The layer split app's warm-up after a deploy: a deploy that changes the app leaves it with no GPU memory snapshot,
// and the first containers to start load the model in full and write one, which takes minutes and costs several
// times a start from a snapshot. The warm-up makes those starts itself, one plain split at a time, until a container
// starts from a snapshot, so the people's splits after it start from one. Each call is logged in the call log as
// the feature `deploy-warm-up`, with what Modal billed for it, so its cost shows on its own line on the admin page
// and no preset's measured cost counts it.
import { setTimeout as sleep } from 'node:timers/promises'

import { aiCalls, type Db, newId } from '@dazbee/db'
import type { CallTiming } from '@dazbee/schema'

import { layerSplit } from './functions/layer-split.ts'
import { priceUsage } from './price-list.ts'
import type { SellerAdapter } from './sellers/seller.ts'

/** The AI feature, AI function and preset a warm-up call is logged as. */
export const WARM_UP = { feature: 'deploy-warm-up', function: 'layer-split', preset: 'warm-up' } as const

/** The most calls one warm-up makes: Modal writes two or three snapshots per GPU type. */
export const WARM_UP_CALLS = 4

/** A start shorter than this many seconds is one from a snapshot; one that writes a snapshot takes over 100 s. */
const SNAPSHOT_START_S = 90

/**
 * How long after a call its container has surely stopped, so the next call starts a new one: the app asks for a 5 s
 * wait, but Modal kept a container 18 s after its call on 2 Dec 2026, so the margin is wide.
 */
export const WARM_UP_PAUSE_MS = 45_000

/** How long one warm-up call may take, a start that writes a snapshot included. */
const CALL_TIMEOUT_MS = 15 * 60_000

/** A 1 × 1 white PNG: the warm-up's picture, split at 512 px, the cheapest split. */
const PICTURE = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', 'base64'),
)

/** One warm-up call: its container's start, when it started one, its cost in millionths of a rupee, and its row. */
export interface WarmUpCall {
  row: string
  timing: CallTiming | null
  realCost: bigint
}

/**
 * Warms the layer split app that `seller` calls after a deploy: plain splits one after another, each after the last
 * one's container stopped, until one starts from a snapshot, at most `WARM_UP_CALLS`. `label` names the deploy, as
 * the job id its rows share. A failed call is logged and ends the warm-up with its error.
 */
export async function warmUpLayerSplit(
  db: Db,
  seller: SellerAdapter,
  label: string,
  { pauseMs = WARM_UP_PAUSE_MS }: { pauseMs?: number } = {},
): Promise<WarmUpCall[]> {
  const calls: WarmUpCall[] = []
  for (let index = 1; index <= WARM_UP_CALLS; index++) {
    if (index > 1) await sleep(pauseMs)
    const call = await warmUpCall(db, seller, label, index)
    calls.push(call)
    const start = call.timing?.startSeconds
    if (start !== undefined && start < SNAPSHOT_START_S) break
  }
  return calls
}

/** One plain split at 512 px, logged with what it was billed. */
async function warmUpCall(db: Db, seller: SellerAdapter, label: string, index: number): Promise<WarmUpCall> {
  const { model } = layerSplit.presets.ming ?? { model: '' }
  const row = {
    id: newId(),
    jobId: label,
    workspaceId: '',
    callIndex: index,
    try: 1,
    attempt: 1,
    ...WARM_UP,
    kind: 'layer-split' as const,
    settings: { size: 512 },
    model,
    seller: seller.seller,
    startedAt: new Date(),
  }
  let requestId: string | undefined
  try {
    const answer = await seller.call({
      call: { job: label, function: WARM_UP.function, preset: WARM_UP.preset, index },
      model,
      input: { kind: 'layer-split', picture: 'warm-up', size: 512 },
      options: {},
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      readPicture: async () => PICTURE,
      references: async () => [],
      keepRequestId: async (id) => {
        requestId = id
      },
    })
    const priced = await priceUsage(db, seller.seller, model, answer.usage)
    await db.insert(aiCalls).values({
      ...row,
      state: 'done',
      sellerRequestId: answer.requestId ?? requestId ?? null,
      usage: answer.usage,
      currency: priced.currency,
      sellerCost: priced.sellerCost,
      realCost: priced.realCost,
      chargeCost: 0n,
      timing: answer.timing ?? null,
      endedAt: new Date(),
    })
    return { row: row.id, timing: answer.timing ?? null, realCost: priced.realCost }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await db.insert(aiCalls).values({
      ...row,
      state: 'failed',
      sellerRequestId: requestId ?? null,
      error: message.slice(0, 1000),
      endedAt: new Date(),
    })
    throw error
  }
}
