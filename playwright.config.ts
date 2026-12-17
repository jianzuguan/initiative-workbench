// End-to-end specs (`pnpm e2e`): each spec in e2e/ covers one feature's path through the real
// server and the built UI in headless Chromium. Every test records a video, kept in
// test-results/e2e/, so a PR can show the changed flow. Run `pnpm build` first.
import { defineConfig } from '@playwright/test';

const viewport = { width: 1400, height: 800 };

export default defineConfig({
  testDir: 'e2e',
  // Needs Docker and a built image: its own config and CI job (playwright.docker.config.ts).
  testIgnore: 'docker/**',
  outputDir: 'test-results/e2e',
  // A stray test.only would quietly skip everything else.
  forbidOnly: true,
  retries: 0,
  fullyParallel: true,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    viewport,
    video: { mode: 'on', size: viewport },
    screenshot: 'only-on-failure',
    trace: 'off',
    launchOptions: {
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      // A fake microphone, allowed without a prompt, so voice input can record.
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
});
