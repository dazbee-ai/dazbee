// Sends an image to the Brand, Project, or Draft asset library (#52) through the web app, which
// uploads it to storage and records it, reporting progress.
import { AssetSummary } from '@dazbee/schema'

import { brandPath, RouteError } from '@/lib/brand-routes.ts'

/** The image types a fill takes; the web app checks the bytes again. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp'
/** Video and audio types accepted for video fills and timeline audio tracks. */
export const MEDIA_ACCEPT =
  'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,audio/mpeg,audio/wav,audio/aac,audio/mp4,audio/ogg,.mp3,.wav,.aac,.m4a,.ogg'
/** What the library takes: images, SVG files, videos, and audio clips. */
export const ASSET_ACCEPT = `${IMAGE_ACCEPT},image/svg+xml,.svg,${MEDIA_ACCEPT}`

/** Target ownership of an uploaded asset; omitted fields mean Brand scope. */
export interface AssetUploadOwner {
  projectId?: string | null | undefined
  designId?: string | null | undefined
  boardId?: string | null | undefined
  folderId?: string | null | undefined
}

interface ProbedMedia {
  width?: number
  height?: number
  durationMs?: number
}

const PROBE_TIMEOUT_MS = 4000

/** Probes duration and video dimensions locally in the browser without blocking the upload. */
async function probeLocalMedia(file: File): Promise<ProbedMedia> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return {}
  const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name)
  const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|ogg)$/i.test(file.name)
  if (!isVideo && !isAudio) return {}
  const url = URL.createObjectURL(file)
  const el = document.createElement(isVideo ? 'video' : 'audio')
  try {
    return await new Promise<ProbedMedia>((resolve) => {
      let settled = false
      const timer = setTimeout(() => done({}), PROBE_TIMEOUT_MS)
      function done(result: ProbedMedia) {
        if (settled) return
        settled = true
        clearTimeout(timer)
        el.onloadedmetadata = null
        el.onerror = null
        resolve(result)
      }
      el.preload = 'metadata'
      el.onloadedmetadata = () => {
        const durationMs = Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : undefined
        const width =
          isVideo && (el as HTMLVideoElement).videoWidth > 0 ? (el as HTMLVideoElement).videoWidth : undefined
        const height =
          isVideo && (el as HTMLVideoElement).videoHeight > 0 ? (el as HTMLVideoElement).videoHeight : undefined
        done({
          ...(durationMs !== undefined ? { durationMs } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(height !== undefined ? { height } : {}),
        })
      }
      el.onerror = () => done({})
      el.src = url
    })
  } finally {
    el.removeAttribute('src')
    el.load()
    URL.revokeObjectURL(url)
  }
}

/** Sends one file to the web app, which uploads it to storage and records it in the target scope. */
export async function sendAsset(
  workspaceId: string,
  brandId: string,
  file: File,
  onProgress: (share: number) => void,
  owner?: AssetUploadOwner,
): Promise<AssetSummary> {
  const probed = await probeLocalMedia(file)
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', brandPath(workspaceId, brandId, 'assets', 'data'))
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    request.onload = () => {
      let body: unknown = null
      try {
        body = JSON.parse(request.responseText)
      } catch {
        // Not JSON: the status says what went wrong.
      }
      if (request.status === 201) return resolve(AssetSummary.parse(body))
      reject(RouteError.fromBody(request.status, body))
    }
    request.onerror = () => reject(new Error('no connection'))
    const form = new FormData()
    form.append('file', file)
    if (probed.width !== undefined) form.append('width', String(probed.width))
    if (probed.height !== undefined) form.append('height', String(probed.height))
    if (probed.durationMs !== undefined) form.append('durationMs', String(probed.durationMs))
    if (owner?.projectId) form.append('projectId', owner.projectId)
    else if (owner?.designId) form.append('designId', owner.designId)
    else if (owner?.boardId) form.append('boardId', owner.boardId)
    if (owner?.folderId) form.append('folderId', owner.folderId)
    request.send(form)
  })
}
