// Board chat routes, tools, Ideas & project brief context (#489/#490), and product picking/line
// disambiguation (#492) against Postgres from Docker Compose.
import { readFileSync } from 'node:fs'

import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { ensureQueue } from '@dazbee/ai'
import { aiJobs, boardChatMessages, boardChats, brandKits, feedRows, feeds, newId } from '@dazbee/db'
import {
  AiJobRefused,
  BoardChatDetail,
  BoardChatListResponse,
  BoardChatMessagePayload,
  BoardChatMessageView,
  BoardChatSummary,
  type BrandLooks,
  type ChatRouterAnswer,
  CLARIFICATION_OPTION_MAX,
  type IdeaAngle,
  type IdeasAnswer,
  kitSummary,
  MAX_CLARIFICATION_OPTIONS,
  OpenedBoard,
  ProjectSummary,
  RoundInput,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import type { Starter } from '../ai/start-job.ts'
import { addPicture, addTeam, jobCount, jobRow, scanSettings, type Team } from '../ai/test-ai-api.ts'
import { createApp } from '../app.ts'
import { addPerson, appSettings, db, requestOf } from '../test-api.ts'
import { type ChatTextCall, type ChatTextRunner, meteredTextRunner } from './chat-runner.ts'
import { type ChatToolDeps, executeChatTool } from './chat-tools.ts'

const BASE_LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

const ANGLES: IdeaAngle[] = [
  {
    id: '1',
    title: 'The cold gift',
    audience: 'Team leads choosing Diwali gifts',
    pain: 'Everyone sends the same forgettable mithai box',
    hook: 'The Diwali gift that actually stays on their desk.',
    offer: 'Corporate 6-pack boxes ready to ship',
  },
  ...(['2', '3', '4', '5', '6'] as const).map((id) => ({
    id,
    title: `Angle ${id}`,
    audience: 'Busy buyers',
    pain: 'Generic gifts',
    hook: `Hook ${id}`,
    offer: '',
  })),
]

const chatApp = (chatCall: ChatTextRunner | null) =>
  createApp({ ...appSettings, boss: scanSettings.boss, flowQueue: scanSettings.queue, chatCall })

const askChat = (
  app: ReturnType<typeof createApp>,
  team: Team,
  as: string,
  method: string,
  path: string,
  body?: unknown,
) => requestOf(app, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)

async function createBoard(app: ReturnType<typeof createApp>, team: Team, name: string, pictures = {}) {
  const res = await askChat(app, team, team.editor, 'POST', '/boards', {
    name,
    content: { sections: {}, pictures, notes: {}, connectors: {}, comments: {} },
  })
  expect(res.status).toBe(201)
  return OpenedBoard.parse(res.json)
}

const createChat = async (
  app: ReturnType<typeof createApp>,
  team: Team,
  boardId: string,
  body: Record<string, unknown> = {},
) => BoardChatSummary.parse((await askChat(app, team, team.editor, 'POST', `/boards/${boardId}/chats`, body)).json)

const sendMsg = async (
  app: ReturnType<typeof createApp>,
  team: Team,
  boardId: string,
  chatId: string,
  body: Record<string, unknown>,
) =>
  SendBoardChatMessageResponse.parse(
    (await askChat(app, team, team.editor, 'POST', `/boards/${boardId}/chats/${chatId}/messages`, body)).json,
  )

function baseAnswer(overrides: Partial<ChatRouterAnswer> & Pick<ChatRouterAnswer, 'tool'>): ChatRouterAnswer {
  return {
    reply: 'On it.',
    brief: '',
    targetTakeId: '',
    sizes: [],
    clarificationOptions: [],
    nextSteps: [{ label: 'Get 6 ideas', tool: 'write_ideas', prompt: 'Give me 6 ideas' }],
    ...overrides,
  }
}

describe('board chat routes & tools', () => {
  it('enforces workspace/brand isolation, multi-user visibility, Reviewer 403 guards, history, logs, and cascade delete', async () => {
    const [teamA, teamB] = [await addTeam(), await addTeam()]
    const teammate = await addPerson([[teamA.workspace, 'editor']])
    const ans = baseAnswer({ tool: 'answer_brand', reply: 'Harbour Coffee is warm and craft-focused.' })
    const app = chatApp(async () => ({ jobId: newId(), text: JSON.stringify(ans), json: ans }))

    const [boardA, boardB] = [
      await createBoard(app, teamA, 'Launch Board'),
      await createBoard(app, teamB, 'Other Brand Board'),
    ]
    expect(
      BoardChatListResponse.parse((await askChat(app, teamA, teamA.editor, 'GET', `/boards/${boardA.id}/chats`)).json),
    ).toEqual({ chats: [], activeChat: null })

    const chat1 = await createChat(app, teamA, boardA.id)
    expect(chat1.title).toBe('New chat')

    for (const [path, body] of [
      [`/boards/${boardA.id}/chats`, {}],
      [`/boards/${boardA.id}/chats/${chat1.id}/messages`, { text: 'Hi' }],
      [`/boards/${boardA.id}/chats/${chat1.id}/logs`, { action: 'put_on_board', text: 'Clicked' }],
      [`/boards/${boardA.id}/chats/seed-home`, { words: 'Brief', jobId: 'job-1', sectionId: 's1', takeIds: ['t1'] }],
    ] as const) {
      expect((await askChat(app, teamA, teamA.reviewer, 'POST', path, body)).status).toBe(403)
    }

    const sent = await sendMsg(app, teamA, boardA.id, chat1.id, { text: 'What is our brand voice?' })
    expect(sent.chat.title).not.toBe('New chat')
    expect(sent.assistantMessage.payload.tool).toBe('answer_brand')

    expect(
      BoardChatListResponse.parse((await askChat(app, teamA, teammate.as, 'GET', `/boards/${boardA.id}/chats`)).json)
        .activeChat?.messages,
    ).toHaveLength(2)
    expect(
      BoardChatDetail.parse(
        (await askChat(app, teamA, teamA.reviewer, 'GET', `/boards/${boardA.id}/chats/${chat1.id}`)).json,
      ).messages,
    ).toHaveLength(2)
    expect((await askChat(app, teamB, teamB.editor, 'GET', `/boards/${boardA.id}/chats`)).status).toBe(404)
    expect((await askChat(app, teamB, teamB.editor, 'GET', `/boards/${boardB.id}/chats/${chat1.id}`)).status).toBe(404)

    const logged = BoardChatMessageView.parse(
      (
        await askChat(app, teamA, teammate.as, 'POST', `/boards/${boardA.id}/chats/${chat1.id}/logs`, {
          action: 'put_on_board',
          text: 'You put "The cold gift" on the board',
          meta: { ideaTitle: 'The cold gift' },
        })
      ).json,
    )
    expect([logged.role, logged.payload.logAction]).toEqual(['log', 'put_on_board'])

    const chat2 = await createChat(app, teamA, boardA.id, { title: 'Second round' })
    expect(
      BoardChatListResponse.parse(
        (await askChat(app, teamA, teamA.editor, 'GET', `/boards/${boardA.id}/chats`)).json,
      ).chats.map((c) => c.id),
    ).toEqual([chat2.id, chat1.id])

    expect((await askChat(app, teamA, teamA.editor, 'DELETE', `/boards/${boardA.id}`)).status).toBe(204)
    expect(await db.select().from(boardChats).where(eq(boardChats.boardId, boardA.id))).toHaveLength(0)
    expect(await db.select().from(boardChatMessages).where(eq(boardChatMessages.chatId, chat1.id))).toHaveLength(0)
  })

  it('executes picture tools immediately, enforces Home seed ownership & atomic allowance refusals, and meters calls via meteredTextRunner', async () => {
    const [team, otherTeam] = [await addTeam(), await addTeam()]
    let nextAnswer = baseAnswer({
      tool: 'make_takes',
      reply: 'Making 4.',
      brief: 'Diwali gifting ads 20% off cold brew',
    })
    const app = chatApp(async () => ({ jobId: newId(), text: JSON.stringify(nextAnswer), json: nextAnswer }))

    const readyTakeId = 'take-ready-1'
    const board = await createBoard(app, team, 'Campaign Board', {
      [readyTakeId]: {
        name: 'Take 1',
        x: 0,
        y: 0,
        width: 1080,
        height: 1080,
        order: 'a0',
        assetId: team.picture,
        ai: { state: 'ready', versions: [{ assetId: team.picture, createdAt: new Date().toISOString() }] },
      },
    })

    expect(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/seed-home`, {
          words: 'Unknown',
          jobId: 'no-such-job',
          sectionId: 'sec-1',
          takeIds: ['ht1'],
        })
      ).status,
    ).toBe(404)
    const startedRound = await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec-home-1',
      takeIds: ['ht1', 'ht2', 'ht3', 'ht4'],
      words: 'Summer iced coffee launch',
      pictures: [],
      size: { width: 1080, height: 1080 },
    })
    const homeJobId = (startedRound.json as { job: string }).job
    const otherBoard = await createBoard(app, otherTeam, 'Other')
    expect(
      (
        await askChat(app, otherTeam, otherTeam.editor, 'POST', `/boards/${otherBoard.id}/chats/seed-home`, {
          words: 'Spoof',
          jobId: homeJobId,
          sectionId: 'sec-x',
          takeIds: ['x1'],
        })
      ).status,
    ).toBe(404)

    const seeded = BoardChatDetail.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/seed-home`, {
          words: 'Summer iced coffee launch',
          jobId: homeJobId,
          sectionId: 'sec-home-1',
          takeIds: ['ht1', 'ht2', 'ht3', 'ht4'],
        })
      ).json,
    )
    expect(seeded.messages[1]?.payload.job?.jobId).toBe(homeJobId)
    const chatId = seeded.chat.id
    const jobsBefore = await jobCount(team.workspace)

    expect(
      (await sendMsg(app, team, board.id, chatId, { text: 'Make 4 ads' })).assistantMessage.payload.job?.kind,
    ).toBe('round')
    expect(await jobCount(team.workspace)).toBe(jobsBefore + 1)

    nextAnswer = baseAnswer({ tool: 'more_like_this', brief: 'Warm tone', targetTakeId: readyTakeId })
    expect(
      (await sendMsg(app, team, board.id, chatId, { text: 'More like Take 1' })).assistantMessage.payload.job?.kind,
    ).toBe('more-like-this')

    nextAnswer = baseAnswer({
      tool: 'other_sizes',
      targetTakeId: readyTakeId,
      sizes: [{ width: 1080, height: 1920, label: 'Story' }],
    })
    expect(
      (await sendMsg(app, team, board.id, chatId, { text: 'Story size' })).assistantMessage.payload.job?.kind,
    ).toBe('resize')

    nextAnswer = baseAnswer({ tool: 'other_sizes', targetTakeId: readyTakeId, sizes: [] })
    expect((await sendMsg(app, team, board.id, chatId, { text: 'Other sizes' })).assistantMessage.payload.tool).toBe(
      'ask_clarification',
    )

    nextAnswer = baseAnswer({ tool: 'refine_take', brief: 'Warm linen', targetTakeId: readyTakeId })
    expect(
      (
        await sendMsg(app, team, board.id, chatId, {
          text: 'Swap table',
          context: [{ kind: 'marks', takeId: readyTakeId, marksAssetId: team.picture, label: 'Painted area' }],
        })
      ).assistantMessage.payload.job?.kind,
    ).toBe('refine')

    const emptyTeam = await addTeam({ allowance: 0n })
    const emptyAns = baseAnswer({ tool: 'make_takes', brief: 'Cold brew' })
    const emptyApp = chatApp(async () => ({ jobId: newId(), text: JSON.stringify(emptyAns), json: emptyAns }))
    const emptyBoard = await createBoard(emptyApp, emptyTeam, 'Empty')
    const emptyChat = await createChat(emptyApp, emptyTeam, emptyBoard.id)
    const refused = await askChat(
      emptyApp,
      emptyTeam,
      emptyTeam.editor,
      'POST',
      `/boards/${emptyBoard.id}/chats/${emptyChat.id}/messages`,
      { text: 'Make 4 ads' },
    )
    expect([refused.status, AiJobRefused.parse(refused.json).refusal]).toEqual([409, 'used-up'])
    expect(
      BoardChatDetail.parse(
        (await askChat(emptyApp, emptyTeam, emptyTeam.editor, 'GET', `/boards/${emptyBoard.id}/chats/${emptyChat.id}`))
          .json,
      ).messages,
    ).toHaveLength(0)

    const meteredTeam = await addTeam()
    const editor = await addPerson([[meteredTeam.workspace, 'editor']])
    const callsQueue = `ai-calls-${newId()}`
    await ensureQueue(scanSettings.boss, callsQueue)
    const runner = meteredTextRunner({ db, boss: scanSettings.boss, queue: callsQueue })
    if (!runner) throw new Error('expected meteredTextRunner')
    const expected = baseAnswer({ tool: 'answer_brand', reply: 'Metered answer OK.' })
    const runPromise = runner({
      workspace: meteredTeam.workspace,
      member: editor.id,
      fn: 'chat-router',
      input: { kind: 'text', instructions: 'Route', prompt: 'Hello', pictures: [] },
    })
    for (let i = 0; i < 40; i++) {
      const [row] = await db.select().from(aiJobs).where(eq(aiJobs.workspaceId, meteredTeam.workspace))
      if (row) {
        await db
          .update(aiJobs)
          .set({
            state: 'done',
            output: { outputs: [{ kind: 'text', text: JSON.stringify(expected), json: expected }] },
            endedAt: new Date(),
          })
          .where(eq(aiJobs.id, row.id))
        break
      }
      await new Promise((r) => setTimeout(r, 50))
    }
    expect((await runPromise).json).toEqual(expected)
  })

  it('injects project brief text into rounds and Ideas without auto-attaching files, and carries chosen angle into RoundInput (#490)', async () => {
    const team = await addTeam()
    const briefAttachment = await addPicture(team)
    const calls: ChatTextCall[] = []
    const runner: ChatTextRunner = async (call) => {
      calls.push(call)
      const out =
        call.fn === 'chat-router'
          ? baseAnswer({
              tool: 'write_ideas',
              reply: 'Writing 6 angles.',
              brief: 'Diwali gifting angles',
              nextSteps: [],
            })
          : ({ angles: ANGLES, note: 'Six angles.' } satisfies IdeasAnswer)
      return { jobId: newId(), text: JSON.stringify(out), json: out }
    }
    const app = chatApp(runner)

    const project = ProjectSummary.parse(
      (
        await askChat(app, team, team.editor, 'POST', '/projects', {
          name: 'Diwali Gifting Push',
          brief: 'Corporate 6-pack boxes for Diwali gifting. Highlight smooth 18-hour steep.',
          attachmentAssetIds: [briefAttachment],
        })
      ).json,
    )
    const board = OpenedBoard.parse(
      (await askChat(app, team, team.editor, 'GET', `/projects/${project.id}/board`)).json,
    )

    const directRes = await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: newId(),
      takeIds: [newId(), newId(), newId(), newId()],
      words: 'Launch ads for our Diwali boxes',
      pictures: [],
      size: { width: 1080, height: 1080 },
    })
    const directInput = RoundInput.parse((await jobRow((directRes.json as { job: string }).job)).input)
    expect(directInput.projectBrief).toContain('Corporate 6-pack boxes for Diwali gifting')
    expect(directInput.pictures).toEqual([])

    const chat = await createChat(app, team, board.id)
    const briefIdeas = await sendMsg(app, team, board.id, chat.id, {
      text: 'Ideas from this project brief',
      directAction: { kind: 'write_ideas', words: '' },
    })
    expect(briefIdeas.assistantMessage.payload.ideas).toHaveLength(6)
    expect(briefIdeas.assistantMessage.payload.readSources).toContain('project brief "Diwali Gifting Push"')
    const ideasCall = calls.find((c) => c.fn === 'ideas')
    expect(ideasCall?.input.prompt).toContain('Corporate 6-pack boxes for Diwali gifting')
    expect(ideasCall?.input.pictures).toEqual([])

    const chosenAngle = ANGLES[0]
    if (!chosenAngle) throw new Error('expected angle')
    const fromIdea = await sendMsg(app, team, board.id, chat.id, {
      text: `Make 4 takes for "${chosenAngle.title}"`,
      size: { width: 1080, height: 1350 },
      directAction: { kind: 'make_takes', words: chosenAngle.title, angle: chosenAngle },
    })
    const ideaJobId = fromIdea.assistantMessage.payload.job?.jobId
    if (!ideaJobId) throw new Error('expected jobId')
    const ideaRoundInput = RoundInput.parse((await jobRow(ideaJobId)).input)
    expect(ideaRoundInput.size).toEqual({ width: 1080, height: 1350 })
    expect(ideaRoundInput.idea).toContain('Hook: The Diwali gift that actually stays on their desk.')
    expect(ideaRoundInput.projectBrief).toContain('Corporate 6-pack boxes for Diwali gifting')
    expect(ideaRoundInput.pictures).toEqual([])
  })

  it('disambiguates/truncates multi-line brands, suggests F7 product picks, and carries picked products across ideas, home seed, and rounds (#492)', async () => {
    const manyLines = Array.from({ length: 14 }, (_, n) => ({
      name: `Line ${String(n + 1).padStart(2, '0')} `.padEnd(CLARIFICATION_OPTION_MAX + 50, 'x'),
      kind: 'physical' as const,
    }))
    const { payload } = await executeChatTool({} as ChatToolDeps, {} as Starter, {
      boardId: 'board',
      input: { text: 'Make four ads for the sale' },
      answer: baseAnswer({ tool: 'make_takes', reply: '', brief: 'Four ads', nextSteps: [] }),
      takes: [],
      readSources: [],
      facts: { name: 'The Whole Truth', colors: [], fonts: [], voice: '' },
      kit: kitSummary({ ...BASE_LOOKS, core: { ...BASE_LOOKS.core, product_lines: manyLines } }),
      projectBrief: null,
    })
    const options = payload.clarificationOptions ?? []
    expect([payload.tool, options.length, options.at(-1)]).toEqual([
      'ask_clarification',
      MAX_CLARIFICATION_OPTIONS,
      'Whole brand',
    ])
    expect(Math.max(...options.map((o) => o.length))).toBeLessThanOrEqual(CLARIFICATION_OPTION_MAX)
    expect(BoardChatMessagePayload.safeParse(payload).success).toBe(true)

    const team = await addTeam()
    const multiLooks: BrandLooks = {
      ...BASE_LOOKS,
      core: {
        ...BASE_LOOKS.core,
        product_lines: [
          { name: 'Cold Brew Cans', kind: 'physical' },
          { name: 'Whole Bean Bags', kind: 'physical' },
          { name: 'Matcha Tins', kind: 'physical' },
        ],
      },
    }
    await db
      .insert(brandKits)
      .values({ workspaceId: team.workspace, brandId: team.brand, looks: multiLooks })
      .onConflictDoUpdate({ target: brandKits.brandId, set: { looks: multiLooks } })

    const [feedId, rowId] = [newId(), newId()]
    await db.insert(feeds).values({
      id: feedId,
      workspaceId: team.workspace,
      brandId: team.brand,
      name: 'Products',
      fromScan: true,
      variables: [
        { id: 'product', name: 'Product', type: 'text' },
        { id: 'option', name: 'Option', type: 'text' },
        { id: 'photo', name: 'Photo', type: 'image' },
      ],
    })
    await db.insert(feedRows).values({
      id: rowId,
      feedId,
      position: 0,
      values: { product: 'Classic Cold Brew', option: '6-Pack Unsweetened', photo: team.picture },
    })

    const runner: ChatTextRunner = async (call) => {
      const out =
        call.fn === 'ideas'
          ? ({ angles: ANGLES.slice(0, 4), note: 'Four angles.' } satisfies IdeasAnswer)
          : baseAnswer({ tool: 'make_takes', reply: 'Making 4.', nextSteps: [] })
      return { jobId: newId(), text: JSON.stringify(out), json: out }
    }
    const app = chatApp(runner)
    const board = OpenedBoard.parse(
      (await askChat(app, team, team.editor, 'POST', '/boards', { name: 'Products Board' })).json,
    )
    const chat = await createChat(app, team, board.id)
    const chip = {
      kind: 'product' as const,
      feedId,
      rowId,
      label: 'Classic Cold Brew',
      option: '6-Pack Unsweetened',
      photoAssetId: team.picture,
    }

    const jobsBefore = await jobCount(team.workspace)
    const amb = await sendMsg(app, team, board.id, chat.id, { text: 'Make 4 festive ads for our Diwali campaign' })
    expect(amb.assistantMessage.payload).toMatchObject({
      tool: 'ask_clarification',
      clarificationOptions: ['Cold Brew Cans', 'Whole Bean Bags', 'Matcha Tins', 'Whole brand'],
      suggestPickProduct: true,
    })
    expect(await jobCount(team.workspace)).toBe(jobsBefore)

    const closeup = await sendMsg(app, team, board.id, chat.id, {
      text: 'Make 4 close-up packshot ads of our Matcha Tins',
    })
    expect([closeup.assistantMessage.payload.job?.kind, closeup.assistantMessage.payload.suggestPickProduct]).toEqual([
      'round',
      true,
    ])

    const picked = await sendMsg(app, team, board.id, chat.id, {
      text: 'Make 4 close-up product ads for this pack',
      context: [chip],
    })
    expect(picked.assistantMessage.payload.suggestPickProduct).toBeUndefined()
    const pickedJobId = picked.assistantMessage.payload.job?.jobId
    if (!pickedJobId) throw new Error('expected jobId')
    expect(RoundInput.parse((await jobRow(pickedJobId)).input).product).toMatchObject({
      name: 'Classic Cold Brew',
      photoKey: expect.any(String),
    })

    const ideasMsg = await sendMsg(app, team, board.id, chat.id, {
      text: 'more ideas',
      context: [chip],
      directAction: { kind: 'write_ideas', words: 'more ideas' },
    })
    expect(ideasMsg.assistantMessage.payload.product).toEqual({ feedId, rowId })
    const fromIdea = await sendMsg(app, team, board.id, chat.id, {
      text: 'Make 4 takes',
      product: ideasMsg.assistantMessage.payload.product,
      directAction: { kind: 'make_takes', words: ANGLES[0]?.title ?? '', angle: ANGLES[0] },
    })
    const fromIdeaJob = fromIdea.assistantMessage.payload.job?.jobId
    if (!fromIdeaJob) throw new Error('expected jobId')
    expect(RoundInput.parse((await jobRow(fromIdeaJob)).input).product?.name).toBe('Classic Cold Brew')

    const seeded = BoardChatDetail.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/seed-home`, {
          words: 'Summer launch',
          jobId: pickedJobId,
          sectionId: 's1',
          takeIds: ['t1'],
          pictureAssetIds: [],
          product: chip,
        })
      ).json,
    )
    // The brief and its answer are the newest messages of the board's open chat.
    expect(seeded.messages.at(-2)?.payload.context).toEqual([chip])
  })
})
