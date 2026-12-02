import { defineConfig } from 'vitest/config'

import preset from '@dazbee/config/vitest'

// The scripts' tests run too: the fetch script's checks what CI downloads before the tests. A test may take
// 2 minutes: the shape matcher's fits take up to 25 s each on CI's runner, beside the other workspaces' tests.
export default defineConfig({
  ...preset,
  test: { ...preset.test, include: [...preset.test.include, 'scripts/**/*.test.ts'], testTimeout: 120_000 },
})
