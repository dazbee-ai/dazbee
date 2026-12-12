import { describe, expect, it } from 'vitest'

import { hardcodedTypography } from './check-typography.ts'

describe('typography tokens', () => {
  it('rejects hardcoded font-size in CSS outside tokens.css and globals.css', () => {
    expect(hardcodedTypography('app/styles/stage-overlay.css', '.x { font-size: 13px; }')).toHaveLength(1)
    expect(hardcodedTypography('app/styles/studio.css', '.x { font-size: 0.875rem; }')).toHaveLength(1)
    expect(hardcodedTypography('app/styles/stage-overlay.css', '.x { font-size: var(--text-small); }')).toEqual([])
    expect(hardcodedTypography('app/styles/tokens.css', '--text-body: 0.9125rem;')).toEqual([])
    expect(hardcodedTypography('app/globals.css', 'html { font-size: 16px; }')).toEqual([])
  })

  it('rejects arbitrary rem/px text sizes, raw Tailwind sizes, and arbitrary fonts', () => {
    expect(hardcodedTypography('a.tsx', '<p className="text-[0.875rem]" />')).toHaveLength(1)
    expect(hardcodedTypography('a.tsx', '<p className="md:text-[14px]" />')).toHaveLength(1)
    expect(hardcodedTypography('a.tsx', '<h2 className="text-xl font-semibold" />')).toHaveLength(1)
    expect(hardcodedTypography('a.tsx', '<h2 className="text-sm text-muted" />')).toHaveLength(1)
    expect(hardcodedTypography('a.tsx', '<span className="font-[Inter]" />')).toHaveLength(1)
  })

  it('allows semantic tokens, fluid clamp, and relative em', () => {
    expect(
      hardcodedTypography(
        'a.tsx',
        '<h1 className="font-display text-display text-text" /><p className="text-body text-ctl-sm text-micro" />',
      ),
    ).toEqual([])
    expect(hardcodedTypography('a.tsx', '<h1 className="text-[clamp(1.25rem,4.95cqw,3.25rem)]" />')).toEqual([])
    expect(hardcodedTypography('a.tsx', '<sup className="text-[0.65em]">2</sup>')).toEqual([])
  })
})
