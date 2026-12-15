// Firecrawl's adapter for scrape calls: one page read through its v2 scrape endpoint, in the formats the preset's
// settings ask for, its answer given back as JSON and billed in Firecrawl's credits. Written from Firecrawl's API
// reference (docs.firecrawl.dev, the v2 scrape endpoint) as read on 15 Dec 2026: a 402 when the credits are used up,
// a 408 when the page timed out, a 429 past the rate limit, and the credits a scrape used in its metadata.
import { type SellerAdapter, type SellerAnswer, SellerError, type SellerRequest } from './seller.ts'

/** Firecrawl's v2 API. */
const BASE_URL = 'https://api.firecrawl.dev/v2'

/** Firecrawl's limit on scrape requests a minute on the Hobby plan. */
const SCRAPES_PER_MINUTE = 100

/** How long a scrape may take: a page with its branding and a screenshot can take a minute. */
const SCRAPE_TIMEOUT_MS = 120_000

/** Firecrawl's adapter on `apiKey`; `fetchOf` is for tests. */
export function firecrawlSeller(
  apiKey: string,
  { fetch: fetchOf = globalThis.fetch }: { fetch?: typeof fetch } = {},
): SellerAdapter {
  return {
    seller: 'firecrawl',
    perMinute: { scrape: SCRAPES_PER_MINUTE },
    timeouts: { scrape: SCRAPE_TIMEOUT_MS },
    call: (request) => scrape(fetchOf, apiKey, request),
  }
}

/** Scrapes the page the call names, with the preset's settings as the request's options. */
async function scrape(fetchOf: typeof fetch, apiKey: string, request: SellerRequest): Promise<SellerAnswer> {
  const { input } = request
  if (input.kind !== 'scrape') throw new SellerError(`Firecrawl makes no ${input.kind} call`, { status: 400 })
  const response = await fetchOf(`${BASE_URL}/scrape`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...request.options, url: input.target }),
    signal: request.signal,
  })
  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    data?: { metadata?: { creditsUsed?: number } }
    error?: string
    code?: string
  } | null
  if (!response.ok || !body?.success || !body.data) {
    const message = body?.error ?? `Firecrawl answered ${response.status}`
    throw new SellerError(message, { status: response.ok ? 502 : response.status, code: body?.code })
  }
  const credits = body.data.metadata?.creditsUsed
  return {
    output: { kind: 'text', text: '', json: body.data },
    usage: { 'seller-credit': typeof credits === 'number' && credits >= 0 ? credits : 1 },
  }
}
