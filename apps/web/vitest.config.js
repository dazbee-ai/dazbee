import { defineConfig } from 'vitest/config'

import preset from '@dazbee/config/vitest'

// `@/` is the app's root, as in tsconfig.json's paths.
export default defineConfig({
  ...preset,
  resolve: { alias: { '@': import.meta.dirname } },
  test: {
    ...preset.test,
    include: ['*.test.ts', 'app/**/*.test.ts', 'components/**/*.test.ts', 'lib/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
