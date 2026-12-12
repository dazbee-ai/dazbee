// The brand's asset library (#52): its images, found by name and tag, and image uploads. An upload
// passes through here to the API and storage, so the browser needs no storage address or credentials.
import {
  type AssetType,
  MAX_MEDIA_UPLOAD_BYTES,
  MAX_SVG_BYTES,
  MAX_UPLOAD_BYTES,
  mediaKindOf,
  readMediaHeader,
} from '@dazbee/schema'
import { SVG_TYPE, svgMarkup } from '@dazbee/svg'

import { listAssets, uploadAsset } from '@/lib/server/api.ts'
import { apiErrorResponse } from '@/lib/server/projects.ts'

const MULTIPART_HEADROOM_BYTES = 1_000_000
const HEADER_SNIFF_BYTES = 64

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const url = new URL(request.url)
  const rawScope = url.searchParams.get('scope')
  const scope =
    rawScope === 'brand' ||
    rawScope === 'project' ||
    rawScope === 'draft' ||
    rawScope === 'drafts' ||
    rawScope === 'all'
      ? rawScope
      : undefined
  try {
    return Response.json(
      await listAssets(
        workspaceId,
        brandId,
        url.searchParams.get('q') ?? '',
        {
          scope,
          projectId: url.searchParams.get('projectId') ?? undefined,
          designId: url.searchParams.get('designId') ?? undefined,
          boardId: url.searchParams.get('boardId') ?? undefined,
          folderId: url.searchParams.get('folderId') ?? undefined,
          madeWithAi: url.searchParams.get('madeWithAi') === '1',
        },
        { signIn: false },
      ),
      { headers: { 'cache-control': 'private, no-store' } },
    )
  } catch (e) {
    return apiErrorResponse(e)
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; brandId: string }> },
) {
  const { workspaceId, brandId } = await params
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('multipart/form-data'))
    return Response.json({ error: 'Send the upload as multipart/form-data' }, { status: 400 })
  const contentLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_MEDIA_UPLOAD_BYTES + MULTIPART_HEADROOM_BYTES)
    return Response.json({ error: 'The media file is larger than 150 MB' }, { status: 413 })
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File))
    return Response.json({ error: 'Send the file as the form field "file"' }, { status: 400 })
  if (file.size === 0) return Response.json({ error: 'The uploaded file is empty' }, { status: 400 })
  if (file.size > MAX_MEDIA_UPLOAD_BYTES)
    return Response.json({ error: 'The media file is larger than 150 MB' }, { status: 400 })
  if (file.type === SVG_TYPE && file.size > MAX_SVG_BYTES)
    return Response.json({ error: `The SVG file is larger than ${MAX_SVG_BYTES / 1_000_000} MB` }, { status: 400 })
  if (file.type.startsWith('image/') && file.type !== SVG_TYPE && file.size > MAX_UPLOAD_BYTES)
    return Response.json({ error: 'The image is larger than 30 MB' }, { status: 400 })

  // Sniff magic bytes from the leading slice before buffering large media payloads into RAM.
  const head = new Uint8Array(await file.slice(0, HEADER_SNIFF_BYTES).arrayBuffer())
  const headerType = detectHeaderAssetType(head, file.type)
  if (!headerType && file.size > MAX_SVG_BYTES)
    return Response.json(
      {
        error: `The file is not a supported image, SVG (up to ${MAX_SVG_BYTES / 1_000_000} MB), video, or audio file`,
      },
      { status: 400 },
    )
  if (headerType && mediaKindOf(headerType) === 'image' && file.size > MAX_UPLOAD_BYTES)
    return Response.json({ error: 'The image is larger than 30 MB' }, { status: 400 })

  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = headerType ?? detectSvgAssetType(bytes)
  if (!type)
    return Response.json(
      {
        error: `The file is not a supported image, SVG (up to ${MAX_SVG_BYTES / 1_000_000} MB), video, or audio file`,
      },
      { status: 400 },
    )
  const owner = {
    projectId: formField(form, 'projectId'),
    designId: formField(form, 'designId'),
    boardId: formField(form, 'boardId'),
    folderId: formField(form, 'folderId'),
  }
  const mediaMeta = {
    width: formInt(form, 'width'),
    height: formInt(form, 'height'),
    durationMs: formInt(form, 'durationMs'),
  }
  try {
    return Response.json(
      await uploadAsset(workspaceId, brandId, bytes, type, assetName(file.name), owner, { signIn: false }, mediaMeta),
      { status: 201 },
    )
  } catch (e) {
    return apiErrorResponse(e)
  }
}

function formField(form: FormData | null, key: string): string | undefined {
  const raw = form?.get(key)
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
}

function formInt(form: FormData | null, key: string): number | undefined {
  const raw = formField(form, key)
  if (!raw) return undefined
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

/** Detects raster image, video, or audio MIME type from leading magic bytes. */
function detectHeaderAssetType(bytes: Uint8Array, claimedType: string): AssetType | null {
  const ascii = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  const media = readMediaHeader(bytes, claimedType)
  if (media) return media.contentType
  return null
}

/** Detects SVG markup from the full file payload (bounded by MAX_SVG_BYTES). */
function detectSvgAssetType(bytes: Uint8Array): AssetType | null {
  if (bytes.length <= MAX_SVG_BYTES && svgMarkup(new TextDecoder().decode(bytes))) return SVG_TYPE
  return null
}

/** What an upload is called at first: its file name without the extension. */
function assetName(fileName: string) {
  const name = fileName.replace(/\.[^.]+$/, '').trim() || fileName.trim()
  return (name || 'Image').slice(0, 120)
}
