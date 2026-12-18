// Version history data-safety invariants: offline/full-history save & restore guards, whenSaved sync barrier, and rename promotion.
import { describe, expect, it } from 'vitest'

import type { VersionSummary } from '@dazbee/schema'

import { en } from '@/lib/i18n/en.ts'

import { valueStore } from './value-store.ts'
import { renamedTo, restoreBlocked, saveBlocked, versionItems, whenSaved } from './versions.ts'

const words = en.editor.versions
const version = (over: Partial<VersionSummary> = {}): VersionSummary => ({
  id: 'v1',
  kind: 'named',
  name: 'Sent to client',
  description: '',
  savedBy: 'Ann',
  takenAt: '2026-11-16T14:30:00.000Z',
  ...over,
})
const named = (n: number) => Array.from({ length: n }, (_, i) => version({ id: `v${i}`, name: `V${i}` }))

describe('version history safety invariants', () => {
  it('blocks save/restore when offline, disconnected, or at the 100-version cap (preserving a restored autosave)', () => {
    expect(saveBlocked('Saved', named(99))).toBeNull()
    expect(saveBlocked('Offline', [])).toBe('offline')
    expect(saveBlocked('Deleted', [])).toBe('notSaving')
    expect(saveBlocked('Saved', named(100))).toBe('full')
    const withAuto = [...named(99), version({ id: 'a', kind: 'auto', name: '' })]
    expect(saveBlocked('Saved', withAuto)).toBeNull()

    expect(restoreBlocked('Offline', named(3), 'v1')).toBe('offline')
    expect(restoreBlocked('Deleted', named(3), 'v1')).toBe('notSaving')
    expect(restoreBlocked('Saved', named(100), 'v1')).toBe('full')
    expect(restoreBlocked('Saved', withAuto, 'a')).toBe('full')
    expect(restoreBlocked('Saved', withAuto, 'v1')).toBeNull()

    expect(versionItems(false)).toEqual({ save: false, rename: false, remove: false, restore: false, copy: false })
  })

  it('waits on whenSaved until Saved, or resolves immediately with offline/notSaving on disconnect', async () => {
    expect(await whenSaved(valueStore('Saved'))).toBe('saved')
    expect(await whenSaved(valueStore('Deleted'))).toBe('notSaving')

    const saving = valueStore('Saving')
    const done = whenSaved(saving)
    saving.set('Saved')
    expect(await done).toBe('saved')

    const dropping = valueStore('Saving')
    const dropped = whenSaved(dropping)
    dropping.set('Offline')
    expect(await dropped).toBe('offline')
  })

  it('promotes renamed autosaves and ignores no-op or blank renames', () => {
    expect(renamedTo(version(), ' Approved ', words)).toBe('Approved')
    expect(renamedTo(version(), 'Sent to client', words)).toBeNull()
    expect(renamedTo(version(), '   ', words)).toBeNull()
    expect(renamedTo(version({ kind: 'auto', name: '' }), 'Good one', words)).toBe('Good one')
    expect(renamedTo(version({ kind: 'auto', name: '' }), 'Autosave', words)).toBeNull()
  })
})
