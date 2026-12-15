// A brand's accounts, found only from its own website's links: its Instagram from the site's link, or else from its
// Facebook page; its Facebook page as the ad library's search result whose Instagram is the site's, or else whose
// name matches the site's Facebook link, or else whose name is the brand's; its LinkedIn company from the site's
// link. A person's correction outranks each, and an account corrected to none is never read.
import type { BrandAccount, BrandAccounts, FoundAccounts } from '@dazbee/schema'

import type { PageResult } from '../functions/ad-library.ts'
import type { LinkedinCompany } from '../functions/linkedin-ads.ts'

/** The accounts a scan reads, each with what the scan needs of it, and what it found, as the kit keeps them. */
export interface ScanAccounts {
  /** The Instagram handle whose posts are read. */
  instagram: string | null
  /** The Facebook page whose ads are read, when it is known. */
  pageId: string | null
  /** Whether the page is still to be found by the ad library's search. */
  searchPage: boolean
  /** The LinkedIn company whose ads are read. */
  linkedin: LinkedinCompany | null
  found: FoundAccounts
}

/** What a brand's accounts are found from: its site's links, its names, the page search's results, and corrections. */
export interface AccountClues {
  links: readonly string[]
  /** The brand's names: its own and the one its site gives. */
  names: readonly string[]
  /** The page search's results; null while it hasn't answered. */
  pages: readonly PageResult[] | null
  corrected: BrandAccounts['corrected']
}

/** Instagram's paths that name no account. */
const INSTAGRAM_PATHS = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts', 'direct'])

/** Facebook's paths that name no page. */
const FACEBOOK_PATHS = new Set(['sharer', 'sharer.php', 'share', 'share.php', 'dialog', 'plugins', 'tr', 'login'])

/** The accounts the brand's site, its page search and the person's corrections give, as a scan reads them. */
export function scanAccounts({ links, names, pages, corrected }: AccountClues): ScanAccounts {
  const site = siteAccounts(links)
  const instagram = corrected.instagram === undefined ? site.instagram : corrected.instagram
  const facebook = corrected.facebook === undefined ? site.facebook : corrected.facebook
  const linkedin = corrected.linkedin === undefined ? site.linkedin : corrected.linkedin
  // A page known by its own number needs no search, one corrected to none is never searched for, and without a
  // Facebook or Instagram account to match it by none is searched for, so a namesake is never taken. A page the person
  // corrected is matched only by their link's alias, never by the Instagram account or the brand's name.
  const known = facebook ? pageIdOf(facebook) : null
  const searchPage = corrected.facebook !== null && !known && Boolean(facebook || instagram)
  const clues = corrected.facebook
    ? { instagram: null, facebook: facebookAlias(facebook), names: [] }
    : { instagram: instagramHandle(instagram), facebook: facebookAlias(facebook), names }
  const page = searchPage ? matchPage(pages ?? [], clues) : null
  const pageInstagram = page?.igUsername ? instagramAccount(page.igUsername) : null
  return {
    instagram: instagramHandle(instagram ?? (corrected.instagram === undefined ? pageInstagram : null)),
    pageId: known ?? page?.pageId ?? null,
    searchPage,
    linkedin: linkedinCompany(linkedin),
    found: {
      instagram: site.instagram ?? pageInstagram,
      facebook: page
        ? {
            link: page.alias ? `https://www.facebook.com/${page.alias}` : (site.facebook?.link ?? pageLink(page)),
            id: page.pageId,
            name: page.name,
          }
        : site.facebook,
      linkedin: site.linkedin,
    },
  }
}

/** The brand's accounts its site's own links name, the first link of each kind winning. */
export function siteAccounts(links: readonly string[]): FoundAccounts {
  const found: FoundAccounts = { instagram: null, facebook: null, linkedin: null }
  for (const link of links) {
    const url = urlOf(link)
    if (!url) continue
    const host = url.hostname.toLowerCase().replace(/^(www|m|web)\./, '')
    const [first = '', second = ''] = url.pathname.split('/').filter(Boolean)
    if (host === 'instagram.com' && !found.instagram && /^[\w.]+$/.test(first) && !INSTAGRAM_PATHS.has(first))
      found.instagram = instagramAccount(first)
    else if (host === 'facebook.com' && !found.facebook) found.facebook = facebookAccount(url, first)
    else if (host === 'linkedin.com' && !found.linkedin && ['company', 'showcase'].includes(first) && second)
      found.linkedin = { link: `https://www.linkedin.com/${first}/${second}/`, name: second }
  }
  return found
}

/**
 * The page of `pages` that is the brand's: the one whose Instagram is the brand's, else whose alias or name is its
 * Facebook link's, else whose name is one of the brand's; the most liked where several match; null for none.
 */
export function matchPage(
  pages: readonly PageResult[],
  { instagram, facebook, names }: { instagram: string | null; facebook: string | null; names: readonly string[] },
): PageResult | null {
  const brandNames = new Set(names.map(plainName).filter(Boolean))
  const rules: ((page: PageResult) => boolean)[] = [
    (page) => same(page.igUsername ?? '', instagram ?? ''),
    (page) => [page.alias ?? '', page.name].some((name) => same(name, facebook ?? '')),
    (page) => brandNames.has(plainName(page.name)),
  ]
  for (const rule of rules) {
    const matched = pages.filter(rule).sort((a, b) => b.likes - a.likes)[0]
    if (matched) return matched
  }
  return null
}

/** A name in small letters and digits only, as names are compared. */
export function plainName(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

/** The Instagram handle an account's link names; null for none. */
export function instagramHandle(account: BrandAccount | null): string | null {
  const url = account && urlOf(account.link)
  const [handle] = url ? url.pathname.split('/').filter(Boolean) : []
  return handle && /^[\w.]+$/.test(handle) && !INSTAGRAM_PATHS.has(handle) ? handle : null
}

/** Whether two names are the same, compared as plain names, neither empty. */
function same(a: string, b: string): boolean {
  const plain = plainName(a)
  return plain !== '' && plain === plainName(b)
}

/** The page alias a Facebook account's link names; null for a link that names it by number, or none. */
function facebookAlias(account: BrandAccount | null): string | null {
  const url = account && urlOf(account.link)
  const [alias] = url ? url.pathname.split('/').filter(Boolean) : []
  return alias && alias !== 'profile.php' && !/^\d+$/.test(alias) && !FACEBOOK_PATHS.has(alias) ? alias : null
}

/** The page's own number a Facebook account gives, or its link gives (profile.php?id=, or a path of digits). */
function pageIdOf(account: BrandAccount): string | null {
  if (account.id) return account.id
  const url = urlOf(account.link)
  const [first = ''] = url ? url.pathname.split('/').filter(Boolean) : []
  if (first === 'profile.php') return url?.searchParams.get('id') || null
  return /^\d+$/.test(first) ? first : null
}

/** The LinkedIn company an account's link names: by its number when the link gives one, else by name. */
function linkedinCompany(account: BrandAccount | null): LinkedinCompany | null {
  const url = account && urlOf(account.link)
  const [, slug] = url ? url.pathname.split('/').filter(Boolean) : []
  if (!slug) return null
  if (/^\d+$/.test(slug)) return { id: slug }
  let name = slug
  try {
    name = decodeURIComponent(slug)
  } catch {
    // A link whose escapes are broken is read as it is written.
  }
  return { name: name.replace(/-/g, ' ') }
}

/** The link of the Facebook page `page`, by its own id. */
function pageLink(page: PageResult): string {
  return `https://www.facebook.com/profile.php?id=${page.pageId}`
}

/** The account of the Instagram `handle`. */
function instagramAccount(handle: string): BrandAccount {
  return { link: `https://www.instagram.com/${handle}/`, name: handle }
}

/** The Facebook page a link on the site names, or null for a link to no page, such as a share button. */
function facebookAccount(url: URL, first: string): BrandAccount | null {
  if (!first || FACEBOOK_PATHS.has(first) || first.startsWith('groups')) return null
  if (first === 'profile.php') {
    const id = url.searchParams.get('id')
    return id ? { link: `https://www.facebook.com/profile.php?id=${id}` } : null
  }
  return { link: `https://www.facebook.com/${first}` }
}

/** `link` as a URL, https added when it names no scheme; null for one that is no link. */
function urlOf(link: string): URL | null {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? link : `https://${link}`)
  } catch {
    return null
  }
}
