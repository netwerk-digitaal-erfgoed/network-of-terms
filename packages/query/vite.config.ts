import { defineConfig } from 'vite';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig(() => ({
  root: __dirname,
  cacheDir: '../../node_modules/.vite/packages/query',
  plugins: [nxReadySignal()],
  test: {
    watch: false,
    environment: 'node',
    include: ['test/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    coverage: {
      enabled: true,
      reporter: ['text'],
      provider: 'v8' as const,
      // Test helpers that other packages' suites exercise, not code under test.
      exclude: ['src/test-utils.ts'],
      thresholds: {
        autoUpdate: true,
        lines: 93.77,
        functions: 87.97,
        branches: 89.75,
        statements: 93.43,
      },
    },
  },
}));
