import { describe, expect, it } from 'vitest'

import { carryOverLayer, carryOverLayers, carryOverTextStyle } from './carry-over.ts'
import { parseLayer } from './parse-incremental.ts'
import { minimal, storedText } from './test-design.ts'

/** A text as version 15 stored it, every default written out: a gradient, an outline under its letters, a run, a list and shrink to fit, and no curve. */
const textAt15 = () => ({
  type: 'text',
  parentId: 'sq',
  link: 't15',
  index: 'a1',
  name: 'Badge',
  props: {
    x: 10,
    y: 20,
    width: 300,
    height: 120,
    rotation: 0,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    effects: [],
    text: 'Big\nsale',
    style: {
      fontFamily: 'Noto Sans',
      fontWeight: 700,
      fontStyle: 'normal',
      fontSize: 40,
      color: '#111111FF',
      letterSpacing: { unit: 'percent', value: 0 },
      outline: { width: 2, color: '#FFFFFFFF', under: true },
      gradient: {
        type: 'linear',
        from: { x: 0, y: 0.5 },
        to: { x: 1, y: 0.5 },
        stops: [
          { offset: 0, color: '#FF0000FF' },
          { offset: 1, color: '#0000FFFF' },
        ],
      },
    },
    runs: [{ start: 0, end: 3, style: { underline: true } }],
    align: 'center',
    direction: 'auto',
    verticalAlign: 'top',
    boxMode: 'fixed',
    wrapStyle: 'balance',
    list: 'bullet',
    maxLines: 2,
    shrinkToFit: { min: 20, max: 40 },
  },
})

const versionedText = (version: 15 | 16 | 17 | 18 | 19 | 20) => {
  const at15 = textAt15()
  if (version === 15) return at15
  if (version === 16) return { ...at15, props: { ...at15.props, curve: { shape: 'wave', amount: 30 } } }
  if (version === 17)
    return { ...at15, props: { ...at15.props, boxMode: 'fixed', curve: { shape: 'circle', amount: 50 } } }
  if (version === 18)
    return {
      ...at15,
      props: {
        ...at15.props,
        style: { ...at15.props.style, turn: 8 },
        runs: [{ start: 0, end: 3, style: { underline: true, turn: -12 } }],
        bounce: { style: 'wavy', amount: 40, seed: 0 },
        curve: { shape: 'arcUp', amount: 30 },
        straightBox: { width: 7.5, height: 3 },
      },
    }
  if (version === 19)
    return {
      ...at15,
      props: {
        ...at15.props,
        style: { ...at15.props.style, raise: 20 },
        runs: [{ start: 0, end: 3, style: { color: '#FF0000FF', raise: -30, turn: 5 } }],
        curve: { shape: 'arcDown', amount: 20 },
        straightBox: { width: 7.5, height: 3 },
      },
    }
  const image = { type: 'image', assetId: 'photo', fit: 'tile', tileScale: 0.5, opacity: 1 }
  const style = { fontFamily: 'Noto Sans', fontWeight: 700, fontStyle: 'normal', fontSize: 40, color: '#111111FF' }
  return {
    ...at15,
    props: {
      ...at15.props,
      style: { ...style, letterSpacing: { unit: 'percent', value: 0 }, image, raise: 10 },
      runs: [{ start: 0, end: 3, style: { color: '#FF0000FF', image: { ...image, fit: 'fill' }, turn: 5 } }],
      bounce: { style: 'random', amount: 30, seed: 2 },
      curve: { shape: 'wave', amount: 20 },
    },
  }
}

describe('carryOverLayer', () => {
  it('carries bare-pixel letter spacing over in style and runs without mutating input, and leaves current or odd values as-is', () => {
    const stored = storedText()
    expect(carryOverLayer(stored)).toMatchObject({
      props: {
        style: { letterSpacing: { unit: 'px', value: 2 } },
        runs: [{ start: 0, end: 2, style: { letterSpacing: { unit: 'px', value: -1 }, fontSize: 30 } }],
      },
    })
    expect(stored.props.style.letterSpacing).toBe(2)

    const shape = minimal().nodes.r1
    expect(carryOverLayer(shape)).toBe(shape)
    const current = {
      ...storedText(),
      props: { ...storedText().props, style: { fontSize: 1, letterSpacing: { unit: 'percent', value: 2 } }, runs: [] },
    }
    expect(carryOverLayer(current)).toBe(current)
    for (const odd of [null, 3, 'text', { type: 'text' }, { type: 'text', props: { style: 'x', runs: 'y' } }])
      expect(carryOverLayer(odd)).toBe(odd)
  })

  it.each([
    [15, ['curve'], []],
    [16, ['bounce'], ['turn']],
    [17, ['straightBox'], []],
    [18, [], ['raise']],
    [19, [], ['image']],
    [20, ['extrusion'], []],
  ] as const)(
    'reads a text stored at version %i unchanged, with no newer fields',
    (version, absentProps, absentStyle) => {
      const stored = versionedText(version)
      expect(carryOverLayer(stored)).toBe(stored)
      const parsed = parseLayer(stored)
      expect(parsed).toEqual({ success: true, layer: structuredClone(stored) })
      if (!parsed.success || parsed.layer.type !== 'text') throw new Error('expected text layer')
      for (const key of absentProps) expect(parsed.layer.props).not.toHaveProperty(key)
      for (const key of absentStyle) {
        expect(parsed.layer.props.style).not.toHaveProperty(key)
        expect(parsed.layer.props.runs[0]?.style).not.toHaveProperty(key)
      }
    },
  )
})

describe('carryOverLayers & carryOverTextStyle', () => {
  it('carries over records of layers while preserving unchanged entries and records', () => {
    const nodes = { r1: minimal().nodes.r1, t1: storedText() }
    const carried = carryOverLayers(nodes)
    expect(carried.r1).toBe(nodes.r1)
    expect(carried.t1).toMatchObject({ props: { style: { letterSpacing: { unit: 'px', value: 2 } } } })
    const plain = { r1: minimal().nodes.r1 }
    expect(carryOverLayers(plain)).toBe(plain)
  })

  it('carries copied text styles holding pixel letter spacing over and leaves other values unchanged', () => {
    expect(carryOverTextStyle({ fontFamily: 'Inter', letterSpacing: 1.5 })).toEqual({
      fontFamily: 'Inter',
      letterSpacing: { unit: 'px', value: 1.5 },
    })
    expect(carryOverTextStyle({ letterSpacing: 0 })).toEqual({ letterSpacing: { unit: 'percent', value: 0 } })
    const current = { letterSpacing: { unit: 'percent', value: 2 } }
    expect(carryOverTextStyle(current)).toBe(current)
    expect(carryOverTextStyle(null)).toBeNull()
  })
})
