// A kit rebuild: the brand style read again from the brand's past ads as they stand now, the removed ones left out,
// and written into its profile. It makes the one style call, free to the workspace like the scan that first wrote it.
import { BRAND_SCAN_CALL, type KitRebuildInput, STYLE_MAX_ADS, styleAnswerOf } from '@dazbee/schema'

import { getBrandKit } from '../brand-kit/save.ts'
import { type StyleAd, styleCall } from '../functions/brand-style.ts'
import { writeStyle } from './brand-scan-kit.ts'
import { storedPastAds } from './past-ads.ts'
import type { AiFeatureDef } from './types.ts'

/** Why a rebuild ends without a call: the brand has no past ad with a picture and a read. */
export const NO_PAST_ADS = 'the brand has no past ads to read its style from'

/** What a rebuild loads: the ads the style reads, in the order it numbers them, and the kit's colours and fonts. */
interface RebuildState {
  ads: (StyleAd & { pastAdId: string })[]
  colors: string[]
  fonts: string[]
}

/** The order a rebuild reads the brand's past ads in, as the scan does: Instagram first. */
const SOURCE_ORDER = ['instagram', 'meta', 'linkedin'] as const

export const kitRebuild: AiFeatureDef<KitRebuildInput, RebuildState> = {
  shape: () => ({ count: 1, reference: false }),
  stages: () => [
    [
      {
        index: BRAND_SCAN_CALL.style,
        fn: 'brand-style',
        standsOn: true,
        unusable: (output) =>
          output.kind === 'text' && styleAnswerOf(output.json) ? null : 'the brand style answer could not be read',
        build: ({ loaded, prompt }) =>
          styleCall(
            loaded.ads.map(({ pictureKey, read }) => ({ pictureKey, read })),
            { colors: loaded.colors, fonts: loaded.fonts },
            prompt,
          ),
        held: () => ({ kind: 'text', instructions: '', prompt: '', pictures: [] }),
      },
    ],
  ],
  async load(on, input) {
    const stored = [...(await storedPastAds(on, input.brandId)).values()]
    const ads = SOURCE_ORDER.flatMap((source) =>
      stored
        .filter((ad) => ad.source === source && !ad.removed)
        .sort((a, b) => (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0)),
    )
      .flatMap((ad) =>
        ad.pictureKey && ad.read ? [{ pastAdId: ad.id, pictureKey: ad.pictureKey, read: ad.read }] : [],
      )
      .slice(0, STYLE_MAX_ADS)
    if (ads.length === 0) return { end: { state: 'failed', error: NO_PAST_ADS } }
    const kit = await getBrandKit(on.db, on.workspace, input.brandId)
    return {
      loaded: {
        ads,
        colors: kit.colors.map((color) => `${color.name} ${color.value}`),
        fonts: kit.fonts.map((font) => font.family),
      },
    }
  },
  name: () => 'Kit rebuild',
  async finished(on, input, answers, loaded) {
    const output = answers.get(BRAND_SCAN_CALL.style)
    const answer = output?.kind === 'text' ? styleAnswerOf(output.json) : null
    if (!answer) return
    const style = { answer, pastAds: loaded.ads.map((ad) => ad.pastAdId), readAt: new Date().toISOString() }
    await writeStyle(on, input.brandId, style)
  },
}
