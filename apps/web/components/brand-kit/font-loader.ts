// The brand's fonts as the editor and the Board load them: the faces of the families asked for, and each face's file.
import type { FontSources } from '@dazbee/editor'
import { FontFamily, googleFacePaths, MOST_FONT_FAMILIES_ASKED } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'

import { loadedCatalog } from './font-catalog.ts'

/**
 * The faces of the families the editor asks for, as the brand sees them, asked of the brand each time: only what the
 * design's texts use, and a family uploaded since is there; offline, from the catalog the page read last; and the file of each face it asks for: a Google face's
 * from its permanent address, which the browser keeps, and an upload's through the brand.
 */
export function fontLoader(workspaceId: string, brandId: string): Required<FontSources> {
  /** The permanent address of each Google face's file the brand listed, by face id. */
  const googleFiles = new Map<string, string>()
  const askFor = async (families: string[]) => {
    const query = new URLSearchParams(families.map((family) => ['family', family]))
    const response = await fetch(`${brandPath(workspaceId, brandId, 'fonts')}?${query}`)
    if (!response.ok) throw new Error(`fonts: ${response.status}`)
    return FontFamily.array().parse(await response.json())
  }
  return {
    fontFaces: async (families) => {
      const asks: string[][] = []
      for (let i = 0; i < families.length; i += MOST_FONT_FAMILIES_ASKED)
        asks.push(families.slice(i, i + MOST_FONT_FAMILIES_ASKED))
      const listed = await Promise.all(asks.map(askFor)).then(
        (answers) => answers.flat(),
        (error: unknown) => {
          // Offline, the catalog the font chooser read on this page answers, as the whole catalog once did.
          const known = loadedCatalog(workspaceId, brandId)
          if (!known) throw error
          return known
        },
      )
      const faces = listed.filter((f) => families.includes(f.family)).flatMap((f) => f.faces)
      for (const face of faces) {
        const paths = googleFacePaths(face)
        if (paths) googleFiles.set(face.id, paths.file)
      }
      return faces
    },
    fontFile: async (face) => {
      const response = await fetch(googleFiles.get(face.id) ?? brandPath(workspaceId, brandId, 'fonts', face.id))
      if (!response.ok) throw new Error(`font ${face.family} ${face.weight}: ${response.status}`)
      return new Uint8Array(await response.arrayBuffer())
    },
  }
}
