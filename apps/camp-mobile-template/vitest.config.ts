import path from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

// Only the pure logic in lib/ is unit tested. Screens and the native wiring (lib/native.ts,
// lib/env.ts, lib/theme.ts, lib/session.tsx) need a device or simulator.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'dist/**', '.expo/**'],
    coverage: {
      provider: 'v8',
      include: ['lib/**/*.ts'],
      exclude: [
        'lib/**/*.test.ts',
        'lib/native.ts',
        'lib/env.ts',
        'lib/session.tsx',
        'lib/theme.ts',
      ],
      thresholds: {
        lines: 90,
        statements: 90,
        branches: 85,
        functions: 90,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
