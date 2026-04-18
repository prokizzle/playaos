import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { duesCollections, organizations, payments, profiles } from "../schema";

describe("crowded schema additions", () => {
  it("organizations has crowded columns", () => {
    const cols = Object.keys(getTableColumns(organizations));
    expect(cols).toContain("crowdedOrgId");
    expect(cols).toContain("crowdedChapterId");
    expect(cols).toContain("financialProvider");
    expect(cols).toContain("crowdedStatus");
  });

  it("profiles has crowded columns", () => {
    const cols = Object.keys(getTableColumns(profiles));
    expect(cols).toContain("crowdedContactId");
    expect(cols).toContain("crowdedSyncPending");
  });

  it("payments has crowded columns", () => {
    const cols = Object.keys(getTableColumns(payments));
    expect(cols).toContain("crowdedIntentId");
    expect(cols).toContain("crowdedPaymentId");
    expect(cols).toContain("duesCollectionId");
    expect(cols).toContain("paymentUrl");
  });

  it("duesCollections table has expected columns", () => {
    const cols = Object.keys(getTableColumns(duesCollections));
    expect(cols).toContain("id");
    expect(cols).toContain("orgId");
    expect(cols).toContain("title");
    expect(cols).toContain("campYear");
    expect(cols).toContain("crowdedCollectionId");
    expect(cols).toContain("status");
    expect(cols).toContain("createdAt");
  });
});
