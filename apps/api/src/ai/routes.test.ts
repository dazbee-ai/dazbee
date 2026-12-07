// The design-side AI routes against Postgres and storage from Docker Compose, with a real pg-boss and the worker's
// part played by hand: layering starts, refusal of non-layering kinds, arrival marking, designs working, estimates,
// and /me/ai/jobs resilience to stored legacy image rows.
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { left } from '@dazbee/ai'
import { aiJobs, newId } from '@dazbee/db'
import { AiEstimate, DesignAi, DesignWorking, MyAiJob } from '@dazbee/schema'

import { db, other, requestOf } from '../test-api.ts'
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
  type Team,
} from './test-ai-api.ts'

const layeringBody = (team: Team, frameId: string, pictureAssetId: string, extra: Record<string, unknown> = {}) => ({
  kind: 'layering',
  designId: team.design,
  frames: [{ frameId, pictureAssetId }],
  ...extra,
})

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

describe('POST /brands/:b/ai/jobs', () => {
  it('starts layering on arrived frames (holding allowance, using layerSize, dropping unknown fields) and refuses bad/busy/non-layering requests', async () => {
    const team = await addTeam({ layerSize: 1024 })
    const { frameId, picture } = await arrivedFrame(team)
    const svg = await addPicture(team, 'image/svg+xml')

    // Invalid frame, SVG picture, and every non-layering kind are refused.
    expect(
      (await ask(team, team.editor, 'POST', '/ai/jobs', layeringBody(team, 'not-an-ai-frame', picture))).status,
    ).toBe(404)
    expect((await ask(team, team.editor, 'POST', '/ai/jobs', layeringBody(team, frameId, svg))).status).toBe(400)
    const frames = fourFrames()
    const refusedKinds = [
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
    ]
    for (const body of refusedKinds)
      expect((await ask(team, team.editor, 'POST', '/ai/jobs', body)).status, String(body.kind)).toBe(400)

    const started = await ask(
      team,
      team.editor,
      'POST',
      '/ai/jobs',
      layeringBody(team, frameId, picture, { requester: 'tab-first-1234', planAssetId: picture }),
    )
    expect(started).toMatchObject({ status: 201, json: { briefId: null } })
    const { job } = started.json as { job: string }
    expect(await left(db, team.workspace)).toBeLessThan(ALLOWANCE)
    const row = await jobRow(job)
    expect([row.kind, row.queue]).toEqual(['layering', QUEUE])
    expect(row.input).toMatchObject({
      brandId: team.brand,
      designId: team.design,
      requester: 'tab-first-1234',
      size: 1024,
      frames: [{ frameId, pictureKey: await keyOf(team, picture) }],
    })
    expect(row.input).not.toHaveProperty('planKey')
    expect((await designAi(team)).frames.find((f) => f.frameId === frameId)).toMatchObject({
      jobId: job,
      callIndex: 1,
      state: 'layering',
    })

    // Already-working frame returns 409; used-up workspace returns 409 used-up.
    expect((await ask(team, team.editor, 'POST', '/ai/jobs', layeringBody(team, frameId, picture))).status).toBe(409)
    const empty = await addTeam({ allowance: 0n })
    const f2 = await arrivedFrame(empty)
    expect(
      await ask(empty, empty.editor, 'POST', '/ai/jobs', layeringBody(empty, f2.frameId, f2.picture)),
    ).toMatchObject({
      status: 409,
      json: { refusal: 'used-up' },
    })
    expect(await jobCount(empty.workspace)).toBe(1)
  })
})

describe('GET /brands/:b/ai/designs & /ai/estimate', () => {
  it('tracks running/finishing/failed design work and estimates valid actions while refusing invalid ones', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const read = async () => DesignWorking.array().parse((await ask(team, team.editor, 'GET', '/ai/designs')).json)
    expect(await read()).toEqual([])

    const layering = await start(team, layeringBody(team, frameId, picture))
    expect(await read()).toEqual([{ designId: team.design, work: 'running' }])
    await endJob(layering, 'done')
    expect(await read()).toEqual([{ designId: team.design, work: 'finishing' }])

    const second = await addTeam()
    const f2 = await arrivedFrame(second)
    await endJob(await start(second, layeringBody(second, f2.frameId, f2.picture)), 'failed')
    expect(DesignWorking.array().parse((await ask(second, second.editor, 'GET', '/ai/designs')).json)).toEqual([])

    const est = await ask(team, team.editor, 'GET', '/ai/estimate?action=round&mode=fast&sizes=1080x1080')
    expect(est.status).toBe(200)
    expect(AiEstimate.parse(est.json).seconds).toBe(38)
    for (const q of ['action=image', 'action=dance', 'action=resize&sizes=wide'])
      expect((await ask(team, team.editor, 'GET', `/ai/estimate?${q}`)).status).toBe(400)
  })
})

describe('AI visibility, /me/ai/jobs legacy resilience, and route authorization', () => {
  it('redacts internal vendor/model details on failure and skips stored legacy image rows in /me/ai/jobs', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const job = await start(team, layeringBody(team, frameId, picture))
    await makeCall(job, 0, { fn: 'layer-plan', output: 'failed' })
    await endJob(job, 'failed')
    await db
      .update(aiJobs)
      .set({ error: 'openai refused layer-plan: gpt-6-luna is overloaded; no preset light-luna' })
      .where(eq(aiJobs.id, job))
    await db.execute(
      sql`insert into ai_jobs (id, workspace_id, member_id, kind, state, input, ended_at)
          values (${newId()}, ${team.workspace}, ${team.editor}, 'image', 'done', ${JSON.stringify({ brandId: team.brand, words: 'Sunrise', ratio: 'wide' })}::jsonb, now())`,
    )

    const reads = [
      await ask(team, team.editor, 'GET', `/designs/${team.design}/ai`),
      await ask(team, team.editor, 'GET', '/ai/estimate?action=round&mode=precise&sizes=1080x1080'),
      await requestOf(aiApp, team.editor, 'GET', '/me/ai/jobs'),
    ]
    for (const answer of reads) {
      expect(answer.status).toBe(200)
      expect(JSON.stringify(answer.json)).not.toMatch(/openai|zenmux|openrouter|gpt-|seedream|terra|luna|light-|full-/i)
    }
    expect(DesignAi.parse(reads[0]?.json).jobs.find((j) => j.id === job)).toMatchObject({
      state: 'failed',
      error: 'failed',
    })
    const mine = MyAiJob.array().parse(reads[2]?.json)
    expect(mine.find((j) => j.id === job)).toMatchObject({
      kind: 'layering',
      designId: team.design,
      designName: 'Coffee',
      made: 0,
    })
    expect(mine.some((j) => (j.kind as string) === 'image')).toBe(false)
    expect((await requestOf(aiApp, team.reviewer, 'GET', '/me/ai/jobs')).json).toEqual([])
  })

  it('refuses a Reviewer every AI route (403) and an outsider of another workspace (404)', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const job = await start(team, layeringBody(team, frameId, picture))
    const routes: [string, string, unknown?][] = [
      ['POST', '/ai/jobs', layeringBody(team, frameId, picture)],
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
