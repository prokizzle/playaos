import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: { organizations: { findFirst: mocks.findFirst } },
    select: mocks.select,
    insert: mocks.insert,
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.logError }));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  organizations: { clerkOrgId: "clerk_org_id", id: "id" },
  orgConfigs: { orgId: "org_id", clerkMetadataHash: "clerk_metadata_hash" },
}));

import { processClerkEvent, processClerkOrganizationUpdated } from "../clerk";
import { createHash } from "node:crypto";

const ORG_ID = "org-uuid-1234";
const CLERK_ORG_ID = "org_clerk_abc";

const baseEvent = {
  type: "organization.updated" as const,
  data: {
    id: CLERK_ORG_ID,
    public_metadata: { plan_tier: "camp", feature_flags: { meals_enabled: true } },
  },
};

function makeHash(metadata: Record<string, unknown>): string {
  const sorted = Object.fromEntries(
    Object.keys(metadata)
      .sort((a, b) => a.localeCompare(b))
      .map((k) => [k, metadata[k]]),
  );
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

function mockSelectChain(result: unknown[]) {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(result),
  };
  mocks.select.mockReturnValue(chain);
  return chain;
}

function mockInsertChain() {
  const chain = {
    values: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
  };
  mocks.insert.mockReturnValue(chain);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("processClerkOrganizationUpdated", () => {
  it("logs error and skips upsert when org not found", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await processClerkOrganizationUpdated(baseEvent);
    expect(mocks.logError).toHaveBeenCalledWith(expect.stringContaining(CLERK_ORG_ID), expect.any(Object));
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("skips upsert when metadata hash is unchanged", async () => {
    mocks.findFirst.mockResolvedValue({ id: ORG_ID });
    const hash = makeHash(baseEvent.data.public_metadata as Record<string, unknown>);
    mockSelectChain([{ clerkMetadataHash: hash }]);

    await processClerkOrganizationUpdated(baseEvent);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("upserts when metadata changed", async () => {
    mocks.findFirst.mockResolvedValue({ id: ORG_ID });
    mockSelectChain([{ clerkMetadataHash: "stale-hash" }]);
    const insertChain = mockInsertChain();

    await processClerkOrganizationUpdated(baseEvent);
    expect(mocks.insert).toHaveBeenCalled();
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG_ID, planTier: "camp" }));
    expect(insertChain.onConflictDoUpdate).toHaveBeenCalled();
  });

  it("upserts when no existing org_config row", async () => {
    mocks.findFirst.mockResolvedValue({ id: ORG_ID });
    mockSelectChain([]);
    mockInsertChain();

    await processClerkOrganizationUpdated(baseEvent);
    expect(mocks.insert).toHaveBeenCalled();
  });

  it("hash is deterministic regardless of key order", async () => {
    // Both orderings of the same metadata should produce the same hash
    const metaA = { plan_tier: "camp", feature_flags: { meals_enabled: true } };
    const metaB = { feature_flags: { meals_enabled: true }, plan_tier: "camp" };
    const hashA = makeHash(metaA as Record<string, unknown>);
    const hashB = makeHash(metaB as Record<string, unknown>);
    expect(hashA).toBe(hashB);

    // Confirm dedup fires for eventB using hashA
    mocks.findFirst.mockResolvedValue({ id: ORG_ID });
    mockSelectChain([{ clerkMetadataHash: hashA }]);
    await processClerkOrganizationUpdated({ ...baseEvent, data: { id: CLERK_ORG_ID, public_metadata: metaB } });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("stores null plan_tier when not in metadata", async () => {
    mocks.findFirst.mockResolvedValue({ id: ORG_ID });
    mockSelectChain([]);
    const insertChain = mockInsertChain();

    await processClerkOrganizationUpdated({
      type: "organization.updated",
      data: { id: CLERK_ORG_ID, public_metadata: {} },
    });
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({ planTier: null }));
  });
});

describe("processClerkEvent", () => {
  it("routes organization.updated to the handler", async () => {
    mocks.findFirst.mockResolvedValue(undefined);
    await expect(processClerkEvent("organization.updated", baseEvent)).resolves.toBeUndefined();
    expect(mocks.findFirst).toHaveBeenCalled();
  });

  it("ignores unknown event types", async () => {
    await processClerkEvent("user.created", {});
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });
});
