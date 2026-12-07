import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { EmptyState, NoMatch } from './empty-state.tsx'

describe('EmptyState', () => {
  it('draws the drawing, the title, the line and both buttons, and never the bee', () => {
    const html = renderToStaticMarkup(
      createElement(EmptyState, {
        art: 'template',
        title: 'No templates yet',
        line: 'Save a design as a template from the editor.',
        action: createElement('a', { href: '/x' }, 'Go'),
        secondary: createElement('a', { href: '/y' }, 'Or here'),
      }),
    )
    expect(html).toContain('data-art="template"')
    expect(html).not.toContain('mascot')
    expect(html).not.toContain('<img')
    expect(html).toContain('No templates yet</h2>')
    expect(html).toContain('Save a design as a template from the editor.</p>')
    expect(html).toMatch(/<a href="\/x">Go<\/a><a href="\/y">Or here<\/a>/)
  })

  it('leaves out the line and the buttons it is not given, and takes the heading level asked for', () => {
    const html = renderToStaticMarkup(
      createElement(EmptyState, { art: 'search', title: 'None in this shape', titleAs: 'h1' }),
    )
    expect(html).toContain('None in this shape</h1>')
    expect(html).not.toMatch(/<p[\s>]/)
    expect(html).not.toMatch(/<a[\s>]/)
  })

  it('lays out tighter in a panel, the title a paragraph under the panel heading', () => {
    const html = renderToStaticMarkup(
      createElement(EmptyState, { art: 'layers', title: 'This frame is empty', tight: true }),
    )
    expect(html).toContain('data-tight=""')
    expect(html).toContain('This frame is empty</p>')
  })
})

describe('NoMatch', () => {
  it('shows the magnifier, says nothing matches what was looked for, and suggests a shorter word', () => {
    const html = renderToStaticMarkup(createElement(NoMatch, { query: 'zebra' }))
    expect(html).toContain('data-art="find"')
    expect(html).toContain('Nothing matches “zebra”</p>')
    expect(html).toContain('Try a shorter word.</p>')
  })

  it('breaks a long word looked for inside its panel, rather than past its edges', () => {
    const html = renderToStaticMarkup(createElement(NoMatch, { query: 'a'.repeat(100) }))
    expect(html).toMatch(/<p class="[^"]*\[overflow-wrap:anywhere\][^"]*">Nothing matches/)
  })
})
