// Test-only no-op shim for `server-only`. The real package throws when imported
// outside React Server Components; vitest doesn't simulate the RSC environment,
// so we replace it via vitest.config.ts alias.
export {};
