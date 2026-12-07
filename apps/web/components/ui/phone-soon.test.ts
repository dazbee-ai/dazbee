import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PhoneSoon } from './phone-soon.tsx'

describe('PhoneSoon', () => {
  it('renders inline display:none so desktop never flashes it while CSS loads', () => {
    expect(renderToStaticMarkup(createElement(PhoneSoon, { title: 't', line: 'l' }))).toMatch(
      /<main[^>]*style="display:none"/,
    )
  })
})
