// Moving the focus along a list of items by key, as a menu's arrows do.

/**
 * The item the focus moves to from item `index` of `count` for `key`: the next or the one before for
 * the down and up arrows, round from the ends, and the first or the last for Home and End. Null for
 * any other key, which the list leaves be.
 */
export function rovingIndex(index: number, count: number, key: string): number | null {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowDown':
      return index < 0 ? 0 : (index + 1) % count
    case 'ArrowUp':
      return index < 0 ? count - 1 : (index - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}
