/** Whether two property values are the same, as plain data: numbers, strings, arrays and objects. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const isArr = Array.isArray(a)
  if (isArr !== Array.isArray(b)) return false
  if (isArr) {
    const one = a as unknown[]
    const other = b as unknown[]
    const len = one.length
    if (len !== other.length) return false
    for (let i = 0; i < len; i++) {
      if (!sameValue(one[i], other[i])) return false
    }
    return true
  }
  const one = a as Record<string, unknown>
  const other = b as Record<string, unknown>
  let countOne = 0
  for (const key in one) {
    if (!Object.hasOwn(one, key)) continue
    const v = one[key]
    if (v === undefined) continue
    countOne++
    if (!Object.hasOwn(other, key) || !sameValue(v, other[key])) return false
  }
  let countOther = 0
  for (const key in other) {
    if (!Object.hasOwn(other, key)) continue
    if (other[key] !== undefined) countOther++
  }
  return countOne === countOther
}
