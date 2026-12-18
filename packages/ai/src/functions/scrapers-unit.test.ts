// Consolidated pure unit tests for ad-library, linkedin-ads, posts, post-pick, and shop parsers.
import { describe, expect, it } from 'vitest'

import type { CallOutput } from '@dazbee/schema'

import type { ShopAnswer, ShopifyProduct } from '../sellers/firecrawl.ts'
import { collectedMetaAds, keptMetaAds, MAX_META_ADS, type MetaAd, metaAdsOf } from './ad-library.ts'
import { collectedLinkedinAds, keptLinkedinAds, MAX_COLLECTED_LINKEDIN_ADS, MAX_LINKEDIN_ADS } from './linkedin-ads.ts'
import { looksOf, postPickCall } from './post-pick.ts'
import {
  collectedPosts,
  keptPosts,
  MAX_POSTS,
  MIN_POSTS,
  postCandidates,
  type PostLook,
  postsHandleOf,
  postsToPick,
  rankedPosts,
} from './posts.ts'
import { notesOf } from './screen.ts'
import { SHOP_ITEMS, SHOP_PRODUCTS, shopCall, shopItemsOf } from './shop.ts'
import type { ScrapedAd } from './types.ts'

describe('ad-library & linkedin-ads', () => {
  it('parses Meta ads including carousels/DPA and deduplicates by collation excluding video & removed', () => {
    const now = new Date(1_750_921_200_000 + 10.5 * 86_400_000)
    const parsed = metaAdsOf(
      {
        kind: 'text',
        text: '',
        json: {
          results: [
            {
              ad_archive_id: '1',
              collation_id: 'c1',
              start_date: 1_750_921_200,
              snapshot: {
                display_format: 'CAROUSEL',
                title: 'Cold brew',
                cta_text: 'Shop',
                body: { text: 'Wake.' },
                cards: [1, 2, 3, 4, 5].map((n) => ({ original_image_url: `https://cdn.example/${n}.jpg` })),
              },
            },
            {
              ad_archive_id: '2',
              snapshot: { display_format: 'DPA', images: [{ original_image_url: 'https://cdn.example/d.jpg' }] },
            },
            {
              ad_archive_id: '3',
              snapshot: {
                display_format: 'VIDEO',
                images: [{ original_image_url: 'https://cdn.example/v.jpg' }],
                videos: [{}],
              },
            },
          ],
        },
      },
      now,
    )
    expect(parsed[0]).toMatchObject({
      sourceId: '1',
      daysRunning: 10,
      slides: 5,
      pictures: [1, 2, 3, 4].map((n) => `https://cdn.example/${n}.jpg`),
    })
    expect([parsed[1]?.productFeed, parsed[2]?.video]).toEqual([true, true])

    const adOf = (
      id: string,
      day: number,
      collation: string | null = null,
      video = false,
      productFeed = false,
    ): MetaAd => ({
      source: 'meta',
      sourceId: id,
      picture: `https://cdn.example/${id}.jpg`,
      link: null,
      startedAt: new Date(Date.UTC(2026, 11, day)),
      words: '',
      pictures: [`https://cdn.example/${id}.jpg`],
      slides: 0,
      daysRunning: null,
      adType: 'IMAGE',
      caption: '',
      notes: '',
      collation,
      video,
      productFeed,
    })
    const ads = [
      adOf('a', 1, 'x'),
      adOf('b', 2, 'x'),
      adOf('vid', 1, null, true),
      adOf('dpa', 1, null, false, true),
      ...Array.from({ length: 12 }, (_, i) => adOf(`n${i}`, 3 + i)),
    ]
    expect(collectedMetaAds(ads, (a) => a.sourceId === 'b').map((a) => a.sourceId)).toEqual(
      Array.from({ length: 12 }, (_, i) => `n${i}`),
    )
    expect(keptMetaAds(ads, (a) => a.sourceId === 'b')).toHaveLength(MAX_META_ADS)
  })

  it('collects and caps LinkedIn brand-only image ads', () => {
    const ads = [
      ...Array.from({ length: 40 }, (_, i) => ({
        id: `ad${i}`,
        advertiser: 'Rocketlane',
        description: 'Ship faster.',
        headline: 'Onboard',
        cta: 'Learn',
        image: `https://cdn.example/${i}.jpg`,
      })),
      { id: 'other', advertiser: 'Other', image: 'https://cdn.example/o.jpg' },
      { id: 'vid', advertiser: 'Rocketlane', image: 'https://cdn.example/v.jpg', video: { url: 'v.mp4' } },
      { id: 'blank', advertiser: 'Rocketlane' },
    ]
    const out = { kind: 'text' as const, text: '', json: { ads } }
    const isBrand = (a: string) => a === 'Rocketlane'
    expect(collectedLinkedinAds(out, isBrand, () => false)).toHaveLength(MAX_COLLECTED_LINKEDIN_ADS)
    expect(keptLinkedinAds(out, isBrand, () => false)).toHaveLength(MAX_LINKEDIN_ADS)
  })
})

describe('posts, post-pick & shop', () => {
  it('collects, ranks, caps Instagram posts and maps post-pick answers', () => {
    const postOf = (code: string, fields: Record<string, unknown> = {}) => ({
      code,
      display_uri: `https://cdn.example/${code}.jpg`,
      caption: { text: code },
      media_type: 8,
      ...fields,
    })
    const answerOf = (items: unknown[]) => ({ kind: 'text' as const, text: '', json: { items } })
    const slide = (n: number, media_type = 1) => ({
      media_type,
      image_versions2: { candidates: [{ url: `https://cdn.example/s${n}.jpg` }] },
    })

    const collected = collectedPosts(
      answerOf([
        postOf('reel', { media_type: 2 }),
        postOf('carousel', { carousel_media: [slide(1), slide(2, 2), slide(3), slide(4), slide(5), slide(6)] }),
        postOf('partner', { is_paid_partnership: true, coauthor_producers: [{ username: 'f' }] }),
      ]),
      () => false,
    )
    expect(collected.map((p) => [p.sourceId, p.pictures.length, p.slides])).toEqual([
      ['carousel', 4, 6],
      ['partner', 1, 0],
    ])
    const carousel = collected[0]
    if (!carousel) throw new Error('expected carousel')
    expect(notesOf(carousel)).toBe('carousel of 6')

    const candidates = postCandidates(
      answerOf([
        postOf('giveaway', { caption: { text: 'Big contest live!' }, like_count: 9000 }),
        postOf('talked', { like_count: 100, comment_count: 50 }),
        postOf('liked', { like_count: 200 }),
        postOf('reel', { media_type: 2, like_count: 500 }),
      ]),
    )
    expect(candidates.map((p) => p.code)).toEqual(['reel', 'talked', 'liked'])
    expect(postsToPick(candidates).map((p) => p.code)).toEqual(['talked', 'liked'])

    const looks = new Map<string, PostLook>([
      ['talked', { sells: true, shows: 'product', kind: 'own_ad' }],
      ['liked', { sells: true, shows: 'product', kind: 'screenshot' }],
    ])
    const { passed, others } = rankedPosts(answerOf([postOf('talked'), postOf('liked')]), looks)
    expect(passed.map((p) => p.sourceId)).toEqual(['talked'])
    expect(others).toEqual([])

    const adsOf = (...names: string[]): ScrapedAd[] =>
      names.map((sourceId) => ({ source: 'instagram', sourceId, picture: '', link: '', startedAt: null, words: '' }))
    expect(
      keptPosts(adsOf(...Array.from({ length: MAX_POSTS - 1 }, (_, i) => `n${i}`)), adsOf('o1', 'o2'), []),
    ).toHaveLength(MAX_POSTS)
    expect(keptPosts(adsOf('a'), [], adsOf(...Array.from({ length: 20 }, (_, i) => `x${i}`)))).toHaveLength(MIN_POSTS)
    expect(
      postsHandleOf(
        answerOf([postOf('a', { user: { username: 'brand' } }), postOf('b', { user: { username: 'brand' } })]),
      ),
    ).toBe('brand')

    const pickPosts = postCandidates(answerOf([postOf('a'), postOf('b', { media_type: 2 })]))
    expect(postPickCall(pickPosts, ['ka', 'kb'], 'pick')).toMatchObject({
      labels: ['Post 1 (post): "a"', 'Post 2 (reel): "b"'],
    })
    expect(
      looksOf(
        {
          kind: 'text',
          text: '',
          json: {
            posts: [
              { number: 2, sells: true, shows: 'product', kind: 'own_ad' },
              { number: 9, sells: true, shows: 'product', kind: 'own_ad' },
            ],
          },
        },
        pickPosts,
      ),
    ).toEqual(new Map([['b', { sells: true, shows: 'product', kind: 'own_ad' }]]))
  })

  it('selects same-site shop pages and parses Shopify + Firecrawl items with currency/caps', () => {
    expect(
      shopCall('https://www.brand.example/', [
        'https://brand.example/about',
        'https://elsewhere.example/shop',
        '/shop',
        'https://shop.brand.example/categories/all#top',
      ]),
    ).toEqual({
      kind: 'scrape',
      target: 'https://www.brand.example/',
      pages: ['https://shop.brand.example/categories/all', 'https://www.brand.example/shop'],
    })

    const product = (
      id: number,
      title: string,
      variants: Partial<ShopifyProduct['variants'][number]>[],
    ): ShopifyProduct => ({
      id,
      title,
      handle: `p-${id}`,
      body_html: '<p>Cold&nbsp;<strong>brew</strong>.</p>',
      images: [{ src: `https://cdn.example/${id}.jpg`, variant_ids: [] }],
      variants: variants.map((v, i) => ({
        id: id * 100 + i,
        title: 'Default Title',
        price: '499.00',
        available: true,
        featured_image: null,
        ...v,
      })),
    })
    const shopify = (products: ShopifyProduct[], currency: string | null = 'INR'): CallOutput => ({
      kind: 'text',
      text: '',
      json: { source: 'shopify', url: 'https://shop.example', currency, products } satisfies ShopAnswer,
    })

    const items = shopItemsOf(
      shopify([
        product(1, 'Serum', [
          { title: '30 ml', price: '284.00', featured_image: { src: 'https://cdn.example/30.jpg' } },
          { title: '100 ml', price: '599.00', available: false },
        ]),
        product(2, 'Brew <mark>Nut</mark>', [{ price: '1199' }]),
      ]),
    )
    expect(items.map((i) => [i.product, i.option, i.price, i.photo])).toEqual([
      ['Serum', '30 ml', '₹284', 'https://cdn.example/30.jpg'],
      ['Brew Nut', '', '₹1,199', 'https://cdn.example/2.jpg'],
    ])
    expect(shopItemsOf(shopify([product(1, 'M', [{ price: '1.234,50' }])], 'EUR'))[0]?.price).toBe('€1,234.50')
    expect(
      shopItemsOf(shopify(Array.from({ length: SHOP_PRODUCTS + 5 }, (_, n) => product(n + 1, `P${n}`, [{}])))),
    ).toHaveLength(SHOP_PRODUCTS)
    expect(
      shopItemsOf(
        shopify(
          Array.from({ length: SHOP_PRODUCTS }, (_, n) =>
            product(n + 1, `P${n}`, [{ title: '1' }, { title: '2' }, { title: '3' }, { title: '4' }]),
          ),
        ),
      ),
    ).toHaveLength(SHOP_ITEMS)

    const pages = shopItemsOf({
      kind: 'text',
      text: '',
      json: {
        source: 'pages',
        pages: [
          {
            url: 'https://brand.example/shop',
            json: {
              products: [
                { product: 'PB', option: '340 g', price: 399, currency: 'INR', photo: '/pb.webp', link: '/p/pb' },
                { product: 'PB', option: '1 kg', price: 899, sold_out: true },
              ],
            },
          },
        ],
      } satisfies ShopAnswer,
    })
    expect(pages).toHaveLength(1)
    expect(pages[0]).toMatchObject({ product: 'PB', price: '₹399', photo: 'https://brand.example/pb.webp' })
    expect(shopItemsOf({ kind: 'text', text: '', json: { source: 'none' } })).toEqual([])
  })
})
