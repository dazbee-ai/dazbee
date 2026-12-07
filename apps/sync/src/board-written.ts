// Listens on Postgres for Boards changed outside the sync server (`BOARD_WRITTEN`, sent by the API
// once its write commits) and reloads each one this server holds. It listens on a connection of its
// own, outside the pool, held until `close`; when it fails it is opened again after `retryMs`, and
// every loaded Board is reloaded, since a change may have been sent while no one listened.
import { BOARD_WRITTEN, type Db, type DbClient, openDbClient } from '@dazbee/db'

export interface BoardWrittenListener {
  /** Stops listening and gives the connection back. */
  close(): Promise<void>
}

/** Calls `written(boardId)` for each Board changed outside the sync server, and `written()` after a gap. */
export async function listenBoardWritten(
  db: Db,
  written: (boardId?: string) => void,
  { log, retryMs = 1_000 }: { log: (line: string) => void; retryMs?: number },
): Promise<BoardWrittenListener> {
  let client: DbClient | undefined
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined

  function scheduleReopen() {
    if (closed || retry !== undefined) return
    retry = setTimeout(reopen, retryMs)
  }

  async function open(): Promise<DbClient> {
    const opened = openDbClient(db)
    const onLost = (message: string) => {
      if (closed || client !== opened) return
      log(message)
      client = undefined
      void opened.end().catch(() => {})
      scheduleReopen()
    }
    opened.on('notification', (message) => {
      if (message.channel === BOARD_WRITTEN && message.payload) written(message.payload)
    })
    opened.on('error', (error) => {
      onLost(`board changes: the listening connection failed: ${String(error)}`)
    })
    opened.on('end', () => {
      onLost('board changes: the listening connection ended')
    })
    try {
      await opened.connect()
      await opened.query(`listen ${BOARD_WRITTEN}`)
    } catch (error) {
      await opened.end().catch(() => {})
      throw error
    }
    return opened
  }

  function reopen() {
    retry = undefined
    open().then(
      (opened) => {
        if (closed) return void opened.end().catch(() => {})
        client = opened
        written()
      },
      (error: unknown) => {
        log(`board changes: could not listen again: ${String(error)}`)
        scheduleReopen()
      },
    )
  }

  client = await open()
  return {
    async close() {
      closed = true
      clearTimeout(retry)
      retry = undefined
      const held = client
      client = undefined
      if (!held) return
      await held.end().catch(() => {})
    },
  }
}
