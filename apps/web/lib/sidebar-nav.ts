// Which page of the sidebar is the current one for an address.

/** A sidebar page by its address, and the other sections it stands for, such as Home for Designs. */
export interface NavTarget {
  href: string
  /** It is the current page only on its own address, not on the pages under it. */
  exact: boolean
  /** Other sections, by address, under which it is the current page too. */
  also?: readonly string[]
}

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`)

/** Whether the page `target` is the current one at `pathname`. */
export function isNavCurrent(pathname: string, { href, exact, also = [] }: NavTarget): boolean {
  if (exact ? pathname === href : within(pathname, href)) return true
  return also.some((section) => within(pathname, section))
}
