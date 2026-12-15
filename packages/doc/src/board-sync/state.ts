// A Board's synced state (ADR-0026): copy-on-write overlay over the six flat record maps of
// `BoardContent` (`pages`, `sections`, `pictures`, `notes`, `connectors`, `comments`),
// schema checks, size accounting, and journal replay.
import {
  BOARD_SYNC_LIMITS,
  type BoardChange,
  BoardComment,
  BoardConnector,
  type BoardContent,
  type BoardEntry,
  BoardNote,
  BoardPage,
  BoardPart,
  BoardPicture,
  type BoardRecords,
  type BoardSaved,
  BoardSection,
  type BoardSize,
  isRecord,
  type RejectReason,
  type SavedTab,
} from '@dazbee/schema'

import { idIssue } from '../repair.ts'
import { utf8Length } from '../sync/checks.ts'

/** A single Board record, treated as immutable once stored. */
export type BoardRec = Readonly<Record<string, unknown>>

/** What a Board journal load gives the server core. */
export interface BoardLoaded {
  saved: BoardSaved
  journal: BoardEntry[]
  /** The last entry any write stored: the fence a writer names. */
  lastEntry: number
}

/** A Board change set rejection: wire reason plus log words. */
export class BoardChangeRejected extends Error {
  readonly reason: RejectReason

  constructor(reason: RejectReason, words: string) {
    super(words)
    this.reason = reason
  }
}

export const BOARD_PARTS: readonly BoardPart[] = BoardPart.options

export const BOARD_RECORDS_OF: Readonly<Record<BoardPart, keyof BoardContent>> = {
  page: 'pages',
  section: 'sections',
  picture: 'pictures',
  note: 'notes',
  connector: 'connectors',
  comment: 'comments',
}

const BOARD_PARSERS = {
  page: BoardPage,
  section: BoardSection,
  picture: BoardPicture,
  note: BoardNote,
  connector: BoardConnector,
  comment: BoardComment,
} as const

const BOARD_PART_CAPS: Readonly<Record<BoardPart, number>> = {
  page: BOARD_SYNC_LIMITS.pages,
  picture: BOARD_SYNC_LIMITS.pictures,
  note: BOARD_SYNC_LIMITS.notes,
  section: BOARD_SYNC_LIMITS.sections,
  connector: BOARD_SYNC_LIMITS.connectors,
  comment: BOARD_SYNC_LIMITS.comments,
}

const BOARD_KEYS: Readonly<Record<BoardPart, ReadonlySet<string>>> = {
  page: new Set(Object.keys(BoardPage.shape)),
  section: new Set(Object.keys(BoardSection.shape)),
  picture: new Set(Object.keys(BoardPicture.shape)),
  note: new Set(Object.keys(BoardNote.shape)),
  connector: new Set(Object.keys(BoardConnector.shape)),
  comment: new Set(Object.keys(BoardComment.shape)),
}

/** UTF-8 byte length of an empty serialized `BoardContent`. */
const EMPTY_BOARD_BYTES = utf8Length(
  JSON.stringify({ pages: {}, sections: {}, pictures: {}, notes: {}, connectors: {}, comments: {} }),
)

/** Cached UTF-8 JSON byte length of each immutable Board record. */
const recordSizes = new WeakMap<BoardRec, number>()

export class BoardState {
  readonly #base: BoardState | undefined
  readonly #records: Record<BoardPart, Map<string, BoardRec | null>>
  #counts: Record<BoardPart, number>
  #bytes: number

  private constructor(base?: BoardState) {
    this.#base = base
    this.#records = {
      page: new Map(),
      section: new Map(),
      picture: new Map(),
      note: new Map(),
      connector: new Map(),
      comment: new Map(),
    }
    this.#counts = base ? { ...base.#counts } : { page: 0, section: 0, picture: 0, note: 0, connector: 0, comment: 0 }
    this.#bytes = base ? base.#bytes : EMPTY_BOARD_BYTES
  }

  static fromRecords(records: BoardRecords): BoardState {
    const state = new BoardState()
    for (const part of BOARD_PARTS) {
      const map = records[BOARD_RECORDS_OF[part]]
      for (const [id, rec] of Object.entries(map ?? {})) {
        if (isRecord(rec)) {
          const prevCount = state.#counts[part]
          state.#records[part].set(id, rec)
          state.#counts[part] = prevCount + 1
          state.#bytes += (prevCount > 0 ? 1 : 0) + entryBytes(id, rec)
        }
      }
    }
    return state
  }

  overlay(): BoardState {
    return new BoardState(this)
  }

  get(part: BoardPart, id: string): BoardRec | undefined {
    const own = this.#records[part].get(id)
    if (own !== undefined) return own ?? undefined
    return this.#base?.get(part, id)
  }

  count(part: BoardPart): number {
    return this.#counts[part]
  }

  ids(part: BoardPart): string[] {
    const out = new Set<string>(this.#base ? this.#base.ids(part) : [])
    for (const [id, rec] of this.#records[part]) {
      if (rec === null) out.delete(id)
      else out.add(id)
    }
    return [...out]
  }

  /** Applies `changes` to this overlay and returns the touched `[part, id]` keys. */
  apply(changes: readonly BoardChange[], mode: 'strict' | 'lenient'): Map<string, { part: BoardPart; id: string }> {
    const touched = new Map<string, { part: BoardPart; id: string }>()
    for (const change of changes) {
      if (change.op === 'create') {
        const existing = this.get(change.part, change.id)
        if (existing) {
          if (mode === 'strict')
            throw new BoardChangeRejected('cannotApply', `${change.part} ${change.id} already exists`)
          continue
        }
        const idErr = idIssue(change.id)
        if (idErr && mode === 'strict') throw new BoardChangeRejected('invalidRecord', idErr)
        const prevCount = this.#counts[change.part]
        this.#records[change.part].set(change.id, change.record)
        this.#counts[change.part] = prevCount + 1
        this.#bytes += (prevCount > 0 ? 1 : 0) + entryBytes(change.id, change.record)
        touched.set(`${change.part}/${change.id}`, { part: change.part, id: change.id })
        continue
      }
      if (change.op === 'delete') {
        const existing = this.get(change.part, change.id)
        if (!existing) continue
        const prevCount = this.#counts[change.part]
        this.#records[change.part].set(change.id, null)
        this.#counts[change.part] = prevCount - 1
        this.#bytes -= (prevCount > 1 ? 1 : 0) + entryBytes(change.id, existing)
        touched.set(`${change.part}/${change.id}`, { part: change.part, id: change.id })
        continue
      }
      const { part, id, key } = change.value
      const existing = this.get(part, id)
      if (!existing) {
        if (mode === 'strict') throw new BoardChangeRejected('cannotApply', `${part} ${id} does not exist`)
        continue
      }
      if (!BOARD_KEYS[part].has(key)) {
        if (mode === 'strict') throw new BoardChangeRejected('cannotApply', `${part} has no key "${key}"`)
        continue
      }
      const next: Record<string, unknown> =
        change.to === undefined
          ? Object.fromEntries(Object.entries(existing).filter(([k]) => k !== key))
          : { ...existing, [key]: change.to }
      this.#records[part].set(id, next)
      this.#bytes += recordBytes(next) - recordBytes(existing)
      touched.set(`${part}/${id}`, { part, id })
    }
    return touched
  }

  /** Commits this overlay's mutations into its base state. */
  commit(): void {
    const base = this.#base
    if (!base) return
    for (const part of BOARD_PARTS) {
      for (const [id, rec] of this.#records[part]) {
        if (rec === null) {
          if (base.#base === undefined) base.#records[part].delete(id)
          else base.#records[part].set(id, null)
        } else {
          base.#records[part].set(id, rec)
        }
      }
      this.#records[part].clear()
    }
    base.#counts = { ...this.#counts }
    base.#bytes = this.#bytes
  }

  toContent(): BoardContent {
    const out: Record<string, Record<string, BoardRec>> = {
      pages: {},
      sections: {},
      pictures: {},
      notes: {},
      connectors: {},
      comments: {},
    }
    for (const part of BOARD_PARTS) {
      const bucket = out[BOARD_RECORDS_OF[part]]
      if (!bucket) continue
      for (const id of this.ids(part)) {
        const rec = this.get(part, id)
        if (rec) bucket[id] = rec
      }
    }
    return out as unknown as BoardContent
  }

  size(): BoardSize {
    return {
      pages: this.#counts.page,
      pictures: this.#counts.picture,
      notes: this.#counts.note,
      sections: this.#counts.section,
      connectors: this.#counts.connector,
      comments: this.#counts.comment,
      bytes: this.#bytes,
    }
  }
}

/** Result of replaying a Board's saved state + journal entries. */
export interface BoardReplayed {
  state: BoardState
  tabs: Map<number, SavedTab>
  nextTabId: number
  seq: number
  entry: number
  log: { changeSet: Extract<BoardEntry, { kind: 'accepted' }>['changeSet']; bytes: number }[]
  dead?: { from: number; reason: string }
}

/** Validates touched Board records against their Zod schemas and checks Board size limits, returning the computed size once. */
export function checkBoardChangeSet(
  after: BoardState,
  touched: ReadonlyMap<string, { part: BoardPart; id: string }>,
  limits: {
    pages: number
    pictures: number
    notes: number
    sections: number
    connectors: number
    comments: number
    bytes: number
  },
): { ok: true; size: BoardSize } | { ok: false; reason: RejectReason; words: string } {
  let touchedPage = false
  const deletedPages = new Set<string>()
  for (const { part, id } of touched.values()) {
    const rec = after.get(part, id)
    if (part === 'page') {
      touchedPage = true
      if (!rec) deletedPages.add(id)
    }
    if (!rec) continue
    const parsed = BOARD_PARSERS[part].safeParse(rec)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const at = issue?.path.length ? `${issue.path.join('.')}: ` : ''
      return { ok: false, reason: 'invalidRecord', words: `${part} ${id}: ${at}${issue?.message ?? 'invalid'}` }
    }
    if (part !== 'page' && after.count('page') > 0 && rec.pageId !== undefined) {
      const pageId = String(rec.pageId)
      if (!after.get('page', pageId)) {
        return { ok: false, reason: 'structure', words: `${part} ${id} names missing page ${pageId}` }
      }
    }
  }
  if (touchedPage && after.count('page') === 0) {
    return { ok: false, reason: 'structure', words: 'a board keeps at least one page' }
  }
  if (deletedPages.size > 0) {
    for (const part of BOARD_PARTS) {
      if (part === 'page') continue
      for (const id of after.ids(part)) {
        const rec = after.get(part, id)
        if (rec?.pageId !== undefined && deletedPages.has(String(rec.pageId))) {
          return { ok: false, reason: 'structure', words: `page ${String(rec.pageId)} still holds ${part} ${id}` }
        }
      }
    }
  }
  const size = after.size()
  const maxes: [BoardPart, number, number][] = [
    ['page', size.pages, limits.pages],
    ['picture', size.pictures, limits.pictures],
    ['note', size.notes, limits.notes],
    ['section', size.sections, limits.sections],
    ['connector', size.connectors, limits.connectors],
    ['comment', size.comments, limits.comments],
  ]
  for (const [part, count, max] of maxes) {
    if (count > max) return { ok: false, reason: 'designTooBig', words: `${count} ${part}s, past ${max}` }
  }
  if (size.bytes > limits.bytes)
    return { ok: false, reason: 'designTooBig', words: `${size.bytes} bytes, past ${limits.bytes}` }
  return { ok: true, size }
}

/** Validates touched Board records against their Zod schemas and checks Board size limits. */
export function validateBoardChangeSet(
  after: BoardState,
  touched: ReadonlyMap<string, { part: BoardPart; id: string }>,
  limits: {
    pages: number
    pictures: number
    notes: number
    sections: number
    connectors: number
    comments: number
    bytes: number
  },
): { reason: RejectReason; words: string } | undefined {
  const checked = checkBoardChangeSet(after, touched, limits)
  return checked.ok ? undefined : { reason: checked.reason, words: checked.words }
}

/** Checks per-change-set caps before applying changes. */
export function boardCapIssue(
  changes: readonly BoardChange[],
  maxChanges: number,
): { reason: RejectReason; words: string } | undefined {
  if (changes.length > maxChanges) {
    return { reason: 'tooManyChanges', words: `${changes.length} changes, past ${maxChanges}` }
  }
  const counts: Record<BoardPart, Set<string>> = {
    page: new Set(),
    section: new Set(),
    picture: new Set(),
    note: new Set(),
    connector: new Set(),
    comment: new Set(),
  }
  for (const change of changes) {
    const { part, id } = change.op === 'set' ? change.value : change
    counts[part].add(id)
  }
  for (const part of BOARD_PARTS) {
    if (counts[part].size > BOARD_PART_CAPS[part]) {
      return { reason: 'tooManyChanges', words: `${counts[part].size} ${part}s, past ${BOARD_PART_CAPS[part]}` }
    }
  }
  return undefined
}

/** The initial `BoardSaved` row written when a Board is created. */
export function firstBoardSaved(content: BoardContent, syncId: string): BoardSaved {
  return {
    syncId,
    entry: 0,
    seq: 0,
    state: content,
    tabs: {},
    nextTabId: 1,
  }
}

/** Replays a Board's saved snapshot plus journal entries, isolating any unreplayable tail. */
export function replayBoard(loaded: BoardLoaded): BoardReplayed {
  const state = BoardState.fromRecords(loaded.saved.state)
  const tabs = new Map<number, SavedTab>(
    Object.entries(loaded.saved.tabs).map(([id, tab]) => [Number(id), { ...tab, rejected: [...tab.rejected] }]),
  )
  let nextTabId = loaded.saved.nextTabId
  let seq = loaded.saved.seq
  let entry = loaded.saved.entry
  const log: BoardReplayed['log'] = []

  for (const [at, item] of loaded.journal.entries()) {
    if (item.entry <= entry) continue
    if (item.entry !== entry + 1) {
      nextTabId = advanceTabIdPast(nextTabId, loaded.journal.slice(at))
      return { state, tabs, nextTabId, seq, entry, log, dead: { from: item.entry, reason: 'entry gap' } }
    }
    if (item.kind === 'issued') {
      for (const dropped of item.dropped) tabs.delete(dropped)
      tabs.set(item.tabId, {
        member: item.member,
        secretHash: item.secretHash,
        lastChangeSet: 0,
        rejected: [],
        lastSeen: item.at,
      })
      nextTabId = Math.max(nextTabId, item.tabId + 1)
      entry = item.entry
      continue
    }
    if (item.kind === 'rejected') {
      const tab = tabs.get(item.tabId)
      if (tab) {
        tab.lastChangeSet = Math.max(tab.lastChangeSet, item.changeSetId)
        tab.rejected = [...tab.rejected, item.changeSetId].slice(-BOARD_SYNC_LIMITS.rejectedIds)
      }
      entry = item.entry
      continue
    }
    const overlay = state.overlay()
    try {
      overlay.apply(item.changeSet.changes, 'strict')
      overlay.commit()
    } catch (error) {
      nextTabId = advanceTabIdPast(nextTabId, loaded.journal.slice(at))
      return { state, tabs, nextTabId, seq, entry, log, dead: { from: item.entry, reason: String(error) } }
    }
    seq = item.changeSet.seq
    entry = item.entry
    log.push({ changeSet: item.changeSet, bytes: item.bytes })
    if (item.changeSet.author > 0) {
      const tab = tabs.get(item.changeSet.author)
      if (tab) tab.lastChangeSet = Math.max(tab.lastChangeSet, item.changeSet.changeSetId)
    }
  }
  return { state, tabs, nextTabId, seq, entry, log }
}

/** Replays `loaded` and returns the Board's current `BoardContent` and sync metadata. */
export function storedBoard(loaded: BoardLoaded): { content: BoardContent; syncId: string; seq: number } {
  const replayed = replayBoard(loaded)
  return { content: replayed.state.toContent(), syncId: loaded.saved.syncId, seq: replayed.seq }
}

/** Cached UTF-8 JSON byte length of one Board record. */
function recordBytes(rec: BoardRec): number {
  let size = recordSizes.get(rec)
  if (size === undefined) {
    size = utf8Length(JSON.stringify(rec))
    recordSizes.set(rec, size)
  }
  return size
}

/** UTF-8 byte length added to a Board bucket by `"<id>":<rec>` (without its separator comma). */
function entryBytes(id: string, rec: BoardRec): number {
  return utf8Length(JSON.stringify(id)) + 1 + recordBytes(rec)
}

/** Ensures a dead `'issued'` entry's tab id is never issued again after burying the tail. */
function advanceTabIdPast(nextTabId: number, dead: readonly BoardEntry[]): number {
  let next = nextTabId
  for (const item of dead) if (item.kind === 'issued') next = Math.max(next, item.tabId + 1)
  return next
}
