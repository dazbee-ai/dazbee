// The opening stand-ins rendered in Node as the server draws them, with a page storage that holds kept frames.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { valueStore } from '@/lib/editor/value-store.ts'
import { I18nProvider } from '@/lib/i18n/client.tsx'

import { OpeningSkeleton } from './opening-state.tsx'

vi.mock('next/navigation', () => ({ useParams: () => ({ designId: 'd1' }) }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('OpeningSkeleton', () => {
  it('draws the plain first frame on the server whatever the page storage keeps, as the first client render does', () => {
    const kept = JSON.stringify([{ name: 'Story', width: 1080, height: 1920, x: 0, y: 0 }])
    vi.stubGlobal('window', { localStorage: { getItem: () => kept } })
    const markup = renderToStaticMarkup(
      createElement(I18nProvider, {
        locale: 'en',
        children: createElement(OpeningSkeleton, { status: valueStore('Connecting') }),
      }),
    )
    expect(markup.match(/data-testid="opening-frame"/g)).toHaveLength(1)
    expect(markup).not.toContain('Story')
    expect(markup).toContain('aspect-ratio:1')
  })
})
