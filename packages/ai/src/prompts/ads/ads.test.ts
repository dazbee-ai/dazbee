// The ad prompts: the parts the code fills in, the marks' colour, and how both round planners name the brand's logo.
import { describe, expect, it } from 'vitest'

import * as draft from './draft.ts'
import * as layerPlanner from './layer-planner.ts'
import * as reading from './reading.ts'
import * as reference from './reference.ts'
import * as refineEditor from './refine-editor.ts'
import * as roundDirector from './round-director.ts'

const prompts: Record<string, string> = {
  ...draft,
  ...layerPlanner,
  ...reading,
  ...reference,
  ...refineEditor,
  ...roundDirector,
}

describe('the ad prompts', () => {
  it('keep the places the code fills in', () => {
    expect(draft.DRAFT_PROMPT).toContain('{shape}')
    expect(draft.DRAFT_PROMPT).toContain('{brief}')
    expect(draft.DRAFT_PROMPT).toContain('{pictures}')
    expect(reference.REFERENCE_AD).toContain('{kind}')
    expect(reference.REFERENCE_KIND).toContain('{kind}')
  })

  it('show the refine editor numbered blue marks, never pink ones', () => {
    expect(refineEditor.REFINE_EDITOR).toContain('a copy with numbered blue marks on those places')
    expect(Object.values(prompts).some((text) => text.includes('pink'))).toBe(false)
  })

  it('the brand-first round planner names the brand as its logo, never as lettering', () => {
    const words = roundDirector.ROUND_DIRECTOR.replace(/\s+/g, ' ')
    expect(words).toContain('Every ad shows the brand as its own logo, the way people know it.')
    expect(words).toContain('"at the top left, the small white <brand> logo", with no typeface and no double quotes')
    expect(words).toContain(
      'An attached logo is the brand\'s logo in every ad, named "the logo from the attached picture, unchanged"',
    )
    expect(words).toContain('When no brand is named, no ad has a logo')
    expect(words).not.toContain('wordmark')
  })

  it('the brand-first round planner drops fixed kinds, tracks shows_product, and enforces F7', () => {
    const words = roundDirector.ROUND_DIRECTOR.replace(/\s+/g, ' ')
    expect(words).toContain('shows_product')
    expect(words).toContain("Software is shown by its app's screens")
    expect(words).toContain('MUST set `shows_product: false` on ALL FOUR ads')
    expect(words).not.toContain('600 to 950 characters')
  })
})
