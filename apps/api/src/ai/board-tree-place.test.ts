// API-level tree layout, connector auto-seeding, and manual-move invariant tests (Spec B, #493).
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiBoardTakes, newId } from '@dazbee/db'
import { OpenedBoard, type Rect, TREE_COL_GAP, TREE_ROW_GAP } from '@dazbee/schema'

import { writeBoard } from '../boards/boards.ts'
import { db, requestOf } from '../test-api.ts'
import { addTeam, aiApp, type Team } from './test-ai-api.ts'

function askBrand(team: Team, method: string, path: string, body?: unknown) {
  return requestOf(aiApp, team.editor, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

describe('board tree placement and connectors (#493)', () => {
  it('places root briefs downward, branches child sections to the right with connectors, and never moves person-placed items across 3 rounds', async () => {
    const team = await addTeam()
    const created = OpenedBoard.parse((await askBrand(team, 'POST', '/boards', { name: 'Tree Board' })).json)
    const boardId = created.id

    // Seed a person-placed sticky note on the board before any AI round.
    const noteSpot = { x: 250, y: 180 }
    await db.transaction((tx) =>
      writeBoard(tx, boardId, { userId: 'test-editor', workspaceId: team.workspace }, (content) => ({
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

    // 1. Round 1 (root brief): stacks downward below the person-placed note.
    const sec1 = newId()
    const take1Id = newId()
    const take2Id = newId()
    const r1Takes = [take1Id, take2Id, newId(), newId()]
    const r1Res = await askBrand(team, 'POST', `/boards/${boardId}/ai/jobs`, {
      kind: 'round',
      sectionId: sec1,
      takeIds: r1Takes,
      words: 'Diwali cold brew launch',
      pictures: [],
      size: { width: 1080, height: 1350 },
    })
    expect(r1Res.status).toBe(201)

    // Simulate Take 1 landing as ready (both in ai_board_takes and Board content) AND user manually moving Take 2.
    await db
      .update(aiBoardTakes)
      .set({ state: 'arrived' })
      .where(and(eq(aiBoardTakes.boardId, boardId), eq(aiBoardTakes.takeId, take1Id)))
    const movedPos = { x: 120, y: -420 }
    await db.transaction((tx) =>
      writeBoard(tx, boardId, { userId: 'test-editor', workspaceId: team.workspace }, (content) => {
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

    // 2. Round 2 (`More like this` off Take 1): new child section to the right of sec1 + connector `'More like this'`.
    const secMore = newId()
    const moreTakes = [newId(), newId(), newId(), newId()]
    const moreRes = await askBrand(team, 'POST', `/boards/${boardId}/ai/jobs`, {
      kind: 'more-like-this',
      sectionId: secMore,
      besideId: take1Id,
      takeIds: moreTakes,
      likedAssetId: team.picture,
      words: 'More like Take 1',
      pictures: [],
      size: { width: 1080, height: 1350 },
    })
    expect(moreRes.status).toBe(201)

    // 3. Round 3 (`Other sizes` off Take 1): second child section to the right of sec1, dodging secMore + connector `'9:16 · 1:1'`.
    const secSizes = newId()
    const sizeTakes = [
      { takeId: newId(), width: 1080, height: 1920 },
      { takeId: newId(), width: 1080, height: 1080 },
    ]
    const sizesRes = await askBrand(team, 'POST', `/boards/${boardId}/ai/jobs`, {
      kind: 'resize',
      takeId: take1Id,
      pictureAssetId: team.picture,
      sectionId: secSizes,
      sizes: sizeTakes,
    })
    expect(sizesRes.status).toBe(201)

    // 4. Round 4 (second root brief): stacks downward below everything at x = 0.
    const secRoot2 = newId()
    const r4Res = await askBrand(team, 'POST', `/boards/${boardId}/ai/jobs`, {
      kind: 'round',
      sectionId: secRoot2,
      takeIds: [newId(), newId(), newId(), newId()],
      words: 'Summer iced latte push',
      pictures: [],
      size: { width: 1080, height: 1080 },
    })
    expect(r4Res.status).toBe(201)

    const loaded = OpenedBoard.parse((await askBrand(team, 'GET', `/boards/${boardId}`)).json)
    const { sections, connectors, notes, pictures } = loaded.content
    const s1 = sections[sec1]
    const sMore = sections[secMore]
    const sSizes = sections[secSizes]
    const sRoot2 = sections[secRoot2]
    const personNote = notes['person-note']
    const movedTake = pictures[take2Id]
    if (!s1 || !sMore || !sSizes || !sRoot2 || !personNote || !movedTake) {
      throw new Error('expected all seeded sections, person note, and moved take')
    }

    // Root brief 1 stacked below person note (`y = 180 + 160 + 220 = 560`).
    expect(s1.x).toBe(0)
    expect(s1.y).toBe(noteSpot.y + 160 + TREE_ROW_GAP)

    // Both children placed to the right of s1 (`COLGAP = 200`), with zero overlap between them.
    expect(sMore.x).toBe(s1.x + s1.width + TREE_COL_GAP)
    expect(sSizes.x).toBe(s1.x + s1.width + TREE_COL_GAP)
    expect(overlaps(sMore, sSizes)).toBe(false)
    expect(sSizes.y).toBeGreaterThan(sMore.y + sMore.height)

    // Second root brief stacked cleanly below everything at x = 0.
    expect(sRoot2.x).toBe(0)
    expect(sRoot2.y).toBeGreaterThanOrEqual(sSizes.y + sSizes.height + TREE_ROW_GAP)

    // Auto-seeded connectors link parent Take 1 -> child sections with concise labels.
    const allConnectors = Object.values(connectors)
    expect(allConnectors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: take1Id, to: secMore, label: 'More like this', endArrow: true }),
        expect.objectContaining({ from: take1Id, to: secSizes, label: '9:16 · 1:1', endArrow: true }),
      ]),
    )

    // Invariant: person-placed note and manually moved Take 2 kept their exact (x, y).
    expect({ x: personNote.x, y: personNote.y }).toEqual(noteSpot)
    expect({ x: movedTake.x, y: movedTake.y }).toEqual(movedPos)
  })
})
