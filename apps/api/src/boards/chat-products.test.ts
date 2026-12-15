// Product picking, multi-line disambiguation, F7 photo suggestions, the picked product carried from ideas
// to takes, and the product picked on the brand home's brief.
import { describe, expect, it } from 'vitest'

import { brandKits, feedRows, feeds, newId } from '@dazbee/db'
import {
  BoardChatDetail,
  BoardChatSummary,
  type BrandProfile,
  type ChatRouterAnswer,
  type IdeaAngle,
  type IdeasAnswer,
  OpenedBoard,
  RoundInput,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import { addTeam, jobCount, jobRow, scanSettings, type Team } from '../ai/test-ai-api.ts'
import { createApp } from '../app.ts'
import { appSettings, db, requestOf } from '../test-api.ts'
import type { ChatTextRunner } from './chat-runner.ts'

function multiLineProfile(): BrandProfile {
  return {
    oneLine: { scanned: 'Small-batch craft coffee and tea' },
    audience: { scanned: 'Busy creative professionals' },
    pains: { scanned: ['Afternoon slump'] },
    positioning: { scanned: 'Smooth energy without queues' },
    productLines: {
      scanned: [
        { name: 'Cold Brew Cans', kind: 'physical' },
        { name: 'Whole Bean Bags', kind: 'physical' },
        { name: 'Matcha Tins', kind: 'physical' },
      ],
    },
    offersSeen: { scanned: [] },
    voice: { scanned: 'Warm and crisp' },
    look: { scanned: 'Editorial' },
    adKinds: { scanned: [] },
    dos: { scanned: [] },
    donts: { scanned: [] },
    loudness: { scanned: 'Quiet' },
    devices: { scanned: [] },
    finishWords: { scanned: [] },
    scannedAt: '2026-12-15T00:00:00.000Z',
  }
}

function askBrand(app: ReturnType<typeof createApp>, team: Team, method: string, path: string, body?: unknown) {
  return requestOf(app, team.editor, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
}

describe('product picking and line disambiguation in board chat (#492)', () => {
  it('disambiguates multi-line brands, picks feed products into RoundInput, and suggests picking a product on close-ups (F7)', async () => {
    const team = await addTeam()

    // Seed multi-line brand profile and a scanned Products feed with a product photo.
    await db
      .insert(brandKits)
      .values({ workspaceId: team.workspace, brandId: team.brand, profile: multiLineProfile() })
      .onConflictDoUpdate({ target: brandKits.brandId, set: { profile: multiLineProfile() } })

    const feedId = newId()
    const rowId = newId()
    await db.insert(feeds).values({
      id: feedId,
      workspaceId: team.workspace,
      brandId: team.brand,
      name: 'Products',
      fromScan: true,
      variables: [
        { id: 'product', name: 'Product', type: 'text' },
        { id: 'option', name: 'Option', type: 'text' },
        { id: 'price', name: 'Price', type: 'text' },
        { id: 'photo', name: 'Photo', type: 'image' },
      ],
    })
    await db.insert(feedRows).values({
      id: rowId,
      feedId,
      position: 0,
      values: {
        product: 'Classic Cold Brew',
        option: '6-Pack Unsweetened',
        price: 'INR 799',
        photo: team.picture,
      },
    })

    const routerAnswer: ChatRouterAnswer = {
      tool: 'make_takes',
      reply: 'Making 4 takes now.',
      brief: '',
      targetTakeId: '',
      sizes: [],
      clarificationOptions: [],
      nextSteps: [],
    }
    const runner: ChatTextRunner = async () => ({
      jobId: newId(),
      text: JSON.stringify(routerAnswer),
      json: routerAnswer,
    })

    const app = createApp({
      ...appSettings,
      boss: scanSettings.boss,
      flowQueue: scanSettings.queue,
      chatCall: runner,
    })

    const board = OpenedBoard.parse((await askBrand(app, team, 'POST', '/boards', { name: 'Products Board' })).json)
    const chat = BoardChatSummary.parse((await askBrand(app, team, 'POST', `/boards/${board.id}/chats`, {})).json)

    // 1. Ambiguous prompt on a multi-line brand triggers `ask_clarification` with product lines + Whole brand + F7 hint.
    const jobsBefore = await jobCount(team.workspace)
    const ambRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: 'Make 4 festive ads for our Diwali campaign',
    })
    expect(ambRes.status).toBe(201)
    const amb = SendBoardChatMessageResponse.parse(ambRes.json)
    expect(amb.assistantMessage.payload.tool).toBe('ask_clarification')
    expect(amb.assistantMessage.payload.clarificationOptions).toEqual([
      'Cold Brew Cans',
      'Whole Bean Bags',
      'Matcha Tins',
      'Whole brand',
    ])
    expect(amb.assistantMessage.payload.suggestPickProduct).toBe(true)
    expect(await jobCount(team.workspace)).toBe(jobsBefore)

    // 2. Requesting a close-up product shot naming a line (no photo attached) runs immediately AND sets F7 `suggestPickProduct`.
    const closeupRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: 'Make 4 close-up packshot ads of our Matcha Tins',
    })
    expect(closeupRes.status).toBe(201)
    const closeup = SendBoardChatMessageResponse.parse(closeupRes.json)
    expect(closeup.assistantMessage.payload.tool).toBe('make_takes')
    expect(closeup.assistantMessage.payload.job?.kind).toBe('round')
    expect(closeup.assistantMessage.payload.suggestPickProduct).toBe(true)

    // 3. Attaching a feed product chip runs immediately with `RoundInput.product` populated and NO F7 suggestion.
    const pickedRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/${chat.id}/messages`, {
      text: 'Make 4 close-up product ads for this pack',
      context: [
        {
          kind: 'product',
          feedId,
          rowId,
          label: 'Classic Cold Brew',
          option: '6-Pack Unsweetened',
          photoAssetId: team.picture,
        },
      ],
    })
    expect(pickedRes.status).toBe(201)
    const picked = SendBoardChatMessageResponse.parse(pickedRes.json)
    expect(picked.assistantMessage.payload.job?.kind).toBe('round')
    expect(picked.assistantMessage.payload.suggestPickProduct).toBeUndefined()

    const jobId = picked.assistantMessage.payload.job?.jobId
    if (!jobId) throw new Error('expected jobId')
    const roundInput = RoundInput.parse((await jobRow(jobId)).input)
    expect(roundInput.product?.name).toBe('Classic Cold Brew')
    expect(roundInput.product?.photoKey).toBeTruthy()
  })

  it('keeps the product picked for ideas on the ideas message, so takes made from an idea use it', async () => {
    const team = await addTeam()
    const feedId = newId()
    const rowId = newId()
    await db.insert(feeds).values({
      id: feedId,
      workspaceId: team.workspace,
      brandId: team.brand,
      name: 'Products',
      fromScan: true,
      variables: [
        { id: 'product', name: 'Product', type: 'text' },
        { id: 'photo', name: 'Photo', type: 'image' },
      ],
    })
    await db.insert(feedRows).values({
      id: rowId,
      feedId,
      position: 0,
      values: { product: 'Hazelnut Fudge Snackbar', photo: team.picture },
    })

    const angle: IdeaAngle = {
      id: '1',
      title: 'Nutty and noted',
      audience: 'Hazelnut fans',
      pain: 'Snacks that hide what is inside',
      hook: 'Nutty about the details.',
      offer: '',
    }
    const ideasAnswer: IdeasAnswer = {
      angles: [angle, ...['2', '3', '4'].map((id) => ({ ...angle, id, title: `Angle ${id}` }))],
      note: 'Four angles.',
    }
    const runner: ChatTextRunner = async () => ({
      jobId: newId(),
      text: JSON.stringify(ideasAnswer),
      json: ideasAnswer,
    })
    const app = createApp({ ...appSettings, boss: scanSettings.boss, flowQueue: scanSettings.queue, chatCall: runner })
    const board = OpenedBoard.parse((await askBrand(app, team, 'POST', '/boards', { name: 'Ideas Board' })).json)
    const chat = BoardChatSummary.parse((await askBrand(app, team, 'POST', `/boards/${board.id}/chats`, {})).json)
    const messages = `/boards/${board.id}/chats/${chat.id}/messages`

    const ideasRes = await askBrand(app, team, 'POST', messages, {
      text: 'more ideas',
      context: [{ kind: 'product', feedId, rowId, label: 'Hazelnut Fudge Snackbar', photoAssetId: team.picture }],
      directAction: { kind: 'write_ideas', words: 'more ideas' },
    })
    expect(ideasRes.status).toBe(201)
    const ideas = SendBoardChatMessageResponse.parse(ideasRes.json)
    expect(ideas.assistantMessage.payload.product).toEqual({ feedId, rowId })

    const makeRes = await askBrand(app, team, 'POST', messages, {
      text: 'Make 4 takes for “Nutty and noted”',
      product: ideas.assistantMessage.payload.product,
      directAction: { kind: 'make_takes', words: angle.title, angle },
    })
    expect(makeRes.status).toBe(201)
    const jobId = SendBoardChatMessageResponse.parse(makeRes.json).assistantMessage.payload.job?.jobId
    if (!jobId) throw new Error('expected jobId')
    const roundInput = RoundInput.parse((await jobRow(jobId)).input)
    expect(roundInput.product?.name).toBe('Hazelnut Fudge Snackbar')
    expect(roundInput.product?.photoKey).toBeTruthy()
  })

  it('carries the product picked on the brand home into its round and onto the seeded chat, and into its ideas', async () => {
    const team = await addTeam()
    const feedId = newId()
    const rowId = newId()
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
      values: { product: 'Classic Cold Brew', option: '6-Pack', photo: team.picture },
    })
    const chip = {
      kind: 'product' as const,
      feedId,
      rowId,
      label: 'Classic Cold Brew',
      option: '6-Pack',
      photoAssetId: team.picture,
    }

    const ideasAnswer: IdeasAnswer = {
      angles: ['1', '2', '3', '4'].map((id) => ({
        id,
        title: `Angle ${id}`,
        audience: 'Commuters',
        pain: 'Slow mornings',
        hook: 'Cold, smooth, ready.',
        offer: '',
      })),
      note: 'Four angles.',
    }
    const runner: ChatTextRunner = async () => ({
      jobId: newId(),
      text: JSON.stringify(ideasAnswer),
      json: ideasAnswer,
    })
    const app = createApp({ ...appSettings, boss: scanSettings.boss, flowQueue: scanSettings.queue, chatCall: runner })

    // Generate: the brief's round names the product, and the seeded chat shows it on the brief's message.
    const board = OpenedBoard.parse((await askBrand(app, team, 'POST', '/boards', { name: 'Home Board' })).json)
    const takeIds = [newId(), newId(), newId(), newId()]
    const sectionId = newId()
    const roundRes = await askBrand(app, team, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId,
      takeIds,
      words: 'Summer launch for busy mornings',
      pictures: [],
      size: { width: 1080, height: 1350 },
      kit: null,
      product: { feedId, rowId },
    })
    expect(roundRes.status).toBe(201)
    const jobId = (roundRes.json as { job: string }).job
    const roundInput = RoundInput.parse((await jobRow(jobId)).input)
    expect(roundInput.product?.name).toBe('Classic Cold Brew')
    expect(roundInput.product?.photoKey).toBeTruthy()

    const seedRes = await askBrand(app, team, 'POST', `/boards/${board.id}/chats/seed-home`, {
      words: 'Summer launch for busy mornings',
      jobId,
      sectionId,
      takeIds,
      pictureAssetIds: [],
      product: chip,
    })
    expect(seedRes.status).toBe(201)
    const seeded = BoardChatDetail.parse(seedRes.json)
    expect(seeded.messages[0]?.payload.context).toEqual([chip])

    // Plan: the brief asks a new chat for ideas, and the ideas keep the product for the drafts made from one.
    const planBoard = OpenedBoard.parse((await askBrand(app, team, 'POST', '/boards', { name: 'Plan Board' })).json)
    const chat = BoardChatSummary.parse((await askBrand(app, team, 'POST', `/boards/${planBoard.id}/chats`, {})).json)
    const jobsBefore = await jobCount(team.workspace)
    const ideasRes = await askBrand(app, team, 'POST', `/boards/${planBoard.id}/chats/${chat.id}/messages`, {
      text: 'Summer launch for busy mornings',
      size: { width: 1080, height: 1350 },
      context: [chip],
      product: { feedId, rowId },
      directAction: { kind: 'write_ideas', words: 'Summer launch for busy mornings' },
    })
    expect(ideasRes.status).toBe(201)
    const ideas = SendBoardChatMessageResponse.parse(ideasRes.json)
    expect(ideas.assistantMessage.payload.tool).toBe('write_ideas')
    expect(ideas.assistantMessage.payload.ideas).toHaveLength(4)
    expect(ideas.assistantMessage.payload.product).toEqual({ feedId, rowId })
    expect(ideas.userMessage.payload.context).toEqual([chip])
    expect(await jobCount(team.workspace)).toBe(jobsBefore)
  })
})
