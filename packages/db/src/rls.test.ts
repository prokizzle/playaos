import { describe, expect, it } from "vitest";

import { buildRlsToken } from "./rls";

describe("buildRlsToken", () => {
  it("builds Supabase-shaped org claims for Postgres RLS", () => {
    expect(
      buildRlsToken({
        supabaseUserId: "11111111-1111-4111-8111-111111111111",
        orgId: "22222222-2222-4222-8222-222222222222",
      }),
    ).toEqual({
      sub: "11111111-1111-4111-8111-111111111111",
      org_id: "22222222-2222-4222-8222-222222222222",
      role: "authenticated",
    });
  });
});
