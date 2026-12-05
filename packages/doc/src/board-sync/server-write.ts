// A change to a Board made outside the sync server (an AI picture arriving, Make editable, a
// snapshot, a whole-board save): computed on the Board's current state, its saved state plus every
// journal entry after it, and stored as the next journal entry, so it never drops a tab's edits.
import {
  BOARD_SYNC_LIMITS,
  type BoardChange,
  type BoardContent,
  type BoardEntry,
  BoardPart,
  type Member,
} from '@dazbee/schema'

import {
  BOARD_RECORDS_OF,
  boardCapIssue,
  BoardChangeRejected,
  type BoardLoaded,
  replayBoard,
  validateBoardChangeSet,
} from './state.ts'

/** The journal entry a server write stores, and the Board's content after it. */
export interface BoardServerWrite {
  entry: Extract<BoardEntry, { kind: 'accepted' }>
  content: BoardContent
}

/** Why a server write was refused: the change is invalid, or the stored journal can't be replayed. */
export type BoardServerWriteRefusal = { refused: 'invalid' | 'unreplayable'; words: string }

const encoder = new TextEncoder()

/**
 * The entry that writes `change` of the Board's current content as member `member`'s change set
 * (author 0, the server), numbered after `loaded.lastEntry`; `'unchanged'` when `change` gives back
 * null or the same content.
 */
export function serverBoardWrite(
  loaded: BoardLoaded & { lastEntry: number },
  member: Member,
  change: (content: BoardContent) => BoardContent | null,
): BoardServerWrite | 'unchanged' | BoardServerWriteRefusal {
  const replayed = replayBoard(loaded)
  if (replayed.dead) return { refused: 'unreplayable', words: replayed.dead.reason }
  const before = replayed.state.toContent()
  const after = change(before)
  if (!after) return 'unchanged'
  const changes = boardChanges(before, after)
  if (changes.length === 0) return 'unchanged'
  const cap = boardCapIssue(changes, BOARD_SYNC_LIMITS.changeSetChanges)
  if (cap) return { refused: 'invalid', words: cap.words }
  const overlay = replayed.state.overlay()
  try {
    const touched = overlay.apply(changes, 'strict')
    const issue = validateBoardChangeSet(overlay, touched, BOARD_SYNC_LIMITS)
    if (issue) return { refused: 'invalid', words: issue.words }
  } catch (error) {
    if (error instanceof BoardChangeRejected) return { refused: 'invalid', words: error.message }
    throw error
  }
  overlay.commit()
  const bytes = encoder.encode(JSON.stringify(changes)).byteLength
  return {
    entry: {
      entry: loaded.lastEntry + 1,
      kind: 'accepted',
      member,
      changeSet: { seq: replayed.seq + 1, author: 0, changeSetId: 0, changes },
      bytes,
    },
    content: replayed.state.toContent(),
  }
}

/** The changes that turn Board content `before` into `after`: records created or deleted whole, fields set or unset. */
export function boardChanges(before: BoardContent, after: BoardContent): BoardChange[] {
  const changes: BoardChange[] = []
  for (const part of BoardPart.options) {
    const from: Record<string, Record<string, unknown>> = before[BOARD_RECORDS_OF[part]]
    const to: Record<string, Record<string, unknown>> = after[BOARD_RECORDS_OF[part]]
    for (const id of Object.keys(from)) {
      if (!(id in to)) changes.push({ op: 'delete', part, id })
    }
    for (const [id, record] of Object.entries(to)) {
      const was = from[id]
      if (!was) {
        changes.push({ op: 'create', part, id, record })
        continue
      }
      for (const key of new Set([...Object.keys(was), ...Object.keys(record)])) {
        if (JSON.stringify(was[key]) === JSON.stringify(record[key])) continue
        changes.push({ op: 'set', value: { part, id, key }, ...(record[key] === undefined ? {} : { to: record[key] }) })
      }
    }
  }
  return changes
}
