// The AI functions' presets: each stays what it was when it was measured, and each names a model that is sold.
import { describe, expect, it } from 'vitest'

import { AI_FUNCTIONS, type AiFunction } from '@dazbee/schema'

import { REFERENCE_READER } from '../prompts/ads/reference.ts'
import { ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import { sellerPricing } from '../seller-route.ts'
import { tierOf } from '../sellers/tiers.ts'
import { db } from '../test-ai.ts'
import { aiFunctionDef, ceilingOf, defaultPreset, isAiFunction, presetOf, promptHash, promptOf } from './ai-function.ts'

/**
 * Each preset's model, settings, ceiling and the SHA-256 of the prompt it runs with, as merged. A preset is never
 * edited: new words, another model, another setting or another ceiling is a new preset under a new name, added here.
 */
const PRESETS: Record<
  string,
  { model: string; settings: Record<string, unknown>; ceiling: number | null; prompt: string | null }
> = {
  'reference-read/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'fast' },
    ceiling: 2000,
    prompt: '42dac42b6d07034ecfeae2ed53800dc4dac484a722a93f0711c03d5f2f9becb6',
  },
  'round-plan/brand-terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 24_000,
    prompt: '1964373260318425cd06ff6fe6a72b8cebe3867bf1c548631f4301631b24fcc9',
  },
  'draft/gpt-image-medium': {
    model: 'gpt-image-2.5-sunburst',
    settings: { quality: 'medium' },
    ceiling: null,
    prompt: '322e17447ae22e6b8c729397c9c6314125a8c913dd8bbe5620cb0421f77036f8',
  },
  'refine-plan/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'fast' },
    ceiling: 4000,
    prompt: '22b3d630e1fe056dabad7757421d73eee31c38ae40c5649cce0d464f4131d6c8',
  },
  'refine-edit/seedream': { model: 'seedream-5.5', settings: {}, ceiling: null, prompt: null },
  'resize/seedream': {
    model: 'seedream-5.5',
    settings: {},
    ceiling: null,
    prompt: 'c1811c6c05e2aee856db5bac679a2004c0a9c153b1c5a8e001f929aec38692c4',
  },
  'layer-plan/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 16_000,
    prompt: 'cc38fc937840c67fc6ed1e34495b2ac2d6431286ac8cefd04f58c4a14eec2a34',
  },
  'layer-plan/sol': {
    model: 'gpt-6.2-sol',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 16_000,
    prompt: 'cc38fc937840c67fc6ed1e34495b2ac2d6431286ac8cefd04f58c4a14eec2a34',
  },
  'layer-split/ming': { model: 'ming-image-0.1-design-layer', settings: {}, ceiling: null, prompt: null },
  'reading/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'none', tier: 'standard' },
    ceiling: 8000,
    prompt: '1b160606f459f65cd7fb27d45b5d21e7aa31dd6137d0681fa190cf63755ac504',
  },
  'site-scrape/firecrawl-v2': {
    model: 'firecrawl-scrape-v2',
    settings: {
      formats: ['markdown', 'links', 'branding', { type: 'screenshot', fullPage: false }],
      onlyMainContent: false,
    },
    ceiling: null,
    prompt: null,
  },
  'brand-profile/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 8000,
    prompt: '662cddb8fbec1fd9eccb80fb225dcdb5ffcdf3224592f85642c75abcb71dbcae',
  },
  'ad-library/scrapecreators-pages': {
    model: 'scrapecreators-api',
    settings: {
      endpoints: {
        search: { path: '/v1/facebook/adLibrary/search/companies', param: 'query' },
        ads: {
          path: '/v1/facebook/adLibrary/company/ads',
          param: 'pageId',
          query: { status: 'ACTIVE', media_type: 'IMAGE_AND_MEME', country: 'ALL' },
          pages: { most: 10, items: 'results', cursor: 'cursor' },
        },
      },
    },
    ceiling: null,
    prompt: null,
  },
  'ad-library/scrapecreators': {
    model: 'scrapecreators-api',
    settings: {
      endpoints: {
        search: { path: '/v1/facebook/adLibrary/search/companies', param: 'query' },
        ads: {
          path: '/v1/facebook/adLibrary/company/ads',
          param: 'pageId',
          query: { status: 'ACTIVE', media_type: 'IMAGE_AND_MEME', country: 'ALL' },
        },
      },
    },
    ceiling: null,
    prompt: null,
  },
  'posts/scrapecreators': {
    model: 'scrapecreators-api',
    settings: {
      path: '/v2/instagram/user/posts',
      param: 'handle',
      pages: { most: 40, items: 'items', cursor: 'next_max_id', more: 'more_available', time: 'taken_at' },
    },
    ceiling: null,
    prompt: null,
  },
  'post-pick/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 6000,
    prompt: '75f6e9ed6c872a8bef972c587c9d29f2b30320ffdfdd033f9c8c666e2bfe0799',
  },
  'linkedin-ads/scrapecreators': {
    model: 'scrapecreators-api',
    settings: {
      endpoints: {
        byId: { path: '/v1/linkedin/ads/search', param: 'companyId' },
        byName: { path: '/v1/linkedin/ads/search', param: 'company' },
      },
    },
    ceiling: null,
    prompt: null,
  },
  'ad-read/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 8000,
    prompt: 'ea4d32881a63376e8f74797c51d2485119d061b5075d13327e3661da92bb02ca',
  },
  'shop/shopify-firecrawl-v2': {
    model: 'firecrawl-scrape-v2',
    settings: {
      shopify: true,
      formats: [
        {
          type: 'json',
          prompt:
            'List what this shop page sells: one item for each size, flavour, colour or pack you can buy, each with ' +
            'its own price. Give the price as a number and the currency as its ISO 4217 code. Give the photo of that ' +
            'variant when the page shows one, otherwise the product photo, and the link to the product page. Mark ' +
            'items that are sold out. Leave out anything that is not for sale.',
          schema: {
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
          },
        },
      ],
      onlyMainContent: true,
    },
    ceiling: null,
    prompt: null,
  },
  'brand-style/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 12000,
    prompt: 'fcdf21dd254f6c0d4180b092a5ee714ca3c223a86933ac1a36a6afcc65302e31',
  },
  'chat-router/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'fast' },
    ceiling: 2000,
    prompt: '18b8318a74c99af347927bd5044f68d5a6204c82440685b336d71f55bfdfcd26',
  },
  'ideas/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'fast' },
    ceiling: 4000,
    prompt: '582b4ed2ee7ac2f3b6d2e9b1e3e1f21a00ee7a7bd2f7499b016fed4cddfde354',
  },
  'screen/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 6000,
    prompt: '0be294e5079a7697b7f3d3ec43be7e70ebef6430fa9e0af4941f2f1a8b767a17',
  },
  'full-read/luna': {
    model: 'gpt-6-luna',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 12000,
    prompt: '43d33ddd9856b5cf114b75d1001ef988bcbedb6e4de767c68db15791c8317ece',
  },
  'design-families/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 12000,
    prompt: 'bd8f75cfd824607e6dfdb4d2e6480791615bd108014d5eb5a4bf2e1c51471bee',
  },
  'looks-group/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'high', tier: 'standard' },
    ceiling: 24000,
    prompt: '42b671c735b01395b5782ed54aa7beb2b1c95381974bdb2e1652b21edb5e0c8b',
  },
  'looks-assign/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 6000,
    prompt: '0aac864eb9d6cfa98c069679278f5c8d409ee978fc4a6d767bfb9c31dd32e901',
  },
  'look-card/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 16000,
    prompt: '5de05b28da0d29d579418a16923cb839e2d6543932077b3640ec037607b40e0b',
  },
  'brand-core/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 8000,
    prompt: '4fc1a6ae3c5ee67ad5c0b18f26c813ab54bee98f3f7c70d3f1a4a58c8f3dd7b7',
  },
  'round-strict-idea/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 12000,
    prompt: '3b094eb206239297fc9e044047ed220bc813c0b48a1dd7904225a61becac639e',
  },
  'round-strict-picture/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 6000,
    prompt: '9c6085566b736fd5dd5c72d374013f6f39a6a9d5f449120a087dd04f1a838efb',
  },
  'round-free-idea/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'medium', tier: 'standard' },
    ceiling: 12000,
    prompt: '6d5bcc597f5e3a52b71170652ea9ca2488e04597f6089dfb57138049c083d825',
  },
  'round-free-picture/terra': {
    model: 'gpt-6.1-terra',
    settings: { effort: 'low', tier: 'standard' },
    ceiling: 6000,
    prompt: '26902c9c3e9649c3a4ea4b8582c15dbfd696cf9f5db5e317f1372634eb5a1012',
  },
}

/** Every preset of every AI function, by `function/preset`. */
const declared = AI_FUNCTIONS.flatMap((fn) =>
  Object.entries(aiFunctionDef(fn).presets).map(([name, preset]) => ({ fn, name, preset })),
)

describe('AI_FUNCTION_DEFS', () => {
  it('keeps each preset’s model, settings, ceiling and prompt as they were merged under its name', () => {
    expect(
      Object.fromEntries(
        declared.map(({ fn, name, preset }) => [
          `${fn}/${name}`,
          {
            model: preset.model,
            settings: preset.settings,
            ceiling: ceilingOf(fn, preset) ?? null,
            prompt: promptHash(fn, preset),
          },
        ]),
      ),
    ).toEqual(PRESETS)
  })

  it('names each preset in small letters, digits and hyphens, starting with a letter', () => {
    for (const { fn, name } of declared) expect(name, `${fn}/${name}`).toMatch(/^[a-z][a-z0-9-]*$/)
  })

  it('gives every preset a model sold and priced for its function’s kind at the tier it asks for', async () => {
    for (const { fn, name, preset } of declared) {
      const pricing = await sellerPricing(db, preset.model, aiFunctionDef(fn).kind, tierOf(preset.settings))
      expect(pricing.priced, `${fn}/${name}`).toBeGreaterThan(0)
    }
  })

  it('gives every preset a first guess', () => {
    for (const { fn, name, preset } of declared) {
      expect(preset.guess.cost > 0n && preset.guess.seconds > 0, `${fn}/${name}`).toBe(true)
    }
  })
})

describe('isAiFunction', () => {
  it('knows an AI function’s name from an AI step’s', () => {
    expect(isAiFunction('draft')).toBe(true)
    expect(isAiFunction('flow.draft-fast')).toBe(false)
  })
})

describe('aiFunctionDef', () => {
  it('gives a function’s declaration and fails for a name that is none', () => {
    expect(aiFunctionDef('draft').kind).toBe('picture')
    expect(() => aiFunctionDef('flow.draft-fast')).toThrow('no AI function')
  })
})

describe('defaultPreset', () => {
  it('is the first preset a function declares', () => {
    const defaults = Object.fromEntries(AI_FUNCTIONS.map((fn): [AiFunction, string] => [fn, defaultPreset(fn)]))
    expect(defaults['round-plan']).toBe('brand-terra')
    expect(defaults.draft).toBe('gpt-image-medium')
  })
})

describe('presetOf', () => {
  it('gives a preset the code has, and null for one it doesn’t', () => {
    expect(presetOf('round-plan', 'brand-terra')?.model).toBe('gpt-6.1-terra')
    expect(presetOf('round-plan', 'full-sol')).toBeNull()
    expect(presetOf('round-plan', 'toString')).toBeNull()
    expect(presetOf('no-such-function', 'luna')).toBeNull()
  })
})

describe('promptOf', () => {
  it('is the preset’s own prompt, or else its function’s, and none for a function with no words', () => {
    const brand = presetOf('round-plan', 'brand-terra')
    const luna = presetOf('reference-read', 'luna')
    const ming = presetOf('layer-split', 'ming')
    expect(brand && promptOf('round-plan', brand)).toBe(ROUND_DIRECTOR)
    expect(luna && promptOf('reference-read', luna)).toBe(REFERENCE_READER)
    expect(ming && promptOf('layer-split', ming)).toBeUndefined()
  })
})

describe('promptHash', () => {
  it('is null for a function with no words', () => {
    const ming = presetOf('layer-split', 'ming')
    expect(ming && promptHash('layer-split', ming)).toBeNull()
  })
})

describe('ceilingOf', () => {
  it('is the preset’s own ceiling, or else its function’s, and none for a call that isn’t text', () => {
    const brand = presetOf('round-plan', 'brand-terra')
    expect(brand && ceilingOf('round-plan', brand)).toBe(24_000)
    const luna = presetOf('reading', 'luna')
    const draft = presetOf('draft', 'gpt-image-medium')
    expect(luna && ceilingOf('reading', luna)).toBe(8000)
    expect(draft && ceilingOf('draft', draft)).toBeUndefined()
  })
})
