// The change set a step sends: what its writes changed, from the records it wrote as they were
// before the step and as the step left them. Nothing the step wrote back to its old value is sent,
// and a value another tab wrote while the step was open is never taken for the step's own.
import { type Change, type HeldPart, isRecord, type Part, type Target } from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import {
  BINDINGS_KEY,
  depthAmong,
  holderOf,
  type Rec,
  type RecordKey,
  recordOf,
  setOf,
  targetKey,
  targetsOf,
  TEXT_PROP,
  valueAt,
} from './changes.ts'
import type { ReadState } from './state.ts'

/**
 * The changes that turn `before` into `after` on the records `written`: creates first (holders
 * before what they hold), then the values set, then one delete per removed subtree root, so a
 * layer the step moved out of a record it deleted has moved by then. Layers deleted while they
 * held each other (a working design replayed leniently can hold such a cycle until the server
 * rejects its change set) have no root: each gets its own delete.
 */
export function stepChangeSet(before: ReadState, after: ReadState, written: readonly RecordKey[]): Change[] {
  const created = new Map<string, { part: HeldPart; record: Rec }>()
  const deleted = new Map<string, { part: HeldPart; record: Rec }>()
  const sets: Change[] = []
  for (const key of written) {
    const { part, id } = recordOf(key)
    const [was, now] = [before.get(part, id), after.get(part, id)]
    if (part !== 'meta' && !was && now) created.set(id, { part, record: now })
    else if (part !== 'meta' && was && !now) deleted.set(id, { part, record: was })
    else if (was && now && was !== now) pushSetsOf(sets, part, id, was, now)
  }
  const creates = [...created]
    .map(([id, { part, record }]) => ({
      change: { op: 'create', part, id, record } as Change,
      depth: depthAmong(created, created.get(id), (at) => holderOf(at.part, at.record)),
    }))
    .sort((a, b) => a.depth - b.depth)
    .map(({ change }) => change)
  const roots = [...deleted.keys()].filter((id) => {
    const { part, record } = deleted.get(id) as { part: HeldPart; record: Rec }
    return !deleted.has(holderOf(part, record) ?? '')
  })
  const covered = new Set(roots.flatMap((id) => before.subtree(id)))
  const deletes = [...roots, ...[...deleted.keys()].filter((id) => !covered.has(id))].map((id): Change => ({
    op: 'delete',
    part: (deleted.get(id) as { part: HeldPart }).part,
    id,
  }))
  return [...creates, ...sets, ...deletes]
}

/** Appends a set for every value of the record that changed, short-circuiting unchanged fields with `Object.is`. */
function pushSetsOf(out: Change[], part: Part, id: string, was: Rec, now: Rec): void {
  if (part === 'layer' && was.type !== now.type) {
    const targets = new Map<string, Target>()
    for (const t of [...targetsOf(part, id, was), ...targetsOf(part, id, now)]) targets.set(targetKey(t), t)
    for (const t of targets.values()) {
      const next = valueAt(now, t)
      if (!sameValue(valueAt(was, t), next)) out.push(setOf(t, next))
    }
    return
  }
  const isLayer = part === 'layer'
  const isFrame = part === 'frame'
  for (const key in was) {
    if (!Object.hasOwn(was, key)) continue
    if (isLayer && (key === 'props' || key === BINDINGS_KEY)) continue
    if (isFrame && key === BINDINGS_KEY) continue
    const a = was[key]
    const b = Object.hasOwn(now, key) ? now[key] : undefined
    if (!Object.is(a, b) && !sameValue(a, b)) out.push(setOf({ part, id, key }, b))
  }
  for (const key in now) {
    if (!Object.hasOwn(now, key) || Object.hasOwn(was, key)) continue
    if (isLayer && (key === 'props' || key === BINDINGS_KEY)) continue
    if (isFrame && key === BINDINGS_KEY) continue
    const b = now[key]
    if (b !== undefined) out.push(setOf({ part, id, key }, b))
  }
  if (!isLayer && !isFrame) return

  const wasBindings = isRecord(was[BINDINGS_KEY]) ? was[BINDINGS_KEY] : undefined
  const nowBindings = isRecord(now[BINDINGS_KEY]) ? now[BINDINGS_KEY] : undefined
  if (wasBindings !== nowBindings) pushMapSets(out, part, id, BINDINGS_KEY, wasBindings, nowBindings, false)
  if (!isLayer) return

  const wasProps = isRecord(was.props) ? was.props : undefined
  const nowProps = isRecord(now.props) ? now.props : undefined
  if (wasProps !== nowProps) {
    const isText = was.type === 'text'
    if (isText) {
      const wasText = wasProps && Object.hasOwn(wasProps, 'text') ? wasProps.text : undefined
      const nowText = nowProps && Object.hasOwn(nowProps, 'text') ? nowProps.text : undefined
      const wasRuns = wasProps && Object.hasOwn(wasProps, 'runs') ? wasProps.runs : undefined
      const nowRuns = nowProps && Object.hasOwn(nowProps, 'runs') ? nowProps.runs : undefined
      if (!Object.is(wasText, nowText) || !Object.is(wasRuns, nowRuns)) {
        const target: Target = { part: 'layer', id, key: 'props', prop: TEXT_PROP }
        const next = valueAt(now, target)
        if (!sameValue(valueAt(was, target), next)) out.push(setOf(target, next))
      }
    }
    pushMapSets(out, 'layer', id, 'props', wasProps, nowProps, isText)
  }
}

/** Compares two nested maps (`props` or `bindings`) and pushes a set for each changed entry. */
function pushMapSets(
  out: Change[],
  part: Part,
  id: string,
  key: string,
  was: Readonly<Record<string, unknown>> | undefined,
  now: Readonly<Record<string, unknown>> | undefined,
  skipText: boolean,
): void {
  if (was) {
    for (const prop in was) {
      if (!Object.hasOwn(was, prop)) continue
      if (skipText && (prop === 'text' || prop === 'runs')) continue
      const a = was[prop]
      const b = now && Object.hasOwn(now, prop) ? now[prop] : undefined
      if (!Object.is(a, b) && !sameValue(a, b)) out.push(setOf({ part, id, key, prop }, b))
    }
  }
  if (now) {
    for (const prop in now) {
      if (!Object.hasOwn(now, prop) || (was !== undefined && Object.hasOwn(was, prop))) continue
      if (skipText && (prop === 'text' || prop === 'runs')) continue
      const b = now[prop]
      if (b !== undefined) out.push(setOf({ part, id, key, prop }, b))
    }
  }
}
