// Ideas & project brief context tests (Spec B, #490): project brief text auto-injection on rounds
// and Ideas (never auto-attaching project brief files), starting Ideas directly from a project
// brief on a new project board, and generating a 4-take round from one chosen Idea angle.
import { describe, expect, it } from 'vitest'

import { newId } from '@dazbee/db'
import {
  BoardChatSummary,
  type ChatRouterAnswer,
  type IdeaAngle,
  type IdeasAnswer,
  OpenedBoard,
  ProjectSummary,
  RoundInput,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import { addPicture, addTeam, jobRow, scanSettings, type Team } from '../ai/test-ai-api.ts'
import { createApp } from '../app.ts'
import { appSettings, requestOf } from '../test-api.ts'
import type { ChatTextCall, ChatTextRunner } from './chat-runner.ts'

const ANGLES: IdeaAngle[] = [
  {
    id: '1',
    title: 'The cold gift',
    audience: 'Team leads choosing Diwali gifts',
    pain: 'Everyone sends the same forgettable mithai box',
    hook: 'The Diwali gift that actually stays on their desk.',
    offer: 'Corporate 6-pack boxes ready to ship',
  },
  {
    id: '2',
    title: 'Swap the sweets',
    audience: 'Health-conscious Diwali hosts',
    pain: 'Sugar overload by day two of festivities',
    hook: 'Keep the warmth, skip the sugar crash.',
    offer: '',
  },
  {
    id: '3',
    title: '3pm desk reset',
    audience: 'Founders working through festive week',
    pain: 'Afternoon slump between client calls',
    hook: 'Cold-steeped calm for the festive sprint.',
    offer: '',
  },
  {
    id: '4',
    title: 'Zero queue morning',
    audience: 'Busy commuters',
    pain: 'Waiting 20 minutes for an iced coffee',
    hook: 'Pour, clink, go.',
    offer: '',
  },
  {
    id: '5',
    title: 'Smooth, never sour',
    audience: 'People who quit acidic iced coffee',
    pain: 'Stomach burn from harsh hot-brewed coffee over ice',
    hook: '18 hours cold. Zero bitterness.',
    offer: '',
  },
  {
    id: '6',
    title: 'Host without the fuss',
    audience: 'House-party hosts',
    pain: 'Making 10 drinks one by one while guests wait',
    hook: 'Crack open a carafe of cold brew in 10 seconds.',
    offer: '',
  },
]

function askBrand(app: ReturnType<typeof createApp>, team: Team, method: string, path: string, body?: unknown) {
  return requestOf(app, team.editor, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
}

describe('Ideas AI function and project brief context (#490)', () => {
  it('injects project brief text into rounds and Ideas without ever auto-attaching project brief files', async () => {
    const team = await addTeam()
    const briefAttachment = await addPicture(team)
    const calls: ChatTextCall[] = []

    const runner: ChatTextRunner = async (call) => {
      calls.push(call)
      if (call.fn === 'chat-router') {
        const answer: ChatRouterAnswer = {
          tool: 'write_ideas',
          reply: 'Writing 6 Diwali ad angles.',
          brief: 'Diwali gifting angles',
          targetTakeId: '',
          sizes: [],
          clarificationOptions: [],
          nextSteps: [],
        }
        return { jobId: newId(), text: JSON.stringify(answer), json: answer }
      }
      const ideasOut: IdeasAnswer = { angles: ANGLES, note: 'Six distinct Diwali angles.' }
      return { jobId: newId(), text: JSON.stringify(ideasOut), json: ideasOut }
    }

    const app = createApp({
      ...appSettings,
      boss: scanSettings.boss,
      flowQueue: scanSettings.queue,
      chatCall: runner,
    })

    // Create a project with BOTH brief text AND an attachment file.
    const projRes = await askBrand(app, team, 'POST', '/projects', {
      name: 'Diwali Gifting Push',
      brief: 'Corporate 6-pack boxes for Diwali gifting. Highlight smooth 18-hour steep.',
      attachmentAssetIds: [briefAttachment],
    })
    expect(projRes.status).toBe(201)
    const project = ProjectSummary.parse(projRes.json)

    // Open the project's single Board.
    const boardRes = await askBrand(app, team, 'GET', `/projects/${project.id}/board`)
    expect(boardRes.status).toBe(200)
    const board = OpenedBoard.parse(boardRes.json)

    // 1. Direct round on project board injects project brief text, NEVER project attachments.
    const directRoundRes = await askBrand(app, team, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: newId(),
      takeIds: [newId(), newId(), newId(), newId()],
      words: 'Launch ads for our Diwali boxes',
      pictures: [],
      size: { width: 1080, height: 1080 },
    })
    expect(directRoundRes.status).toBe(201)
    const directJobId = (directRoundRes.json as { job: string }).job
    const savedDirect = RoundInput.parse((await jobRow(directJobId)).input)
    expect(savedDirect.projectBrief).toContain('Corporate 6-pack boxes for Diwali gifting')
    expect(savedDirect.pictures).toEqual([])

    // 2. Starting Ideas directly from the project brief on a new project board (no extra words).
    const chat = BoardChatSummary.parse((await askBrand(app, team, 'POST', `/boards/${board.id}/chats`, {})).json)
    const briefIdeasRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: 'Ideas from this project brief',
      directAction: { kind: 'write_ideas', words: '' },
    })
    expect(briefIdeasRes.status).toBe(201)
    const briefIdeas = SendBoardChatMessageResponse.parse(briefIdeasRes.json)
    expect(briefIdeas.assistantMessage.payload.tool).toBe('write_ideas')
    expect(briefIdeas.assistantMessage.payload.ideas).toHaveLength(6)
    expect(briefIdeas.assistantMessage.payload.readSources).toContain('project brief "Diwali Gifting Push"')

    const ideasCallRecorded = calls.find((c) => c.fn === 'ideas')
    expect(ideasCallRecorded).toBeDefined()
    expect(ideasCallRecorded?.input.prompt).toContain('Corporate 6-pack boxes for Diwali gifting')
    expect(ideasCallRecorded?.input.pictures).toEqual([])

    // 3. Router-driven `write_ideas` also invokes `ideas` and persists structured angles.
    const routedIdeasRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: 'Give me 6 Diwali gifting ideas',
    })
    expect(routedIdeasRes.status).toBe(201)
    const routedIdeas = SendBoardChatMessageResponse.parse(routedIdeasRes.json)
    expect(routedIdeas.assistantMessage.payload.ideas?.[0]?.title).toBe('The cold gift')

    // 4. Generating 4 takes from one chosen Idea angle carries that angle + project brief in RoundInput.
    const chosenAngle = ANGLES[0]
    if (!chosenAngle) throw new Error('expected angle')
    const fromIdeaRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: `Make 4 takes for "${chosenAngle.title}"`,
      size: { width: 1080, height: 1350 },
      directAction: {
        kind: 'make_takes',
        words: chosenAngle.title,
        angle: chosenAngle,
      },
    })
    expect(fromIdeaRes.status).toBe(201)
    const fromIdea = SendBoardChatMessageResponse.parse(fromIdeaRes.json)
    const ideaJobId = fromIdea.assistantMessage.payload.job?.jobId
    expect(ideaJobId).toBeTruthy()
    if (!ideaJobId) throw new Error('expected jobId')

    const ideaRoundInput = RoundInput.parse((await jobRow(ideaJobId)).input)
    expect(ideaRoundInput.size).toEqual({ width: 1080, height: 1350 })
    expect(ideaRoundInput.idea).toContain('The cold gift')
    expect(ideaRoundInput.idea).toContain('Hook: The Diwali gift that actually stays on their desk.')
    expect(ideaRoundInput.projectBrief).toContain('Corporate 6-pack boxes for Diwali gifting')
    expect(ideaRoundInput.pictures).toEqual([])
  })
})
