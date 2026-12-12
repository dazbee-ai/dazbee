// Puts an asset from the library on the stage: an image as a graphic filled with it, a video as a
// graphic with a VideoPaint fill, an audio clip onto the active frame's timeline, or an SVG file as layers.
import type { Editor, PlaceImageOptions, Point } from '@dazbee/editor'
import {
  type AssetSummary,
  isAudioAsset,
  isMediaAsset,
  isVectorAsset,
  isVideoAsset,
  resolveFrameTimeline,
} from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'

export type Placeable = Pick<AssetSummary, 'id' | 'name' | 'width' | 'height' | 'contentType'> & {
  mediaKind?: AssetSummary['mediaKind'] | undefined
  durationMs?: AssetSummary['durationMs'] | undefined
  posterAssetId?: AssetSummary['posterAssetId'] | undefined
}

/**
 * Whether a click on an asset in Assets arms it, to place with the next click or drag on a frame,
 * rather than placing it at once: raster images clicked with a mouse or pen arm; SVGs, videos, and
 * audio clips place immediately.
 */
export function armsOnClick(asset: Placeable, pointerType: string | null, detail: number) {
  return (
    !isVectorAsset(asset) && !isMediaAsset(asset) && detail > 0 && (pointerType === 'mouse' || pointerType === 'pen')
  )
}

/**
 * Places the asset centred at `client`, or in the middle of the frame in view.
 */
export function placeAsset(
  editor: Editor,
  workspaceId: string,
  brandId: string,
  asset: Placeable,
  client?: Point,
  options?: PlaceImageOptions,
) {
  if (isAudioAsset(asset)) {
    placeAudioClip(editor, asset)
    return
  }
  if (isVideoAsset(asset)) {
    placeVideoFill(editor, asset)
    return
  }
  if (!isVectorAsset(asset)) {
    editor.placeImage(asset, client, options)
    return
  }
  // Offline, nothing is placed; the library shows the asset is there to try again.
  void placeSvg(editor, workspaceId, brandId, asset, client).catch(() => undefined)
}

function placeAudioClip(editor: Editor, asset: Placeable) {
  const frameId = editor.playback.activeFrameId() ?? editor.frames()[0]?.id
  if (!frameId) return
  const frame = editor.design().frames[frameId]
  const tl = resolveFrameTimeline(frame?.timeline)
  const start = Number(Math.max(0, Math.min(tl.duration - 0.1, editor.playback.time())).toFixed(2))
  const clipSec = asset.durationMs && asset.durationMs > 0 ? asset.durationMs / 1000 : tl.duration
  const duration = Number(Math.max(0.1, Math.min(tl.duration - start, clipSec)).toFixed(2))
  const usedLanes = new Set(tl.audio.map((c) => c.lane))
  let lane = 0
  while (usedLanes.has(lane) && lane < 8) lane++
  editor.session.run('frame.upsertAudioClip', {
    frameId,
    clip: {
      id: `aud-${Date.now().toString(36)}`,
      assetId: asset.id,
      name: asset.name || 'Audio',
      lane,
      start,
      duration,
      sourceStart: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      playbackRate: 1,
    },
  })
  editor.playback.setTimelineOpen(true)
}

function placeVideoFill(editor: Editor, asset: Placeable) {
  const frameId = editor.playback.activeFrameId() ?? editor.frames()[0]?.id
  if (!frameId) return
  const frame = editor.design().frames[frameId]
  if (!frame) return
  const vw = asset.width > 0 ? asset.width : 1280
  const vh = asset.height > 0 ? asset.height : 720
  const scale = Math.min((frame.width * 0.7) / vw, (frame.height * 0.7) / vh, 1)
  const width = Math.max(40, Math.round(vw * scale))
  const height = Math.max(40, Math.round(vh * scale))
  const x = Math.round((frame.width - width) / 2)
  const y = Math.round((frame.height - height) / 2)
  const addedId = editor.session.run('node.create', {
    parentId: frameId,
    layer: {
      type: 'graphic',
      name: asset.name || 'Video',
      props: {
        x,
        y,
        width,
        height,
        shape: { kind: 'rect' },
        fills: [
          {
            type: 'video',
            assetId: asset.id,
            ...(asset.posterAssetId ? { posterAssetId: asset.posterAssetId } : {}),
            fit: 'fill',
            opacity: 1,
            sourceStart: 0,
            volume: 1,
            playbackRate: 1,
            loop: true,
          },
        ],
      },
    },
  })
  if (addedId) {
    editor.select([addedId])
    editor.playback.setTimelineOpen(true)
  }
}

/**
 * Reads an SVG asset where it goes, which uploads its pictures, and places it once no gesture is
 * open on the editor.
 */
async function placeSvg(editor: Editor, workspaceId: string, brandId: string, asset: Placeable, client?: Point) {
  const read = await editor.readSvg(await svgOf(workspaceId, brandId, asset.id), asset.name || 'SVG', client)
  if (read) await editor.placeWhenSettled(read)
}

/** An SVG asset's markup. */
async function svgOf(workspaceId: string, brandId: string, assetId: string): Promise<string> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', assetId))
  if (!response.ok) throw new Error(`the SVG didn't load (${response.status})`)
  return response.text()
}
