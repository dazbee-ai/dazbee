// ScrapeCreators' adapter for scrape calls: a GET of the endpoint the preset's settings name (or, for a preset that
// names several, the one the call names), the call's target sent as the parameter they name beside their fixed
// parameters, its answer given back as JSON and billed the credits it says it charged, one when it doesn't say. An
// endpoint whose settings name pages is read page after page by its cursor, its items joined into the first answer's
// and its credits added up, for up to a minute and a half; it goes on while a page gives a cursor and says there is
// more, or, for an endpoint with no such flag, while a page gives a cursor and holds items. A later page that fails
// ends the reading with the pages read, and so does a page whose last item is older than the call's `since`, when the
// settings name the field an item's time is in. Written from ScrapeCreators' docs (docs.scrapecreators.com) as read on 15 Dec 2026: the key in the
// `x-api-key` header, a 402 when the credits are used up, no rate limit, and a failed request costs nothing.
import { type SellerAdapter, type SellerAnswer, SellerError, type SellerRequest } from './seller.ts'

/**
 * How an endpoint is read in pages: the flag that says there is more, if the endpoint gives one, and the field of an
 * item its time is in, in Unix seconds, if any.
 */
interface Pages {
  most: number
  items: string
  cursor: string
  more?: string
  time?: string
}

/**
 * What a ScrapeCreators preset's settings say: the endpoint's path, the parameter the target goes in, fixed ones, and
 * for an endpoint read in pages, how many pages at most, the answer's list, the cursor it gives for the next page
 * (sent back as the parameter of the same name) and the flag that says there is one.
 */
interface Endpoint {
  path: string
  param: string
  query?: Record<string, string>
  pages?: Pages
}

/** A ScrapeCreators answer as the adapter reads it. */
type Body = Record<string, unknown> & { success?: boolean; message?: string; credits_charged?: unknown }

/** ScrapeCreators' API. */
const BASE_URL = 'https://api.scrapecreators.com'

/** How long a request may take: an ad library read can take a minute. */
const SCRAPE_TIMEOUT_MS = 120_000

/** How long an endpoint read in pages goes on asking for more, so the call ends well within its time. */
const PAGES_MS = 90_000

/** ScrapeCreators' adapter on `apiKey`; `fetchOf` is for tests. */
export function scrapecreatorsSeller(
  apiKey: string,
  { fetch: fetchOf = globalThis.fetch }: { fetch?: typeof fetch } = {},
): SellerAdapter {
  return {
    seller: 'scrapecreators',
    timeouts: { scrape: SCRAPE_TIMEOUT_MS },
    call: (request) => read(fetchOf, apiKey, request),
  }
}

/** Reads the endpoint the preset names, for the call's target. */
async function read(fetchOf: typeof fetch, apiKey: string, request: SellerRequest): Promise<SellerAnswer> {
  const { input } = request
  if (input.kind !== 'scrape') throw new SellerError(`ScrapeCreators makes no ${input.kind} call`, { status: 400 })
  const endpoint = endpointOf(request.options, input.endpoint)
  const page = async (cursor: string | null): Promise<Body> => {
    const url = new URL(endpoint.path, BASE_URL)
    for (const [name, value] of Object.entries(endpoint.query ?? {})) url.searchParams.set(name, value)
    url.searchParams.set(endpoint.param, input.target)
    if (cursor !== null && endpoint.pages) url.searchParams.set(endpoint.pages.cursor, cursor)
    const response = await fetchOf(url, { headers: { 'x-api-key': apiKey }, signal: request.signal })
    const body = (await response.json().catch(() => null)) as Body | null
    if (!response.ok || body === null) {
      throw new SellerError(body?.message ?? `ScrapeCreators answered ${response.status}`, {
        status: response.ok ? 502 : response.status,
      })
    }
    // An answer that says it found nothing, such as an account that doesn't exist, fails the call for good.
    if (body.success === false) throw new SellerError(body.message ?? 'ScrapeCreators found nothing', { status: 422 })
    return body
  }
  const first = await page(null)
  let credits = creditsOf(first)
  const pages = endpoint.pages
  if (!pages) return { output: { kind: 'text', text: '', json: first }, usage: { 'seller-credit': credits } }
  const items = Array.isArray(first[pages.items]) ? [...(first[pages.items] as unknown[])] : []
  let last = first
  const until = Date.now() + PAGES_MS
  for (let read = 1; read < pages.most && Date.now() < until; read++) {
    const cursor = last[pages.cursor]
    if (typeof cursor !== 'string' || cursor === '') break
    if (pages.more === undefined ? !nonEmpty(last[pages.items]) : last[pages.more] !== true) break
    if (olderThan(last[pages.items], pages.time, input.since)) break
    try {
      last = await page(cursor)
    } catch (error) {
      // A page that can't be read ends the reading: the pages read so far stand, and a failed request costs nothing.
      if (request.signal?.aborted) throw error
      break
    }
    credits += creditsOf(last)
    if (Array.isArray(last[pages.items])) items.push(...(last[pages.items] as unknown[]))
  }
  return {
    output: { kind: 'text', text: '', json: { ...first, [pages.items]: items } },
    usage: { 'seller-credit': credits },
  }
}

/**
 * Whether the last of a page's `items` is older than `since`, by its field `time`: an endpoint's items come newest
 * first, but for some pinned to the top, so the last one tells how far back a page reaches.
 */
function olderThan(items: unknown, time: string | undefined, since: number | undefined): boolean {
  if (time === undefined || since === undefined || !Array.isArray(items)) return false
  const last: unknown = items.at(-1)
  const at = last && typeof last === 'object' ? (last as Record<string, unknown>)[time] : undefined
  return typeof at === 'number' && at < since
}

/** Whether a page's items are a list with something in it. */
function nonEmpty(items: unknown): boolean {
  return Array.isArray(items) && items.length > 0
}

/** The credits an answer says it charged, one when it doesn't say. */
function creditsOf(body: Body): number {
  const credits = body.credits_charged
  return typeof credits === 'number' && credits >= 0 ? credits : 1
}

/**
 * The endpoint a preset's settings name, or for a call that names one, the endpoint its settings hold under that
 * name in `endpoints`; a preset that names none is refused.
 */
function endpointOf(options: Record<string, unknown>, name: string | undefined): Endpoint {
  const endpoints = options.endpoints
  const named =
    name === undefined
      ? options
      : endpoints && typeof endpoints === 'object' && Object.hasOwn(endpoints, name)
        ? (endpoints as Record<string, unknown>)[name]
        : null
  if (!named || typeof named !== 'object')
    throw new SellerError(`the preset names no endpoint ${name}`, { status: 400 })
  const { path, param, query, pages } = named as Record<string, unknown>
  if (typeof path !== 'string' || !path.startsWith('/') || typeof param !== 'string')
    throw new SellerError('the preset names no ScrapeCreators endpoint', { status: 400 })
  const fixed =
    query && typeof query === 'object'
      ? Object.fromEntries(
          Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : {}
  const paged = pagesOf(pages)
  return { path, param, query: fixed, ...(paged ? { pages: paged } : {}) }
}

/** How an endpoint's settings say it is read in pages, when they say so whole. */
function pagesOf(value: unknown): Pages | null {
  if (!value || typeof value !== 'object') return null
  const { most, items, cursor, more, time } = value as Record<string, unknown>
  if (typeof most !== 'number' || most < 1 || typeof items !== 'string') return null
  if (typeof cursor !== 'string' || (more !== undefined && typeof more !== 'string')) return null
  return {
    most: Math.floor(most),
    items,
    cursor,
    ...(typeof more === 'string' ? { more } : {}),
    ...(typeof time === 'string' ? { time } : {}),
  }
}
