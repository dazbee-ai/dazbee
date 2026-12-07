// Transport-agnostic Board sync client state machine (ADR-0026): holds confirmed Board state,
// optimistic pending queue, automatic rebase over remote accepted change sets, live remote
// presence and drag previews, and resume handshakes on reconnect.
import {
  type Access,
  type BoardChange,
  type BoardContent,
  type BoardPresence,
  type BoardPreviewChange,
  type BoardServerMessage,
  type BoardSize,
  type BoardTabMessage,
  type ChangeSetKind,
  PROTOCOL,
  type RejectReason,
} from '@dazbee/schema'

import { BoardHistory } from './history.ts'
import { BoardState } from './state.ts'

export interface RemoteBoardPresence {
  tabId: number
  name: string
  person: number
  colour: number
  agent?: true
  presence: BoardPresence
}

export interface BoardClientCallbacks {
  send(message: BoardTabMessage): void
  onChange?(): void
  onPresence?(): void
  onPreview?(tabId: number, changes: BoardPreviewChange[]): void
  onRejected?(changeSetId: number, reason: RejectReason): void
  onAccess?(access: Access): void
  onNearLimit?(size: BoardSize): void
}

export interface BoardSyncClient {
  /** Builds the `hello` message for connect or reconnect (with `resume` once welcomed). */
  hello(token: string): Extract<BoardTabMessage, { type: 'hello' }>
  /** Applies a server message from the WebSocket. */
  receive(message: BoardServerMessage): void
  /**
   * Applies local edits optimistically and queues/sends a change set, as one undo step, or with `join`
   * as part of the last one (`BoardHistory.join`).
   */
  edit(changes: BoardChange[], options?: { join?: boolean }): number | null
  /** Takes back the tab's last step still standing; answers the change set's id, or null. */
  undo(): number | null
  /** Does again the step last taken back; answers the change set's id, or null. */
  redo(): number | null
  /** Whether Undo and Redo have a step to take. */
  canUndo(): boolean
  canRedo(): boolean
  /** Sends a live drag preview without mutating confirmed state. */
  preview(changes: BoardPreviewChange[]): void
  /** Sends live pointer/selection presence. */
  setPresence(presence: BoardPresence): void
  /** Current optimistic Board content (confirmed + unconfirmed local edits). */
  content(): BoardContent
  /** Current confirmed sequence number. */
  seq(): number
  /** Current access role (`edit` or `view`). */
  access(): Access
  /** Other connected collaborators' latest presence. */
  presences(): RemoteBoardPresence[]
  /** Connected tab display names by tabId. */
  tabs(): Record<number, string>
  /** Number of unconfirmed local change sets waiting for server acceptance. */
  pendingCount(): number
}

interface Pending {
  id: number
  base: number
  kind: ChangeSetKind
  changes: BoardChange[]
}

/** Creates a transport-agnostic Board sync client. */
export function openBoardClient(initial: BoardContent, callbacks: BoardClientCallbacks): BoardSyncClient {
  let confirmed = BoardState.fromRecords(initial)
  let view = confirmed
  let syncId: string | undefined
  let tabId: number | undefined
  let secret: string | undefined
  let seq = 0
  let access: Access = 'edit'
  let nextChangeSetId = 1
  let connected = false
  const pending: Pending[] = []
  const tabNames = new Map<number, string>()
  const remotePresence = new Map<number, RemoteBoardPresence>()
  const history = new BoardHistory()

  function send(changes: BoardChange[], kind: ChangeSetKind): number | null {
    if (access !== 'edit' || changes.length === 0) return null
    const id = nextChangeSetId
    nextChangeSetId += 1
    const item: Pending = { id, base: seq, kind, changes }
    pending.push(item)
    rebuildView()
    if (connected) {
      callbacks.send({ type: 'changes', id, base: seq, kind, changes })
    }
    callbacks.onChange?.()
    return id
  }

  function applyAccepted(accepted: { author: number; changeSetId: number; changes: BoardChange[] }) {
    const overlay = confirmed.overlay()
    overlay.apply(accepted.changes, 'lenient')
    overlay.commit()
    if (accepted.author === tabId) history.accepted(accepted.changeSetId)
    else history.other(accepted.changes)
  }

  function rebuildView() {
    if (pending.length === 0) {
      view = confirmed
      return
    }
    const overlay = confirmed.overlay()
    for (const item of pending) overlay.apply(item.changes, 'lenient')
    view = overlay
  }

  function flushPending() {
    if (!connected) return
    for (const item of pending) {
      callbacks.send({
        type: 'changes',
        id: item.id,
        base: item.base,
        kind: item.kind,
        changes: item.changes,
      })
    }
  }

  return {
    hello(token: string) {
      connected = false
      return {
        type: 'hello',
        protocol: PROTOCOL,
        token,
        ...(syncId && tabId && secret ? { resume: { syncId, tabId, seq, secret } } : {}),
        waiting: pending.length,
      }
    },

    receive(message: BoardServerMessage) {
      switch (message.type) {
        case 'welcome': {
          syncId = message.syncId
          tabId = message.tabId
          secret = message.secret
          access = message.access
          connected = true
          tabNames.clear()
          for (const [id, name] of Object.entries(message.tabs)) tabNames.set(Number(id), name)
          remotePresence.clear()

          if ('board' in message.catchUp) {
            confirmed = BoardState.fromRecords(message.catchUp.board)
          } else {
            for (const cs of message.catchUp.changeSets) applyAccepted(cs)
          }
          seq = message.seq

          // Drop pending change sets already processed or rejected before reconnect.
          for (let i = pending.length - 1; i >= 0; i -= 1) {
            const item = pending[i]
            if (item && item.id <= message.processed.lastChangeSet) {
              pending.splice(i, 1)
              if (message.processed.rejected.includes(item.id)) history.rejected(item.id)
              else history.accepted(item.id)
            }
          }
          // Caught up with the whole board, others' change sets came with no word of what they
          // wrote: each change set still to go replaces what the board holds when it gets there.
          if ('board' in message.catchUp) {
            const ahead = confirmed.overlay()
            for (const item of pending) {
              history.refresh(item.id, ahead)
              ahead.apply(item.changes, 'lenient')
            }
          }
          rebuildView()
          flushPending()
          callbacks.onChange?.()
          callbacks.onPresence?.()
          return
        }

        case 'accepted': {
          applyAccepted(message)
          seq = message.seq
          if (message.author === tabId) {
            const idx = pending.findIndex((p) => p.id === message.changeSetId)
            if (idx >= 0) pending.splice(idx, 1)
          }
          rebuildView()
          callbacks.onChange?.()
          return
        }

        case 'reject': {
          const idx = pending.findIndex((p) => p.id === message.changeSetId)
          if (idx >= 0) pending.splice(idx, 1)
          history.rejected(message.changeSetId)
          rebuildView()
          callbacks.onRejected?.(message.changeSetId, message.reason)
          callbacks.onChange?.()
          return
        }

        case 'joined': {
          tabNames.set(message.tabId, message.name)
          callbacks.onPresence?.()
          return
        }

        case 'left': {
          tabNames.delete(message.tabId)
          remotePresence.delete(message.tabId)
          callbacks.onPresence?.()
          return
        }

        case 'presence': {
          remotePresence.set(message.tabId, {
            tabId: message.tabId,
            name: tabNames.get(message.tabId) ?? '',
            person: message.person,
            colour: message.colour,
            ...(message.agent ? { agent: true as const } : {}),
            presence: message.presence,
          })
          callbacks.onPresence?.()
          return
        }

        case 'preview': {
          callbacks.onPreview?.(message.tabId, message.changes)
          return
        }

        case 'access': {
          access = message.access
          callbacks.onAccess?.(access)
          return
        }

        case 'notice': {
          if (message.kind === 'nearLimit') callbacks.onNearLimit?.(message.size)
          return
        }

        case 'token':
        case 'pong':
          return
      }
    },

    edit(changes: BoardChange[], { join = false }: { join?: boolean } = {}) {
      const pre = view
      const id = send(changes, 'edit')
      if (id !== null && join) history.join(pre, view, changes, id)
      else if (id !== null) history.record(pre, view, changes, id)
      return id
    },

    undo: () => (access === 'edit' ? history.undo(view, (changes) => send(changes, 'undo')) : null),
    redo: () => (access === 'edit' ? history.redo(view, (changes) => send(changes, 'redo')) : null),
    canUndo: () => access === 'edit' && history.canUndo(),
    canRedo: () => access === 'edit' && history.canRedo(),

    preview(changes: BoardPreviewChange[]) {
      if (!connected || access !== 'edit') return
      callbacks.send({ type: 'preview', after: nextChangeSetId - 1, changes })
    },

    setPresence(presence: BoardPresence) {
      if (!connected) return
      callbacks.send({ type: 'presence', ...presence })
    },

    content: () => view.toContent(),
    seq: () => seq,
    access: () => access,
    presences: () => [...remotePresence.values()],
    tabs: () => Object.fromEntries(tabNames),
    pendingCount: () => pending.length,
  }
}
