// The sweep's inputs for animation, timeline, trim, choreography, and audio clip commands.
import { type Design, type DesignInput } from '@dazbee/schema'

import type { World } from './test-commands.ts'

/** A small design with an animated layer (2 clips) and a frame audio clip, so delete/reorder commands run as given. */
export function animatedDesign(): DesignInput {
  return {
    meta: { designId: 'd-anim', name: 'Animated Ad' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: '1080×1080',
        width: 1080,
        height: 1080,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
        timeline: {
          duration: 6,
          fps: 30,
          loop: true,
          audio: [{ id: 'aud1', assetId: 'asset-bgm', name: 'Theme', start: 0, duration: 5 }],
        },
      },
      st: {
        pageId: 'p1',
        name: '1080×1920',
        width: 1080,
        height: 1920,
        x: 1160,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a1',
      },
    },
    nodes: {
      hero: {
        type: 'graphic',
        parentId: 'sq',
        link: 'lk-hero',
        index: 'a0',
        name: 'Hero',
        role: 'product',
        props: {
          x: 100,
          y: 100,
          width: 400,
          height: 400,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF5A36FF' }],
          motion: {
            trimStart: 0,
            trimEnd: 5,
            clips: [
              { id: 'c1', kind: 'enter', style: 'slideIn', start: 0, duration: 0.6, direction: 'left' },
              { id: 'c2', kind: 'transform', start: 1.5, duration: 0.8, dx: 100, dy: -50 },
            ],
          },
        },
      },
      heroSt: {
        type: 'graphic',
        parentId: 'st',
        link: 'lk-hero',
        index: 'a0',
        name: 'Hero',
        role: 'product',
        props: {
          x: 100,
          y: 200,
          width: 400,
          height: 400,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF5A36FF' }],
        },
      },
    },
  }
}

/** The inputs each animation/timeline command is swept with, by command name. */
export const ANIMATION_INPUTS: Partial<Record<string, (world: World) => unknown[]>> = {
  'frame.setTimeline': ({ design }) => [
    { frameId: firstFrame(design), duration: 8, fps: 30, loop: false },
    { frameId: firstFrame(design), clear: true },
  ],
  'node.setMotion': ({ design }) => [
    {
      ids: [unlockedLayer(design)],
      motion: {
        trimStart: 0,
        trimEnd: 4,
        clips: [{ id: 'c-enter', kind: 'enter', style: 'popIn', start: 0, duration: 0.5 }],
      },
    },
    { ids: [unlockedLayer(design)], motion: null },
  ],
  'node.upsertClip': ({ design }) => [
    {
      id: unlockedLayer(design),
      clip: { id: 'c-up', kind: 'enter', style: 'fadeIn', start: 0.2, duration: 0.5 },
    },
  ],
  'node.deleteClip': ({ design }) => {
    const [id, clipId] = firstClip(design)
    return [{ id, clipId }]
  },
  'node.reorderClips': ({ design }) => {
    const [id, clipIds] = layerClipIds(design)
    return [{ id, clipIds: [...clipIds].reverse() }]
  },
  'node.setTrim': ({ design }) => [
    { id: unlockedLayer(design), trimStart: 0.5, trimEnd: 3.5 },
    { id: unlockedLayer(design), trimStart: null, trimEnd: null },
  ],
  'node.copyMotionToLinked': ({ design }) => [{ ids: [unlockedLayer(design)] }],
  'frame.copyTimelineToLinked': ({ design }) => [{ frameId: firstFrame(design) }],
  'frame.applyChoreography': ({ design }) => [
    { frameId: firstFrame(design), style: 'energetic', duration: 6 },
    { frameId: firstFrame(design), style: 'minimal' },
  ],
  'frame.upsertAudioClip': ({ design }) => [
    {
      frameId: firstFrame(design),
      clip: { id: 'aud-new', assetId: 'asset-track', name: 'Music', start: 0, duration: 4 },
    },
  ],
  'frame.deleteAudioClip': ({ design }) => {
    const [frameId, clipId] = firstAudioClip(design)
    return [{ frameId, clipId }]
  },
}

function firstFrame(design: Design): string {
  return Object.keys(design.frames)[0] ?? 'no-frame'
}

function unlockedLayer(design: Design): string {
  return (
    Object.entries(design.nodes).find(([, node]) => !node.lock?.style)?.[0] ?? Object.keys(design.nodes)[0] ?? 'no-id'
  )
}

function firstClip(design: Design): [string, string] {
  for (const [id, node] of Object.entries(design.nodes)) {
    const clip = node.props.motion?.clips[0]
    if (clip && !node.lock?.style) return [id, clip.id]
  }
  return [unlockedLayer(design), 'missing-clip']
}

function layerClipIds(design: Design): [string, string[]] {
  for (const [id, node] of Object.entries(design.nodes)) {
    const clips = node.props.motion?.clips
    if (clips && clips.length > 0 && !node.lock?.style) return [id, clips.map((c) => c.id)]
  }
  return [unlockedLayer(design), ['missing-clip']]
}

function firstAudioClip(design: Design): [string, string] {
  for (const [id, frame] of Object.entries(design.frames)) {
    const clip = frame.timeline?.audio?.[0]
    if (clip) return [id, clip.id]
  }
  return [firstFrame(design), 'missing-audio']
}
