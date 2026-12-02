// Shared Vitest settings: spread into a package's own vitest config.
export default {
  test: {
    include: ['src/**/*.test.ts'],
    // A test, or a hook before or after tests, may run for 2 minutes before it counts as hung: on a CI
    // runner busy with every package's tests at once, a test of a few seconds can take several times as
    // long, and many take 20–60 s there. Speed is checked by the tests that time what they mean to, so
    // a test sets a shorter limit of its own only to catch a hang fast.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
}
