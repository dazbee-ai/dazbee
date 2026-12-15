// A hand edit ends a `brand:*` binding (ADR-0018): after a command writes a layer or frame fill,
// each `brand:*` binding whose value the command changed comes off, in the same transaction, so it
// is part of the command's step. Variant (`var:*`) bindings stay intact for quiet Frame overrides.
import { BINDABLE_PROPERTIES, BindableProperty, FrameBindableProperty, isBrandRef, VALUE_KINDS } from '@dazbee/schema'

import type { StoreWrite } from '../store.ts'

/** What a command's `apply` is given and returns. */
type Apply<C extends { w: StoreWrite }, I, R> = (ctx: C, input: I) => R

/**
 * `apply`, ending each `brand:*` binding of a layer or frame it wrote whose bound value it changed.
 * A record it created had no value before, so it keeps the bindings it is made with; one it deleted
 * has none to end.
 */
export function endingEditedBindings<C extends { w: StoreWrite }, I, R>(apply: Apply<C, I, R>): Apply<C, I, R> {
  return (ctx, input) => {
    const { w } = ctx
    const noted = notingWrites(w)
    const result = apply({ ...ctx, w: noted.w }, input)
    for (const [id, before] of noted.before) {
      if (noted.created.has(id) || !w.has('layer', id)) continue
      for (const property of BindableProperty.options) {
        const { prop, read, kind } = BINDABLE_PROPERTIES[property]
        const ref = w.binding(id, property)
        // Only brand:* bindings auto-detach on hand edit (ADR-0018); var:* bindings stay intact for quiet Frame overrides.
        if (!before.has(prop) || ref === undefined || !isBrandRef(ref)) continue
        if (!VALUE_KINDS[kind].same(read({ [prop]: before.get(prop) }), read({ [prop]: w.prop(id, prop) })))
          w.unsetBinding(id, property)
      }
    }
    for (const [frameId, beforeFills] of noted.frameFillsBefore) {
      if (noted.createdFrames.has(frameId) || !w.has('frame', frameId)) continue
      const afterFills = w.field('frame', frameId, 'fills')
      for (const property of FrameBindableProperty.options) {
        const { read, kind } = BINDABLE_PROPERTIES[property]
        const ref = w.frameBinding(frameId, property)
        if (ref === undefined || !isBrandRef(ref)) continue
        if (!VALUE_KINDS[kind].same(read({ fills: beforeFills }), read({ fills: afterFills })))
          w.unsetFrameBinding(frameId, property)
      }
    }
    return result
  }
}

/**
 * A store write that writes through `w`, noting for each layer each prop's value before its first
 * write, for each frame its fills before its first write, and the records it created.
 */
function notingWrites(w: StoreWrite) {
  /** Each written layer's props, by prop, as they were before the first write of each. */
  const before = new Map<string, Map<string, unknown>>()
  /** The layers created through it. */
  const created = new Set<string>()
  /** Each written frame's `fills` as they were before the first write. */
  const frameFillsBefore = new Map<string, unknown>()
  /** The frames created through it. */
  const createdFrames = new Set<string>()

  function note(id: string, path: string) {
    if (!w.has('layer', id)) return
    let props = before.get(id)
    if (!props) before.set(id, (props = new Map()))
    if (!props.has(path)) props.set(path, w.prop(id, path))
  }

  function noteFrameFills(frameId: string) {
    if (!w.has('frame', frameId) || frameFillsBefore.has(frameId)) return
    frameFillsBefore.set(frameId, w.field('frame', frameId, 'fills'))
  }

  // Every member passes through to `w`; only the writes it notes do more.
  const noting: StoreWrite = {
    has: (part, id) => w.has(part, id),
    field: (part, id, key) => w.field(part, id, key),
    prop: (id, path) => w.prop(id, path),
    binding: (id, property) => w.binding(id, property),
    frameBinding: (frameId, property) => w.frameBinding(frameId, property),
    isLive: (id) => w.isLive(id),
    create: (part, id, record) => {
      if (part === 'layer') created.add(id)
      if (part === 'frame') createdFrames.add(id)
      w.create(part, id, record)
    },
    set: (part, id, key, value) => {
      if (part === 'frame' && key === 'fills') noteFrameFills(id)
      w.set(part, id, key, value)
    },
    unset: (part, id, key) => {
      if (part === 'frame' && key === 'fills') noteFrameFills(id)
      w.unset(part, id, key)
    },
    setProp: (id, path, value) => {
      note(id, path)
      w.setProp(id, path, value)
    },
    unsetProp: (id, path) => {
      note(id, path)
      w.unsetProp(id, path)
    },
    setBinding: (id, property, ref) => w.setBinding(id, property, ref),
    unsetBinding: (id, property) => w.unsetBinding(id, property),
    setFrameBinding: (frameId, property, ref) => w.setFrameBinding(frameId, property, ref),
    unsetFrameBinding: (frameId, property) => w.unsetFrameBinding(frameId, property),
    remove: (part, id) => w.remove(part, id),
    editText: (id, op) => {
      note(id, 'text')
      w.editText(id, op)
    },
    setMeta: (key, value) => w.setMeta(key, value),
    markRestore: (mark) => w.markRestore(mark),
  }
  return { w: noting, before, created, frameFillsBefore, createdFrames }
}
