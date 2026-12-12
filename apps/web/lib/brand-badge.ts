// The colours of a brand's monogram tile where the brand has no kit colour yet: one of a few deep
// fills under a light letter, the same for a brand every time.

/** The fills a brand without a kit colour gets its tile in, each with the letter colour that reads on it. */
export const BRAND_BADGES = [
  { bg: '#4A2412', fg: '#F3E6CF' },
  { bg: '#1D3557', fg: '#E8F1FA' },
  { bg: '#1F3A2E', fg: '#E3F2EA' },
  { bg: '#4E1D34', fg: '#F8E3EE' },
  { bg: '#3B2F1E', fg: '#F5EBD6' },
  { bg: '#252B48', fg: '#E7EBFD' },
] as const

/** The tile colours for the brand whose id is `id`: picked by the id, so a brand keeps its colours. */
export function brandBadge(id: string): (typeof BRAND_BADGES)[number] {
  return BRAND_BADGES[brandBadgeIndex(id)] ?? BRAND_BADGES[0]
}

export function brandBadgeIndex(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return hash % BRAND_BADGES.length
}
