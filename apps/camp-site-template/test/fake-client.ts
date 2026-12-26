// A stand-in PlayaOSClient for tests that mock `createClient` from @playaos/api-client.
import type { PlayaOSClient } from "@playaos/api-client";
import { vi } from "vitest";

export function fakeClient() {
  const member = {
    members: { get: vi.fn(), dashboard: vi.fn() },
  };
  const client = {
    org: { get: vi.fn() },
    events: { list: vi.fn() },
    importantDates: { list: vi.fn() },
    withMember: vi.fn(() => member),
  };
  return { client, member, asClient: () => client as unknown as PlayaOSClient };
}

export const CONFIGURED_ENV = {
  PLAYAOS_API_URL: "https://api.example.test",
  PLAYAOS_API_KEY: "pk_live_test",
} as const;
