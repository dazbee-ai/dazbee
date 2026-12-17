// Which board rounds the two planners plan: a round, and the chat's Make 4, for a brand whose kit has a look
// switched on, unless the brief turns its kit off; against Postgres from Docker Compose.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { brandKits, newId } from '@dazbee/db'
import {
  BoardChatSummary,
  type BrandLooks,
  type ChatRouterAnswer,
  OpenedBoard,
  RoundInput,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import { createApp } from '../app.ts'
import type { ChatTextRunner } from '../boards/chat-runner.ts'
import { appSettings, db, requestOf } from '../test-api.ts'
import { addTeam, jobRow, scanSettings, type Team } from './test-ai-api.ts'

/** A kit's looks the brand kit lab built for The Whole Truth, as stored. */
const LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

/** The app, with a chat that always makes four takes. */
function appWithMake4() {
  const answer: ChatRouterAnswer = {
    tool: 'make_takes',
    reply: 'Making 4 takes now.',
    brief: '',
    targetTakeId: '',
    sizes: [],
    clarificationOptions: [],
    nextSteps: [],
  }
  const runner: ChatTextRunner = async () => ({ jobId: newId(), text: JSON.stringify(answer), json: answer })
  return createApp({ ...appSettings, boss: scanSettings.boss, flowQueue: scanSettings.queue, chatCall: runner })
}

function askBrand(app: ReturnType<typeof createApp>, team: Team, method: string, path: string, body?: unknown) {
  return requestOf(app, team.editor, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
}

/** Gives the team's brand a kit with `looks`. */
async function kitWith(team: Team, looks: BrandLooks) {
  await db
    .insert(brandKits)
    .values({ workspaceId: team.workspace, brandId: team.brand, looks })
    .onConflictDoUpdate({ target: brandKits.brandId, set: { looks } })
}

/** Starts a round on a new board of the team's brand with `change` to its brief; the round's input. */
async function startRound(app: ReturnType<typeof createApp>, team: Team, change: Record<string, unknown> = {}) {
  const board = OpenedBoard.parse((await askBrand(app, team, 'POST', '/boards', { name: 'Round' })).json)
  const started = await askBrand(app, team, 'POST', `/boards/${board.id}/ai/jobs`, {
    kind: 'round',
    sectionId: newId(),
    takeIds: [newId(), newId(), newId(), newId()],
    words: 'Snacks for the school tiffin',
    pictures: [],
    size: { width: 1080, height: 1080 },
    ...change,
  })
  expect(started.status).toBe(201)
  return RoundInput.parse((await jobRow((started.json as { job: string }).job)).input)
}

describe('a board round for a brand whose kit has looks', () => {
  it('is planned by the two planners while a look is on, and by the round plan with the kit off or every look off', async () => {
    const team = await addTeam()
    const app = appWithMake4()
    expect((await startRound(app, team)).looks).toBeUndefined()

    await kitWith(team, LOOKS)
    expect((await startRound(app, team)).looks).toBe(true)
    expect((await startRound(app, team, { kit: null })).looks).toBeUndefined()

    await kitWith(team, { ...LOOKS, off: LOOKS.looks.map((look) => look.id) })
    expect((await startRound(app, team)).looks).toBeUndefined()
  })

  it('plans the chat’s Make 4 with the two planners too', async () => {
    const team = await addTeam()
    await kitWith(team, LOOKS)
    const app = appWithMake4()
    const board = OpenedBoard.parse((await askBrand(app, team, 'POST', '/boards', { name: 'Chat' })).json)
    const chat = BoardChatSummary.parse((await askBrand(app, team, 'POST', `/boards/${board.id}/chats`, {})).json)
    const sent = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: 'Make 4 ads for the whole brand, for the school tiffin',
    })
    expect(sent.status).toBe(201)
    const job = SendBoardChatMessageResponse.parse(sent.json).assistantMessage.payload.job
    if (!job) throw new Error('no job')
    expect(RoundInput.parse((await jobRow(job.jobId)).input).looks).toBe(true)
  })
})
