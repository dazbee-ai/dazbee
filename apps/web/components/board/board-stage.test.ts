import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const stage = readFileSync(join(import.meta.dirname, 'board-stage.tsx'), 'utf8')

describe('BoardStage snapshot toast', () => {
  it('times the toast from its own snapshot, so changes from others do not keep restarting it', () => {
    expect(stage).toMatch(/window\.setTimeout\([\s\S]*?SNAPSHOT_TOAST_MS\)[\s\S]*?\}, \[arrivedTakeId\]\)/)
    expect(stage).not.toMatch(
      /setTimeout\([^]*?\}, 7000\)\s*return \(\) => window\.clearTimeout\(timer\)\s*\}\s*return undefined\s*\}, \[linkState\.content\]\)/,
    )
  })
})
