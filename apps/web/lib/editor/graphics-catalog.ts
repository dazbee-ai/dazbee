// Shared contract between the Graphics tab UI and the server's bundled-graphics endpoints.
import { z } from 'zod'

export const GRAPHIC_CATEGORIES = ['all', 'shapes', 'stickers', '3d', 'doodles', 'icons'] as const
export type GraphicCategory = (typeof GRAPHIC_CATEGORIES)[number]
export type GraphicSectionKey = Exclude<GraphicCategory, 'all'>

export const GraphicItem = z.object({
  /** Unique graphic id, e.g. `tabler/star`, `fluent-emoji/sparkles`, `coolshapes/star-1`. */
  id: z.string(),
  name: z.string(),
  set: z.string(),
  style: z.string(),
  section: z.enum(['shapes', 'stickers', '3d', 'doodles', 'icons']),
  /** `'svg'` draws/places locally from `@dazbee/graphics`; `'bundle'` lives in S3 under `bundled/<sha256>`. */
  source: z.enum(['svg', 'bundle']),
  /** When `source === 'bundle'`, the bundled SHA-256 and format (`svg` or `png`). */
  sha256: z.string().optional(),
  format: z.enum(['svg', 'png']),
  tags: z.array(z.string()),
  /** Whether the SVG uses monochrome currentColor (styled with the panel ink) or full colour. */
  monochrome: z.boolean().optional(),
})
export type GraphicItem = z.infer<typeof GraphicItem>

export const GraphicSection = z.object({
  key: z.enum(['shapes', 'stickers', '3d', 'doodles', 'icons']),
  items: z.array(GraphicItem),
})
export type GraphicSection = z.infer<typeof GraphicSection>

export const GraphicsResponse = z.object({
  sections: z.array(GraphicSection),
  items: z.array(GraphicItem),
  bundledAvailable: z.boolean(),
})
export type GraphicsResponse = z.infer<typeof GraphicsResponse>
