export const motifs = [
  'cat',
  'sail',
  'cherries',
  'peak',
  'moka',
  'bloom',
  'orbit',
  'music',
  'cabin',
  'fish',
  'air',
  'mushroom',
  'bee',
  'frog',
  'whale',
  'snail',
  'rabbit',
  'owl',
  'penguin',
  'butterfly',
  'fox',
  'turtle',
  'gelato',
  'toast',
  'ramen',
  'strawberry',
  'pretzel',
  'watermelon',
  'soda',
  'cake',
  'avocado',
  'sushi',
  'rocket',
  'lighthouse',
  'van',
  'tent',
  'suitcase',
  'scooter',
  'train',
  'parasol',
  'airplane',
  'ferris',
  'cactus',
  'rainbow',
  'tulips',
  'sun',
  'acorn',
  'storm',
  'bonsai',
  'shell',
  'volcano',
  'pear',
  'skate',
  'kite',
  'guitar',
  'headphones',
  'yoyo',
  'books',
  'gamepad',
  'lantern',
  'dice',
  'trophy',
] as const
export type ProjectMotif = (typeof motifs)[number]

// Assign against the full collection, before search or sort. Older projects get first pick.
export function projectMotifs(projects: readonly { id: string; createdAt: string }[]) {
  const result = new Map<string, ProjectMotif>()
  const ordered = projects.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  // Projects created before the collection expanded used the first 12 illustrations.
  const expandedAt = Date.parse('2026-12-12T12:04:00Z')
  const original = motifs.slice(0, 12)
  const used = new Set<ProjectMotif>()
  for (const { id, createdAt } of ordered) {
    if (used.size === motifs.length) used.clear()
    const pool = Date.parse(createdAt) < expandedAt && used.size < original.length ? original : motifs
    const choices = pool.filter((motif) => !used.has(motif))
    let hash = 0
    for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
    const motif = choices[hash % choices.length] ?? motifs[0]
    used.add(motif)
    result.set(id, motif)
  }
  return result
}
