import type { Tx } from "@playa-os/db";
import { describe, expect, it, vi } from "vitest";

import { resolveGivebutterCampaignAttribution } from "./dues-helpers";

/** Minimal `select().from().innerJoin().where()` chain returning the mapped tiers' event ids. */
function txReturning(rows: { eventId: string | null }[]) {
  const where = vi.fn(() => Promise.resolve(rows));
  const tx = { select: () => ({ from: () => ({ innerJoin: () => ({ where }) }) }) };
  return { tx: tx as unknown as Tx, where };
}

describe("resolveGivebutterCampaignAttribution (ADR-129)", () => {
  it("treats a transaction without a campaign as legacy annual activity, without querying", async () => {
    const { tx, where } = txReturning([]);
    await expect(resolveGivebutterCampaignAttribution(tx, null, "org-1")).resolves.toEqual({
      eventId: null,
      unresolved: false,
    });
    expect(where).not.toHaveBeenCalled();
  });

  it("leaves a campaign with no configured mapping unresolved, never annual", async () => {
    const { tx } = txReturning([]);
    await expect(resolveGivebutterCampaignAttribution(tx, "camp-1", "org-1")).resolves.toEqual({
      eventId: null,
      unresolved: true,
    });
  });

  it("keeps a campaign mapped only to annual tiers annual", async () => {
    const { tx } = txReturning([{ eventId: null }, { eventId: null }]);
    await expect(resolveGivebutterCampaignAttribution(tx, "camp-1", "org-1")).resolves.toEqual({
      eventId: null,
      unresolved: false,
    });
  });

  it("attributes a campaign whose tiers all belong to one event", async () => {
    const { tx } = txReturning([{ eventId: "event-1" }, { eventId: "event-1" }]);
    await expect(resolveGivebutterCampaignAttribution(tx, "camp-1", "org-1")).resolves.toEqual({
      eventId: "event-1",
      unresolved: false,
    });
  });

  it.each([
    ["several events", [{ eventId: "event-1" }, { eventId: "event-2" }]],
    ["mixed annual and event tiers", [{ eventId: null }, { eventId: "event-1" }]],
  ])("leaves a campaign mapped to %s unresolved", async (_label, rows) => {
    const { tx } = txReturning(rows);
    await expect(resolveGivebutterCampaignAttribution(tx, "camp-1", "org-1")).resolves.toEqual({
      eventId: null,
      unresolved: true,
    });
  });
});
