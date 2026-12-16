// The last step of a scan playing on the Brand kit page: where its designs sat as it ended, so that when the finished
// looks take its place, each design's picture there glides in from its spot in the scan. Kept between the two, which
// never show at once, for a few seconds.

/** Where a design's tile sat on the page, in page pixels, by its past ad. */
export type TileSpots = Map<string, { left: number; top: number; width: number; height: number }>

/** How long the spots are good for once the scan stops drawing them. */
const FRESH_MS = 4_000
/** How long a picture takes to glide in, and how far apart the pictures of a row set off. */
const GLIDE_MS = 700
const STAGGER_MS = 22
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

let kept: { spots: TileSpots; at: number } | null = null

/** Keeps where the scan's designs sit now. */
export function rememberTiles(spots: TileSpots): void {
  kept = { spots, at: Date.now() }
}

/** Glides each picture marked with `data-past-ad` inside `container` in from where the scan last drew its design. */
export function flyIn(container: HTMLElement): void {
  const from = kept && Date.now() - kept.at < FRESH_MS ? kept.spots : null
  kept = null
  if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let n = 0
  for (const picture of container.querySelectorAll<HTMLElement>('[data-past-ad]')) {
    const spot = from.get(picture.dataset.pastAd ?? '')
    const box = picture.getBoundingClientRect()
    if (!spot || box.width === 0) continue
    const dx = spot.left - (box.left + scrollX)
    const dy = spot.top - (box.top + scrollY)
    picture.animate(
      [
        { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${spot.width / box.width})` },
        { transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: GLIDE_MS, easing: EASE_OUT, delay: n * STAGGER_MS, fill: 'backwards' },
    )
    n += 1
  }
}
