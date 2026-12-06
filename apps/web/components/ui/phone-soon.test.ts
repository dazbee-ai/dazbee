import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PhoneSoon } from './phone-soon.tsx'

describe('PhoneSoon', () => {
  it('is hidden by its own style, so a desktop never sees it while the page styles load or swap', () => {
    expect(renderToStaticMarkup(createElement(PhoneSoon, { title: 't', line: 'l' }))).toMatch(
      /<main[^>]*style="display:none"/,
    )
  })

  it('is shown on a phone over its own style', () => {
    const css = readFileSync(join(import.meta.dirname, '..', '..', 'app', 'globals.css'), 'utf8')
    expect(css).toMatch(/\.phone-soon \{\s*display: flex !important;/)
  })
})
