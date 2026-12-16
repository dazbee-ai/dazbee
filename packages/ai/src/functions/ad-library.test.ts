// Choosing which of a page's ads a brand scan keeps: no video, each ad once, none whose copy was removed, the
// longest-running first, at most ten for the profile and every one, no dynamic product ad, for the looks; and reading
// the ad library's answer into ads.
import { describe, expect, it } from 'vitest'

import { collectedMetaAds, keptMetaAds, MAX_META_ADS, type MetaAd, metaAdsOf } from './ad-library.ts'

/** An image ad started on day `day` of December 2026, of the collation `collation`. */
function adOf(
  id: string,
  day: number | null,
  collation: string | null = null,
  video = false,
  productFeed = false,
): MetaAd {
  return {
    source: 'meta',
    sourceId: id,
    picture: `https://cdn.example/${id}.jpg`,
    link: null,
    startedAt: day === null ? null : new Date(Date.UTC(2026, 11, day)),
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
  }
}

/** A day, in milliseconds. */
const DAY = 86_400_000

const none = () => false

describe('metaAdsOf', () => {
  it('reads each ad’s first picture, its words, its start and whether it is a video, leaving out ads with no picture', () => {
    const json = {
      results: [
        {
          ad_archive_id: '1',
          collation_id: 'c1',
          start_date: 1_750_921_200,
          url: 'https://www.facebook.com/ads/library?id=1',
          snapshot: {
            display_format: 'DCO',
            title: 'Cold brew',
            cta_text: 'Shop now',
            body: { text: 'Wake up.' },
            images: [],
            cards: [{ original_image_url: null, resized_image_url: 'https://cdn.example/card.jpg' }],
            videos: [],
          },
        },
        {
          ad_archive_id: 2,
          snapshot: {
            display_format: 'VIDEO',
            images: [{ original_image_url: 'https://cdn.example/2.jpg' }],
            videos: [{}],
          },
        },
        { ad_archive_id: '3', snapshot: { display_format: 'IMAGE', images: [] } },
        'not an ad',
      ],
    }
    const now = new Date(1_750_921_200_000 + 10.5 * DAY)
    expect(metaAdsOf({ kind: 'text', text: '', json }, now)).toEqual([
      {
        source: 'meta',
        sourceId: '1',
        picture: 'https://cdn.example/card.jpg',
        link: 'https://www.facebook.com/ads/library?id=1',
        startedAt: new Date(1_750_921_200_000),
        words: 'text: "Wake up." title: "Cold brew" button: "Shop now"',
        pictures: ['https://cdn.example/card.jpg'],
        slides: 0,
        daysRunning: 10,
        adType: 'DCO',
        caption: 'Wake up.',
        notes: 'ad title: Cold brew\nbutton: Shop now',
        collation: 'c1',
        video: false,
        productFeed: false,
      },
      {
        source: 'meta',
        sourceId: '2',
        picture: 'https://cdn.example/2.jpg',
        link: 'https://www.facebook.com/ads/library/?id=2',
        startedAt: null,
        words: 'text: "" title: "" button: ""',
        pictures: ['https://cdn.example/2.jpg'],
        slides: 0,
        daysRunning: null,
        adType: 'VIDEO',
        caption: '',
        notes: '',
        collation: null,
        video: true,
        productFeed: false,
      },
    ])
    expect(metaAdsOf({ kind: 'text', text: '', json: { message: 'no page' } })).toEqual([])
  })

  it('gives a carousel its first four slides and its count of slides, and marks a dynamic product ad', () => {
    const card = (n: number) => ({ original_image_url: `https://cdn.example/${n}.jpg` })
    const json = {
      results: [
        { ad_archive_id: '1', snapshot: { display_format: 'CAROUSEL', cards: [1, 2, 3, 4, 5].map(card) } },
        { ad_archive_id: '2', snapshot: { display_format: 'DPA', images: [card(6)] } },
      ],
    }
    const [carousel, feed] = metaAdsOf({ kind: 'text', text: '', json })
    expect(carousel?.pictures).toEqual([1, 2, 3, 4].map((n) => `https://cdn.example/${n}.jpg`))
    expect([carousel?.slides, feed?.slides]).toEqual([5, 0])
    expect([carousel?.productFeed, feed?.productFeed]).toEqual([false, true])
  })
})

describe('collectedMetaAds', () => {
  it('collects every live image ad, each once by its collation, longest-running first, with no video and no dynamic product ad', () => {
    const ads = [
      ...Array.from({ length: 14 }, (_, i) => adOf(`ad${i}`, 20 - i)),
      adOf('copy', 1, 'x'),
      adOf('copy2', 2, 'x'),
      adOf('video', 1, null, true),
      adOf('feed', 1, null, false, true),
    ]
    const collected = collectedMetaAds(ads, (ad) => ad.sourceId === 'ad0')
    expect(collected.map((ad) => ad.sourceId)).toEqual(['copy', ...Array.from({ length: 13 }, (_, i) => `ad${13 - i}`)])
  })
})

describe('keptMetaAds', () => {
  it('keeps each ad once by its collation, the longest-running first, and no video', () => {
    const ads = [
      adOf('a', 9, 'x'),
      adOf('b', 3, 'x'),
      adOf('c', 5),
      adOf('d', 1, null, true),
      adOf('e', null),
      adOf('f', 5),
    ]
    expect(keptMetaAds(ads, none).map((ad) => ad.sourceId)).toEqual(['c', 'f', 'a', 'e'])
  })

  it('keeps at most ten', () => {
    const ads = Array.from({ length: 14 }, (_, i) => adOf(`ad${i}`, 20 - i))
    const kept = keptMetaAds(ads, none)
    expect(kept).toHaveLength(MAX_META_ADS)
    expect(kept[0]?.sourceId).toBe('ad13')
  })

  it('leaves out an ad the person removed, and every copy of it, keeping the next in its place', () => {
    const ads = [adOf('a', 1, 'x'), adOf('b', 2, 'x'), ...Array.from({ length: 10 }, (_, i) => adOf(`n${i}`, 3 + i))]
    const kept = keptMetaAds(ads, (ad) => ad.sourceId === 'b')
    expect(kept.map((ad) => ad.sourceId)).toEqual(ads.slice(2).map((ad) => ad.sourceId))
  })
})
