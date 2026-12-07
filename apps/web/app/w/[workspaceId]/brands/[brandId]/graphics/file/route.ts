// Serves a bundled graphic file for preview or SVG placement: local SVG from @dazbee/graphics,
// or a storage-bundled file streamed from PUBLIC_BUNDLED_URL (Cloudflare R2 CDN) or a signed API link.
import { artworkOf, findGraphic, iconRawSvg, illustrationOf, stickerFile } from '@dazbee/graphics'

import { bundledLink, hasBrandAccess } from '@/lib/server/api.ts'
import { bundledPreviewUrl, publicBundledBaseUrl } from '@/lib/server/graphics.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

const FILE_SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; sandbox",
  'x-content-type-options': 'nosniff',
} as const

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  try {
    if (!(await hasBrandAccess(workspaceId, brandId))) {
      return Response.json({ error: 'No such brand' }, { status: 404 })
    }
    const url = new URL(request.url)
    const id = url.searchParams.get('id') ?? ''
    const style = url.searchParams.get('style') ?? ''
    const found = findGraphic(id)
    if (!found) return new Response('No such graphic', { status: 404 })

    if (found.kind === 'icon') {
      const picked = style && found.styles.includes(style) ? style : found.styles[0]
      if (!picked) return new Response('No style', { status: 404 })
      try {
        const svg = iconRawSvg(found.set, found.name, picked)
        return new Response(svg, {
          headers: {
            ...FILE_SECURITY_HEADERS,
            'content-type': 'image/svg+xml; charset=utf-8',
            'cache-control': 'private, max-age=86400',
          },
        })
      } catch {
        return new Response('No such icon', { status: 404 })
      }
    }

    if (found.kind === 'sticker') {
      const picked = style && found.styles.includes(style) ? style : found.styles[0]
      if (!picked) return new Response('No style', { status: 404 })
      let file: ReturnType<typeof stickerFile>
      try {
        file = stickerFile(found.set, found.name, picked)
      } catch {
        return new Response('No such sticker', { status: 404 })
      }
      if (file.format === 'drawing') {
        return new Response(file.svg, {
          headers: {
            ...FILE_SECURITY_HEADERS,
            'content-type': 'image/svg+xml; charset=utf-8',
            'cache-control': 'private, max-age=86400',
          },
        })
      }
      return await streamBundled(workspaceId, file.sha256, 'image/png')
    }

    if (found.kind === 'illustration') {
      const ill = illustrationOf(found.set, found.name)
      if (!ill) return new Response('No such illustration', { status: 404 })
      return await streamBundled(workspaceId, ill.sha256, 'image/svg+xml; charset=utf-8')
    }

    const artwork = artworkOf(found.set, found.name)
    const picked = style && artwork && style in artwork.files ? style : found.styles[0]
    const file = picked ? artwork?.files[picked] : undefined
    if (!file) return new Response('No such artwork', { status: 404 })
    return await streamBundled(
      workspaceId,
      file.sha256,
      found.kind === '3d' || found.kind === 'effect' ? 'image/png' : 'image/svg+xml; charset=utf-8',
    )
  } catch (e) {
    return apiErrorResponse(e)
  }
}

async function streamBundled(workspaceId: string, sha256: string, fallbackType: string): Promise<Response> {
  const direct = bundledPreviewUrl(sha256, publicBundledBaseUrl())
  const targetUrl = direct ?? (await bundledLink(workspaceId, sha256, { signIn: false }))?.url
  if (!targetUrl) return new Response('No such bundled file', { status: 404 })
  const stored = await fetch(targetUrl, { cache: direct ? 'force-cache' : 'no-store' })
  if (!stored.ok) return new Response('Storage did not answer', { status: 502 })
  return new Response(stored.body, {
    headers: {
      ...FILE_SECURITY_HEADERS,
      'content-type': stored.headers.get('content-type') ?? fallbackType,
      'cache-control': direct ? 'public, max-age=31536000, immutable' : 'private, max-age=86400',
    },
  })
}
