// The shop read: what a brand sells, from its site's public Shopify product list, or failing that from the shop pages
// its site links, read by Firecrawl. Its answer becomes one item for each variant you can buy, each with its own
// price and photo. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import type { ShopAnswer, ShopifyProduct } from '../sellers/firecrawl.ts'
import type { AiFunctionDef } from './types.ts'

/** One thing the shop sells that you can buy: a product's variant, with its own price and photo. */
export interface ShopItem {
  /** The shop's own key of the variant: its Shopify variant id, or its page link and option. */
  key: string
  product: string
  /** The variant's option, such as "200 ml" or "Hazelnut"; empty for a product with one variant. */
  option: string
  /** Its price with its currency, such as "₹599"; empty when the shop gives none. */
  price: string
  /** Its photo's link: the variant's own, else the product's; null when it has none. */
  photo: string | null
  link: string | null
  description: string
}

/** The most products a shop read turns into items, in the shop's order. */
export const SHOP_PRODUCTS = 50

/** The most items a shop read gives. */
export const SHOP_ITEMS = 150

/** The most shop pages a shop read may read through Firecrawl, the likeliest first. */
const SHOP_PAGES = 2

/** The most characters of a description an item keeps. */
const DESCRIPTION_CHARS = 1000

/** What Firecrawl is asked to read from a shop page. */
const PAGE_PROMPT =
  'List what this shop page sells: one item for each size, flavour, colour or pack you can buy, each with its own ' +
  'price. Give the price as a number and the currency as its ISO 4217 code. Give the photo of that variant when the ' +
  'page shows one, otherwise the product photo, and the link to the product page. Mark items that are sold out. ' +
  'Leave out anything that is not for sale.'

/** The answer Firecrawl is asked for, from a shop page. */
const PAGE_SCHEMA = {
  type: 'object',
  properties: {
    products: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          product: { type: 'string' },
          option: { type: 'string' },
          price: { type: 'number' },
          currency: { type: 'string' },
          photo: { type: 'string' },
          link: { type: 'string' },
          description: { type: 'string' },
          sold_out: { type: 'boolean' },
        },
        required: ['product'],
      },
    },
  },
  required: ['products'],
}

/** A text Firecrawl may give in some other shape, or not at all. */
const Text = z.string().nullish().catch(null)

/** One item Firecrawl read from a shop page, each part read on its own. */
const PageItem = z.object({
  product: Text,
  option: Text,
  price: z.union([z.number(), z.string()]).nullish().catch(null),
  currency: Text,
  photo: Text,
  link: Text,
  description: Text,
  sold_out: z.boolean().nullish().catch(null),
})

/** The answer of a shop read, as the adapter gives it. */
const Answer = z.union([
  z.object({
    source: z.literal('shopify'),
    url: z.string(),
    currency: z.string().nullable(),
    products: z.array(z.unknown()),
  }),
  z.object({ source: z.literal('pages'), pages: z.array(z.object({ url: z.string(), json: z.unknown() })) }),
  z.object({ source: z.literal('none') }),
])

/** Shop pages' paths: a shop, a store, its products, collections, catalogue or categories. */
const SHOP_PATH = /\/(shop|store|products?|collections?|catalog(ue)?|categor(y|ies)|buy)(\/|$)/i

export const shop: AiFunctionDef = {
  kind: 'scrape',
  // A Shopify list, then up to two shop pages read by Firecrawl, a minute or two each.
  timeoutMs: 300_000,
  presets: {
    // Free for a Shopify shop; 5 credits a page read through Firecrawl, US$0.019 with 18% GST at ₹96.31.
    'shopify-firecrawl-v2': {
      model: 'firecrawl-scrape-v2',
      settings: {
        shopify: true,
        formats: [{ type: 'json', prompt: PAGE_PROMPT, schema: PAGE_SCHEMA }],
        onlyMainContent: true,
      },
      guess: { cost: 2_159_270n, seconds: 30 },
    },
  },
  fixedCharge: () => 0n,
}

/** The read of the shop at `website`, with the shop pages among the site's `links` to read when it has no Shopify list. */
export function shopCall(website: string, links: readonly string[]): CallInput {
  return { kind: 'scrape', target: website, pages: shopPages(website, links) }
}

/**
 * The items a shop read's output gives: each variant you can buy of the first `SHOP_PRODUCTS` products, in the shop's
 * order, at most `SHOP_ITEMS`; none for an output that is no shop read's.
 */
export function shopItemsOf(output: CallOutput): ShopItem[] {
  if (output.kind !== 'text') return []
  const answer = Answer.safeParse(output.json)
  if (!answer.success) return []
  const read = answer.data as ShopAnswer
  if (read.source === 'shopify') return shopifyItems(read.url, read.products, read.currency)
  if (read.source === 'pages') return pageItems(read.pages)
  return []
}

/**
 * The shop pages among `links` on the site at `website` or its subdomains, the likeliest to list everything first:
 * a page of all products, then the shortest paths.
 */
function shopPages(website: string, links: readonly string[]): string[] {
  let home: string
  try {
    home = new URL(website).hostname.replace(/^www\./, '')
  } catch {
    return []
  }
  const found = new Map<string, URL>()
  for (const link of links) {
    let url: URL
    try {
      url = new URL(link, website)
    } catch {
      continue
    }
    const host = url.hostname.replace(/^www\./, '')
    if (!/^https?:$/.test(url.protocol) || (host !== home && !host.endsWith(`.${home}`))) continue
    if (!SHOP_PATH.test(url.pathname)) continue
    url.hash = ''
    if (!found.has(url.href)) found.set(url.href, url)
  }
  const segments = (url: URL) => url.pathname.split('/').filter(Boolean)
  const rank = (url: URL) => (segments(url).includes('all') ? 0 : 1) * 100 + segments(url).length
  return [...found.values()]
    .map((url, order) => ({ url, order }))
    .sort((a, b) => rank(a.url) - rank(b.url) || a.order - b.order)
    .slice(0, SHOP_PAGES)
    .map(({ url }) => url.href)
}

/** The items of Shopify products: each variant still for sale, with its own photo or else its product's. */
function shopifyItems(shopUrl: string, products: readonly unknown[], currency: string | null): ShopItem[] {
  const items: ShopItem[] = []
  for (const each of products.slice(0, SHOP_PRODUCTS)) {
    const product = each as ShopifyProduct
    const description = clip(plainText(product.body_html ?? ''), DESCRIPTION_CHARS)
    const name = plainText(product.title)
    for (const variant of product.variants ?? []) {
      if (!variant.available) continue
      const own =
        variant.featured_image?.src ?? product.images?.find((image) => image.variant_ids.includes(variant.id))?.src
      items.push({
        key: String(variant.id),
        product: name,
        option: variant.title === 'Default Title' ? '' : plainText(variant.title),
        price: priceText(variant.price, currency),
        photo: own ?? product.images?.[0]?.src ?? null,
        link: product.handle ? absolute(`/products/${product.handle}?variant=${variant.id}`, shopUrl) : null,
        description,
      })
      if (items.length === SHOP_ITEMS) return items
    }
  }
  return items
}

/** The items Firecrawl read from shop pages: each not sold out, of the first `SHOP_PRODUCTS` products named. */
function pageItems(pages: readonly { url: string; json: unknown }[]): ShopItem[] {
  const items: ShopItem[] = []
  const products = new Set<string>()
  const seen = new Set<string>()
  for (const page of pages) {
    const listed = (page.json as { products?: unknown } | null)?.products
    for (const raw of Array.isArray(listed) ? listed : []) {
      const read = PageItem.safeParse(raw)
      if (!read.success || read.data.sold_out) continue
      const { product: named, option: chosen, price, currency, photo, link, description } = read.data
      const product = plainText(named ?? '')
      if (!product) continue
      if (!products.has(product)) {
        if (products.size === SHOP_PRODUCTS) continue
        products.add(product)
      }
      const option = plainText(chosen ?? '')
      const href = absolute(link, page.url)
      const key = `${href ?? product}|${option}`.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      items.push({
        key,
        product,
        option,
        price: price === null || price === undefined ? '' : priceText(String(price), currency ?? null),
        photo: absolute(photo, page.url),
        link: href,
        description: clip(plainText(description ?? ''), DESCRIPTION_CHARS),
      })
      if (items.length === SHOP_ITEMS) return items
    }
  }
  return items
}

/**
 * The number a price's text gives, its currency signs and words dropped: a comma before one or two last digits is a
 * decimal comma ("19,99"), any other comma groups thousands ("1,199"); null for text that gives no number.
 */
function amountOf(text: string): number | null {
  const digits = text.replace(/[^\d.,]/g, '')
  if (!/\d/.test(digits)) return null
  const plain = /,\d{1,2}$/.test(digits) ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '')
  const value = Number(plain.replace(/,/g, ''))
  return Number.isFinite(value) ? value : null
}

/** HTML as plain text: tags dropped, the common entities read, runs of space made one. */
function plainText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(<\/\1>|$)/gi, ' ')
    .replace(/<\/?[a-z!][^>]*(>|$)/gi, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** `text` cut to at most `max` characters, at a word where it can be. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()
}

/**
 * A price with its currency, such as "₹1,199" or "$19.99", its cents shown only when it has some; the amount alone
 * when the currency is no ISO 4217 code; empty when the amount is no number.
 */
function priceText(amount: string, currency: string | null): string {
  const value = amountOf(amount)
  if (value === null) return ''
  const cents = !Number.isInteger(value)
  const code = currency?.trim().toUpperCase() ?? ''
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat('en', {
        style: 'currency',
        currency: code,
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: cents ? 2 : 0,
        maximumFractionDigits: 2,
      }).format(value)
    } catch {
      // A code Intl doesn't know gives the amount alone.
    }
  }
  return new Intl.NumberFormat('en', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 }).format(value)
}

/** `link` read against the page it was found on, as an http or https link; null for none. */
function absolute(link: string | null | undefined, page: string): string | null {
  if (!link) return null
  try {
    const url = new URL(link, page)
    return /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}
