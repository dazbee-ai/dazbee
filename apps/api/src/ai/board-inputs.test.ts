// Board tree layout & connectors (#493), kit logo rasterization, feed product resolution (#488),
// and two-planner brand looks routing.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiBoardTakes, assets, brandKits, brands, feedRows, feeds, newId } from '@dazbee/db'
import {
  BoardChatSummary,
  type BrandLooks,
  type ChatRouterAnswer,
  OpenedBoard,
  readImageHeader,
  type Rect,
  RoundInput,
  SendBoardChatMessageResponse,
  TREE_COL_GAP,
  TREE_ROW_GAP,
} from '@dazbee/schema'
import { originalKey } from '@dazbee/storage'

import { createApp } from '../app.ts'
import { writeBoard } from '../boards/boards.ts'
import type { ChatTextRunner } from '../boards/chat-runner.ts'
import { appSettings, brand, db, requestOf, storage, workspace } from '../test-api.ts'
import { png } from '../test-files.ts'
import { logoPictureKey } from './flow.ts'
import { resolvePickedProduct } from './picked-product.ts'
import { StartRefused } from './start-job.ts'
import { addTeam, ask, jobRow, scanSettings } from './test-ai-api.ts'

const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40" fill="#1774ff"/></svg>'
const LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('board tree placement, AI inputs, and looks routing', () => {
  it('places root briefs downward, branches child sections right with connectors, and preserves person-placed items (#493)', async () => {
    const team = await addTeam()
    const board = OpenedBoard.parse((await ask(team, team.editor, 'POST', '/boards', { name: 'Tree Board' })).json)
    const noteSpot = { x: 250, y: 180 }
    await db.transaction((tx) =>
      writeBoard(tx, board.id, { userId: 'test-editor', workspaceId: team.workspace }, (content) => ({
        ...content,
        notes: {
          ...content.notes,
          'person-note': {
            x: noteSpot.x,
            y: noteSpot.y,
            width: 240,
            height: 160,
            order: 'a0',
            text: 'Keep logo top right',
          },
        },
      })),
    )

    const sec1 = newId()
    const take1Id = newId()
    const take2Id = newId()
    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
          kind: 'round',
          sectionId: sec1,
          takeIds: [take1Id, take2Id, newId(), newId()],
          words: 'Diwali cold brew launch',
          pictures: [],
          size: { width: 1080, height: 1350 },
        })
      ).status,
    ).toBe(201)

    await db
      .update(aiBoardTakes)
      .set({ state: 'arrived' })
      .where(and(eq(aiBoardTakes.boardId, board.id), eq(aiBoardTakes.takeId, take1Id)))
    const movedPos = { x: 120, y: -420 }
    await db.transaction((tx) =>
      writeBoard(tx, board.id, { userId: 'test-editor', workspaceId: team.workspace }, (content) => {
        const tk1 = content.pictures[take1Id]
        const tk2 = content.pictures[take2Id]
        if (!tk1 || !tk2) return null
        return {
          ...content,
          pictures: {
            ...content.pictures,
            [take1Id]: { ...tk1, assetId: team.picture, ai: { ...tk1.ai, state: 'ready', versions: [] } },
            [take2Id]: { ...tk2, x: movedPos.x, y: movedPos.y, sectionId: undefined },
          },
        }
      }),
    )

    const secMore = newId()
    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
          kind: 'more-like-this',
          sectionId: secMore,
          besideId: take1Id,
          takeIds: [newId(), newId(), newId(), newId()],
          likedAssetId: team.picture,
          words: 'More like Take 1',
          pictures: [],
          size: { width: 1080, height: 1350 },
        })
      ).status,
    ).toBe(201)

    const secSizes = newId()
    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
          kind: 'resize',
          takeId: take1Id,
          pictureAssetId: team.picture,
          sectionId: secSizes,
          sizes: [
            { takeId: newId(), width: 1080, height: 1920 },
            { takeId: newId(), width: 1080, height: 1080 },
          ],
        })
      ).status,
    ).toBe(201)

    const secRoot2 = newId()
    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
          kind: 'round',
          sectionId: secRoot2,
          takeIds: [newId(), newId(), newId(), newId()],
          words: 'Summer iced latte push',
          pictures: [],
          size: { width: 1080, height: 1080 },
        })
      ).status,
    ).toBe(201)

    const loaded = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    const { sections, connectors, notes, pictures } = loaded.content
    const s1 = sections[sec1]
    const sMore = sections[secMore]
    const sSizes = sections[secSizes]
    const sRoot2 = sections[secRoot2]
    const personNote = notes['person-note']
    const movedTake = pictures[take2Id]
    if (!s1 || !sMore || !sSizes || !sRoot2 || !personNote || !movedTake) throw new Error('missing tree items')

    expect(s1.x).toBe(0)
    expect(s1.y).toBe(noteSpot.y + 160 + TREE_ROW_GAP)
    expect(sMore.x).toBe(s1.x + s1.width + TREE_COL_GAP)
    expect(sSizes.x).toBe(s1.x + s1.width + TREE_COL_GAP)
    expect(overlaps(sMore, sSizes)).toBe(false)
    expect(sSizes.y).toBeGreaterThan(sMore.y + sMore.height)
    expect(sRoot2.x).toBe(0)
    expect(sRoot2.y).toBeGreaterThanOrEqual(sSizes.y + sSizes.height + TREE_ROW_GAP)
    expect(Object.values(connectors)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: take1Id, to: secMore, label: 'More like this', endArrow: true }),
        expect.objectContaining({ from: take1Id, to: secSizes, label: '9:16 · 1:1', endArrow: true }),
      ]),
    )
    expect({ x: personNote.x, y: personNote.y }).toEqual(noteSpot)
    expect({ x: movedTake.x, y: movedTake.y }).toEqual(movedPos)
  })

  it('resolves raster/SVG kit logos (caching rasterized PNG) and feed products with brand isolation', async () => {
    async function storeAsset(bytes: Uint8Array, contentType: 'image/png' | 'image/svg+xml') {
      const id = newId()
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      await storage.put(originalKey(brand.workspaceId, sha256), bytes, contentType)
      await db.insert(assets).values({
        id,
        workspaceId: brand.workspaceId,
        brandId: brand.id,
        sha256,
        contentType,
        byteSize: bytes.byteLength,
        width: 120,
        height: 40,
      })
      return { id, key: originalKey(brand.workspaceId, sha256) }
    }

    const raster = await storeAsset(png(120, 40, 'logo'), 'image/png')
    expect(await logoPictureKey(db, storage, brand.workspaceId, brand.id, raster.id)).toBe(raster.key)
    expect(await logoPictureKey(db, storage, brand.workspaceId, 'another-brand', raster.id)).toBeUndefined()
    expect(await logoPictureKey(db, storage, brand.workspaceId, brand.id, newId())).toBeUndefined()

    const vector = await storeAsset(new TextEncoder().encode(LOGO_SVG), 'image/svg+xml')
    const key = await logoPictureKey(db, storage, brand.workspaceId, brand.id, vector.id)
    expect(key).toBeDefined()
    expect(key).not.toBe(vector.key)
    const drawn = await storage.get(key ?? '')
    expect(drawn && readImageHeader(drawn)?.contentType).toBe('image/png')
    expect(await logoPictureKey(db, storage, brand.workspaceId, brand.id, vector.id)).toBe(key)

    const brandId = newId()
    const otherBrandId = newId()
    await db.insert(brands).values([
      { id: brandId, workspaceId: workspace.id, name: 'Solis Drinks' },
      { id: otherBrandId, workspaceId: workspace.id, name: 'Other Brand' },
    ])
    const sha256 = createHash('sha256').update(`photo-${brandId}`).digest('hex')
    const photoAssetId = newId()
    await db.insert(assets).values({
      id: photoAssetId,
      workspaceId: workspace.id,
      brandId,
      name: 'Festive 12-pack',
      sha256,
      contentType: 'image/png',
      byteSize: 1200,
      width: 800,
      height: 800,
      tags: ['product'],
    })
    const feedId = newId()
    const rowId = newId()
    await db.insert(feeds).values({
      id: feedId,
      workspaceId: workspace.id,
      brandId,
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
      values: { product: 'Festive Pack', option: '12 cans', price: '₹899', photo: photoAssetId },
    })

    expect(await resolvePickedProduct(db, workspace.id, brandId, { feedId, rowId })).toEqual({
      name: 'Festive Pack',
      facts: ['Product: Festive Pack', 'Option: 12 cans', 'Price: ₹899'],
      photoKey: originalKey(workspace.id, sha256),
    })
    await expect(resolvePickedProduct(db, workspace.id, otherBrandId, { feedId, rowId })).rejects.toThrow(StartRefused)
    await expect(resolvePickedProduct(db, workspace.id, brandId, { feedId, rowId: newId() })).rejects.toThrow(
      StartRefused,
    )
  })

  it('routes board rounds and chat Make 4 to two planners when kit looks are active, and falls back when off', async () => {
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
    const app = createApp({ ...appSettings, boss: scanSettings.boss, flowQueue: scanSettings.queue, chatCall: runner })
    const team = await addTeam()
    const askBrand = (method: string, path: string, body?: unknown) =>
      requestOf(app, team.editor, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)

    const kitWith = (looks: BrandLooks) =>
      db
        .insert(brandKits)
        .values({ workspaceId: team.workspace, brandId: team.brand, looks })
        .onConflictDoUpdate({ target: brandKits.brandId, set: { looks } })

    const runRound = async () => {
      const b = OpenedBoard.parse((await askBrand('POST', '/boards', { name: 'Round' })).json)
      const started = await askBrand('POST', `/boards/${b.id}/ai/jobs`, {
        kind: 'round',
        sectionId: newId(),
        takeIds: [newId(), newId(), newId(), newId()],
        words: 'Snacks for the school tiffin',
        pictures: [],
        size: { width: 1080, height: 1080 },
      })
      expect(started.status).toBe(201)
      return RoundInput.parse((await jobRow((started.json as { job: string }).job)).input)
    }

    expect((await runRound()).looks).toBeUndefined()
    await kitWith(LOOKS)
    expect((await runRound()).looks).toBe(true)

    const chatBoard = OpenedBoard.parse((await askBrand('POST', '/boards', { name: 'Chat' })).json)
    const chat = BoardChatSummary.parse((await askBrand('POST', `/boards/${chatBoard.id}/chats`, {})).json)
    const sent = await askBrand('POST', `/boards/${chatBoard.id}/chats/${chat.id}/messages`, {
      text: 'Make 4 ads for the whole brand, for the school tiffin',
    })
    expect(sent.status).toBe(201)
    const chatJob = SendBoardChatMessageResponse.parse(sent.json).assistantMessage.payload.job
    if (!chatJob) throw new Error('no job')
    expect(RoundInput.parse((await jobRow(chatJob.jobId)).input).looks).toBe(true)

    await kitWith({ ...LOOKS, off: LOOKS.looks.map((look) => look.id) })
    expect((await runRound()).looks).toBeUndefined()
  })
})
