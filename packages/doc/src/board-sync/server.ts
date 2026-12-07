// Pure state machine for one synced Board (ADR-0026): orders change sets, validates records and
// limits, enforces edit vs view roles, broadcasts live presence (cursors, selections, notes,
// people colours) and 30fps drag previews, and manages catch-up delta logs and tab resume secrets.
import { nanoid } from 'nanoid'

import {
  type Access,
  BOARD_SYNC_LIMITS,
  type BoardAccepted,
  type BoardCatchUp,
  type BoardEntry,
  type BoardPart,
  type BoardPresence,
  type BoardSaved,
  type BoardServerMessage,
  type BoardSize,
  BoardTabMessage,
  cleanNote,
  type Member,
  PEOPLE_COLOURS,
  PROTOCOL,
  type RejectReason,
  sameMember,
  type SavedTab,
  SYNC_CLOSE,
} from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import type { Closing, Who } from '../sync/server.ts'
import {
  boardCapIssue,
  BoardChangeRejected,
  type BoardLoaded,
  type BoardReplayed,
  type BoardState,
  checkBoardChangeSet,
  replayBoard,
} from './state.ts'

export type BoardServerLimits = { readonly [K in keyof typeof BOARD_SYNC_LIMITS]: number }

export interface BoardServerOptions {
  hashSecret: (secret: string) => string
  newSecret?: () => string
  newSyncId?: () => string
  now?: () => number
  limits?: Partial<BoardServerLimits>
  log?: (line: string) => void
}

export interface BoardOutgoing {
  to: number | 'all'
  except?: number
  message: BoardServerMessage
}

export interface BoardServer {
  syncId(): string
  seq(): number
  state(): BoardState
  size(): BoardSize
  readonly dead: BoardReplayed['dead']
  join(hello: unknown, who: Who): { tabId: number; out: BoardOutgoing[] } | Closing
  leave(tabId: number): BoardOutgoing[]
  setAccess(tabId: number, access: Access): BoardOutgoing[]
  receive(tabId: number, message: unknown, wireBytes: number): BoardOutgoing[] | Closing
  takeJournal(): BoardEntry[]
  save(): BoardSaved
}

type Unnumbered<E = BoardEntry> = E extends BoardEntry ? Omit<E, 'entry'> : never

interface Connected {
  member: Member
  name: string
  agent?: string
  access: Access
  previews: { since: number; count: number }
  presences: { since: number; count: number }
  personKey: string
  person: number
  colour: number
  presence?: BoardPresence
}

/** Maximum deleted picture AI payloads remembered per loaded Board for exact-match undo restoration. */
const MAX_DELETED_AI = 200

/** Opens the pure sync state machine for one Board from its loaded Postgres snapshot + journal. */
export function openBoardServer(loaded: BoardLoaded, options: BoardServerOptions): BoardServer {
  const limits: BoardServerLimits = { ...BOARD_SYNC_LIMITS, ...options.limits }
  const now = options.now ?? Date.now
  const newSecret = options.newSecret ?? (() => nanoid(32))
  const newSyncId = options.newSyncId ?? (() => nanoid(16))
  const log = options.log ?? (() => {})

  const replayed = replayBoard(loaded)
  const syncId = replayed.dead ? newSyncId() : loaded.saved.syncId
  const state = replayed.state
  const tabs = replayed.tabs
  let nextTabId = replayed.nextTabId
  let seq = replayed.seq
  // Entry numbers never go back: after a dead tail they go on from the last one stored.
  let entry = replayed.dead ? loaded.lastEntry : replayed.entry
  let currentSize = state.size()
  const catchUpLog = [...replayed.log]
  let logBytes = catchUpLog.reduce((sum, item) => sum + item.bytes, 0)
  trimLog()

  const connected = new Map<number, Connected>()
  const people = new Map<string, { person: number; colour: number; tabs: number }>()
  let nextPerson = 1
  const pendingJournal: BoardEntry[] = []
  const deletedAi = new Map<string, unknown>()

  function record(item: Unnumbered): BoardEntry {
    entry += 1
    const numbered = { ...item, entry } as BoardEntry
    pendingJournal.push(numbered)
    return numbered
  }

  function trimLog() {
    while (catchUpLog.length > limits.logChangeSets || logBytes > limits.logBytes) {
      const oldest = catchUpLog.shift()
      if (!oldest) break
      logBytes -= oldest.bytes
    }
  }

  function personOf(who: Who): { key: string; person: number; colour: number } {
    const key =
      who.agent !== undefined
        ? `agent:${who.member.workspaceId}:${who.member.userId}:${who.agent}`
        : `member:${who.member.workspaceId}:${who.member.userId}`
    const existing = people.get(key)
    if (existing) {
      existing.tabs += 1
      return { key, person: existing.person, colour: existing.colour }
    }
    const used = new Set([...people.values()].map((p) => p.colour))
    let colour = 0
    for (let i = 0; i < PEOPLE_COLOURS.length; i += 1) {
      if (!used.has(i)) {
        colour = i
        break
      }
    }
    const assigned = { person: nextPerson, colour, tabs: 1 }
    nextPerson += 1
    people.set(key, assigned)
    return { key, person: assigned.person, colour: assigned.colour }
  }

  function releasePerson(key: string) {
    const held = people.get(key)
    if (!held) return
    held.tabs -= 1
    if (held.tabs <= 0) people.delete(key)
  }

  function catchUpFor(resumeSeq: number | undefined, waiting: number): BoardCatchUp {
    if (resumeSeq === undefined || resumeSeq > seq) return { board: state.toContent() }
    if (resumeSeq === seq) return { changeSets: [] }
    const first = catchUpLog[0]?.changeSet.seq
    if (first === undefined || resumeSeq + 1 < first) return { board: state.toContent() }
    const missed = catchUpLog.filter((item) => item.changeSet.seq > resumeSeq).map((item) => item.changeSet)
    if (missed.length * Math.max(1, waiting) > limits.catchUpWork) return { board: state.toContent() }
    return { changeSets: missed }
  }

  function join(raw: unknown, who: Who): { tabId: number; out: BoardOutgoing[] } | Closing {
    const parsed = BoardTabMessage.safeParse(raw)
    if (!parsed.success || parsed.data.type !== 'hello') {
      return { close: SYNC_CLOSE.protocol, reason: 'a connection starts with hello' }
    }
    const hello = parsed.data
    if (hello.protocol !== PROTOCOL) {
      return { close: SYNC_CLOSE.protocol, reason: `protocol ${hello.protocol} is not ${PROTOCOL}` }
    }
    const at = now()
    let tabId: number
    let secret: string
    let resumeSeq: number | undefined

    const resume = hello.resume
    const stored = resume && resume.syncId === syncId ? tabs.get(resume.tabId) : undefined
    if (
      resume &&
      stored &&
      sameMember(stored.member, who.member) &&
      stored.secretHash === options.hashSecret(resume.secret)
    ) {
      tabId = resume.tabId
      secret = resume.secret
      stored.lastSeen = at
      resumeSeq = resume.seq
    } else {
      tabId = nextTabId
      nextTabId += 1
      secret = newSecret()
      const dropped = dropExcessTabs(at)
      const secretHash = options.hashSecret(secret)
      tabs.set(tabId, { member: who.member, secretHash, lastChangeSet: 0, rejected: [], lastSeen: at })
      record({ kind: 'issued', tabId, member: who.member, secretHash, at, dropped })
    }

    const savedTab = tabs.get(tabId)
    const displayName = who.agent ? `${who.agent} (agent)` : who.name
    const prev = connected.get(tabId)
    const assigned = personOf(who)
    if (prev) releasePerson(prev.personKey)
    connected.set(tabId, {
      member: who.member,
      name: displayName,
      ...(who.agent !== undefined ? { agent: who.agent } : {}),
      access: who.access,
      previews: { since: at, count: 0 },
      presences: { since: at, count: 0 },
      personKey: assigned.key,
      person: assigned.person,
      colour: assigned.colour,
    })

    const tabNames: Record<number, string> = {}
    for (const [id, conn] of connected) tabNames[id] = conn.name

    const out: BoardOutgoing[] = [
      {
        to: tabId,
        message: {
          type: 'welcome',
          syncId,
          tabId,
          seq,
          secret,
          access: who.access,
          size: { ...currentSize },
          tabs: tabNames,
          processed: {
            lastChangeSet: savedTab?.lastChangeSet ?? 0,
            rejected: [...(savedTab?.rejected ?? [])],
          },
          catchUp: catchUpFor(resumeSeq, hello.waiting),
          presence: true,
          presenceNote: true,
          presencePage: true,
        },
      },
      { to: 'all', except: tabId, message: { type: 'joined', tabId, name: displayName } },
    ]
    // Send existing connected tabs' live presence to the joining tab.
    for (const [otherId, conn] of connected) {
      if (otherId === tabId || !conn.presence) continue
      out.push({
        to: tabId,
        message: {
          type: 'presence',
          tabId: otherId,
          person: conn.person,
          colour: conn.colour,
          ...(conn.agent !== undefined ? { agent: true as const } : {}),
          presence: conn.presence,
        },
      })
    }
    return { tabId, out }
  }

  function dropExcessTabs(at: number): number[] {
    if (tabs.size < limits.tabIds) return []
    const candidates = [...tabs.entries()]
      .filter(([id]) => !connected.has(id))
      .sort((a, b) => a[1].lastSeen - b[1].lastSeen)
    const dropped: number[] = []
    for (const [id, tab] of candidates) {
      if (tabs.size - dropped.length < limits.tabIds) break
      if (at - tab.lastSeen < limits.tabIdleMs && tabs.size - dropped.length < limits.tabIds) break
      tabs.delete(id)
      dropped.push(id)
    }
    return dropped
  }

  function leave(tabId: number): BoardOutgoing[] {
    const conn = connected.get(tabId)
    if (!conn) return []
    connected.delete(tabId)
    releasePerson(conn.personKey)
    return [{ to: 'all', except: tabId, message: { type: 'left', tabId } }]
  }

  function setAccess(tabId: number, access: Access): BoardOutgoing[] {
    const conn = connected.get(tabId)
    if (!conn || conn.access === access) return []
    conn.access = access
    return [{ to: tabId, message: { type: 'access', access } }]
  }

  function receive(tabId: number, raw: unknown, wireBytes: number): BoardOutgoing[] | Closing {
    const conn = connected.get(tabId)
    if (!conn) return []
    if (wireBytes > limits.messageBytes) {
      return { close: SYNC_CLOSE.protocol, reason: 'message over the limit' }
    }
    const parsed = BoardTabMessage.safeParse(raw)
    if (!parsed.success) {
      return { close: SYNC_CLOSE.protocol, reason: 'malformed message' }
    }
    const msg = parsed.data
    switch (msg.type) {
      case 'hello':
      case 'token':
        return { close: SYNC_CLOSE.protocol, reason: `unexpected ${msg.type}` }
      case 'ping':
        return [{ to: tabId, message: { type: 'pong' } }]
      case 'presence': {
        if (wireBytes > limits.presenceBytes) return []
        const at = now()
        if (at - conn.presences.since >= 1_000) conn.presences = { since: at, count: 0 }
        if (conn.presences.count >= limits.presencePerSecond) return []
        conn.presences.count += 1
        const note = conn.agent !== undefined && msg.note !== undefined ? cleanNote(msg.note) : undefined
        const presence: BoardPresence = {
          pointer: msg.pointer,
          selection: msg.selection,
          ...(msg.pageId !== undefined ? { pageId: msg.pageId } : {}),
          ...(note ? { note } : {}),
        }
        conn.presence = presence
        return [
          {
            to: 'all',
            except: tabId,
            message: {
              type: 'presence',
              tabId,
              person: conn.person,
              colour: conn.colour,
              ...(conn.agent !== undefined ? { agent: true as const } : {}),
              presence,
            },
          },
        ]
      }
      case 'preview': {
        if (conn.access !== 'edit') return []
        if (wireBytes > limits.previewBytes) return []
        const at = now()
        if (at - conn.previews.since >= 1_000) conn.previews = { since: at, count: 0 }
        if (conn.previews.count >= limits.previewsPerSecond) return []
        conn.previews.count += 1
        return [
          { to: 'all', except: tabId, message: { type: 'preview', tabId, after: msg.after, changes: msg.changes } },
        ]
      }
      case 'changes':
        return handleChanges(tabId, conn, msg, wireBytes)
    }
  }

  function handleChanges(
    tabId: number,
    conn: Connected,
    msg: Extract<BoardTabMessage, { type: 'changes' }>,
    wireBytes: number,
  ): BoardOutgoing[] {
    const savedTab = tabs.get(tabId)
    if (savedTab && msg.id <= savedTab.lastChangeSet) {
      return []
    }
    const reject = (reason: RejectReason, words: string): BoardOutgoing[] => {
      log(`board reject tab ${tabId} cs ${msg.id} (${reason}): ${words}`)
      if (savedTab) {
        savedTab.lastChangeSet = Math.max(savedTab.lastChangeSet, msg.id)
        savedTab.rejected = [...savedTab.rejected, msg.id].slice(-limits.rejectedIds)
      }
      record({ kind: 'rejected', tabId, changeSetId: msg.id })
      return [{ to: tabId, message: { type: 'reject', changeSetId: msg.id, reason } }]
    }

    if (conn.access !== 'edit') return reject('viewOnly', 'view-only member cannot edit board')
    if (msg.base > seq) return reject('baseInFuture', `base ${msg.base} is past seq ${seq}`)
    const cap = boardCapIssue(msg.changes, limits.changeSetChanges)
    if (cap) return reject(cap.reason, cap.words)

    for (const change of msg.changes) {
      if (change.op === 'set' && change.value.part === 'picture' && change.value.key === 'ai') {
        return reject('cannotApply', 'picture.ai is written only by the server')
      }
      if (
        change.op === 'create' &&
        change.part === 'picture' &&
        'ai' in change.record &&
        change.record.ai !== undefined
      ) {
        const expected = msg.kind === 'undo' ? deletedAi.get(change.id) : undefined
        if (expected === undefined || !sameValue(change.record.ai, expected)) {
          return reject('cannotApply', 'picture.ai is written only by the server')
        }
      }
    }

    const overlay = state.overlay()
    let touched: Map<string, { part: BoardPart; id: string }>
    try {
      touched = overlay.apply(msg.changes, 'strict')
    } catch (error) {
      if (error instanceof BoardChangeRejected) return reject(error.reason, error.message)
      throw error
    }
    const checked = checkBoardChangeSet(overlay, touched, limits)
    if (!checked.ok) return reject(checked.reason, checked.words)

    for (const change of msg.changes) {
      if (change.op === 'delete' && change.part === 'picture') {
        const existingAi = state.get('picture', change.id)?.ai
        if (existingAi !== undefined) {
          deletedAi.delete(change.id)
          deletedAi.set(change.id, existingAi)
          if (deletedAi.size > MAX_DELETED_AI) {
            const oldest = deletedAi.keys().next().value
            if (oldest !== undefined) deletedAi.delete(oldest)
          }
        }
      } else if (change.op === 'create' && change.part === 'picture') {
        deletedAi.delete(change.id)
      }
    }

    overlay.commit()
    currentSize = checked.size
    seq += 1
    if (savedTab) savedTab.lastChangeSet = Math.max(savedTab.lastChangeSet, msg.id)
    const accepted: BoardAccepted = { seq, author: tabId, changeSetId: msg.id, changes: msg.changes }
    record({ kind: 'accepted', member: conn.member, changeSet: accepted, bytes: wireBytes })
    catchUpLog.push({ changeSet: accepted, bytes: wireBytes })
    logBytes += wireBytes
    trimLog()

    const size = { ...currentSize }
    const out: BoardOutgoing[] = [{ to: 'all', message: { type: 'accepted', size, ...accepted } }]
    if (nearLimit(size, limits)) out.push({ to: tabId, message: { type: 'notice', kind: 'nearLimit', size } })
    return out
  }

  return {
    syncId: () => syncId,
    seq: () => seq,
    state: () => state,
    size: () => ({ ...currentSize }),
    dead: replayed.dead,
    join,
    leave,
    setAccess,
    receive,
    takeJournal() {
      const taken = [...pendingJournal]
      pendingJournal.length = 0
      return taken
    },
    save(): BoardSaved {
      const savedTabs: Record<string, SavedTab> = {}
      for (const [id, tab] of tabs) savedTabs[String(id)] = { ...tab, rejected: [...tab.rejected] }
      return {
        syncId,
        entry,
        seq,
        state: state.toContent(),
        tabs: savedTabs,
        nextTabId,
      }
    },
  }
}

function nearLimit(size: BoardSize, limits: BoardServerLimits): boolean {
  const warn = limits.warnAt
  return (
    size.pages >= limits.pages * warn ||
    size.pictures >= limits.pictures * warn ||
    size.notes >= limits.notes * warn ||
    size.sections >= limits.sections * warn ||
    size.connectors >= limits.connectors * warn ||
    size.comments >= limits.comments * warn ||
    size.bytes >= limits.bytes * warn
  )
}
