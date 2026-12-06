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

async function designAi(team: Team): Promise<DesignAi> {
  const read = await ask(team, team.editor, 'GET', `/designs/${team.design}/ai`)
  expect(read.status).toBe(200)
  return DesignAi.parse(read.json)
}

/** Seeds an arrived AI frame on `team.design` ready to be made editable. */
async function arrivedFrame(team: Team): Promise<{ frameId: string; picture: string; roundJob: string }> {
  const { job, frames } = await seedDesignRound(team)
  const picture = await addPicture(team)
  const frameId = frames[0]?.frameId ?? ''
  await makeCall(job, 1, { output: madePicture(team, picture) })
  const written = await ask(team, team.editor, 'POST', `/designs/${team.design}/ai/frames/${frameId}/written`, {
    jobId: job,
    callIndex: 1,
  })
  expect(written.status).toBe(204)
  await endJob(job, 'done')
  return { frameId, picture, roundJob: job }
}

describe('POST /brands/:b/ai/jobs', () => {
  it('starts a layering job on arrived AI frames, holding allowance and using the workspace layer size', async () => {
    const team = await addTeam({ layerSize: 1024 })
    const { frameId, picture } = await arrivedFrame(team)

    const started = await ask(team, team.editor, 'POST', '/ai/jobs', {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
      requester: 'tab-first-1234',
    })
    expect(started).toMatchObject({ status: 201, json: { briefId: null } })
    const { job } = started.json as { job: string }
    expect(await left(db, team.workspace)).toBeLessThan(ALLOWANCE)

    const row = await jobRow(job)
    expect(row.kind).toBe('layering')
    expect(row.queue).toBe(QUEUE)
    expect(row.input).toMatchObject({
      brandId: team.brand,
      designId: team.design,
      requester: 'tab-first-1234',
      size: 1024,
      frames: [{ frameId, pictureKey: await keyOf(team, picture) }],
    })
    const read = await designAi(team)
    expect(read.frames.find((f) => f.frameId === frameId)).toMatchObject({
      jobId: job,
      callIndex: 1,
      state: 'layering',
    })
  })

  it('refuses every non-layering job kind on a design, writing nothing', async () => {
    const team = await addTeam()
    const frames = fourFrames()
    const refusedBodies = [
      {
        kind: 'round',
        designId: team.design,
        sectionId: `sec-${newId()}`,
        frames,
        words: 'Coffee sale',
        pictures: [team.picture],
        size: { width: 1080, height: 1080 },
        mode: 'fast',
      },
      {
        kind: 'more-like-this',
        designId: team.design,
        sectionId: `sec-${newId()}`,
        frames,
        words: 'Coffee sale',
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
        message: 'Bigger headline',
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
      { kind: 'image', words: 'A sunrise over hills', ratio: 'wide' },
    ]
    for (const body of refusedBodies) {
      expect((await ask(team, team.editor, 'POST', '/ai/jobs', body)).status, String(body.kind)).toBe(400)
    }
    expect(await jobCount(team.workspace)).toBe(0)
  })

  it('refuses a used-up workspace with used-up, writing nothing', async () => {
    const team = await addTeam({ allowance: 0n })
    const { frameId, picture } = await arrivedFrame(team)
    const refused = await ask(team, team.editor, 'POST', '/ai/jobs', {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
    })
    expect(refused).toMatchObject({ status: 409, json: { refusal: 'used-up' } })
    expect(await jobCount(team.workspace)).toBe(1)
  })

  it('refuses a frame that is not an AI frame, is already working, or uses an SVG picture', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const svg = await addPicture(team, 'image/svg+xml')
    expect(
      (
        await ask(team, team.editor, 'POST', '/ai/jobs', {
          kind: 'layering',
          designId: team.design,
          frames: [{ frameId: 'not-an-ai-frame', pictureAssetId: picture }],
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await ask(team, team.editor, 'POST', '/ai/jobs', {
          kind: 'layering',
          designId: team.design,
          frames: [{ frameId, pictureAssetId: svg }],
        })
      ).status,
    ).toBe(400)
    await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
    })
    expect(
      (
        await ask(team, team.editor, 'POST', '/ai/jobs', {
          kind: 'layering',
          designId: team.design,
          frames: [{ frameId, pictureAssetId: picture }],
        })
      ).status,
    ).toBe(409)
  })

  it('drops any unrecognised fields such as planAssetId on a layering start', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const job = await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
      planAssetId: picture,
    })
    expect((await jobRow(job)).input).not.toHaveProperty('planKey')
  })
})

describe('GET /brands/:b/ai/designs', () => {
  it('marks a design running while layering runs, finishing once done, and nothing once failed', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const read = async () => DesignWorking.array().parse((await ask(team, team.editor, 'GET', '/ai/designs')).json)
    expect(await read()).toEqual([])

    const layering = await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
    })
    expect(await read()).toEqual([{ designId: team.design, work: 'running' }])
    await endJob(layering, 'done')
    expect(await read()).toEqual([{ designId: team.design, work: 'finishing' }])

    const second = await addTeam()
    const frame2 = await arrivedFrame(second)
    const failed = await start(second, {
      kind: 'layering',
      designId: second.design,
      frames: [{ frameId: frame2.frameId, pictureAssetId: frame2.picture }],
    })
    await endJob(failed, 'failed')
    expect(DesignWorking.array().parse((await ask(second, second.editor, 'GET', '/ai/designs')).json)).toEqual([])
  })
})

describe('GET /brands/:b/ai/estimate', () => {
  it('gives an action’s share and seconds, and refuses removed or unknown actions', async () => {
    const team = await addTeam()
    const read = await ask(team, team.editor, 'GET', '/ai/estimate?action=round&mode=fast&sizes=1080x1080')
    expect(read.status).toBe(200)
    expect(AiEstimate.parse(read.json).seconds).toBe(10 + 28)
    expect((await ask(team, team.editor, 'GET', '/ai/estimate?action=image')).status).toBe(400)
    expect((await ask(team, team.editor, 'GET', '/ai/estimate?action=dance')).status).toBe(400)
    expect((await ask(team, team.editor, 'GET', '/ai/estimate?action=resize&sizes=wide')).status).toBe(400)
  })
})

describe('what a workspace reads of its AI', () => {
  it('names no model, seller or preset, whatever a job failed with', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const job = await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
    })
    await makeCall(job, 0, { fn: 'layer-plan', output: 'failed' })
    await endJob(job, 'failed')
    await db
      .update(aiJobs)
      .set({
        error:
          'openai refused layer-plan: gpt-6-luna is overloaded; the AI function layer-plan has no preset light-luna',
      })
      .where(eq(aiJobs.id, job))
    const read = [
      await ask(team, team.editor, 'GET', `/designs/${team.design}/ai`),
      await ask(team, team.editor, 'GET', '/ai/estimate?action=round&mode=precise&sizes=1080x1080'),
      await requestOf(aiApp, team.editor, 'GET', '/me/ai/jobs'),
    ]
    for (const answer of read) {
      expect(answer.status).toBe(200)
      expect(JSON.stringify(answer.json)).not.toMatch(/openai|zenmux|openrouter|gpt-|seedream|terra|luna|light-|full-/i)
    }
    const { jobs } = DesignAi.parse(read[0]?.json)
    expect(jobs.find((each) => each.id === job)).toMatchObject({ state: 'failed', error: 'failed' })
  })
})

describe('GET /me/ai/jobs', () => {
  it('gives the person’s running jobs with their design’s name, and skips stored legacy image rows without error', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const job = await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
    })
    // A stored row of the removed `image` kind, as older databases still hold.
    const legacyId = newId()
    await db.execute(
      sql`insert into ai_jobs (id, workspace_id, member_id, kind, state, input, ended_at)
          values (${legacyId}, ${team.workspace}, ${team.editor}, 'image', 'done', ${JSON.stringify({ brandId: team.brand, words: 'A sunrise over hills', ratio: 'wide' })}::jsonb, now())`,
    )

    const response = await requestOf(aiApp, team.editor, 'GET', '/me/ai/jobs')
    expect(response.status).toBe(200)
    const mine = MyAiJob.array().parse(response.json)
    expect(mine.find((each) => each.id === job)).toMatchObject({
      id: job,
      kind: 'layering',
      designId: team.design,
      designName: 'Coffee',
      made: 0,
    })
    expect(mine.some((each) => (each.kind as string) === 'image')).toBe(false)
    expect((await requestOf(aiApp, team.reviewer, 'GET', '/me/ai/jobs')).json).toEqual([])
  })
})

describe('who may use the AI routes', () => {
  it('refuses a Reviewer every AI route, and answers an Editor of another workspace 404', async () => {
    const team = await addTeam()
    const { frameId, picture } = await arrivedFrame(team)
    const job = await start(team, {
      kind: 'layering',
      designId: team.design,
      frames: [{ frameId, pictureAssetId: picture }],
    })
    const routes: [string, string, unknown?][] = [
      ['POST', '/ai/jobs', { kind: 'layering', designId: team.design, frames: [{ frameId, pictureAssetId: picture }] }],
      ['GET', '/ai/estimate?action=round'],
      ['GET', `/designs/${team.design}/ai`],
      ['POST', `/designs/${team.design}/ai/frames/f/written`, { jobId: job, callIndex: 1 }],
      ['POST', `/ai/jobs/${job}/claim`, { holder: 'tab-12345678' }],
      ['POST', `/ai/jobs/${job}/finished`, { holder: 'tab-12345678' }],
      ['GET', `/ai/jobs/${job}/files/0`],
    ]
    for (const [method, path, body] of routes) {
      expect((await ask(team, team.reviewer, method, path, body)).status, `${method} ${path}`).toBe(403)
      const outsider = await requestOf(
        aiApp,
        'b',
        method,
        `/workspaces/${team.workspace}/brands/${team.brand}${path}`,
        body,
      )
      expect(outsider.status, `${method} ${path}`).toBe(404)
      const ownBrand = await requestOf(aiApp, 'b', method, `/workspaces/${other.id}/brands/${team.brand}${path}`, body)
      expect(ownBrand.status, `${method} ${path}`).toBe(404)
    }
    expect(await jobCount(team.workspace)).toBe(2)
  })
})
