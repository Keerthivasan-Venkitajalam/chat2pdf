import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // These run only inside the browser extension (popup, content script, background, offscreen
      // engine host); the Playwright end-to-end suites in scripts/ exercise them in Chromium and Firefox.
      exclude: ['src/entrypoints/**', 'src/engine/host.ts', 'src/engine/run.ts'],
      reporter: ['text-summary', 'lcov'],
      // Ratchet: raise these when coverage improves; never lower them.
      thresholds: { statements: 76, branches: 63, functions: 83, lines: 79 },
    },
  },
});
