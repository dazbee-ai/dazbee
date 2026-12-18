// Core i18n invariants: Arabic/English pluralization and completeness of action/step/size catalogs in both locales.
import { describe, expect, it } from 'vitest'

import { STEP_NAMES } from '@dazbee/doc'
import { SHORTCUTS } from '@dazbee/editor'
import { SIZE_CHANNELS, SIZE_PRESETS } from '@dazbee/schema'

import { ar } from './ar.ts'
import { en } from './en.ts'
import { counted } from './index.ts'

describe('i18n plural rules and catalog completeness', () => {
  it('applies Arabic 6-form plural rules and English singular/plural rules', () => {
    expect([1, 2, 3, 10, 11, 100].map((n) => counted('ar', ar.editor.exports.run, n))).toEqual([
      'تصدير ملف واحد',
      'تصدير ملفين',
      'تصدير 3 ملفات',
      'تصدير 10 ملفات',
      'تصدير 11 ملفًا',
      'تصدير 100 ملف',
    ])
    expect([1, 2].map((n) => counted('en', en.editor.exports.run, n))).toEqual(['Export 1 file', 'Export 2 files'])
  })

  it.each([
    ['en', en],
    ['ar', ar],
  ] as const)('defines every shortcut action, undo step, size preset, and channel in %s', (_, messages) => {
    const names: Record<string, string | undefined> = messages.editor.actions
    const steps: Record<string, string | undefined> = messages.editor.steps
    const presets: Record<string, string | undefined> = messages.editor.sizes.preset
    const channels: Record<string, string | undefined> = messages.editor.sizes.channel
    expect(SHORTCUTS.filter(({ action }) => !names[action]?.trim())).toEqual([])
    expect(STEP_NAMES.filter((step) => !steps[step]?.trim())).toEqual([])
    expect(SIZE_PRESETS.filter(({ id }) => !presets[id]?.trim())).toEqual([])
    expect(SIZE_CHANNELS.filter((channel) => !channels[channel]?.trim())).toEqual([])
  })
})
