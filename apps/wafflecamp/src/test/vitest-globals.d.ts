// Vitest runs with `globals: true` (vitest.config.ts), so tests may call describe/it/expect/vi
// without importing them. Only tsconfig.test.json includes this file: the build tsconfig
// excludes it, so app code cannot use the globals (playa-0i3qp.11.57.6).
/// <reference types="vitest/globals" />
