import { afterEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const returning = vi.fn();
const onConflictDoNothing = vi.fn().mockReturnValue({ returning });
const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
const values = vi.fn().mockReturnValue({ onConflictDoNothing, onConflictDoUpdate });
const insert = vi.fn().mockReturnValue({ values });

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { campSettings: { findFirst: (...args: unknown[]) => findFirst(...args) } },
    insert: (...args: unknown[]) => insert(...args),
  },
}));
vi.mock("@playa-os/db/schema", () => ({ campSettings: { orgId: "org_id", key: "key", value: "value" } }));
// The where-clause builders are irrelevant here (queries are mocked) — stub them.
vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));

import { getOrCreateCalendarFeedToken, regenerateCalendarFeedToken, resolveCalendarFeedToken } from "./feed-token";

const TOKEN_RE = /^cal_[0-9a-f]{32}$/;
const VALID_TOKEN = `cal_${"a".repeat(32)}`;

afterEach(() => {
  vi.clearAllMocks();
});

describe("getOrCreateCalendarFeedToken", () => {
  it("returns the existing token without inserting", async () => {
    findFirst.mockResolvedValueOnce({ value: "cal_existing" });
    const token = await getOrCreateCalendarFeedToken("org-1");
    expect(token).toBe("cal_existing");
    expect(insert).not.toHaveBeenCalled();
  });

  it("returns the token the insert persisted (authoritative RETURNING)", async () => {
    findFirst.mockResolvedValueOnce(undefined); // no existing
    returning.mockResolvedValueOnce([{ value: "cal_created" }]); // our insert won
    const token = await getOrCreateCalendarFeedToken("org-1");
    expect(token).toBe("cal_created");
    expect(onConflictDoNothing).toHaveBeenCalledTimes(1);
  });

  it("returns the concurrent winner's token when the insert is skipped", async () => {
    findFirst.mockResolvedValueOnce(undefined); // no existing
    returning.mockResolvedValueOnce([]); // insert lost the race
    findFirst.mockResolvedValueOnce({ value: "cal_winner" }); // committed winner
    const token = await getOrCreateCalendarFeedToken("org-1");
    expect(token).toBe("cal_winner");
  });

  it("throws if the token vanishes after an insert conflict (never returns a dead token)", async () => {
    findFirst.mockResolvedValueOnce(undefined);
    returning.mockResolvedValueOnce([]);
    findFirst.mockResolvedValueOnce(undefined);
    await expect(getOrCreateCalendarFeedToken("org-1")).rejects.toThrow(/missing after insert conflict/);
  });
});

describe("regenerateCalendarFeedToken", () => {
  it("upserts a fresh cal_ token", async () => {
    const token = await regenerateCalendarFeedToken("org-1");
    expect(token).toMatch(TOKEN_RE);
    expect(onConflictDoUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("resolveCalendarFeedToken", () => {
  it("resolves a well-formed token to its org id", async () => {
    findFirst.mockResolvedValueOnce({ orgId: "org-1" });
    expect(await resolveCalendarFeedToken(VALID_TOKEN)).toBe("org-1");
  });

  it("returns null for an unknown but well-formed token", async () => {
    findFirst.mockResolvedValueOnce(undefined);
    expect(await resolveCalendarFeedToken(VALID_TOKEN)).toBeNull();
  });

  it("rejects a malformed token without querying", async () => {
    expect(await resolveCalendarFeedToken("not-a-token")).toBeNull();
    expect(await resolveCalendarFeedToken("cal_tooshort")).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
