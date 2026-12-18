// Design-side AI routes and layering finish leases against Postgres and storage from Docker Compose:
// layering start/validation/allowance, design working status & estimates, error redaction & legacy resilience,
// Reviewer 403 / outsider 404 auth, finish lease/version/files, and partial split failure.
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { left } from '@dazbee/ai'
import { aiJobs, designVersions, newId } from '@dazbee/db'
import { AiEstimate, AiFinishLease, DesignAi, DesignWorking, MyAiJob } from '@dazbee/schema'

import { authorization, db, other, requestOf } from '../test-api.ts'
import {
  addPicture,
  addTeam,
  aiApp,
  ALLOWANCE,
  ask,
  endJob,
  fourFrames,
  jobCount,
  jobRow,
  keyOf,
  madePicture,
  makeCall,
  QUEUE,
  seedDesignRound,
  start,
  storeOriginal,
  type Team,
} from './test-ai-api.ts'

const FIRST = 'tab-first-1234'
const SECOND = 'tab-second-1234'

const layeringBody = (team: Team, frameId: string, pictureAssetId: string, extra: Record<string, unknown> = {}) => ({
  kind: 'layering',
  designId: team.design,
  frames: [{ frameId, pictureAssetId }],
  ...extra,
})

const claim = (team: Team, job: string, holder: string) =>
  ask(team, team.editor, 'POST', `/ai/jobs/${job}/claim`, { holder })
const finished = (team: Team, job: string, holder: string) =>
  ask(team, team.editor, 'POST', `/ai/jobs/${job}/finished`, { holder })

async function designAi(team: Team): Promise<DesignAi> {
  const read = await ask(team, team.editor, 'GET', `/designs/${team.design}/ai`)
  expect(read.status).toBe(200)
  return DesignAi.parse(read.json)
}

async function arrivedFrame(team: Team): Promise<{ frameId: string; picture: string }> {
  const { job, frames } = await seedDesignRound(team)
  const picture = await addPicture(team)
  const frameId = frames[0]?.frameId ?? ''
  await makeCall(job, 1, { output: madePicture(team, picture) })
  expect(
    (
      await ask(team, team.editor, 'POST', `/designs/${team.design}/ai/frames/${frameId}/written`, {
        jobId: job,
        callIndex: 1,
      })
    ).status,
  ).toBe(204)
  await endJob(job, 'done')
  return { frameId, picture }
}

async function startLayering(requester?: string): Promise<{ team: Team; job: string; frame: string }> {
  const team = await addTeam()
  const { frameId: frame, picture } = await arrivedFrame(team)
  const job = await start(team, layeringBody(team, frame, picture, requester ? { requester } : {}))
  return { team, job, frame }
}

describe('design AI routes', () => {
  it('starts layering (holding allowance, using layerSize, dropping unknown fields) and refuses bad/busy/non-layering/used-up requests', async () => {
    const team = await addTeam({ layerSize: 1024 })
    const { frameId, picture } = await arrivedFrame(team)
    const svg = await addPicture(team, 'image/svg+xml')

    expect(
      (await ask(team, team.editor, 'POST', '/ai/jobs', layeringBody(team, 'not-an-ai-frame', picture))).status,
    ).toBe(404)
    expect((await ask(team, team.editor, 'POST', '/ai/jobs', layeringBody(team, frameId, svg))).status).toBe(400)
    const frames = fourFrames()
    for (const body of [
      {
        kind: 'round',
        designId: team.design,
        sectionId: `sec-${newId()}`,
        frames,
        words: 'Coffee',
        pictures: [team.picture],
        size: { width: 1080, height: 1080 },
        mode: 'fast',
      },
      {
        kind: 'more-like-this',
        designId: team.design,
        sectionId: `sec-${newId()}`,
        frames,
        words: 'Coffee',
        pictures: [],
        size: { width: 1080, height: 1080 },
        mode: 'fast',
        likedAssetId: team.picture,
      },
      { kind: 'try-again', designId: team.design, frameId: frames[0]?.frameId },
      {
        kind: 'refine',
        designId: team.design,
        frameId: frames[0]?.frameId,
        pictureLayerId: frames[0]?.pictureLayerId,
        pictureAssetId: team.picture,
        message: 'Bigger',
        size: { width: 1080, height: 1080 },
      },
      {
        kind: 'resize',
        designId: team.design,
        frameId: frames[0]?.frameId,
        pictureAssetId: team.picture,
        sectionId: `sec-${newId()}`,
        sizes: [{ ...frames[0], width: 1080, height: 1920 }],
      },
      { kind: 'image', words: 'Sunrise', ratio: 'wide' },
    ])
      expect((await ask(team, team.editor, 'POST', '/ai/jobs', body)).status, String(body.kind)).toBe(400)

    const started = await ask(
      team,
      team.editor,
      'POST',
      '/ai/jobs',
      layeringBody(team, frameId, picture, { requester: FIRST, planAssetId: picture }),
    )
    expect(started).toMatchObject({ status: 201, json: { briefId: null } })
    const { job } = started.json as { job: string }
    expect(await left(db, team.workspace)).toBeLessThan(ALLOWANCE)
    const row = await jobRow(job)
    expect([row.kind, row.queue]).toEqual(['layering', QUEUE])
    expect(row.input).toMatchObject({
      brandId: team.brand,
      designId: team.design,
      requester: FIRST,
      size: 1024,
      frames: [{ frameId, pictureKey: await keyOf(team, picture) }],
    })
    expect(row.input).not.toHaveProperty('planKey')
    expect((await designAi(team)).frames.find((f) => f.frameId === frameId)).toMatchObject({
      jobId: job,
      callIndex: 1,
      state: 'layering',
    })

    // Busy frame -> 409; exhausted allowance -> 409 used-up.
    expect((await ask(team, team.editor, 'POST', '/ai/jobs', layeringBody(team, frameId, picture))).status).toBe(409)
    const empty = await addTeam({ allowance: 0n })
    const f2 = await arrivedFrame(empty)
    expect(
      await ask(empty, empty.editor, 'POST', '/ai/jobs', layeringBody(empty, f2.frameId, f2.picture)),
    ).toMatchObject({ status: 409, json: { refusal: 'used-up' } })
    expect(await jobCount(empty.workspace)).toBe(1)
  })

  it('tracks design work states, validates estimates, redacts failure details, and skips legacy image jobs in /me/ai/jobs', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const working = async () => DesignWorking.array().parse((await ask(team, team.editor, 'GET', '/ai/designs')).json)
    expect(await working()).toEqual([])

    const job = await start(team, layeringBody(team, frameId, picture))
    expect(await working()).toEqual([{ designId: team.design, work: 'running' }])
    await endJob(job, 'done')
    expect(await working()).toEqual([{ designId: team.design, work: 'finishing' }])

    // Estimates valid/invalid.
    const est = await ask(team, team.editor, 'GET', '/ai/estimate?action=round&mode=fast&sizes=1080x1080')
    expect(est.status).toBe(200)
    expect(AiEstimate.parse(est.json).seconds).toBe(61)
    for (const q of ['action=image', 'action=dance', 'action=resize&sizes=wide'])
      expect((await ask(team, team.editor, 'GET', `/ai/estimate?${q}`)).status).toBe(400)

    // Failed job clears /ai/designs, redacts internal vendor/model details, and /me/ai/jobs skips legacy image rows.
    const second = await addTeam()
    const f2 = await arrivedFrame(second)
    const failedJob = await start(second, layeringBody(second, f2.frameId, f2.picture))
    await makeCall(failedJob, 0, { fn: 'layer-plan', output: 'failed' })
    await endJob(failedJob, 'failed')
    expect(DesignWorking.array().parse((await ask(second, second.editor, 'GET', '/ai/designs')).json)).toEqual([])
    await db
      .update(aiJobs)
      .set({ error: 'openai refused layer-plan: gpt-6-luna is overloaded; no preset light-luna' })
      .where(eq(aiJobs.id, failedJob))
    await db.execute(
      sql`insert into ai_jobs (id, workspace_id, member_id, kind, state, input, ended_at)
          values (${newId()}, ${second.workspace}, ${second.editor}, 'image', 'done', ${JSON.stringify({ brandId: second.brand, words: 'Sunrise', ratio: 'wide' })}::jsonb, now())`,
    )

    const reads = [
      await ask(second, second.editor, 'GET', `/designs/${second.design}/ai`),
      await ask(second, second.editor, 'GET', '/ai/estimate?action=round&mode=precise&sizes=1080x1080'),
      await requestOf(aiApp, second.editor, 'GET', '/me/ai/jobs'),
    ]
    for (const answer of reads) {
      expect(answer.status).toBe(200)
      expect(JSON.stringify(answer.json)).not.toMatch(/openai|zenmux|openrouter|gpt-|seedream|terra|luna|light-|full-/i)
    }
    expect(DesignAi.parse(reads[0]?.json).jobs.find((j) => j.id === failedJob)).toMatchObject({
      state: 'failed',
      error: 'failed',
    })
    const mine = MyAiJob.array().parse(reads[2]?.json)
    expect(mine.find((j) => j.id === failedJob)).toMatchObject({
      kind: 'layering',
      designId: second.design,
      designName: 'Coffee',
      made: 0,
    })
    expect(mine.some((j) => (j.kind as string) === 'image')).toBe(false)
    expect((await requestOf(aiApp, second.reviewer, 'GET', '/me/ai/jobs')).json).toEqual([])
  })

  it('refuses a Reviewer every AI route (403) and an outsider of another workspace (404)', async () => {
    const { team, job, frame } = await startLayering()
    const routes: [string, string, unknown?][] = [
      ['POST', '/ai/jobs', layeringBody(team, frame, team.picture)],
      ['GET', '/ai/estimate?action=round'],
      ['GET', `/designs/${team.design}/ai`],
      ['POST', `/designs/${team.design}/ai/frames/f/written`, { jobId: job, callIndex: 1 }],
      ['POST', `/ai/jobs/${job}/claim`, { holder: 'tab-12345678' }],
      ['POST', `/ai/jobs/${job}/finished`, { holder: 'tab-12345678' }],
      ['GET', `/ai/jobs/${job}/files/0`],
    ]
    for (const [method, path, body] of routes) {
      expect((await ask(team, team.reviewer, method, path, body)).status, `${method} ${path}`).toBe(403)
      expect(
        (await requestOf(aiApp, 'b', method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)).status,
      ).toBe(404)
      expect(
        (await requestOf(aiApp, 'b', method, `/workspaces/${other.id}/brands/${team.brand}${path}`, body)).status,
      ).toBe(404)
    }
    expect(await jobCount(team.workspace)).toBe(2)
  })
})

describe('layering finish leases, files, and autosave versions', () => {
  it('enforces exclusive 2-min leases, requester early-claim, autosave version gating, file serving, and finish completion', async () => {
    // Requester can claim early while running; non-requester gets 409 before and after done.
    const early = await startLayering(FIRST)
    expect((await claim(early.team, early.job, SECOND)).status).toBe(409)
    expect(AiFinishLease.parse((await claim(early.team, early.job, FIRST)).json).holder).toBe(FIRST)
    await endJob(early.job, 'done')
    expect((await claim(early.team, early.job, SECOND)).status).toBe(409)
    expect((await claim(early.team, early.job, FIRST)).status).toBe(200)

    // Without requester: 409 before done, 404 for foreign brand/non-layering job, renewable 2-min lease, takeover on expiry.
    const { team, job, frame } = await startLayering()
    const stranger = await addTeam()
    expect((await claim(stranger, job, FIRST)).status).toBe(404)
    const { job: round } = await seedDesignRound(team)
    expect((await claim(team, round, FIRST)).status).toBe(404)

    const layers = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])]
    const keys = await Promise.all(layers.map((bytes) => storeOriginal(team, bytes)))
    await makeCall(job, 1, {
      fn: 'layer-split',
      output: { kind: 'layers', layers: keys.map((key) => ({ key, width: 512, height: 512 })), gpuSeconds: 17.5 },
    })
    expect((await claim(team, job, FIRST)).status).toBe(409)
    expect((await ask(team, team.editor, 'GET', `/ai/jobs/${job}/files/0`)).status).toBe(409)

    await endJob(job, 'done')

    // Split layer files served in order once done, 404 out of range.
    const filePath = `/workspaces/${team.workspace}/brands/${team.brand}/ai/jobs/${job}/files/1`
    const served = await aiApp.request(filePath, { headers: authorization(team.editor) })
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(layers[1])
    expect((await ask(team, team.editor, 'GET', `/ai/jobs/${job}/files/2`)).status).toBe(404)

    // Autosave version requires holding the lease; lease expires and transfers; finish marks editable and releases lease.
    const keep = (holder: string) => ask(team, team.editor, 'POST', `/ai/jobs/${job}/version`, { holder })
    expect((await keep(FIRST)).status).toBe(409)

    const leased = await claim(team, job, FIRST)
    expect(leased.status).toBe(200)
    const lease = AiFinishLease.parse(leased.json)
    expect(lease.holder).toBe(FIRST)
    expect(Date.parse(lease.until) - Date.now()).toBeGreaterThan(110_000)
    expect(Date.parse(lease.until) - Date.now()).toBeLessThanOrEqual(121_000)
    expect((await claim(team, job, SECOND)).status).toBe(409)
    expect((await keep(SECOND)).status).toBe(409)
    expect((await keep(FIRST)).status).toBe(204)
    const autos = await db.select().from(designVersions).where(eq(designVersions.designId, team.design))
    expect(autos).toMatchObject([{ kind: 'auto', savedBy: null }])

    // Lease expiry transfers claim to SECOND; FIRST is refused; SECOND finishes cleanly.
    await db
      .update(aiJobs)
      .set({ finishUntil: sql`now() - interval '1 second'` })
      .where(eq(aiJobs.id, job))
    expect(AiFinishLease.parse((await claim(team, job, SECOND)).json).holder).toBe(SECOND)
    expect((await claim(team, job, FIRST)).status).toBe(409)
    expect((await finished(team, job, FIRST)).status).toBe(409)
    expect((await finished(team, job, SECOND)).status).toBe(204)
    expect((await finished(team, job, FIRST)).status).toBe(204)
    expect((await designAi(team)).frames.find((f) => f.frameId === frame)?.state).toBe('editable')
    expect((await claim(team, job, SECOND)).status).toBe(409)
  })

  it('makes editable only frames whose layer-split succeeded, keeping failed splits arrived', async () => {
    const team = await addTeam()
    const { job: round, frames } = await seedDesignRound(team)
    const [first, second] = frames.map((f) => f.frameId)
    const pictures = [await addPicture(team), await addPicture(team)]
    for (const [n, frame] of [first, second].entries()) {
      await makeCall(round, n + 1, { output: madePicture(team, pictures[n] ?? '') })
      await ask(team, team.editor, 'POST', `/designs/${team.design}/ai/frames/${frame}/written`, {
        jobId: round,
        callIndex: n + 1,
      })
    }
    const job = await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [
        { frameId: first, pictureAssetId: pictures[0] },
        { frameId: second, pictureAssetId: pictures[1] },
      ],
    })
    await makeCall(job, 1, { fn: 'layer-split', output: { kind: 'layers', layers: [], gpuSeconds: 17.5 } })
    await makeCall(job, 3, { fn: 'layer-split', output: 'failed' })
    await endJob(job, 'done')

    expect((await designAi(team)).frames.find((f) => f.frameId === second)?.state).toBe('arrived')
    await claim(team, job, FIRST)
    expect((await finished(team, job, FIRST)).status).toBe(204)
    const after = (await designAi(team)).frames
    expect(after.find((f) => f.frameId === first)?.state).toBe('editable')
    expect(after.find((f) => f.frameId === second)?.state).toBe('arrived')
  })
})
