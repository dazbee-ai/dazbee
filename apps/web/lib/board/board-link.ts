// Live WebSocket transport for a Board tab (`@dazbee/doc/board-sync` client over WebSocket).
// Handles initial & resumed `hello` handshakes, token renewal on `{ type: 'token' }`, keep-alive
// pings, close-code semantics (`4503` immediate reconnect on server AI/snapshot writes, permanent
// stop on `4410`/`4408`/`4426`), 30fps throttled presence (with `pageId`) and drag previews.
import { type BoardSyncClient, openBoardClient, type RemoteBoardPresence } from '@dazbee/doc/board-sync'
import {
  type Access,
  BOARD_PARAM,
  type BoardChange,
  type BoardContent,
  BoardPresence,
  type BoardPreviewChange,
  type BoardServerMessage,
  type BoardSize,
  type RejectReason,
  SCHEMA_VERSION,
  SYNC_CLOSE,
  SYNC_LIMITS,
  TAB_VERSION_PARAM,
} from '@dazbee/schema'

import { RouteError } from '@/lib/brand-routes.ts'

export type BoardLinkStatus = 'connecting' | 'connected' | 'reconnecting' | 'ended'
export type BoardLinkEnd = 'deleted' | 'replaced' | 'tabTooOld' | 'denied'

export interface BoardSocket {
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number; reason?: string }) => void) | null
  onerror?: (() => void) | null
}

export interface BoardLinkOptions {
  syncUrl: string
  boardId: string
  initialContent: BoardContent
  initialAccess: Access
  fetchToken: () => Promise<string>
  createSocket?: (url: string) => BoardSocket
  random?: () => number
  onNearLimit?: (size: BoardSize) => void
  onRejected?: (changeSetId: number, reason: RejectReason) => void
}

export interface BoardLinkState {
  status: BoardLinkStatus
  endReason: BoardLinkEnd | null
  access: Access
  content: BoardContent
  presences: readonly RemoteBoardPresence[]
  pendingCount: number
  seq: number
  remotePreviews: ReadonlyMap<number, readonly BoardPreviewChange[]>
}

export interface BoardLink {
  state(): BoardLinkState
  subscribe(listener: () => void): () => void
  /** Sends `changes` as one undo step; edits of one typing session (`typing`) join one step. */
  edit(changes: BoardChange[], typing?: string): number | null
  undo(): number | null
  redo(): number | null
  endTyping(): void
  preview(changes: BoardPreviewChange[]): void
  setPresence(presence: BoardPresence): void
  forceReconnect(): void
  destroy(): void
}

export const BOARD_PING_MS = 15_000
export const BOARD_THROTTLE_MS = Math.ceil(1000 / SYNC_LIMITS.previewsPerSecond)
const RECONNECT_MIN_MS = 1_000
const RECONNECT_MAX_MS = 30_000
const FAST_RECONNECT_MS = 120
const TOKEN_RECONNECT_MS = 250

/** Builds the sync WebSocket URL for a Board tab (`?board=<id>&schemaVersion=<SCHEMA_VERSION>`). */
export function boardSyncUrl(baseUrl: string, boardId: string): string {
  const sep = baseUrl.includes('?') ? '&' : '?'
  return `${baseUrl}${sep}${BOARD_PARAM}=${encodeURIComponent(boardId)}&${TAB_VERSION_PARAM}=${SCHEMA_VERSION}`
}

export function openBoardLink(options: BoardLinkOptions): BoardLink {
  const makeSocket = options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as BoardSocket)
  const rand = options.random ?? Math.random

  let status: BoardLinkStatus = 'connecting'
  let endReason: BoardLinkEnd | null = null
  let effectiveAccess: Access = options.initialAccess
  let welcomed = false
  let welcomedThisAttempt = false
  let destroyed = false
  let socket: BoardSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let pingTimer: ReturnType<typeof setInterval> | null = null
  let missedPongs = 0
  let backoffMs = RECONNECT_MIN_MS
  let connectSeq = 0

  let latestPresence: BoardPresence | null = null
  let lastPresenceAt = 0
  let presenceTimer: ReturnType<typeof setTimeout> | null = null
  let lastPreviewAt = 0
  let pendingPreview: BoardPreviewChange[] | null = null
  let previewTimer: ReturnType<typeof setTimeout> | null = null

  const remotePreviews = new Map<number, readonly BoardPreviewChange[]>()
  const previewClearTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()
  let cachedState: BoardLinkState | null = null

  function emit() {
    cachedState = null
    for (const listener of listeners) listener()
  }

  function sendRaw(message: unknown) {
    if (!socket || destroyed) return
    try {
      socket.send(JSON.stringify(message))
    } catch {
      // Socket closed mid-send; onclose will schedule reconnect.
    }
  }

  function clearPreviewTimer(tabId: number) {
    const existing = previewClearTimers.get(tabId)
    if (existing) {
      clearTimeout(existing)
      previewClearTimers.delete(tabId)
    }
  }

  function clearAllPreviewTimers() {
    for (const timer of previewClearTimers.values()) clearTimeout(timer)
    previewClearTimers.clear()
  }

  const client: BoardSyncClient = openBoardClient(options.initialContent, {
    send: (msg) => sendRaw(msg),
    onChange: () => emit(),
    onPresence: () => emit(),
    onPreview: (tabId, changes) => {
      clearPreviewTimer(tabId)
      if (changes.length === 0) {
        remotePreviews.delete(tabId)
      } else {
        remotePreviews.set(tabId, changes)
        previewClearTimers.set(
          tabId,
          setTimeout(() => {
            remotePreviews.delete(tabId)
            previewClearTimers.delete(tabId)
            emit()
          }, 1_500),
        )
      }
      emit()
    },
    onAccess: (access) => {
      effectiveAccess = access
      emit()
    },
    ...(options.onRejected ? { onRejected: options.onRejected } : {}),
    ...(options.onNearLimit ? { onNearLimit: options.onNearLimit } : {}),
  })

  function stopPing() {
    if (pingTimer !== null) {
      clearInterval(pingTimer)
      pingTimer = null
    }
    missedPongs = 0
  }

  function startPing(activeSocket: BoardSocket) {
    stopPing()
    pingTimer = setInterval(() => {
      if (destroyed || socket !== activeSocket) {
        stopPing()
        return
      }
      missedPongs += 1
      if (missedPongs > 2) {
        stopPing()
        activeSocket.close(4000, 'ping timeout')
        return
      }
      sendRaw({ type: 'ping' })
    }, BOARD_PING_MS)
  }

  function clearReconnect() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function endPermanently(reason: BoardLinkEnd) {
    connectSeq += 1
    clearReconnect()
    stopPing()
    clearAllPreviewTimers()
    status = 'ended'
    endReason = reason
    if (socket) {
      const s = socket
      socket = null
      s.onopen = null
      s.onmessage = null
      s.onclose = null
      try {
        s.close(1000)
      } catch {
        // Ignore close error on already-closed socket.
      }
    }
    emit()
  }

  function scheduleReconnect(delayMs: number) {
    if (destroyed || status === 'ended') return
    clearReconnect()
    status = 'reconnecting'
    emit()
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      void connect()
    }, delayMs)
  }

  async function renewToken(activeSocket: BoardSocket) {
    try {
      const fresh = await options.fetchToken()
      if (destroyed || socket !== activeSocket) return
      sendRaw({ type: 'token', token: fresh })
    } catch (error) {
      if (error instanceof RouteError && (error.status === 401 || error.status === 403)) {
        endPermanently('denied')
      } else if (error instanceof RouteError && error.status === 404) {
        endPermanently('deleted')
      }
    }
  }

  async function connect() {
    if (destroyed || status === 'ended') return
    const attempt = ++connectSeq
    clearReconnect()
    stopPing()

    let token: string
    try {
      token = await options.fetchToken()
    } catch (error) {
      if (destroyed || attempt !== connectSeq) return
      if (error instanceof RouteError && (error.status === 401 || error.status === 403)) {
        endPermanently('denied')
        return
      }
      if (error instanceof RouteError && error.status === 404) {
        endPermanently('deleted')
        return
      }
      const wait = Math.round(rand() * backoffMs)
      backoffMs = Math.min(RECONNECT_MAX_MS, backoffMs * 2)
      scheduleReconnect(Math.max(250, wait))
      return
    }
    if (destroyed || endReason !== null || attempt !== connectSeq) return

    if (socket) {
      const prev = socket
      socket = null
      prev.onopen = null
      prev.onmessage = null
      prev.onclose = null
      try {
        prev.close(1000)
      } catch {
        // Ignore already closed socket.
      }
    }

    welcomedThisAttempt = false
    const url = boardSyncUrl(options.syncUrl, options.boardId)
    const ws = makeSocket(url)
    socket = ws

    ws.onopen = () => {
      if (destroyed || socket !== ws) return
      sendRaw(client.hello(token))
      startPing(ws)
    }

    ws.onmessage = (event) => {
      if (destroyed || socket !== ws) return
      missedPongs = 0
      if (typeof event.data !== 'string') return
      let msg: BoardServerMessage
      try {
        msg = JSON.parse(event.data) as BoardServerMessage
      } catch {
        return
      }
      if (msg.type === 'token') {
        void renewToken(ws)
        return
      }
      if (msg.type === 'welcome') {
        welcomed = true
        welcomedThisAttempt = true
        effectiveAccess = msg.access
        status = 'connected'
        backoffMs = RECONNECT_MIN_MS
        remotePreviews.clear()
        clearAllPreviewTimers()
        client.receive(msg)
        if (latestPresence && BoardPresence.safeParse(latestPresence).success) {
          client.setPresence(latestPresence)
        }
        return
      }
      if (msg.type === 'left') {
        clearPreviewTimer(msg.tabId)
        remotePreviews.delete(msg.tabId)
      } else if (msg.type === 'accepted' && msg.author > 0) {
        clearPreviewTimer(msg.author)
        remotePreviews.delete(msg.author)
      }
      client.receive(msg)
    }

    ws.onclose = (event) => {
      if (socket === ws) socket = null
      stopPing()
      if (destroyed || status === 'ended') return
      const code = event.code
      if (code === SYNC_CLOSE.designDeleted) {
        endPermanently('deleted')
        return
      }
      if (code === SYNC_CLOSE.replaced) {
        endPermanently('replaced')
        return
      }
      if (code === SYNC_CLOSE.tabTooOld) {
        endPermanently('tabTooOld')
        return
      }
      if (code === SYNC_CLOSE.storeFailed && welcomedThisAttempt) {
        // Server AI/snapshot wrote to boards.content (boards.written) or transient store failure
        // after an active session: reconnect immediately with resume.
        backoffMs = RECONNECT_MIN_MS
        scheduleReconnect(FAST_RECONNECT_MS)
        return
      }
      if (code === SYNC_CLOSE.tokenExpired && welcomedThisAttempt) {
        backoffMs = RECONNECT_MIN_MS
        scheduleReconnect(TOKEN_RECONNECT_MS)
        return
      }
      const wait = Math.round(rand() * backoffMs)
      backoffMs = Math.min(RECONNECT_MAX_MS, backoffMs * 2)
      scheduleReconnect(Math.max(250, wait))
    }
  }

  void connect()

  return {
    state() {
      cachedState ??= {
        status,
        endReason,
        access: welcomed ? client.access() : effectiveAccess,
        content: client.content(),
        presences: client.presences(),
        pendingCount: client.pendingCount(),
        seq: client.seq(),
        remotePreviews,
      }
      return cachedState
    },

    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    edit(changes: BoardChange[], typing?: string) {
      if ((welcomed ? client.access() : effectiveAccess) !== 'edit') return null
      return client.edit(changes, typing)
    },

    undo() {
      if ((welcomed ? client.access() : effectiveAccess) !== 'edit') return null
      return client.undo()
    },

    redo() {
      if ((welcomed ? client.access() : effectiveAccess) !== 'edit') return null
      return client.redo()
    },

    endTyping: () => client.endTyping(),

    preview(changes: BoardPreviewChange[]) {
      if ((welcomed ? client.access() : effectiveAccess) !== 'edit') return
      const now = Date.now()
      const elapsed = now - lastPreviewAt
      if (elapsed >= BOARD_THROTTLE_MS || changes.length === 0) {
        if (previewTimer !== null) {
          clearTimeout(previewTimer)
          previewTimer = null
        }
        pendingPreview = null
        lastPreviewAt = now
        client.preview(changes)
        return
      }
      pendingPreview = changes
      if (previewTimer === null) {
        previewTimer = setTimeout(() => {
          previewTimer = null
          if (destroyed || !pendingPreview) return
          const next = pendingPreview
          pendingPreview = null
          lastPreviewAt = Date.now()
          client.preview(next)
        }, BOARD_THROTTLE_MS - elapsed)
      }
    },

    setPresence(presence: BoardPresence) {
      if (!BoardPresence.safeParse(presence).success) return
      latestPresence = presence
      const now = Date.now()
      const elapsed = now - lastPresenceAt
      if (elapsed >= BOARD_THROTTLE_MS) {
        if (presenceTimer !== null) {
          clearTimeout(presenceTimer)
          presenceTimer = null
        }
        lastPresenceAt = now
        client.setPresence(presence)
        return
      }
      if (presenceTimer === null) {
        presenceTimer = setTimeout(() => {
          presenceTimer = null
          if (destroyed || !latestPresence) return
          lastPresenceAt = Date.now()
          client.setPresence(latestPresence)
        }, BOARD_THROTTLE_MS - elapsed)
      }
    },

    forceReconnect() {
      if (destroyed || status === 'ended') return
      backoffMs = RECONNECT_MIN_MS
      if (socket) {
        const current = socket
        socket = null
        current.onopen = null
        current.onmessage = null
        current.onclose = null
        try {
          current.close(1000)
        } catch {
          // Ignore already closed socket.
        }
      }
      void connect()
    },

    destroy() {
      destroyed = true
      clearReconnect()
      stopPing()
      if (presenceTimer !== null) clearTimeout(presenceTimer)
      if (previewTimer !== null) clearTimeout(previewTimer)
      for (const timer of previewClearTimers.values()) clearTimeout(timer)
      previewClearTimers.clear()
      if (socket) {
        const current = socket
        socket = null
        current.onopen = null
        current.onmessage = null
        current.onclose = null
        try {
          current.close(1000)
        } catch {
          // Ignore close failure.
        }
      }
      listeners.clear()
    },
  }
}
