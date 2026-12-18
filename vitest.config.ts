import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      reporter: ['text-summary'],
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: [
        '**/migrations/**',
        '**/catalogue/**',
        'packages/server/src/main.ts',
        'packages/server/src/background-cli.ts',
        'packages/ui/src/main.tsx',
      ],
    },
  },
});
