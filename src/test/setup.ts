import "@testing-library/jest-dom";

import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Cleanup after each test
afterEach(() => {
  cleanup();
  // Belt-and-braces for files that arm fake timers and forget to restore —
  // leftover fake Date/timers are a common source of order-dependent flakes (PLA-1201).
  vi.useRealTimers();
});

// Mock environment variables (Vercel Supabase integration names)
vi.stubEnv("SUPABASE_URL", "http://localhost:54321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-anon-key");
vi.stubEnv("SUPABASE_SECRET_KEY", "test-service-role-key");

// Mock Firebase - returns null (disabled) in tests by default
vi.mock("@playa-os/portal-data/firebase/config", () => ({
  getFirebaseApp: vi.fn(() => null),
  getFirebaseRemoteConfig: vi.fn(() => null),
}));

// Feature flags use defaults when Firebase is unavailable,
// which is the expected behavior in tests.
// To test with specific flag values, wrap components in:
//   <FeatureFlagContext.Provider value={{ flag_name: true }}>
// See src/lib/firebase/feature-flags.ts for details.
