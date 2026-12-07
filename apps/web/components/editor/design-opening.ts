// Opening a design: why one is not open, and which drawing and way on a design that fails to open shows.
import type { EmptyArtKind } from '@/components/ui/empty-art.tsx'

/**
 * Why a design is not open: a state the sync server stopped the tab in, a start that could not reach
 * the server, or any other start that failed.
 */
export type OpenFailure = 'Deleted' | 'NoAccess' | 'Outdated' | 'Replaced' | 'offline' | 'error'

/** How long a first visit waits to connect with no network before it says it is offline. */
export const OFFLINE_GRACE_MS = 1000

/**
 * The drawing each failure shows, as the Not found layout does, and its way on: back to the brand's
 * designs, a reload, or trying again.
 */
export const FAILURE_LOOK: Record<OpenFailure, { art: EmptyArtKind; then: 'back' | 'reload' | 'tryAgain' }> = {
  Deleted: { art: 'missing', then: 'back' },
  NoAccess: { art: 'missing', then: 'back' },
  Outdated: { art: 'error', then: 'reload' },
  Replaced: { art: 'error', then: 'reload' },
  offline: { art: 'error', then: 'tryAgain' },
  error: { art: 'error', then: 'tryAgain' },
}

const STOPPED: ReadonlySet<string> = new Set(['Deleted', 'NoAccess', 'Outdated', 'Replaced'])
/** What each browser's fetch says when it reaches no server. */
const UNREACHED = /failed to fetch|networkerror|load failed|network error/i

/**
 * Why the design is not open, from the editor's status, or null while it opens or is open. A start
 * error is offline when no server answered or the browser has no network; a first visit still
 * connecting is offline once it has had no network for the grace (`stuckOffline`).
 */
export function failureOf(status: string, { online, stuckOffline }: { online: boolean; stuckOffline: boolean }) {
  if (STOPPED.has(status)) return status as OpenFailure
  if (status.startsWith('Error')) return !online || UNREACHED.test(status) ? 'offline' : 'error'
  if (status === 'Connecting' && !online && stuckOffline) return 'offline'
  return null
}
