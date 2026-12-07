// The AI flow's routes as the editor calls them from the browser: the design's AI frames, starting a job, marking a
// call written into the design, and a layering finish's lease, version, end, split layers and parts; and the id a
// tab holds finishes' leases by.
// A job the API refuses comes back as its answer, never thrown.
import { z } from 'zod'

import type { AiStart, EditorAi } from '@dazbee/editor'
import {
  type AiFrameWritten,
  AiJobRefused,
  AiJobStarted,
  AssetSummary,
  DesignAi,
  FinishHolderId,
  type StartAiJob,
} from '@dazbee/schema'

import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'

/**
 * The editor's AI flow on design `designId` of a brand, through the app's routes; Make editable names a layer the
 * layer plan names nothing in `layerWord` and its number.
 */
export function editorAi(workspaceId: string, brandId: string, designId: string, layerWord: string): EditorAi {
  const design = brandPath(workspaceId, brandId, 'designs', designId, 'ai')
  const job = (jobId: string) => brandPath(workspaceId, brandId, 'ai', 'jobs', jobId)
  return {
    layerWord,
    read: async () => DesignAi.parse(await readJson(await fetch(design, { cache: 'no-store' }))),
    start: (job: StartAiJob) => startAiJob(workspaceId, brandId, job),
    written: async (frameId: string, written: AiFrameWritten) => {
      await readJson(await fetch(`${design}/frames/${encodeURIComponent(frameId)}/written`, post(written)))
    },
    claim: async (jobId: string, holder: string) =>
      z.object({ held: z.boolean() }).parse(await readJson(await fetch(`${job(jobId)}/claim`, post({ holder })))).held,
    finished: async (jobId: string, holder: string) => {
      await readJson(await fetch(`${job(jobId)}/finished`, post({ holder })))
    },
    keepVersion: async (jobId: string, holder: string) => {
      await readJson(await fetch(`${job(jobId)}/version`, post({ holder })))
    },
    file: async (jobId: string, index: number) => {
      const response = await fetch(`${job(jobId)}/files/${index}`)
      if (!response.ok) await readJson(response)
      return new Uint8Array(await response.arrayBuffer())
    },
    part: async (png: Uint8Array) => {
      const response = await fetch(brandPath(workspaceId, brandId, 'ai', 'parts'), {
        method: 'POST',
        headers: { 'content-type': 'image/png' },
        body: png.slice(),
      })
      return AssetSummary.parse(await readJson(response)).id
    },
  }
}

/** Where a tab keeps the id it holds finishes' leases by while it reloads. */
const HOLDER_KEY = 'dazbee.finish-holder'
/** How long after a page goes the id it left is taken up by the page that follows: a reload's time. */
export const RELOAD_MS = 10_000
/** The id this page holds finishes' leases by, once read. */
let pageHolder: string | undefined

/**
 * The id this tab holds layering finishes' leases by: the one it left as it last unloaded, when that was a moment ago,
 * so a reload keeps it, else a new one. It is taken out of the tab's session storage as it is read, and put back only
 * as the page goes, with when; a tab duplicated later, which copies that storage, finds it too old to share.
 */
export function tabHolder(): string {
  if (pageHolder !== undefined) return pageHolder
  const left = heldOver(sessionStorage.getItem(HOLDER_KEY), Date.now())
  sessionStorage.removeItem(HOLDER_KEY)
  const holder = left ?? crypto.randomUUID()
  window.addEventListener('pagehide', () =>
    sessionStorage.setItem(HOLDER_KEY, JSON.stringify({ id: holder, at: Date.now() })),
  )
  window.addEventListener('pageshow', () => sessionStorage.removeItem(HOLDER_KEY))
  pageHolder = holder
  return holder
}

/** The id a page left as `stored` when it went, if it went less than RELOAD_MS before `now`; null otherwise. */
export function heldOver(stored: string | null, now: number): string | null {
  if (stored === null) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return null
  }
  const left = z.object({ id: FinishHolderId, at: z.number() }).safeParse(parsed)
  if (!left.success || left.data.at > now || now - left.data.at >= RELOAD_MS) return null
  return left.data.id
}

/** Starts `job` on the brand; how it came out, a refusal as the answer. */
export async function startAiJob(workspaceId: string, brandId: string, job: StartAiJob): Promise<AiStart> {
  const response = await fetch(brandPath(workspaceId, brandId, 'ai', 'jobs'), post(job))
  if (response.ok) aiJobStarted()
  return startAnswer(response.status, await response.json().catch(() => null))
}

/** A POST of `body` as JSON. */
function post(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
}

/**
 * How a job came out from the route's answer: its status and body read as JSON (null when it isn't). A server's
 * failure with no refusal may have come after the job was saved, so its outcome is unknown.
 */
export function startAnswer(status: number, body: unknown): AiStart {
  const started = AiJobStarted.safeParse(body)
  if (status === 201 && started.success) return { ok: true, job: started.data.job }
  const refused = AiJobRefused.partial({ refusal: true }).safeParse(body)
  const refusal = refused.data?.refusal ?? null
  return {
    ok: false,
    refusal,
    message: refused.data?.error ?? String(status),
    ...(refusal === null && status >= 500 ? { unknown: true as const } : {}),
  }
}
