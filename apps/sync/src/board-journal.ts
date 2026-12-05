// A Board's Postgres journal for `BoardHost` (ADR-0026): wraps `packages/db`'s fenced `board_saves`
// and `board_journal` operations, turning `'gone'` into `DesignGone` and `'fenced'` into `Fenced`.
import {
  appendBoardRows,
  buryBoardRows,
  type Db,
  foldBoardRows,
  parseBoardRows,
  readBoardRows,
  type WriteResult,
} from '@dazbee/db'
import type { BoardJournal } from '@dazbee/doc/board-sync'
import { DesignGone, Fenced } from '@dazbee/doc/sync'

/** The Postgres journal of Board `boardId`. */
export function pgBoardJournal(
  db: Db,
  boardId: string,
  turn: () => Promise<void> = () => Promise.resolve(),
): BoardJournal {
  return {
    load: async () => {
      const raw = await readBoardRows(db, boardId)
      if (!raw) throw new DesignGone(`board ${boardId} has no stored rows`)
      await turn()
      return parseBoardRows(raw)
    },
    append: async (entries, expected) =>
      stored(await appendBoardRows(db, boardId, entries, expected), boardId, expected),
    fold: async (saved, expected) => {
      await turn()
      stored(await foldBoardRows(db, boardId, saved, expected), boardId, expected)
    },
    bury: async (saved, expected, from, reason) => {
      await turn()
      stored(await buryBoardRows(db, boardId, saved, expected, from, reason), boardId, expected)
    },
  }
}

function stored(result: WriteResult, boardId: string, expected: number) {
  if (result === 'gone') throw new DesignGone(`board ${boardId} has no stored rows`)
  if (result === 'fenced') throw new Fenced(`another writer moved board ${boardId}'s journal past entry ${expected}`)
}
