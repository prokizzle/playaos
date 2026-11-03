import { describe, expect, it, vi } from "vitest";

import { hasEventShelterEligibility } from "./event-eligibility";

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
