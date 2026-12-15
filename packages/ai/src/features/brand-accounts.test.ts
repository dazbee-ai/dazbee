// Finding a brand's accounts from its own website's links: which links name an account, which Facebook page of a
// search is the brand's, and how the person's corrections outrank what a scan finds.
import { describe, expect, it } from 'vitest'

import type { PageResult } from '../functions/ad-library.ts'
import { matchPage, scanAccounts, siteAccounts } from './brand-accounts.ts'

/** A page search's results for "Sleepy Owl", as recorded: namesakes first, the brand's own page among them. */
const SLEEPY_OWL_PAGES: PageResult[] = [
  { pageId: '104760719103292', name: 'Sleepy Owl', igUsername: null, alias: 'dontsleepbroke', likes: 31 },
  { pageId: '104207948250385', name: 'Sleepy Owl', igUsername: 'sleepyyy_owl', alias: 'SleepyOwl.mx', likes: 27 },
  { pageId: '1444121005849860', name: 'Sleepy owl', igUsername: null, alias: 'sleepyowlforbaby', likes: 1082 },
  {
    pageId: '631432006996993',
    name: 'Sleepy Owl Coffee',
    igUsername: 'sleepyowlcoffee',
    alias: 'sleepyowlcoffee',
    likes: 15757,
  },
  {
    pageId: '106877842131437',
    name: 'Sleepy Owl Devon',
    igUsername: 'sleepyowldevon',
    alias: 'sleepyowldevon',
    likes: 32728,
  },
]

/** A page search's results for "Rocketlane", as recorded. */
const ROCKETLANE_PAGES: PageResult[] = [
  { pageId: '100773121957190', name: 'Rocketlane', igUsername: 'rocketlanehq', alias: 'RocketlaneHQ', likes: 139 },
  { pageId: '160244567170404', name: 'Rocketlane PSA', igUsername: null, alias: 'RocketlanePSA', likes: 2 },
]

describe('scanAccounts', () => {
  it('reads the site’s Instagram and LinkedIn, and the page whose Instagram is the site’s', () => {
    const accounts = scanAccounts({
      links: ['https://www.instagram.com/sleepyowlcoffee', 'https://www.facebook.com/sleepyowlcoffee'],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: {},
    })
    expect(accounts).toMatchObject({ instagram: 'sleepyowlcoffee', pageId: '631432006996993', searchPage: true })
    expect(accounts.found).toEqual({
      instagram: { link: 'https://www.instagram.com/sleepyowlcoffee/', name: 'sleepyowlcoffee' },
      facebook: { link: 'https://www.facebook.com/sleepyowlcoffee', id: '631432006996993', name: 'Sleepy Owl Coffee' },
      linkedin: null,
    })
  })

  it('takes the page’s own Instagram when the site links none, and reads LinkedIn by name or number', () => {
    const accounts = scanAccounts({
      links: ['https://www.linkedin.com/company/rocketlane/', 'https://www.facebook.com/RocketlaneHQ'],
      names: ['Rocketlane'],
      pages: ROCKETLANE_PAGES,
      corrected: {},
    })
    expect(accounts).toMatchObject({
      instagram: 'rocketlanehq',
      pageId: '100773121957190',
      linkedin: { name: 'rocketlane' },
    })
    expect(accounts.found.instagram?.link).toBe('https://www.instagram.com/rocketlanehq/')
    const byNumber = scanAccounts({
      links: ['https://linkedin.com/company/35928870'],
      names: [],
      pages: null,
      corrected: {},
    })
    expect(byNumber).toMatchObject({ linkedin: { id: '35928870' }, instagram: null, pageId: null })
  })

  it('reads each account the person corrected in place of the site’s, and none they corrected to none', () => {
    const links = ['https://www.instagram.com/sleepyowlcoffee', 'https://www.facebook.com/sleepyowlcoffee']
    const corrected = scanAccounts({
      links,
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: {
        instagram: { link: 'https://instagram.com/sleepyowl.in' },
        facebook: { link: 'https://www.facebook.com/sleepyowlindia', id: '999' },
        linkedin: { link: 'https://www.linkedin.com/company/sleepy-owl-coffee' },
      },
    })
    expect(corrected).toMatchObject({
      instagram: 'sleepyowl.in',
      pageId: '999',
      searchPage: false,
      linkedin: { name: 'sleepy owl coffee' },
    })
    const none = scanAccounts({
      links,
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: { instagram: null, facebook: null },
    })
    expect(none).toMatchObject({ instagram: null, pageId: null, searchPage: false })
    // A page found while the person said the brand has no Instagram gives it none.
    const noInstagram = scanAccounts({
      links: ['https://www.facebook.com/RocketlaneHQ'],
      names: ['Rocketlane'],
      pages: ROCKETLANE_PAGES,
      corrected: { instagram: null },
    })
    expect(noInstagram).toMatchObject({ instagram: null, pageId: '100773121957190' })
  })

  it('matches a corrected page only by its link, never by a namesake', () => {
    const accounts = scanAccounts({
      links: [],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: { facebook: { link: 'https://www.facebook.com/sleepyowlindia' } },
    })
    expect(accounts).toMatchObject({ pageId: null, searchPage: true })
  })

  it('never matches a corrected page by the Instagram account', () => {
    const accounts = scanAccounts({
      links: ['https://www.instagram.com/sleepyowlcoffee'],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: { facebook: { link: 'https://www.facebook.com/sleepyowlindia' } },
    })
    expect(accounts.pageId).toBeNull()
  })

  it('searches for no page when the site links no Facebook or Instagram account', () => {
    const accounts = scanAccounts({
      links: ['https://www.linkedin.com/company/sleepy-owl'],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: {},
    })
    expect(accounts).toMatchObject({ pageId: null, searchPage: false })
  })

  it('reads a page whose link gives its number without searching', () => {
    for (const link of [
      'https://www.facebook.com/profile.php?id=61550000000000',
      'https://facebook.com/61550000000000',
    ]) {
      const accounts = scanAccounts({ links: [link], names: ['Sleepy Owl'], pages: SLEEPY_OWL_PAGES, corrected: {} })
      expect(accounts).toMatchObject({ pageId: '61550000000000', searchPage: false })
    }
  })

  it('reads a LinkedIn link with a broken escape as it is written', () => {
    const accounts = scanAccounts({
      links: ['https://www.linkedin.com/company/brand-%E0%A4'],
      names: [],
      pages: null,
      corrected: {},
    })
    expect(accounts.linkedin).toEqual({ name: 'brand %E0%A4' })
  })
})

describe('siteAccounts', () => {
  it('takes the first link to each account, passing over posts, share buttons and other pages', () => {
    expect(
      siteAccounts([
        'https://www.instagram.com/p/DgcpEFRo4ri/',
        'https://www.facebook.com/sharer/sharer.php?u=https://brand.example',
        'https://www.linkedin.com/in/someone',
        'https://instagram.com/brand.co/',
        'https://m.facebook.com/brandco',
        'https://www.facebook.com/other',
        'https://www.linkedin.com/showcase/brand-co/',
        'not a link',
      ]),
    ).toEqual({
      instagram: { link: 'https://www.instagram.com/brand.co/', name: 'brand.co' },
      facebook: { link: 'https://www.facebook.com/brandco' },
      linkedin: { link: 'https://www.linkedin.com/showcase/brand-co/', name: 'brand-co' },
    })
    expect(siteAccounts(['https://www.facebook.com/profile.php?id=61550000000000'])).toMatchObject({
      facebook: { link: 'https://www.facebook.com/profile.php?id=61550000000000' },
    })
  })
})

describe('matchPage', () => {
  it('chooses the page whose Instagram is the brand’s over every namesake', () => {
    const page = matchPage(SLEEPY_OWL_PAGES, { instagram: 'SleepyOwlCoffee', facebook: null, names: ['Sleepy Owl'] })
    expect(page?.pageId).toBe('631432006996993')
  })

  it('else the page whose alias or name is the site’s Facebook link', () => {
    const rules = { instagram: null, names: ['Rocketlane'] }
    expect(matchPage(ROCKETLANE_PAGES, { ...rules, facebook: 'RocketlanePSA' })?.pageId).toBe('160244567170404')
    const byName = matchPage(SLEEPY_OWL_PAGES, { instagram: 'nobody', facebook: 'sleepyowldevon', names: [] })
    expect(byName?.name).toBe('Sleepy Owl Devon')
  })

  it('else the most liked page named as the brand is, and none when nothing matches', () => {
    expect(matchPage(SLEEPY_OWL_PAGES, { instagram: null, facebook: null, names: ['Sleepy Owl'] })?.pageId).toBe(
      '1444121005849860',
    )
    expect(matchPage(SLEEPY_OWL_PAGES, { instagram: 'nobody', facebook: 'nowhere', names: ['Owl'] })).toBeNull()
    // Names with nothing but punctuation match no page whose name is the same.
    const blank = [{ pageId: '1', name: '…', igUsername: '_', alias: '-', likes: 5 }]
    expect(matchPage(blank, { instagram: '.', facebook: '!', names: ['—'] })).toBeNull()
  })
})
