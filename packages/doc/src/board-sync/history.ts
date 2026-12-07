// One Board tab's undo and redo, by ADR-0004's rules over Board records. Each change set the tab
// sends is a step (a drag and a typing session each send one): by field, the value it wrote and the
// value it replaced, and the records it created or deleted, whole. An undo writes the replaced
// values back, but only where nobody wrote after the step in server order and the field still holds
// what the step left; a redo goes the other way. Other tabs' and the server's change sets (AI
// arrivals among them) never become steps.
import type { BoardChange, BoardPart, BoardTarget } from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import type { BoardRec, BoardState } from './state.ts'

/** A side of a step: the board before it (`BACK`) or after it (`FWD`). */
type Side = 0 | 1
const BACK: Side = 0
const FWD: Side = 1

/** The most steps the history holds; a step still in flight outlives the cap. */
export const BOARD_HISTORY_CAP = 1_000

interface Write {
  target: BoardTarget
  sides: [unknown, unknown]
}

interface Whole {
  part: BoardPart
  id: string
  sides: [BoardRec | undefined, BoardRec | undefined]
}

const fieldKey = (t: BoardTarget) => `${t.part}/${t.id}/${t.key}`
const recordKey = (part: BoardPart, id: string) => `${part}/${id}`

class Step {
  readonly writes = new Map<string, Write>()
  readonly records = new Map<string, Whole>()
  /** Change sets of the step on their way to the server, and the side they move it towards. */
  readonly inFlight = new Set<number>()
  toward: Side = FWD
  /** Undone or redone at least once: no longer only the edit that made it. */
  moved = false
  /** Fields and records others wrote after the step: it never writes them again. */
  readonly taken = new Set<string>()
  /** Fields and records others wrote while a change set of the step was in flight. */
  readonly seenInFlight = new Set<string>()

  isEmpty(): boolean {
    return this.writes.size === 0 && this.records.size === 0
  }

  /** What `changes` did to `pre`, giving `post`, as the step's writes and whole records. */
  static of(pre: BoardState, post: BoardState, changes: readonly BoardChange[]): Step {
    const step = new Step()
    const seen = new Set<string>()
    for (const change of changes) {
      const part = change.op === 'set' ? change.value.part : change.part
      const id = change.op === 'set' ? change.value.id : change.id
      const key = recordKey(part, id)
      const before = pre.get(part, id)
      const after = post.get(part, id)
      if (before === undefined || after === undefined) {
        if (seen.has(key)) continue
        seen.add(key)
        if (before !== after) step.records.set(key, { part, id, sides: [before, after] })
        continue
      }
      if (change.op !== 'set') continue
      const target = change.value
      const was = before[target.key]
      const now = after[target.key]
      if (!sameValue(was, now)) step.writes.set(fieldKey(target), { target, sides: [was, now] })
    }
    return step
  }

  /**
   * The changes that move `view` to the step's `side`: records first made again, then values, then
   * records deleted. A part that another wrote since, or that no longer holds what the step left,
   * is dropped from the step for good.
   */
  changesToward(side: Side, view: BoardState): BoardChange[] {
    const from = (1 - side) as Side
    const creates: BoardChange[] = []
    const sets: BoardChange[] = []
    const deletes: BoardChange[] = []
    for (const [key, whole] of this.records) {
      const current = view.get(whole.part, whole.id)
      const want = whole.sides[side]
      const left = whole.sides[from]
      if (this.taken.has(key)) {
        this.records.delete(key)
        continue
      }
      if (want && !current) {
        creates.push({ op: 'create', part: whole.part, id: whole.id, record: { ...want } })
      } else if (!want && left && current && sameValue(current, left)) {
        deletes.push({ op: 'delete', part: whole.part, id: whole.id })
      } else {
        this.records.delete(key)
      }
    }
    for (const [key, write] of this.writes) {
      const { part, id, key: field } = write.target
      const current = view.get(part, id)
      if (this.taken.has(key) || this.taken.has(recordKey(part, id)) || !current) {
        this.writes.delete(key)
        continue
      }
      if (!sameValue(current[field], write.sides[from])) {
        this.writes.delete(key)
        continue
      }
      const to = write.sides[side]
      sets.push(to === undefined ? { op: 'set', value: write.target } : { op: 'set', value: write.target, to })
    }
    return [...creates, ...sets, ...deletes]
  }

  /**
   * Another tab's (or the server's) accepted change set. While a change set of the step is in
   * flight, the server orders the other one first, so it becomes what the step replaces; once the
   * step is settled, what the other wrote is taken from it.
   */
  seeOther(changes: readonly BoardChange[]) {
    const replaced = (1 - this.toward) as Side
    const flying = this.inFlight.size > 0
    for (const change of changes) {
      if (change.op === 'set') {
        const { part, id, key: field } = change.value
        const key = fieldKey(change.value)
        const write = this.writes.get(key)
        if (write) {
          if (flying) {
            write.sides[replaced] = change.to
            this.seenInFlight.add(key)
          } else this.taken.add(key)
        }
        // A record the change set in flight deletes is deleted as the other left it.
        const whole = this.records.get(recordKey(part, id))
        const snapshot = whole?.sides[replaced]
        if (flying && whole && snapshot) {
          whole.sides[replaced] =
            change.to === undefined
              ? Object.fromEntries(Object.entries(snapshot).filter(([k]) => k !== field))
              : { ...snapshot, [field]: change.to }
        }
        continue
      }
      const key = recordKey(change.part, change.id)
      if (this.records.has(key) || [...this.writes.values()].some((w) => recordKey(w.target.part, w.target.id) === key))
        this.taken.add(key)
    }
  }

  /**
   * Its change set in flight is about to be applied to `state` (after a reconnect that caught up
   * with the whole board): what it replaces is what `state` holds.
   */
  refresh(state: BoardState) {
    const replaced = (1 - this.toward) as Side
    for (const write of this.writes.values()) {
      const { part, id, key } = write.target
      write.sides[replaced] = state.get(part, id)?.[key]
    }
    for (const whole of this.records.values()) {
      if (whole.sides[replaced] !== undefined) {
        const now = state.get(whole.part, whole.id)
        if (now) whole.sides[replaced] = now
      }
    }
  }

  /** Its undo or redo was rejected: what others wrote while it was in flight is theirs. */
  lost() {
    for (const key of this.seenInFlight) this.taken.add(key)
    this.seenInFlight.clear()
    this.toward = (1 - this.toward) as Side
  }
}

/** One Board tab's undo and redo stacks. */
export class BoardHistory {
  readonly #undo: Step[] = []
  readonly #redo: Step[] = []
  canUndo(): boolean {
    return this.#undo.length > 0
  }

  canRedo(): boolean {
    return this.#redo.length > 0
  }

  /** The tab sent change set `id`, which turned `pre` into `post`. */
  record(pre: BoardState, post: BoardState, changes: readonly BoardChange[], id: number) {
    const step = Step.of(pre, post, changes)
    if (step.isEmpty()) return
    step.inFlight.add(id)
    this.#redo.length = 0
    this.#undo.push(step)
    this.#trim()
  }

  /**
   * The tab sent change set `id`, which turned `pre` into `post`, as part of its last step when that is
   * still only the edit that made it: a record it makes and this deletes leaves the step, so undo never
   * brings it back. Without such a step it is a step of its own.
   */
  join(pre: BoardState, post: BoardState, changes: readonly BoardChange[], id: number) {
    const top = this.#undo.at(-1)
    if (!top || top.moved || this.#redo.length > 0) return this.record(pre, post, changes, id)
    const step = Step.of(pre, post, changes)
    for (const [key, whole] of step.records) {
      const was = top.records.get(key)
      const sides: Whole['sides'] = [was ? was.sides[0] : whole.sides[0], whole.sides[1]]
      if (sides[0] === undefined && sides[1] === undefined) top.records.delete(key)
      else top.records.set(key, { ...whole, sides })
      if (sides[1] === undefined)
        for (const [field, write] of top.writes)
          if (recordKey(write.target.part, write.target.id) === key) top.writes.delete(field)
    }
    for (const [key, write] of step.writes) {
      const was = top.writes.get(key)
      const sides: Write['sides'] = [was ? was.sides[0] : write.sides[0], write.sides[1]]
      if (sameValue(sides[0], sides[1])) top.writes.delete(key)
      else top.writes.set(key, { ...write, sides })
    }
    top.inFlight.add(id)
    if (top.isEmpty()) this.#undo.pop()
  }

  /**
   * Takes the top step that still has something to take back off the undo stack, and gives the
   * changes that undo it in `view`. `send` sends them and answers the change set's id.
   */
  undo(view: BoardState, send: (changes: BoardChange[]) => number | null): number | null {
    return this.#move(this.#undo, this.#redo, BACK, view, send)
  }

  /** As `undo`, for the redo stack. */
  redo(view: BoardState, send: (changes: BoardChange[]) => number | null): number | null {
    return this.#move(this.#redo, this.#undo, FWD, view, send)
  }

  /** The server accepted the tab's own change set `id`. */
  accepted(id: number) {
    for (const step of this.#steps()) {
      step.inFlight.delete(id)
      if (step.inFlight.size === 0) step.seenInFlight.clear()
    }
  }

  /**
   * The server rejected the tab's change set `id`. An edit's step leaves both stacks; an undo or
   * redo whose step has something left goes back on the stack it came from, to be tried again.
   */
  rejected(id: number) {
    for (const [stack, back] of [
      [this.#undo, this.#redo],
      [this.#redo, this.#undo],
    ] as const) {
      const at = stack.findIndex((step) => step.inFlight.has(id))
      const step = stack[at]
      if (!step) continue
      stack.splice(at, 1)
      step.inFlight.delete(id)
      if (!step.moved || step.isEmpty()) continue
      step.lost()
      back.push(step)
    }
  }

  /** Before its change set `id`, still in flight, is applied to `state` after a whole-board catch-up. */
  refresh(id: number, state: BoardState) {
    for (const step of this.#steps()) if (step.inFlight.has(id)) step.refresh(state)
  }

  /** Another tab's or the server's accepted change set. */
  other(changes: readonly BoardChange[]) {
    for (const step of this.#steps()) step.seeOther(changes)
  }

  #move(from: Step[], to: Step[], side: Side, view: BoardState, send: (changes: BoardChange[]) => number | null) {
    for (;;) {
      const step = from.at(-1)
      if (!step) return null
      const changes = step.changesToward(side, view)
      if (changes.length === 0) {
        from.pop()
        continue
      }
      const id = send(changes)
      if (id === null) return null
      from.pop()
      step.toward = side
      step.moved = true
      step.inFlight.add(id)
      to.push(step)
      this.#trim()
      return id
    }
  }

  *#steps(): Generator<Step> {
    yield* this.#undo
    yield* this.#redo
  }

  #trim() {
    for (const stack of [this.#undo, this.#redo]) {
      while (stack.length > BOARD_HISTORY_CAP) {
        const at = stack.findIndex((step) => step.inFlight.size === 0)
        if (at < 0) break
        stack.splice(at, 1)
      }
    }
  }
}
