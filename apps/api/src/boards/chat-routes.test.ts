// Board chat route tests (Spec B, #489): workspace/brand isolation, multi-user visibility,
// New chat + history, action logs, Home brief seeding, metered `calls` queue execution,
// cascade deletion, and immediate picture tool execution (Q29 = NO) with atomic refusal handling.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { ensureQueue } from '@dazbee/ai'
import { aiJobs, boardChatMessages, boardChats, newId } from '@dazbee/db'
import {
  AiJobRefused,
  BoardChatDetail,
  BoardChatListResponse,
  BoardChatMessageView,
  BoardChatSummary,
  type ChatRouterAnswer,
  OpenedBoard,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import { addTeam, jobCount, scanSettings, type Team } from '../ai/test-ai-api.ts'
import { createApp } from '../app.ts'
import { addPerson, appSettings, db, requestOf } from '../test-api.ts'
import { type ChatTextRunner, meteredTextRunner } from './chat-runner.ts'

function routerWith(answer: ChatRouterAnswer): ChatTextRunner {
  return async () => ({ jobId: newId(), text: JSON.stringify(answer), json: answer })
}

function chatApp(chatCall: ChatTextRunner | null) {
  return createApp({
    ...appSettings,
    boss: scanSettings.boss,
    flowQueue: scanSettings.queue,
    chatCall,
  })
}

function askChat(
  app: ReturnType<typeof createApp>,
  team: Team,
  as: string,
  method: string,
  path: string,
  body?: unknown,
) {
  return requestOf(app, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
}

async function createBoard(app: ReturnType<typeof createApp>, team: Team, name: string, pictures = {}) {
  const res = await askChat(app, team, team.editor, 'POST', '/boards', {
    name,
    content: { sections: {}, pictures, notes: {}, connectors: {}, comments: {} },
  })
  expect(res.status).toBe(201)
  return OpenedBoard.parse(res.json)
}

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

describe('board chat routes', () => {
  it('enforces workspace/brand isolation, multi-user visibility, Reviewer guards, history, logs, and cascade delete', async () => {
    const teamA = await addTeam()
    const teamB = await addTeam()
    const teammate = await addPerson([[teamA.workspace, 'editor']])
    const app = chatApp(
      routerWith(baseAnswer({ tool: 'answer_brand', reply: 'Harbour Coffee is warm and craft-focused.' })),
    )

    const boardA = await createBoard(app, teamA, 'Launch Board')
    const boardB = await createBoard(app, teamB, 'Other Brand Board')

    const empty = BoardChatListResponse.parse(
      (await askChat(app, teamA, teamA.editor, 'GET', `/boards/${boardA.id}/chats`)).json,
    )
    expect(empty).toEqual({ chats: [], activeChat: null })

    // Create first chat and send a message.
    const chat1 = BoardChatSummary.parse(
      (await askChat(app, teamA, teamA.editor, 'POST', `/boards/${boardA.id}/chats`, {})).json,
    )
    expect(chat1.title).toBe('New chat')

    // Reviewer can read, but is 403 on all write routes.
    expect((await askChat(app, teamA, teamA.reviewer, 'POST', `/boards/${boardA.id}/chats`, {})).status).toBe(403)
    expect(
      (
        await askChat(app, teamA, teamA.reviewer, 'POST', `/boards/${boardA.id}/chats/${chat1.id}/messages`, {
          text: 'Hi',
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await askChat(app, teamA, teamA.reviewer, 'POST', `/boards/${boardA.id}/chats/${chat1.id}/logs`, {
          action: 'put_on_board',
          text: 'Clicked',
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await askChat(app, teamA, teamA.reviewer, 'POST', `/boards/${boardA.id}/chats/seed-home`, {
          words: 'Brief',
          jobId: 'job-1',
          sectionId: 's1',
          takeIds: ['t1'],
        })
      ).status,
    ).toBe(403)

    const sent = SendBoardChatMessageResponse.parse(
      (
        await askChat(app, teamA, teamA.editor, 'POST', `/boards/${boardA.id}/chats/${chat1.id}/messages`, {
          text: 'What is our brand voice?',
        })
      ).json,
    )
    expect(sent.chat.title).not.toBe('New chat')
    expect(sent.assistantMessage.payload.tool).toBe('answer_brand')

    // Another editor and a reviewer on the same board see the exact same chat and messages.
    const asTeammate = BoardChatListResponse.parse(
      (await askChat(app, teamA, teammate.as, 'GET', `/boards/${boardA.id}/chats`)).json,
    )
    expect(asTeammate.activeChat?.messages).toHaveLength(2)
    const asReviewer = BoardChatDetail.parse(
      (await askChat(app, teamA, teamA.reviewer, 'GET', `/boards/${boardA.id}/chats/${chat1.id}`)).json,
    )
    expect(asReviewer.messages).toHaveLength(2)

    // Cross-workspace/brand isolation returns 404.
    expect((await askChat(app, teamB, teamB.editor, 'GET', `/boards/${boardA.id}/chats`)).status).toBe(404)
    expect((await askChat(app, teamB, teamB.editor, 'GET', `/boards/${boardB.id}/chats/${chat1.id}`)).status).toBe(404)

    // Action log writes a `log` entry visible in the chat.
    const logged = BoardChatMessageView.parse(
      (
        await askChat(app, teamA, teammate.as, 'POST', `/boards/${boardA.id}/chats/${chat1.id}/logs`, {
          action: 'put_on_board',
          text: 'You put "The cold gift" on the board',
          meta: { ideaTitle: 'The cold gift' },
        })
      ).json,
    )
    expect(logged.role).toBe('log')
    expect(logged.payload.logAction).toBe('put_on_board')

    // New chat creates a second thread and history lists both newest first.
    const chat2 = BoardChatSummary.parse(
      (await askChat(app, teamA, teamA.editor, 'POST', `/boards/${boardA.id}/chats`, { title: 'Second round' })).json,
    )
    const listed = BoardChatListResponse.parse(
      (await askChat(app, teamA, teamA.editor, 'GET', `/boards/${boardA.id}/chats`)).json,
    )
    expect(listed.chats.map((c) => c.id)).toEqual([chat2.id, chat1.id])

    // Deleting the board cascades and removes its chats and messages.
    expect((await askChat(app, teamA, teamA.editor, 'DELETE', `/boards/${boardA.id}`)).status).toBe(204)
    expect(await db.select().from(boardChats).where(eq(boardChats.boardId, boardA.id))).toHaveLength(0)
    expect(await db.select().from(boardChatMessages).where(eq(boardChatMessages.chatId, chat1.id))).toHaveLength(0)
  })

  it('executes picture tools immediately without a confirm step (Q29 = NO) and verifies Home seed ownership', async () => {
    const team = await addTeam()
    const otherTeam = await addTeam()
    let nextAnswer = baseAnswer({
      tool: 'make_takes',
      reply: 'Making 4 Diwali gifting takes now.',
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

    // Seed from Home rejects unknown or foreign-workspace jobId (404).
    expect(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/seed-home`, {
          words: 'Foreign job test',
          jobId: 'no-such-job',
          sectionId: 'sec-1',
          takeIds: ['ht1'],
        })
      ).status,
    ).toBe(404)

    // Start a real round job, then seed from Home with that jobId.
    const startedRound = await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec-home-1',
      takeIds: ['ht1', 'ht2', 'ht3', 'ht4'],
      words: 'Summer iced coffee launch',
      pictures: [],
      size: { width: 1080, height: 1080 },
    })
    expect(startedRound.status).toBe(201)
    const homeJobId = (startedRound.json as { job: string }).job

    // Another workspace cannot reference team's jobId.
    const otherBoard = await createBoard(app, otherTeam, 'Other')
    expect(
      (
        await askChat(app, otherTeam, otherTeam.editor, 'POST', `/boards/${otherBoard.id}/chats/seed-home`, {
          words: 'Cross-workspace spoof',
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
    expect(seeded.messages).toHaveLength(2)
    expect(seeded.messages[1]?.payload.job?.jobId).toBe(homeJobId)

    const chatId = seeded.chat.id
    const jobsBefore = await jobCount(team.workspace)

    // `make_takes` runs immediately (creates round job + 4 waiting takes on board).
    const roundMsg = SendBoardChatMessageResponse.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/${chatId}/messages`, {
          text: 'Make 4 Diwali gifting ads 20% off',
        })
      ).json,
    )
    expect(roundMsg.assistantMessage.payload.job?.kind).toBe('round')
    expect(roundMsg.assistantMessage.payload.job?.takeIds).toHaveLength(4)
    expect(await jobCount(team.workspace)).toBe(jobsBefore + 1)

    // `more_like_this` runs immediately against the ready take.
    nextAnswer = baseAnswer({
      tool: 'more_like_this',
      brief: 'Keep the warm ceramic tone',
      targetTakeId: readyTakeId,
    })
    const mltMsg = SendBoardChatMessageResponse.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/${chatId}/messages`, {
          text: 'More like Take 1',
        })
      ).json,
    )
    expect(mltMsg.assistantMessage.payload.job?.kind).toBe('more-like-this')

    // `other_sizes` runs immediately when sizes are named, and clarifies when empty.
    nextAnswer = baseAnswer({
      tool: 'other_sizes',
      targetTakeId: readyTakeId,
      sizes: [
        { width: 1080, height: 1920, label: 'Story' },
        { width: 1200, height: 628, label: 'Landscape' },
      ],
    })
    const sizeMsg = SendBoardChatMessageResponse.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/${chatId}/messages`, {
          text: 'Make Take 1 as story and landscape',
        })
      ).json,
    )
    expect(sizeMsg.assistantMessage.payload.job?.kind).toBe('resize')

    nextAnswer = baseAnswer({ tool: 'other_sizes', targetTakeId: readyTakeId, sizes: [] })
    const clarifyMsg = SendBoardChatMessageResponse.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/${chatId}/messages`, {
          text: 'Make other sizes for Take 1',
        })
      ).json,
    )
    expect(clarifyMsg.assistantMessage.payload.tool).toBe('ask_clarification')

    // `refine_take` with painted marks chip runs immediately.
    nextAnswer = baseAnswer({ tool: 'refine_take', brief: 'Swap table to warm linen', targetTakeId: readyTakeId })
    const refineMsg = SendBoardChatMessageResponse.parse(
      (
        await askChat(app, team, team.editor, 'POST', `/boards/${board.id}/chats/${chatId}/messages`, {
          text: 'Swap the painted table to warm linen',
          context: [{ kind: 'marks', takeId: readyTakeId, marksAssetId: team.picture, label: 'Painted area · Take 1' }],
        })
      ).json,
    )
    expect(refineMsg.assistantMessage.payload.job?.kind).toBe('refine')
  })

  it('writes no orphaned user message when allowance is used up, and meters calls via meteredTextRunner', async () => {
    const emptyTeam = await addTeam({ allowance: 0n })
    const emptyApp = chatApp(routerWith(baseAnswer({ tool: 'make_takes', brief: 'Cold brew summer ads' })))
    const board = await createBoard(emptyApp, emptyTeam, 'Empty Allowance Board')
    const chat = BoardChatSummary.parse(
      (await askChat(emptyApp, emptyTeam, emptyTeam.editor, 'POST', `/boards/${board.id}/chats`, {})).json,
    )

    const refused = await askChat(
      emptyApp,
      emptyTeam,
      emptyTeam.editor,
      'POST',
      `/boards/${board.id}/chats/${chat.id}/messages`,
      {
        text: 'Make 4 ads',
      },
    )
    expect(refused.status).toBe(409)
    expect(AiJobRefused.parse(refused.json).refusal).toBe('used-up')
    const detail = BoardChatDetail.parse(
      (await askChat(emptyApp, emptyTeam, emptyTeam.editor, 'GET', `/boards/${board.id}/chats/${chat.id}`)).json,
    )
    expect(detail.messages).toHaveLength(0)

    // Exercise real `meteredTextRunner` saving a `calls` job and reading its completed output.
    const team = await addTeam()
    const editor = await addPerson([[team.workspace, 'editor']])
    const callsQueue = `ai-calls-${newId()}`
    await ensureQueue(scanSettings.boss, callsQueue)
    const runner = meteredTextRunner({ db, boss: scanSettings.boss, queue: callsQueue })
    if (!runner) throw new Error('expected meteredTextRunner')
    const expected = baseAnswer({ tool: 'answer_brand', reply: 'Metered answer OK.' })

    const runPromise = runner({
      workspace: team.workspace,
      member: editor.id,
      fn: 'chat-router',
      input: { kind: 'text', instructions: 'Route', prompt: 'Hello', pictures: [] },
    })

    // Simulate the worker completing the queued `calls` job.
    let finished = false
    for (let i = 0; i < 40 && !finished; i++) {
      const [row] = await db.select().from(aiJobs).where(eq(aiJobs.workspaceId, team.workspace))
      if (row) {
        await db
          .update(aiJobs)
          .set({
            state: 'done',
            output: { outputs: [{ kind: 'text', text: JSON.stringify(expected), json: expected }] },
            endedAt: new Date(),
          })
          .where(eq(aiJobs.id, row.id))
        finished = true
      } else {
        await new Promise((r) => setTimeout(r, 50))
      }
    }

    const result = await runPromise
    expect(result.json).toEqual(expected)
  })
})
