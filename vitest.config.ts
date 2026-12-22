import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./tests/helpers/empty-module.ts', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    projects: [
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          // These write to the hosted (production) project. The global setup checks the
          // target and sweeps stale test rows once per run; the setup file checks the
          // target again before every test file, whatever that file imports.
          globalSetup: ['tests/helpers/integration-global-setup.ts'],
          setupFiles: ['tests/helpers/integration-setup.ts'],
          fileParallelism: false,
        },
      },
    ],
  },
})
