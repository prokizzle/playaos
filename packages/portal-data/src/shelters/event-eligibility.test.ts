import { describe, expect, it, vi } from "vitest";

import { eligibleEventShelterProfileIds, hasEventShelterEligibility } from "./event-eligibility";

function makeTx(rows: unknown[]) {
  const forShare = vi.fn(() => ({ limit: vi.fn().mockResolvedValue(rows) }));
  const tx = {
    select: vi.fn(() => ({
      from: () => ({ innerJoin: () => ({ where: () => ({ for: forShare }) }) }),
    })),
  };
  return { tx: tx as never, forShare };
}

const input = { orgId: "org-1", eventId: "event-1", profileId: "profile-1" };

describe("hasEventShelterEligibility", () => {
  it("is eligible with a confirmed, attending participation in a published event", async () => {
    const { tx, forShare } = makeTx([{ id: "participation-1" }]);
    await expect(hasEventShelterEligibility(tx, input)).resolves.toBe(true);
    expect(forShare).toHaveBeenCalledWith("share");
  });

  it("is not eligible when no qualifying participation exists", async () => {
    const { tx } = makeTx([]);
    await expect(hasEventShelterEligibility(tx, input)).resolves.toBe(false);
  });
});

describe("eligibleEventShelterProfileIds", () => {
  function makeBatchTx(rows: unknown[]) {
    const forShare = vi.fn().mockResolvedValue(rows);
    const select = vi.fn(() => ({
      from: () => ({ innerJoin: () => ({ where: () => ({ for: forShare }) }) }),
    }));
    return { tx: { select } as never, select, forShare };
  }
  const batch = { orgId: "org-1", eventId: "event-1", profileIds: ["profile-1", "profile-2"] };

  it("returns the eligible subset in one locked query", async () => {
    const { tx, select, forShare } = makeBatchTx([{ profileId: "profile-2" }]);
    await expect(eligibleEventShelterProfileIds(tx, batch)).resolves.toEqual(new Set(["profile-2"]));
    expect(select).toHaveBeenCalledOnce();
    expect(forShare).toHaveBeenCalledWith("share");
  });

  it("skips the query when there is no one to check", async () => {
    const { tx, select } = makeBatchTx([]);
    await expect(eligibleEventShelterProfileIds(tx, { ...batch, profileIds: [] })).resolves.toEqual(new Set());
    expect(select).not.toHaveBeenCalled();
  });
});
