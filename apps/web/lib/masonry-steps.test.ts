import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('masonry column steps', () => {
  it('takes five columns from 88rem, so a 1440 px screen shows five as the mock does', () => {
    const css = readFileSync(join(import.meta.dirname, '..', 'app', 'styles', 'masonry.css'), 'utf8')
    expect(css).toMatch(/@media \(width >= 88rem\) \{\s*\.masonry \{\s*--masonry-cols: 5;/)
  })
})
