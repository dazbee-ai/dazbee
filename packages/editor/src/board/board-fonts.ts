// The Board's fonts, loaded as the editor loads a design's: the fonts we ship, which draw any
// character the Board's families lack, and the Board's family and the font styles' families from the
// brand's font catalog, their files from our storage. Never the system's fonts.
import type { CanvasKit } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES, type FontUse } from '@dazbee/fonts'
import { resourceCache, type Resources } from '@dazbee/renderer'

import { editorFontLoads, type FontSources, NO_FONTS } from '../font-loads.ts'
import { shippedFonts } from '../vendor.ts'
import { BOARD_FAMILY, BOARD_WEIGHTS, FONT_STYLE_FAMILIES } from './board-text.ts'

export interface BoardFontsDeps {
  ck: CanvasKit
  sources: FontSources
  /** Aborted when the Board closes: what arrives after that is dropped. */
  signal: AbortSignal
  /** Told when fonts arrive, so the Board draws its words again. */
  arrived: () => void
}

/** The faces the Board draws its words in: its family's weights, and each other font style's family. */
const BOARD_USES: readonly FontUse[] = [
  ...BOARD_WEIGHTS.map((weight) => ({ family: BOARD_FAMILY, weight, style: 'normal' as const })),
  ...Object.values(FONT_STYLE_FAMILIES)
    .filter((family) => family !== BOARD_FAMILY)
    .flatMap((family) => BOARD_WEIGHTS.map((weight) => ({ family, weight, style: 'normal' as const }))),
]

/** Loads the Board's fonts; `resources` gives them registered with CanvasKit, or null until the fonts we ship are here. */
export function boardFonts({ ck, sources, signal, arrived }: BoardFontsDeps) {
  // The registered fonts, kept between loads.
  const cache = resourceCache(ck)
  // The catalog's loads of the Board's family, once the fonts we ship are here.
  let loads: ReturnType<typeof editorFontLoads> | null = null
  // The fonts registered now.
  let current: Resources | null = null

  function resources() {
    return current
  }

  /** Whether `family`'s own files are registered, so words in it are laid out as they will stay. */
  function has(family: string) {
    return current !== null && (loads?.fonts().some((font) => font.family === family) ?? false)
  }

  function register() {
    if (!loads || signal.aborted) return
    current = cache.resources({ fonts: loads.fonts(), fallbackFamilies: [...FALLBACK_FAMILIES], images: {} })
    arrived()
  }

  void shippedFonts().then(
    (shipped) => {
      if (signal.aborted) return
      loads = editorFontLoads({
        shipped,
        opened: NO_FONTS,
        sources,
        connected: () => true,
        // A family that doesn't load draws in the fonts we ship.
        status: () => {},
        signal,
        arrived: register,
      })
      loads.ask(BOARD_USES)
      register()
    },
    // Without the fonts we ship the Board draws no words, as it draws no text while they load.
    () => {},
  )

  function destroy() {
    loads?.destroy()
    current = null
    cache.delete()
  }

  return { resources, has, destroy }
}
