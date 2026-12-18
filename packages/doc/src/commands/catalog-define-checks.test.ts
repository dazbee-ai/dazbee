// Command metadata, strict input schema enforcement, nearest-name matching, and pre-write checks.
import { nanoid } from 'nanoid'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { type Design, parseDesign } from '@dazbee/schema'

import { type DesignStore, readDesign } from '../store.ts'
import { badge, openTestSession, testDesign, thrownBy } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'
import { commandCatalog } from './catalog.ts'
import { frameProblem, idProblem, missingLayer } from './checks.ts'
import { CommandError, defineCommand, mapInside, strict } from './define.ts'
import { COMMANDS } from './index.ts'
import { nearestNames } from './nearest-names.ts'
import { STEP_NAMES } from './step-names.ts'

const DESIGN_TYPES = [
  'design.place.tree',
  'design.restore.design',
  'node.create.layer',
  'node.style.style',
  'node.setMotion.motion',
  'node.upsertClip.clip',
  'frame.upsertAudioClip.clip',
  'frame.update.fills',
  'page.addMany.pages.frames.fills',
  'text.edit.op.style',
  'node.bind.value',
]

function undescribed(type: z.ZodType, path: string): string[] {
  const found: string[] = []
  mapInside(type, (inside, where, field) => {
    const at = field ? `${path}.${where}` : path
    if (field && !inside.description?.trim()) found.push(at)
    if (!(field && DESIGN_TYPES.includes(at))) found.push(...undescribed(inside, at))
    return inside
  })
  return found
}

const define = (input: z.ZodType) => () =>
  defineCommand({ name: 'test.input', description: 'A test.', step: 'edit', input, apply: () => undefined })

const parsedTestDesign = (): Design => {
  const result = parseDesign(testDesign())
  if (!result.success) throw new Error(result.errors.join('\n'))
  return result.design
}

describe('COMMANDS & commandCatalog', () => {
  it('enforces sentence descriptions, valid STEP_NAMES, matching keys, and field descriptions at every depth', () => {
    const problems = Object.entries(COMMANDS).flatMap(([name, command]) => {
      const said: { description?: unknown; step?: unknown } = command
      const out: string[] = []
      if (name !== command.name) out.push(`${name}: key !== name (${command.name})`)
      if (typeof said.description !== 'string' || !/^[A-Z].*\.$/s.test(said.description.trim()))
        out.push(`${name}: no description that is a sentence`)
      if (!STEP_NAMES.includes(said.step as never)) out.push(`${name}: no step name from STEP_NAMES`)
      return out
    })
    expect(problems).toEqual([])
    expect(Object.entries(COMMANDS).flatMap(([name, command]) => undescribed(command.input, name))).toEqual([])
  })

  it('builds strict JSON Schema entries for every command, required fields, node.create layers, and node.update patches', () => {
    const catalog = commandCatalog()
    expect(catalog.map((entry) => entry.name)).toEqual(Object.keys(COMMANDS))
    for (const entry of catalog) {
      expect(entry.description).toBe(COMMANDS[entry.name].description)
      expect(entry.input).toMatchObject({ type: 'object', additionalProperties: false })
    }

    const rename = catalog.find((entry) => entry.name === 'node.rename')
    expect(rename?.input).toMatchObject({
      required: ['id', 'name'],
      properties: {
        id: { type: 'string', description: COMMANDS['node.rename'].input.shape.id.description },
        name: { type: 'string', minLength: 1, maxLength: 120 },
      },
    })
    expect(catalog.find((entry) => entry.name === 'node.group')?.input).toMatchObject({ required: ['ids'] })

    const layer = catalog.find((entry) => entry.name === 'node.create')?.input.properties?.[
      'layer'
    ] as z.core.JSONSchema.BaseSchema
    expect(layer.description).toBe(COMMANDS['node.create'].input.shape.layer.description)
    const byType = Object.fromEntries(
      ((layer.anyOf ?? layer.oneOf ?? []) as z.core.JSONSchema.BaseSchema[]).map((option) => [
        (option.properties?.['type'] as { const: string }).const,
        option,
      ]),
    )
    expect(Object.keys(byType).sort()).toEqual(['boolean', 'box', 'graphic', 'group', 'text'])
    expect(byType['text']).toMatchObject({
      additionalProperties: false,
      required: expect.arrayContaining(['type', 'name', 'props']),
      properties: {
        role: { enum: expect.arrayContaining(['headline', 'cta']) },
        props: {
          properties: {
            style: { properties: { fontSize: {}, fontFamily: {}, fontWeight: {} } },
            align: { enum: ['start', 'center', 'end', 'justify'] },
            effects: { type: 'array' },
            constraints: { properties: { horizontal: { enum: expect.arrayContaining(['left']) } } },
          },
        },
      },
    })
    expect(JSON.stringify(byType['text'])).not.toContain('"fills"')
    const graphic = JSON.stringify(byType['graphic'])
    for (const key of ['"shape"', '"kind"', '"ellipse"', '"fills"', '"strokes"']) expect(graphic).toContain(key)

    const patch = catalog.find((entry) => entry.name === 'node.update')?.input.properties?.[
      'patch'
    ] as z.core.JSONSchema.BaseSchema
    expect(patch.description).toBe(COMMANDS['node.update'].input.shape.patch.description)
    const patchOptions = (patch.anyOf ?? []) as z.core.JSONSchema.BaseSchema[]
    expect(patchOptions).toHaveLength(5)
    const textPatch = patchOptions.find((option) => option.properties?.['style'])
    expect(textPatch).toMatchObject({ additionalProperties: false, properties: { align: { enum: expect.any(Array) } } })
    expect(textPatch?.required ?? []).toEqual([])
    expect(textPatch?.properties?.['text']).toBeUndefined()
    expect(textPatch?.properties?.['runs']).toBeUndefined()
  })

  it('throws naming the command on an input with a type JSON Schema cannot express', () => {
    const registry = COMMANDS as Record<string, unknown>
    registry['test.date'] = {
      name: 'test.date',
      description: 'Takes a date and writes nothing.',
      step: 'edit',
      input: z.strictObject({ at: z.date().describe('When.') }),
      apply: () => {},
    }
    try {
      expect(() => commandCatalog()).toThrow(/test\.date/)
    } finally {
      delete registry['test.date']
    }
  })
})

describe('defineCommand, strict & mapInside', () => {
  it('accepts strict inputs with open records, and refuses non-strict objects and unknown Zod kinds', () => {
    const valid = z.strictObject({
      id: z.string().optional(),
      patch: z.record(z.string(), z.unknown()),
      boxes: z.record(z.string(), z.strictObject({ x: z.number() })).optional(),
      op: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('insert'), text: z.string() }),
        z.strictObject({ kind: z.literal('delete'), length: z.number() }),
      ]),
    })
    expect(define(valid)).not.toThrow()

    const nonStrict: [string, z.ZodType][] = [
      ['the input', z.object({ id: z.string() })],
      ['frame', z.strictObject({ frame: z.object({ name: z.string() }) })],
      ['lock', z.strictObject({ lock: z.looseObject({ move: z.boolean() }).optional() })],
      ['ids.[]', z.strictObject({ ids: z.object({ id: z.string() }).array().min(1) })],
      ['boxes.{}', z.strictObject({ boxes: z.record(z.string(), z.object({ x: z.number() })).default({}) })],
      ['op.|1', z.strictObject({ op: z.union([z.strictObject({ a: z.string() }), z.object({ b: z.string() })]) })],
      ['at.[1]', z.strictObject({ at: z.tuple([z.number(), z.object({ x: z.number() })]).nullable() })],
    ]
    for (const [where, input] of nonStrict)
      expect(define(input), where).toThrow(`test.input: the object at ${where} takes keys it does not name`)

    const Tree: z.ZodType = z.lazy(() => z.object({ kids: Tree.array() }))
    const unknownKinds: [string, string, z.ZodType][] = [
      ['lazy', 'tree', z.strictObject({ tree: Tree })],
      ['intersection', 'both', z.strictObject({ both: z.object({ a: z.string() }).and(z.object({ b: z.string() })) })],
      ['map', 'by.[]', z.strictObject({ by: z.map(z.string(), z.object({ a: z.string() })).array() })],
    ]
    for (const [kind, where, input] of unknownKinds)
      expect(define(input), kind).toThrow(
        `test.input: the ${kind} at ${where} is a kind of type the check of strictness does not know`,
      )
  })

  it('strict() preserves defaults and refinements while rejecting unknown keys at every nesting depth', () => {
    const Stop = z.object({ offset: z.number().default(0), color: z.string() })
    const Paint = z.discriminatedUnion('type', [
      z.object({ type: z.literal('solid'), color: z.string() }),
      z.object({ type: z.literal('linear'), stops: Stop.array().min(2), from: z.tuple([z.number(), z.number()]) }),
    ])
    const Style = z
      .object({ fills: Paint.array().optional(), opacity: z.number(), by: z.record(z.string(), Stop).nullable() })
      .refine((style) => style.opacity <= 1, 'opacity is at most 1')

    const taken = {
      fills: [{ type: 'linear', stops: [{ color: 'a' }, { offset: 1, color: 'b' }], from: [0, 1] }],
      opacity: 1,
      by: { first: { color: 'c' } },
    }
    expect(strict(Style).parse(taken)).toEqual(Style.parse(taken))
    expect(strict(Style).safeParse({ opacity: 2, by: null }).error?.issues[0]?.message).toBe('opacity is at most 1')
    expect(define(z.strictObject({ style: strict(Style) }))).not.toThrow()

    const withJunk = [
      { opacity: 1, by: null, junk: 1 },
      { opacity: 1, by: null, fills: [{ type: 'solid', color: 'a', junk: 1 }] },
      {
        opacity: 1,
        by: null,
        fills: [{ type: 'linear', from: [0, 1], stops: [{ color: 'a' }, { color: 'b', junk: 1 }] }],
      },
      { opacity: 1, by: { first: { color: 'c', junk: 1 } } },
    ]
    for (const value of withJunk) {
      expect(Style.safeParse(value).success).toBe(true)
      expect(strict(Style).safeParse(value).success).toBe(false)
    }
  })

  it('mapInside visits nested object fields, tuple items/rest, arrays, records, unions, optionals, and pipes', () => {
    const seen: [string, boolean][] = []
    const visit = (inside: z.ZodType, where: string, field: boolean) => (seen.push([where, field]), inside)
    mapInside(z.object({ a: z.string(), b: z.number() }), visit)
    mapInside(z.tuple([z.string(), z.number()], z.boolean()), visit)
    mapInside(z.string().array(), visit)
    mapInside(z.record(z.string(), z.number()), visit)
    mapInside(z.union([z.string(), z.number()]), visit)
    mapInside(z.string().optional(), visit)
    mapInside(z.string().pipe(z.string()), visit)
    expect(seen).toEqual([
      ['a', true],
      ['b', true],
      ['[0]', false],
      ['[1]', false],
      ['[]', false],
      ['[]', false],
      ['{}', false],
      ['|0', false],
      ['|1', false],
      ['', false],
      ['', false],
      ['', false],
    ])
  })

  it('nearestNames returns closest spellings first with stable tie order and handles short lists', () => {
    const names = ['frame.add', 'frame.update', 'node.create', 'frame.delete', 'page.move']
    expect(nearestNames('frame.create', names, 3)).toEqual(['frame.update', 'node.create', 'frame.delete'])
    expect(nearestNames('x', ['b', 'a'], 5)).toEqual(['b', 'a'])
  })
})

describe('checks: frameProblem, missingLayer, lockFor & idProblem', () => {
  it('detects missing frames (including prototype keys) and missing layers', () => {
    const design = parsedTestDesign()
    expect(frameProblem(design, 'banner')).toBeUndefined()
    expect(frameProblem(design, 'story')).toBe('no frame "story"')
    expect(frameProblem(design, 'box')).toBe('no frame "box"')
    expect(frameProblem(design, 'constructor')).toBe('no frame "constructor"')
    expect(missingLayer(design, ['box', 'gone', 'lost'])).toBe('no layer "gone"')
    expect(missingLayer(design, ['box', 'headline'])).toBeUndefined()
    expect(missingLayer(design, [])).toBeUndefined()
  })

  it('enforces lockFor categories for flipX/flipY, lockRatio, and constraints, and rejects invalid constraint enums', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    tab.run('node.lock', { ids: ['box'], lock: { style: true } })
    tab.run('node.update', { ids: ['box'], patch: { flipX: true, flipY: true, lockRatio: true } })
    expect(readDesign(store).nodes.box?.props).toMatchObject({ flipX: true, flipY: true, lockRatio: true })

    tab.run('node.lock', { ids: ['box'], lock: { style: false, resize: true } })
    expect(() => tab.run('node.update', { ids: ['box'], patch: { flipX: false } })).toThrow(
      /"box" is locked \(resize\)/,
    )
    expect(() => tab.run('node.update', { ids: ['box'], patch: { lockRatio: undefined } })).toThrow(/locked \(resize\)/)

    const constraints = { horizontal: 'right', vertical: 'bottom' }
    tab.run('node.lock', { ids: ['box'], lock: { resize: true, content: true, style: true } })
    tab.run('node.update', { ids: ['box'], patch: { constraints } })
    expect(readDesign(store).nodes.box?.props).toMatchObject({ constraints })

    tab.run('node.lock', { ids: ['box'], lock: { move: true, resize: false, content: false, style: false } })
    expect(() =>
      tab.run('node.update', { ids: ['box'], patch: { constraints: { horizontal: 'left', vertical: 'top' } } }),
    ).toThrow(/"box" is locked \(move\)/)
    tab.run('node.lock', { ids: ['box'], lock: { move: false } })
    expect(() =>
      tab.run('node.update', { ids: ['box'], patch: { constraints: { horizontal: 'top', vertical: 'top' } } }),
    ).toThrow(/node.update: box.constraints.horizontal/)
  })

  it('allows reusing freed ids (C27) across commands, refuses live ids before writing, and undoes page-deleted frame reuse cleanly', () => {
    const makeNamed = () => {
      const store = openTestStore()
      const session = openTestSession(store)
      session.run('frame.add', { id: 'gone', pageId: 'p1', name: 'Gone', width: 100, height: 100 })
      session.run('node.create', { id: 'in-gone', parentId: 'gone', layer: badge })
      session.run('frame.delete', { frameId: 'gone' })
      session.run('page.add', {
        id: 'lost',
        name: 'Lost',
        frame: { id: 'lost-frame', name: 'Frame', width: 100, height: 100 },
      })
      session.run('page.delete', { id: 'lost' })
      session.run('node.create', { id: 'dot', parentId: 'sq', layer: badge })
      return { store, session }
    }
    const layer = {
      type: 'graphic',
      name: 'G',
      props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } },
    } as const
    const square = { name: 'Square', width: 100, height: 100 }
    const reuseCases = [
      ['frame.add', { id: 'gone', pageId: 'p1', ...square }],
      ['frame.addSize', { frameId: 'sq', newId: 'gone', width: 300, height: 600 }],
      ['frame.duplicate', { frameId: 'sq', newId: 'lost' }],
      ['page.add', { id: 'lost', name: 'Page', frame: square }],
      ['page.add', { name: 'Page', frame: { id: 'gone', ...square } }],
      ['page.duplicate', { id: 'p1', newId: 'lost' }],
      ['node.create', { id: 'gone', parentId: 'sq', layer }],
      ['node.group', { ids: ['box', 'headline'], id: 'gone' }],
      ['node.box', { ids: ['box', 'headline'], id: 'lost' }],
      ['node.boolean', { ids: ['box', 'dot'], op: 'union', id: 'gone' }],
    ] as const
    for (const [name, input] of reuseCases) {
      const { session } = makeNamed()
      expect(() => session.run(name, input as never), name).not.toThrow()
    }

    const { store, session } = makeNamed()
    const before = readDesign(store)
    for (const id of ['p1', 'sq', 'box']) {
      const refusal = thrownBy(() => session.run('node.create', { id, parentId: 'sq', layer }))
      expect(refusal).toBeInstanceOf(CommandError)
      expect(String(refusal)).toMatch(`id "${id}" is taken`)
    }
    expect(readDesign(store)).toEqual(before)

    const taken = (on: DesignStore, id: string) => idProblem({ w: on, design: readDesign(on), newId: nanoid }, id)
    expect([taken(store, 'lost'), taken(store, 'lost-frame')]).toEqual([undefined, undefined])
    session.run('frame.add', { id: 'lost-frame', pageId: 'p1', name: 'Added', width: 300, height: 250 })
    expect(taken(store, 'lost-frame')).toBe('id "lost-frame" is taken')
    session.undo()
    expect(readDesign(store).frames['lost-frame']).toBeUndefined()
    // Undo dot creation then page.delete to bring back the deleted page and its frame.
    session.undo()
    session.undo()
    expect(readDesign(store).frames['lost-frame']).toMatchObject({ pageId: 'lost' })
  })
})
