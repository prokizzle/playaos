import { profiles } from "@playa-os/db/schema";
import { describe, expect, it } from "vitest";

import { toDrizzleRow } from "./migration-column-remap";

describe("toDrizzleRow", () => {
  it("maps snake_case DB column names to the real profiles Drizzle properties", () => {
    const out = toDrizzleRow(profiles, {
      id: "p1",
      org_id: "org-1",
      first_name: "Ann",
      supabase_user_id: "auth-1",
    });
    expect(out).toMatchObject({ id: "p1", orgId: "org-1", firstName: "Ann", supabaseUserId: "auth-1" });
    // The snake_case keys are gone — Drizzle `.values()` would have silently dropped them (PLA-835).
    expect(out).not.toHaveProperty("org_id");
    expect(out).not.toHaveProperty("first_name");
    expect(out).not.toHaveProperty("supabase_user_id");
  });

  it("passes through keys already in property form or unknown to the table", () => {
    expect(toDrizzleRow(profiles, { orgId: "org-1", notAColumn: "x" })).toEqual({
      orgId: "org-1",
      notAColumn: "x",
    });
  });

  it("prefers a property-form key over its DB-name equivalent when both are present", () => {
    expect(toDrizzleRow(profiles, { orgId: "keep", org_id: "drop" })).toEqual({ orgId: "keep" });
  });
});
