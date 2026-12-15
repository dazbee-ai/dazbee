import { describe, expect, it } from 'vitest'

import { BRAND_PROFILE_PROMPT } from '../prompts/brand/brand-profile.ts'

describe('the brand profile prompt', () => {
  it('writes about the brand the sources show when its studio name differs, without mentioning it', () => {
    expect(BRAND_PROFILE_PROMPT).toContain('may differ from the name its website shows')
    expect(BRAND_PROFILE_PROMPT).toContain('never mention the difference')
  })
})
