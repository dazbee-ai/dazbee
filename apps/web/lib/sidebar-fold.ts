// Whether the Studio sidebar is folded to its rail: the person's own pick, kept in a cookie so the
// server draws the sidebar folded or not from the first paint, and in localStorage, where earlier
// tabs kept it; with no pick, folded on a screen narrower than 1024 px.

/** The cookie and the localStorage key that keep the person's pick: '1' folded, '0' open. */
export const SIDEBAR_FOLD_KEY = 'dazbee.sidebarFolded'

/**
 * Whether the person may open the sidebar out of the rail. Off, every page shows the rail, the mark leads home,
 * and a pick kept by an earlier visit is ignored; on, the mark opens the sidebar and the pick is kept.
 */
export const SIDEBAR_CAN_UNFOLD = false

/** How long the cookie keeps the pick: a year. */
const KEEP_SECONDS = 60 * 60 * 24 * 365

/** The pick a stored value names, or null where it names none. */
export const foldPick = (stored: string | null | undefined): boolean | null =>
  stored === '1' ? true : stored === '0' ? false : null

/** Whether the sidebar is folded: the pick where there is one, else whether the screen is narrow. */
export const isFolded = (stored: string | null | undefined, narrow: boolean): boolean => foldPick(stored) ?? narrow

/** The cookie that keeps `folded` as the pick, for `document.cookie`. */
export const foldCookie = (folded: boolean) =>
  `${SIDEBAR_FOLD_KEY}=${folded ? '1' : '0'}; path=/; max-age=${KEEP_SECONDS}; samesite=lax`

/** The value of the fold cookie in a `document.cookie` string, or null where it has none. */
export function foldCookieValue(cookies: string): string | null {
  for (const part of cookies.split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === SIDEBAR_FOLD_KEY) return value ?? null
  }
  return null
}
