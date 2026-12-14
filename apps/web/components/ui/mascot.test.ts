import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

import { Mascot } from './mascot.tsx'

it('ships only the artwork used for the device-copy notice', () => {
  expect(readdirSync(join(import.meta.dirname, '../../public/mascot'))).toEqual(['offline.svg'])
})

it('renders the offline bee as decoration beside the notice', () => {
  const html = renderToStaticMarkup(createElement(Mascot, { pose: 'offline' }))
  expect(html).toContain('src="/mascot/offline.svg"')
  expect(html).toContain('alt=""')
  expect(html).toContain('aria-hidden="true"')
  expect(html).toContain('width="48"')
  expect(html).toContain('height="48"')
  expect(html).toContain('mascot-bob')
  expect(html).toContain('loading="lazy"')
})
