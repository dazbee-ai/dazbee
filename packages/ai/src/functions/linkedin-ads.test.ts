// Reading LinkedIn's ad library answer into the ads a brand scan keeps for its profile and collects for its looks.
import { describe, expect, it } from 'vitest'

import { collectedLinkedinAds, keptLinkedinAds, MAX_COLLECTED_LINKEDIN_ADS, MAX_LINKEDIN_ADS } from './linkedin-ads.ts'

/** The ads answer of `count` image ads of the brand, then one of another advertiser's, one video and one without a picture. */
function answerOf(count: number) {
  const ads = [
    ...Array.from({ length: count }, (_, i) => ({
      id: `ad${i}`,
      advertiser: 'Rocketlane',
      description: 'Ship projects faster.',
      headline: 'Onboard in days',
      cta: 'Learn more',
      ...(i === 0 ? { images: [null, 'https://cdn.example/first.jpg'] } : { image: `https://cdn.example/${i}.jpg` }),
    })),
    { id: 'other', advertiser: 'Someone else', image: 'https://cdn.example/other.jpg' },
    { id: 'video', advertiser: 'Rocketlane', image: 'https://cdn.example/v.jpg', video: { url: 'v.mp4' } },
    { id: 'blank', advertiser: 'Rocketlane' },
  ]
  return { kind: 'text' as const, text: '', json: { ads } }
}

const isBrand = (advertiser: string) => advertiser === 'Rocketlane'
const none = () => false

describe('collectedLinkedinAds', () => {
  it('collects the brand’s own image ads, up to thirty, with their headline and button in the notes', () => {
    const collected = collectedLinkedinAds(answerOf(40), isBrand, none)
    expect(collected).toHaveLength(MAX_COLLECTED_LINKEDIN_ADS)
    expect(collected[0]).toMatchObject({
      sourceId: 'ad0',
      picture: 'https://cdn.example/first.jpg',
      pictures: ['https://cdn.example/first.jpg'],
      caption: 'Ship projects faster.',
      notes: 'ad title: Onboard in days\nbutton: Learn more',
    })
  })

  it('keeps ten for the profile, and leaves out another advertiser’s ads, videos and ads with no picture', () => {
    expect(keptLinkedinAds(answerOf(40), isBrand, none)).toHaveLength(MAX_LINKEDIN_ADS)
    expect(collectedLinkedinAds(answerOf(2), isBrand, (ad) => ad.sourceId === 'ad1').map((ad) => ad.sourceId)).toEqual([
      'ad0',
    ])
  })
})
