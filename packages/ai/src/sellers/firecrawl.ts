// Firecrawl's adapter for scrape calls: one page read through its v2 scrape endpoint, in the formats the preset's
// settings ask for, its answer given back as JSON and billed in Firecrawl's credits. Written from Firecrawl's API
// reference (docs.firecrawl.dev, the v2 scrape endpoint) as read on 15 Dec 2026: a 402 when the credits are used up,
// a 408 when the page timed out, a 429 past the rate limit, and the credits a scrape used in its metadata.
//
// A preset whose settings say `shopify` reads a shop instead: the site's public Shopify product list, fetched for
// nothing through the safe fetch, and failing that each page the call names in turn, through Firecrawl, until one
// lists products.
import { safeFetch, type SafeFetchSettings } from '../outside/safe-fetch.ts'
import { type SellerAdapter, type SellerAnswer, SellerError, type SellerRequest } from './seller.ts'

/** A Shopify product as a shop read keeps it: the parts its feed rows are made from. */
export interface ShopifyProduct {
  id: number
  title: string
  handle: string
  body_html: string
  images: { src: string; variant_ids: number[] }[]
  variants: {
    id: number
    title: string
    price: string
    available: boolean
    featured_image: { src: string } | null
  }[]
}

/**
 * What a shop read gave back: the Shopify shop's address and its products in its own order, with its currency when it
 * says; or what Firecrawl read from each page it read, in order; or nothing.
 */
export type ShopAnswer =
  | { source: 'shopify'; url: string; currency: string | null; products: ShopifyProduct[] }
  | { source: 'pages'; pages: { url: string; json: unknown }[] }
  | { source: 'none' }

/** Firecrawl's v2 API. */
const BASE_URL = 'https://api.firecrawl.dev/v2'

/** Firecrawl's limit on scrape requests a minute on the Hobby plan. */
const SCRAPES_PER_MINUTE = 100

/** How long a scrape may take: a page with its branding and a screenshot can take a minute. */
const SCRAPE_TIMEOUT_MS = 120_000

/** How many of a Shopify shop's products a shop read asks for, in the shop's own order. */
const SHOPIFY_PRODUCTS = 50

/** The most a Shopify product list may weigh, and how long fetching it may take. */
const SHOPIFY_LIST = { maxBytes: 12 * 1024 * 1024, timeoutMs: 20_000 }

/** The most a Shopify shop's own facts may weigh, and how long fetching them may take. */
const SHOPIFY_META = { maxBytes: 256 * 1024, timeoutMs: 10_000 }

/** The most characters of a product's description a shop read keeps. */
const DESCRIPTION_CHARS = 2000

/**
 * Firecrawl's adapter on `apiKey`; `fetchOf` is for tests, and `outside` is how a shop read's safe fetch reaches
 * outside sites.
 */
export function firecrawlSeller(
  apiKey: string,
  { fetch: fetchOf = globalThis.fetch, outside = {} }: { fetch?: typeof fetch; outside?: SafeFetchSettings } = {},
): SellerAdapter {
  return {
    seller: 'firecrawl',
    perMinute: { scrape: SCRAPES_PER_MINUTE },
    timeouts: { scrape: SCRAPE_TIMEOUT_MS },
    call: (request) => scrape(fetchOf, apiKey, outside, request),
  }
}

/** Scrapes the page the call names, with the preset's settings as the request's options; or reads a shop. */
async function scrape(
  fetchOf: typeof fetch,
  apiKey: string,
  outside: SafeFetchSettings,
  request: SellerRequest,
): Promise<SellerAnswer> {
  const { input } = request
  if (input.kind !== 'scrape') throw new SellerError(`Firecrawl makes no ${input.kind} call`, { status: 400 })
  const { shopify, ...options } = request.options
  if (shopify === true) return readShop(fetchOf, apiKey, outside, { ...request, options })
  const { data, credits } = await scrapePage(fetchOf, apiKey, options, input.target, request.signal)
  return { output: { kind: 'text', text: '', json: data }, usage: { 'seller-credit': credits } }
}

/**
 * Reads the shop at the call's target: its Shopify product list when it has one, at no credit; otherwise each page
 * the call names, in turn, until one's answer lists products. A page after the first that fails ends the read with
 * what was read.
 */
async function readShop(
  fetchOf: typeof fetch,
  apiKey: string,
  outside: SafeFetchSettings,
  request: SellerRequest,
): Promise<SellerAnswer> {
  if (request.input.kind !== 'scrape') throw new SellerError('a shop read is a scrape', { status: 400 })
  const shopify = await shopifyProducts(request.input.target, outside)
  if (shopify) {
    const json: ShopAnswer = { source: 'shopify', ...shopify }
    return { output: { kind: 'text', text: '', json }, usage: { 'seller-credit': 0 } }
  }
  const pages: { url: string; json: unknown }[] = []
  let credits = 0
  for (const url of request.input.pages ?? []) {
    let page: Awaited<ReturnType<typeof scrapePage>>
    try {
      page = await scrapePage(fetchOf, apiKey, request.options, url, request.signal)
    } catch (error) {
      if (pages.length === 0) throw error
      break
    }
    credits += page.credits
    pages.push({ url, json: page.data.json ?? null })
    if (listsProducts(page.data.json)) break
  }
  const json: ShopAnswer = pages.length > 0 ? { source: 'pages', pages } : { source: 'none' }
  return { output: { kind: 'text', text: '', json }, usage: { 'seller-credit': credits } }
}

/** One page scraped with `options`: Firecrawl's answer and the credits it used. */
async function scrapePage(
  fetchOf: typeof fetch,
  apiKey: string,
  options: Record<string, unknown>,
  url: string,
  signal: AbortSignal,
): Promise<{ data: { json?: unknown } & Record<string, unknown>; credits: number }> {
  const response = await fetchOf(`${BASE_URL}/scrape`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...options, url }),
    signal,
  })
  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    data?: { json?: unknown; metadata?: { creditsUsed?: number } }
    error?: string
    code?: string
  } | null
  if (!response.ok || !body?.success || !body.data) {
    const message = body?.error ?? `Firecrawl answered ${response.status}`
    throw new SellerError(message, { status: response.ok ? 502 : response.status, code: body?.code })
  }
  const credits = body.data.metadata?.creditsUsed
  return { data: body.data, credits: typeof credits === 'number' && credits >= 0 ? credits : 1 }
}

/**
 * The first products of the Shopify shop at `website`, each kept to the parts its rows are made from, the shop's
 * address and its currency; null for a site with no Shopify product list, or one that lists no product.
 */
async function shopifyProducts(
  website: string,
  outside: SafeFetchSettings,
): Promise<{ url: string; currency: string | null; products: ShopifyProduct[] } | null> {
  const origin = new URL(website)
  origin.protocol = 'https:'
  const list = await jsonAt(new URL(`/products.json?limit=${SHOPIFY_PRODUCTS}`, origin).href, SHOPIFY_LIST, outside)
  const found = (list as { products?: unknown } | null)?.products
  if (!Array.isArray(found)) return null
  const products = found.slice(0, SHOPIFY_PRODUCTS).flatMap((each) => shopifyProduct(each) ?? [])
  if (products.length === 0) return null
  const meta = await jsonAt(new URL('/meta.json', origin).href, SHOPIFY_META, outside)
  const currency = (meta as { currency?: unknown } | null)?.currency
  const code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : null
  return { url: origin.origin, currency: code, products }
}

/** The JSON at `link`, fetched through the safe fetch; null when it can't be fetched or isn't JSON. */
async function jsonAt(
  link: string,
  limits: { maxBytes: number; timeoutMs: number },
  outside: SafeFetchSettings,
): Promise<unknown> {
  try {
    const file = await safeFetch(link, limits, outside)
    return JSON.parse(new TextDecoder().decode(file.bytes)) as unknown
  } catch {
    return null
  }
}

/** A Shopify product kept to the parts its rows are made from; null for anything that is no product. */
function shopifyProduct(value: unknown): ShopifyProduct | null {
  if (!value || typeof value !== 'object') return null
  const product = value as Record<string, unknown>
  if (typeof product.id !== 'number' || typeof product.title !== 'string' || !Array.isArray(product.variants))
    return null
  const text = (part: unknown) => (typeof part === 'string' ? part : '')
  const images = (Array.isArray(product.images) ? product.images : []).flatMap((image: Record<string, unknown>) =>
    typeof image?.src === 'string'
      ? [{ src: image.src, variant_ids: Array.isArray(image.variant_ids) ? image.variant_ids.map(Number) : [] }]
      : [],
  )
  const variants = product.variants.flatMap((variant: Record<string, unknown>) => {
    if (typeof variant?.id !== 'number') return []
    const featured = variant.featured_image as { src?: unknown } | null | undefined
    return [
      {
        id: variant.id,
        title: text(variant.title),
        price: text(variant.price),
        available: variant.available !== false,
        featured_image: typeof featured?.src === 'string' ? { src: featured.src } : null,
      },
    ]
  })
  return {
    id: product.id,
    title: product.title,
    handle: text(product.handle),
    body_html: text(product.body_html).slice(0, DESCRIPTION_CHARS),
    images,
    variants,
  }
}

/** Whether a page's answer lists at least one product. */
function listsProducts(json: unknown): boolean {
  const products = (json as { products?: unknown } | null)?.products
  return Array.isArray(products) && products.length > 0
}
