import type { CanvasKit, FontCollection } from '@dazbee/canvaskit'
import type { TextProps } from '@dazbee/schema'

import { lru } from '../lru.ts'
import type { Resources } from '../resources.ts'
import { layoutKey, layoutText, type TextLayout, type TextResources } from './layout.ts'

export type ParagraphCache = ReturnType<typeof paragraphCache>

/**
 * Laid-out text kept by what shapes it, for a screen that redraws often: a redraw lays out only
 * the text that changed. The cache owns its layouts; `delete` frees them all.
 */
export function paragraphCache(limit = 4000) {
  // The layouts by what shapes them, least recently used first.
  const entries = lru<string, TextLayout>(limit, (laid) => laid.delete())
  // Fast lookup by immutable TextProps reference so unchanged layers skip `JSON.stringify(layoutKey)`.
  let byProps = new WeakMap<TextProps, { fallbacks: readonly string[]; layout: TextLayout; key: string }>()
  // The fonts the kept layouts were shaped with.
  let fonts: FontCollection | null = null

  function layout(ck: CanvasKit, props: TextProps, resources: TextResources) {
    // The fonts' features are read from the same files, so they change only with the fonts.
    if (resources.fonts !== fonts) {
      entries.clear()
      byProps = new WeakMap()
      fonts = resources.fonts
    }
    const fast = byProps.get(props)
    if (fast && fast.fallbacks === resources.fallbackFamilies) {
      const alive = entries.touch(fast.key)
      if (alive === fast.layout) return alive
    }
    const key = layoutKey(props, resources.fallbackFamilies)
    const laid = entries.get(key, () => layoutText(ck, props, resources))
    byProps.set(props, { fallbacks: resources.fallbackFamilies, layout: laid, key })
    return laid
  }

  function destroy() {
    entries.clear()
    byProps = new WeakMap()
  }

  return { layout, delete: destroy }
}

/** A text layer laid out, from the paragraph cache when there is one; `done` frees what the cache doesn't own. */
export function laidOut(ck: CanvasKit, props: TextProps, resources: Resources) {
  if (resources.paragraphs) return { ...resources.paragraphs.layout(ck, props, resources), done: () => {} }
  const laid = layoutText(ck, props, resources)
  return { ...laid, done: () => laid.delete() }
}

/**
 * Measures text for auto layout, the way `layoutText` lays it out to draw: natural width
 * (rounded up, as a text box that grows draws) or the height at a given width. A curved text
 * measures as its curve's box at any width; a bounced one holds its letters as they are drawn.
 */
export function textMeasure(ck: CanvasKit, resources: TextResources & { paragraphs?: ParagraphCache }) {
  const measured = new WeakMap<TextProps, Map<number | null, { width: number; height: number }>>()
  return (props: TextProps, width: number | null) => {
    let byWidth = measured.get(props)
    const cached = byWidth?.get(width)
    if (cached) return cached

    const target = props.curve
      ? props
      : width === null
        ? props.boxMode === 'autoWidth'
          ? props
          : { ...props, boxMode: 'autoWidth' as const }
        : props.boxMode === 'autoHeight' && props.width === width
          ? props
          : { ...props, boxMode: 'autoHeight' as const, width }

    let size: { width: number; height: number }
    if (resources.paragraphs) {
      const laid = resources.paragraphs.layout(ck, target, resources)
      size = { width: width === null || props.curve ? laid.width : width, height: laid.height }
    } else {
      const laid = layoutText(ck, target, resources, { measureOnly: true })
      try {
        size = { width: width === null || props.curve ? laid.width : width, height: laid.height }
      } finally {
        laid.delete()
      }
    }
    if (!byWidth) {
      byWidth = new Map()
      measured.set(props, byWidth)
    }
    byWidth.set(width, size)
    return size
  }
}
