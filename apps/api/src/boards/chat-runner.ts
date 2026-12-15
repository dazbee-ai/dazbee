// Metered text AI runner for board chat (`chat-router`): runs fast single-call `calls` jobs
// through pg-boss so every router call is metered, logged in `ai_calls`, and governed by allowance
// and admin `ai_picks` while seller credentials stay on the worker (ADR-0022). Picture tools
// themselves (`round`, `more-like-this`, `resize`, `refine`) return immediately via `startBoardFlowJob`.
import type { PgBoss } from 'pg-boss'

import { defaultPreset, presetsFor, readJob, saveJob } from '@dazbee/ai'
import type { Db } from '@dazbee/db'
import type { AiFunction, AiJobRefusal, TextCall } from '@dazbee/schema'

/** Input passed to a board chat text runner. */
export interface ChatTextCall {
  workspace: string
  member: string
  fn: AiFunction
  input: TextCall
}

/** Structured output returned by a board chat text runner. */
export interface ChatTextResult {
  jobId: string
  text: string
  json: unknown
}

/** Injectable runner for metered text calls (tests may pass a deterministic stub). */
export type ChatTextRunner = (call: ChatTextCall) => Promise<ChatTextResult>

/** Error thrown when a chat AI call is refused by allowance/role/stop or fails to finish. */
export class ChatCallRefused extends Error {
  readonly status: 403 | 409 | 503
  readonly refusal: AiJobRefusal | null

  constructor(status: 403 | 409 | 503, message: string, refusal: AiJobRefusal | null = null) {
    super(message)
    this.status = status
    this.refusal = refusal
  }
}

const SAVE_REFUSED: Record<AiJobRefusal, [string, 403 | 409 | 503]> = {
  'not-allowed': ['Only an Owner, Admin or Editor can use AI', 403],
  'used-up': ['This month’s AI is used up', 409],
  stopped: ['AI is paused for today. Try again tomorrow', 503],
}

const POLL_MS = 150
const WAIT_MS = 30_000

/** Converts an `AiJobRefusal` into a `ChatCallRefused` matching `ai/routes.ts` HTTP statuses. */
export function chatRefusal(refusal: AiJobRefusal): ChatCallRefused {
  const [message, status] = SAVE_REFUSED[refusal]
  return new ChatCallRefused(status, message, refusal)
}

/**
 * Creates a production `ChatTextRunner` backed by `ai_jobs` (`calls` queue) and the worker.
 * Returns `null` when `boss` is absent so routes answer 503 cleanly.
 */
export function meteredTextRunner({
  db,
  boss,
  queue,
}: {
  db: Db
  boss: PgBoss | null
  queue: string
}): ChatTextRunner | null {
  if (!boss) return null
  return async (call) => {
    const picks = await presetsFor(db)
    const preset = picks[call.fn] ?? defaultPreset(call.fn)
    const saved = await db.transaction((tx) =>
      saveJob(tx, boss, {
        workspace: call.workspace,
        member: call.member,
        kind: 'calls',
        queue,
        input: { calls: [{ function: call.fn, preset, input: call.input }] },
      }),
    )
    if (!saved.ok) throw chatRefusal(saved.refusal)

    const deadline = Date.now() + WAIT_MS
    while (Date.now() < deadline) {
      const view = await readJob(db, call.workspace, saved.job)
      if (!view) throw new ChatCallRefused(503, 'Chat request could not be read')
      if (view.state === 'done') {
        const first = view.output?.outputs[0]
        if (!first || first.kind !== 'text') {
          throw new ChatCallRefused(503, 'Chat reply came back in an unexpected shape')
        }
        return { jobId: saved.job, text: first.text, json: first.json }
      }
      if (view.state === 'failed' || view.state === 'cancelled') {
        throw new ChatCallRefused(503, 'Chat could not reach the model. Try again.')
      }
      await sleep(POLL_MS)
    }
    throw new ChatCallRefused(503, 'Chat timed out waiting for a reply. Try again.')
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
