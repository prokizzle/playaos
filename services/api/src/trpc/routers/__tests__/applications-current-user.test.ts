import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    and: vi.fn((...conditions: unknown[]) => ({ conditions })),
    eq: vi.fn((left: unknown, right: unknown) => ({ left, right })),
  };
});

import { eq } from "drizzle-orm";

import { profiles } from "../../../../../../packages/db/src/schema/schema";
import type { TRPCContext } from "../../context";
import { applicationsRouter } from "../applications";

const SUPABASE_USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "22222222-2222-4222-8222-222222222222";

function makeCtx(db: unknown): TRPCContext {
  return {
    dbAdmin: db as TRPCContext["dbAdmin"],
    user: {
      sub: SUPABASE_USER_ID,
      email: "member@example.com",
      role: "member",
      profileId: "profile-1",
    },
    orgId: ORG_ID,
    profileId: "profile-1",
  };
}

function makeProfileLookupDb() {
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve([])),
      })),
    })),
  };
}

describe("applicationsRouter.getCurrentUserApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves the current profile by Supabase user id and org id", async () => {
    const db = makeProfileLookupDb();

    await expect(applicationsRouter.createCaller(makeCtx(db)).getCurrentUserApplication()).resolves.toEqual({
      status: "no_application",
      email: "member@example.com",
      draft: null,
    });

    expect(eq).toHaveBeenCalledWith(profiles.supabaseUserId, SUPABASE_USER_ID);
    expect(eq).toHaveBeenCalledWith(profiles.orgId, ORG_ID);
    expect(eq).not.toHaveBeenCalledWith(profiles.clerkUserId, SUPABASE_USER_ID);
  });
});
