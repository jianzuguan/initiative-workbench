// The Docker Compose spec (`pnpm e2e:docker`): it needs Docker and a built image, so it runs in its own
// CI job instead of `pnpm e2e`. Same browser settings as playwright.config.ts.
import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

export default defineConfig({
  ...base,
  testDir: 'e2e/docker',
  testIgnore: [],
  outputDir: 'test-results/e2e-docker',
  // One compose project shared by the tests in the file.
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
});
