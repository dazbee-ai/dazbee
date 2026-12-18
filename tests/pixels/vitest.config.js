import { configDefaults, defineConfig } from 'vitest/config'

import preset from '@dazbee/config/vitest'

/** The speed checks, which time work and so run alone, after every other test (`vitest.speed.config.js`). */
export const SPEED_CHECKS = ['src/speed.test.ts']

export default defineConfig({
  ...preset,
  test: { ...preset.test, exclude: [...configDefaults.exclude, ...SPEED_CHECKS] },
})
