import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so unit tests don't need ports from .env.
// Playwright specs (`*.spec.ts`) are run by `pnpm test:e2e` and `pnpm screenshot`, not Vitest.
export default defineConfig({
  test: {
    include: [
      'src/**/*.test.{ts,tsx}',
      'screenshot/**/*.test.ts',
      'playwright.servers.test.ts',
      'env.test.ts',
    ],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
