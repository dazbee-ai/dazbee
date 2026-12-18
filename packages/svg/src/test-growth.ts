// Timing helpers for hostile SVG linear-time and bounded-time tests.

/** The most `growth` may give for an input ten times as long: well above linear, well below quadratic. */
export const MAX_GROWTH = 30

let clock: (() => number) | undefined

/** What `read` makes of `large`, and how many times longer it takes on `large` than on `small` (a tenth as long). */
export function growth<T>(read: (text: string) => T, small: string, large: string): { result: T; times: number } {
  const tenSmall = () => {
    for (let run = 0; run < 10; run++) read(small)
  }
  const { result, took, baselineTook } = fastest(
    () => read(large),
    tenSmall,
    () => read(small),
  )
  return { result, times: (10 * took) / baselineTook }
}

/** What `run` gives, and how many times longer it takes than `baseline`. */
export function timesAsLong<T>(run: () => T, baseline: () => unknown): { result: T; times: number } {
  const { result, took, baselineTook } = fastest(run, baseline, baseline)
  return { result, times: took / baselineTook }
}

/** How long `run` takes, in milliseconds, by the picked clock. */
export function timeOf(run: () => void): number {
  const now = pickedClock()
  const started = now()
  run()
  return now() - started
}

function fastest<T>(run: () => T, baseline: () => unknown, warm: () => unknown) {
  const now = pickedClock()
  warm()
  let took = Number.POSITIVE_INFINITY
  let baselineTook = Number.POSITIVE_INFINITY
  let result: T | undefined
  let spent = 0
  for (let sample = 0; sample < 3 && spent < 400; sample++) {
    const started = now()
    baseline()
    const between = now()
    result = run()
    const ended = now()
    baselineTook = Math.min(baselineTook, between - started)
    took = Math.min(took, ended - between)
    spent += ended - started
  }
  return { result: result as T, took, baselineTook }
}

/** On Windows process.cpuUsage steps by 15.6 ms, so skip the busy-loop probe and use performance.now() directly. */
function pickedClock() {
  if (clock) return clock
  if (process.platform === 'win32') {
    clock = () => performance.now()
    return clock
  }
  clock = cpuSteps() < 1 ? cpuTime : () => performance.now()
  return clock
}

function cpuSteps() {
  const stepAfter = (from: number) => {
    const until = performance.now() + 100
    let at = cpuTime()
    while (at === from && performance.now() < until) at = cpuTime()
    return at
  }
  let at = stepAfter(cpuTime())
  let longest = 0
  for (let step = 0; step < 3; step++) {
    const next = stepAfter(at)
    longest = Math.max(longest, next > at ? next - at : Number.POSITIVE_INFINITY)
    at = next
  }
  return longest
}

function cpuTime() {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}
