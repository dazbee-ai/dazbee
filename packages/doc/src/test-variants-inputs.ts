// The sweep's inputs for frame.bind and variants.* commands.
import type { Design, DesignInput } from '@dazbee/schema'

import type { World } from './test-commands.ts'

/** A small design with an attached feed, local variable/row, and a Frame override so promote/reset/remove sweep live. */
export function variantsDesign(): DesignInput {
  return {
    meta: {
      designId: 'd-variants',
      name: 'Summer Launch Ads',
      variants: {
        feedId: 'feed_drinks',
        localVariables: [{ id: 'v1', name: 'Product Name', type: 'text' }],
        localRows: [{ id: 'r1', values: { v1: 'Yuzu Tonic' } }],
        designOverrides: { r1: { price: '$4.50' } },
        frameOverrides: { r1: { sq: { photo: 'asset_yuzu_sq' } } },
      },
    },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Square 1:1',
        width: 1080,
        height: 1080,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#0E1A16FF' }],
        bindings: { fill: 'var:bg' },
        order: 'a0',
      },
      st: {
        pageId: 'p1',
        name: 'Story 9:16',
        width: 1080,
        height: 1920,
        x: 1160,
        y: 0,
        fills: [{ type: 'solid', color: '#0E1A16FF' }],
        order: 'a1',
      },
    },
    nodes: {
      title: {
        type: 'text',
        parentId: 'sq',
        link: 'lk-title',
        index: 'a0',
        name: 'Title',
        bindings: { text: 'var:v1' },
        props: {
          x: 60,
          y: 60,
          width: 400,
          height: 80,
          text: 'Yuzu Tonic',
          style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#FFFFFFFF' },
          runs: [],
        },
      },
      titleSt: {
        type: 'text',
        parentId: 'st',
        link: 'lk-title',
        index: 'a0',
        name: 'Title',
        props: {
          x: 60,
          y: 120,
          width: 400,
          height: 80,
          text: 'Yuzu Tonic',
          style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#FFFFFFFF' },
          runs: [],
        },
      },
    },
  }
}

function firstFrame(design: Design): string {
  return Object.keys(design.frames)[0] ?? 'missing-frame'
}

/** The inputs each variants command is swept with, by command name. */
export const VARIANTS_INPUTS: Partial<Record<string, (world: World) => unknown[]>> = {
  'frame.bind': ({ design }) => [
    { frameId: firstFrame(design), property: 'fill', ref: 'var:bg', value: '#0E1A16FF' },
    { frameId: firstFrame(design), property: 'fill', ref: null },
  ],
  'variants.attachFeed': () => [{ feedId: 'feed_drinks' }, { feedId: 'feed_drinks', clearOverrides: true }],
  'variants.detachFeed': () => [{}, { clearAll: true }],
  'variants.setOverride': ({ design }) => [
    { variantId: 'r1', variableId: 'price', value: '$4.99' },
    { variantId: 'r1', frameId: firstFrame(design), variableId: 'photo', value: 'asset_9x16' },
  ],
  'variants.resetOverride': ({ design }) => [
    { variantId: 'r1', frameId: firstFrame(design), variableId: 'photo' },
    { variantId: 'r1', variableId: 'price' },
  ],
  'variants.promoteOverride': ({ design }) => [{ variantId: 'r1', frameId: firstFrame(design), variableId: 'photo' }],
  'variants.upsertLocalVariable': () => [{ id: 'v1', name: 'Product Name', type: 'text' }],
  'variants.removeLocalVariable': () => [{ id: 'v1' }],
  'variants.upsertLocalRow': () => [{ id: 'r1', values: { v1: 'Yuzu Tonic' } }],
  'variants.removeLocalRow': () => [{ id: 'r1' }],
}
