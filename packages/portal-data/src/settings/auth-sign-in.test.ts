import { describe, expect, it, vi } from "vitest";

const inserted: Array<{ values: Record<string, unknown>; conflictTarget: unknown }> = [];

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() =>
          Promise.resolve([
            { key: "auth_google_sign_in_enabled", value: "true" },
            { key: "auth_apple_sign_in_enabled", value: "false" },
          ]),
        ),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((values: Record<string, unknown>) => ({
        onConflictDoUpdate: vi.fn((arg: { target: unknown }) => {
          inserted.push({ values, conflictTarget: arg.target });
          return Promise.resolve();
        }),
      })),
    })),
  },
}));

vi.mock("@playa-os/db/schema", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as Record<string, unknown>),
    campSettings: { key: "key", value: "value", orgId: "org_id" },
  };
});

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { getAuthSignInSettings, setAuthSignInSettings } from "./auth-sign-in";

const ORG_ID = "55555555-5555-4555-8555-555555555555";

describe("auth-sign-in settings (per-org)", () => {
  it("getAuthSignInSettings reads the toggles for the given org", async () => {
    const result = await getAuthSignInSettings(ORG_ID);
    expect(result).toEqual({ googleEnabled: true, appleEnabled: false, passkeysEnabled: false });
  });

  it("setAuthSignInSettings writes the given orgId and conflict-targets [orgId, key]", async () => {
    inserted.length = 0;
    const res = await setAuthSignInSettings(ORG_ID, {
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });
    expect(res).toEqual({});
    expect(inserted).toHaveLength(3);
    for (const row of inserted) {
      expect(row.values).toMatchObject({ orgId: ORG_ID });
      // Composite PK conflict target — array of [orgId, key], not key alone.
      expect(Array.isArray(row.conflictTarget)).toBe(true);
      expect(row.conflictTarget as unknown[]).toHaveLength(2);
    }
  });
});
