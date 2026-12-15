// Seeding waiting AI takes, tree-layout sections, and parent->child connectors onto a Board (#493).
import { newId, type Tx } from '@dazbee/db'
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import {
  type BoardConnector,
  type BoardContent,
  type BoardPicture,
  defaultBoardPageId,
  grownToFit,
  MAX_CONNECTOR_LABEL,
  type Member,
  type Rect,
  rowAsTreeChild,
  rowInEmptySpace,
  rowInSection,
  wholeBox,
} from '@dazbee/schema'

import { writeBoard } from '../boards/boards.ts'
import { StartRefused } from './start-job.ts'

export interface WaitingTakesSeed {
  pageId?: string
  sectionId: string
  sectionTitle: string
  prompt?: string
  besideId?: string
  parentTakeId?: string
  connectorLabel?: string
  takes: { takeId: string; name: string; width: number; height: number }[]
}

/**
 * Puts a job's waiting AI pictures on the Board. Root briefs stack downward (`rowInEmptySpace`),
 * child branches (`More like this`, `Other sizes`) branch to the right of their parent take's
 * section (`rowAsTreeChild`) with an auto-seeded labeled `BoardConnector`, and existing sections
 * grow to fit. Pictures already on the Board are left untouched.
 */
export async function seedWaitingTakes(tx: Tx, boardId: string, member: Member, seed: WaitingTakesSeed) {
  await writeBoard(tx, boardId, member, (content) => {
    if (seed.takes.some((t) => content.pictures[t.takeId] && !content.pictures[t.takeId]?.ai))
      throw new StartRefused('Those ids are pictures already', 409)
    const missing = seed.takes.filter((t) => !content.pictures[t.takeId])
    if (missing.length === 0) return null

    const fallbackPageId = defaultBoardPageId(content)
    const existing = content.sections[seed.sectionId]
    const sections = { ...content.sections }
    const connectors: Record<string, BoardConnector> = { ...content.connectors }
    let pageId: string
    let rects: Rect[]
    if (existing) {
      pageId = existing.pageId ?? fallbackPageId
      const beside = seed.besideId === undefined ? undefined : content.pictures[seed.besideId]
      const besideInSection = beside?.sectionId === seed.sectionId ? beside : undefined
      rects = rowInSection(content, existing, seed.sectionId, missing, besideInSection)
      sections[seed.sectionId] = { ...existing, ...wholeBox(grownToFit(existing, rects)) }
    } else {
      const parentTake = seed.parentTakeId ? content.pictures[seed.parentTakeId] : undefined
      if (parentTake && seed.parentTakeId) {
        pageId = parentTake.pageId ?? fallbackPageId
        const parentSection = parentTake.sectionId ? content.sections[parentTake.sectionId] : undefined
        const parentBox: Rect = parentSection ?? parentTake
        const placed = rowAsTreeChild(content, pageId, parentBox, missing)
        rects = placed.items
        sections[seed.sectionId] = {
          title: seed.sectionTitle,
          ...wholeBox(placed.section),
          order: nextOrder(Object.values(sections).map((s) => s.order)),
          pageId,
        }
        const label = seed.connectorLabel?.trim().slice(0, MAX_CONNECTOR_LABEL)
        connectors[newId()] = {
          from: seed.parentTakeId,
          to: seed.sectionId,
          endArrow: true,
          ...(label ? { label } : {}),
          order: nextOrder(Object.values(connectors).map((c) => c.order)),
          pageId,
        }
      } else {
        pageId = seed.pageId && content.pages[seed.pageId] ? seed.pageId : fallbackPageId
        const placed = rowInEmptySpace(content, pageId, missing)
        rects = placed.items
        sections[seed.sectionId] = {
          title: seed.sectionTitle,
          ...wholeBox(placed.section),
          order: nextOrder(Object.values(sections).map((s) => s.order)),
          pageId,
        }
      }
    }

    const pictures: Record<string, BoardPicture> = { ...content.pictures }
    let order = nextOrder(stackOrders(content))
    missing.forEach((item, n) => {
      const at = rects[n] ?? { x: 0, y: 0 }
      pictures[item.takeId] = {
        name: item.name,
        x: Math.round(at.x),
        y: Math.round(at.y),
        width: item.width,
        height: item.height,
        order,
        pageId,
        sectionId: seed.sectionId,
        ai: { state: 'waiting', versions: [], ...(seed.prompt ? { prompt: seed.prompt } : {}) },
      }
      order = boardOrderBetween(order, null)
    })
    return { ...content, sections, pictures, connectors }
  })
}

const KNOWN_RATIOS: readonly [number, string][] = [
  [1, '1:1'],
  [4 / 5, '4:5'],
  [5 / 4, '5:4'],
  [9 / 16, '9:16'],
  [16 / 9, '16:9'],
  [2 / 3, '2:3'],
  [3 / 2, '3:2'],
  [1200 / 628, '1.91:1'],
]

/** Formats resized output dimensions into a concise connector pill label (e.g. `9:16 · 1:1`). */
export function formatSizesConnectorLabel(sizes: readonly { width: number; height: number }[]): string {
  const parts = sizes.map(({ width, height }) => {
    const ratio = width / Math.max(1, height)
    const match = KNOWN_RATIOS.find(([target]) => Math.abs(ratio - target) < 0.03)
    return match ? match[1] : `${width}×${height}`
  })
  return parts.join(' · ').slice(0, MAX_CONNECTOR_LABEL)
}

function stackOrders(content: Pick<BoardContent, 'pictures' | 'notes'>): string[] {
  return [content.pictures, content.notes].flatMap((kind) => Object.values(kind).map((item) => item.order))
}

function nextOrder(existing: string[]): string {
  if (existing.length === 0) return boardOrderBetween(null, null)
  let last = existing[0] as string
  for (let i = 1; i < existing.length; i += 1) {
    const item = existing[i] as string
    if (item > last) last = item
  }
  return boardOrderBetween(last, null)
}
