// Mutation testing: Stryker changes the code in small ways (flips a condition, empties a
// function, swaps an operator) and checks that some test fails for each change. A change that
// no test notices is a "survived" mutant: a gap in the tests. Run with `pnpm test:mutation`.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.config.ts' },
  plugins: ['@stryker-mutator/vitest-runner'],
  mutate: [
    'packages/server/src/**/*.ts',
    'packages/shared/src/**/*.ts',
    'packages/ui/src/api/**/*.ts',
    'packages/ui/src/render/**/*.ts',
    'packages/ui/src/tree/**/*.ts',
    'packages/ui/src/inbox/**/*.ts',
    'packages/ui/src/ideas/**/*.ts',
    'packages/ui/src/templates/**/*.ts',
    'packages/ui/src/workspace/**/*.ts',
    'packages/ui/src/servers/**/*.ts',
    'packages/ui/src/plugins/**/*.ts',
    'packages/ui/src/account/**/*.ts',
    'packages/ui/src/voice/**/*.ts',
    'packages/ui/src/theme/**/*.ts',
    // Entry points, wiring and thin I/O wrappers: the e2e specs drive these through the real server.
    '!packages/server/src/main.ts',
    '!packages/server/src/background-cli.ts',
    '!packages/server/src/app.ts',
    '!packages/server/src/db/open.ts',
    '!packages/server/src/terminals/pty.ts',
    // Writes shell startup files: shell-integration.test.ts runs them in real shells, seconds per change.
    '!packages/server/src/terminals/shell-integration.ts',
    // Starts the real Claude Code binary; cli.test.ts runs it against Node instead.
    '!packages/server/src/engines/claude-sdk/cli.ts',
    '!packages/ui/src/api/http.ts',
    // Browser microphone access (getUserMedia): the e2e specs record with Chromium's fake microphone.
    '!packages/ui/src/voice/recorder.ts',
    // The fake engine is test scaffolding, not app logic.
    '!packages/server/src/engines/fake.ts',
    '!packages/server/src/engines/fake-cli.ts',
    '!packages/server/src/db/schema.ts',
    '!packages/server/src/db/migrations/**',
    '!packages/server/src/engines/types.ts',
    '!packages/shared/src/index.ts',
  ],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'test-results/mutation/index.html' },
  jsonReporter: { fileName: 'test-results/mutation/report.json' },
  tempDirName: '.stryker-tmp',
  concurrency: 4,
  // CI fails below `break`. The ~13 survivors left are equivalent mutants (e.g. `?.` on a value that is never
  // undefined); see docs/DECISIONS.md before lowering it.
  thresholds: { high: 95, low: 90, break: 90 },
};
