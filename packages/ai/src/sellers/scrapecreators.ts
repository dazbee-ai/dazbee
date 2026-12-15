// ScrapeCreators' adapter for scrape calls: one GET of the endpoint the preset's settings name (or, for a preset that
// names several, the one the call names), the call's target sent as the parameter they name beside their fixed
// parameters, its answer given back as JSON and billed the credits it says it charged, one when it doesn't say. Written from ScrapeCreators' docs (docs.scrapecreators.com) as read on 15 Dec 2026: the key in the
// `x-api-key` header, a 402 when the credits are used up, no rate limit, and a failed request costs nothing.
import { type SellerAdapter, type SellerAnswer, SellerError, type SellerRequest } from './seller.ts'

/** What a ScrapeCreators preset's settings say: the endpoint's path, the parameter the target goes in, and fixed ones. */
interface Endpoint {
  path: string
  param: string
  query?: Record<string, string>
}

/** ScrapeCreators' API. */
const BASE_URL = 'https://api.scrapecreators.com'

/** How long a request may take: an ad library read can take a minute. */
const SCRAPE_TIMEOUT_MS = 120_000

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
  const url = new URL(endpoint.path, BASE_URL)
  for (const [name, value] of Object.entries(endpoint.query ?? {})) url.searchParams.set(name, value)
  url.searchParams.set(endpoint.param, input.target)
  const response = await fetchOf(url, { headers: { 'x-api-key': apiKey }, signal: request.signal })
  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    message?: string
    credits_charged?: unknown
  } | null
  if (!response.ok || body === null) {
    throw new SellerError(body?.message ?? `ScrapeCreators answered ${response.status}`, {
      status: response.ok ? 502 : response.status,
    })
  }
  // An answer that says it found nothing, such as an account that doesn't exist, fails the call for good.
  if (body.success === false) throw new SellerError(body.message ?? 'ScrapeCreators found nothing', { status: 422 })
  const credits = body.credits_charged
  return {
    output: { kind: 'text', text: '', json: body },
    usage: { 'seller-credit': typeof credits === 'number' && credits >= 0 ? credits : 1 },
  }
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
  const { path, param, query } = named as Record<string, unknown>
  if (typeof path !== 'string' || !path.startsWith('/') || typeof param !== 'string')
    throw new SellerError('the preset names no ScrapeCreators endpoint', { status: 400 })
  const fixed =
    query && typeof query === 'object'
      ? Object.fromEntries(
          Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : {}
  return { path, param, query: fixed }
}
