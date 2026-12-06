// Every background colour and shadow class the app writes names a token in app/styles/tokens.css (or
// one of Tailwind's own), so none is silently dropped: Tailwind draws nothing for a name it doesn't
// know, as a dialog's backdrop that should fade the page.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const WEB = join(import.meta.dirname, '..')
const TOKENS = readFileSync(join(WEB, 'app/styles/tokens.css'), 'utf8')

/** The names after `--<kind>-` in the tokens' theme, such as `bg` for `--color-bg`. */
const themed = (kind: string) =>
  new Set([...TOKENS.matchAll(new RegExp(`--${kind}-([a-z0-9-]+):`, 'g'))].map((m) => m[1]))

/** Tailwind's own `bg-` utilities that are no colour token, and its own colours the app uses. */
const BG_BUILT_IN =
  /^(transparent|current|white|black|inherit|none|fixed|local|scroll|repeat|no-repeat|cover|contain|auto|center|top|bottom|left|right|clip-.+|origin-.+|linear-.+|radial(-.+)?|conic(-.+)?|gradient-.+|blend-.+)$/
/** Tailwind's own shadows. */
const SHADOW_BUILT_IN = /^(2xs|xs|sm|md|lg|xl|2xl|inner|none)$/

/** Every .ts and .tsx file under `dir`, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** Each `<prefix>-<name>` class written in the app's code, by the files it is in. */
function classesOf(prefix: string) {
  const found = new Map<string, string[]>()
  const pattern = new RegExp(`(?:^|[\\s"'\`:!])${prefix}-([a-z][a-z0-9-]*)(?:/\\d+)?(?=[\\s"'\`]|$)`, 'gm')
  for (const file of ['app', 'components', 'lib'].flatMap((dir) => sources(join(WEB, dir)))) {
    for (const match of readFileSync(file, 'utf8').matchAll(pattern)) {
      const name = match[1] ?? ''
      found.set(name, [...(found.get(name) ?? []), file.slice(WEB.length + 1)])
    }
  }
  return found
}

describe('the classes the app writes', () => {
  it('give every background a colour token', () => {
    const colours = themed('color')
    const unknown = [...classesOf('bg')].filter(([name]) => !colours.has(name) && !BG_BUILT_IN.test(name))
    expect(unknown).toEqual([])
  })

  it('give every shadow a shadow token', () => {
    const shadows = themed('shadow')
    const unknown = [...classesOf('shadow')].filter(([name]) => !shadows.has(name) && !SHADOW_BUILT_IN.test(name))
    expect(unknown).toEqual([])
  })
})
