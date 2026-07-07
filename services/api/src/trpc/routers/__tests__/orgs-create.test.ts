import { describe, expect, it, vi } from "vitest";

import type { TRPCContext } from "../../context";
import { orgsRouter } from "../orgs";

const SUPABASE_USER_ID = "11111111-1111-4111-8111-111111111111";

function makeCtx(db: unknown): TRPCContext {
  return {
    dbAdmin: db as TRPCContext["dbAdmin"],
    user: {
      sub: SUPABASE_USER_ID,
      email: "owner@example.com",
      role: "super_admin",
      profileId: "profile-owner",
    },
    orgId: "22222222-2222-4222-8222-222222222222",
    profileId: "profile-owner",
  };
}

function makeCreateOrgDb() {
  const insertedValues: Array<Record<string, unknown>> = [];
  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve([])),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((values: Record<string, unknown>) => {
        insertedValues.push(values);
        if (insertedValues.length === 1) {
          return {
            returning: vi.fn(() => Promise.resolve([{ id: "33333333-3333-4333-8333-333333333333" }])),
          };
        }
        return {
          onConflictDoNothing: vi.fn(() => Promise.resolve()),
        };
      }),
    })),
  };

  return { db, insertedValues };
}

describe("orgsRouter.create", () => {
  it("links new orgs and owner profiles to the Supabase user id", async () => {
    const { db, insertedValues } = makeCreateOrgDb();
    const caller = orgsRouter.createCaller(makeCtx(db));

    await expect(
      caller.create({
        name: "New Camp",
        slug: "new-camp",
        preset: "theme_camp",
      }),
    ).resolves.toEqual({
      success: true,
      slug: "new-camp",
      orgId: "33333333-3333-4333-8333-333333333333",
    });

    expect(insertedValues[0]).toMatchObject({
      ownerSupabaseUserId: SUPABASE_USER_ID,
    });
    expect(insertedValues[0]).not.toHaveProperty("ownerClerkUserId");
    expect(insertedValues[1]).toMatchObject({
      supabaseUserId: SUPABASE_USER_ID,
      email: "owner@example.com",
      role: "super_admin",
    });
    expect(insertedValues[1]).not.toHaveProperty("clerkUserId");
  });
});
