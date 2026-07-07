import { beforeEach, describe, expect, it, vi } from "vitest";

interface ExistingVoteRow {
  id: string;
  value: 1 | -1;
}

interface InsertedVoteRow {
  id: string;
}

interface RecordValue {
  [key: string]: unknown;
}

const existingVoteRows = vi.hoisted(() => [] as ExistingVoteRow[]);
const insertedVoteRows = vi.hoisted(() => [] as InsertedVoteRow[]);
const insertValues = vi.hoisted(() => [] as unknown[]);
const conflictOptions = vi.hoisted(() => [] as unknown[]);
const updateSets = vi.hoisted(() => [] as unknown[]);
const lockModes = vi.hoisted(() => [] as unknown[]);
const transactionStarted = vi.hoisted(() => vi.fn());

vi.mock("../client", () => {
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: () => selectChain,
    for: (mode: unknown) => {
      lockModes.push(mode);
      return Promise.resolve(existingVoteRows);
    },
  };

  const insertChain = {
    values: (value: unknown) => {
      insertValues.push(value);
      return insertChain;
    },
    onConflictDoNothing: (options: unknown) => {
      conflictOptions.push(options);
      return insertChain;
    },
    returning: () => Promise.resolve(insertedVoteRows),
  };

  const updateChain = {
    set: (value: unknown) => {
      updateSets.push(value);
      return {
        where: () => Promise.resolve(undefined),
      };
    },
  };

  const mockTx = {
    select: () => selectChain,
    insert: () => insertChain,
    update: () => updateChain,
  };

  return {
    dbAdmin: {
      transaction: (fn: (tx: typeof mockTx) => unknown) => {
        transactionStarted();
        return fn(mockTx);
      },
    },
  };
});

import { voteOnCatalogItem } from "./packing-catalog";

const SUPABASE_USER_ID = "11111111-1111-4111-8111-111111111111";
const CATALOG_ITEM_ID = "22222222-2222-4222-8222-222222222222";

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null;
}

function getScoreDelta(setPayload: unknown): number | null {
  if (!isRecord(setPayload) || !isRecord(setPayload.voteScore)) return null;
  const chunks = setPayload.voteScore.queryChunks;
  if (!Array.isArray(chunks)) return null;
  // Drizzle's sql template literal wraps param values in objects (e.g. { value: 1 }),
  // but mock-driven tests may also inject raw numbers. Handle both shapes.
  const found =
    chunks.find((chunk): chunk is number => typeof chunk === "number") ??
    chunks.reduce<number | null>((acc, chunk) => {
      if (acc !== null) return acc;
      if (isRecord(chunk) && typeof chunk.value === "number") return chunk.value;
      return null;
    }, null);
  return found;
}

function expectOnlyScoreUpdate(delta: number): void {
  expect(updateSets).toHaveLength(1);
  expect(getScoreDelta(updateSets[0])).toBe(delta);
}

beforeEach(() => {
  existingVoteRows.length = 0;
  insertedVoteRows.length = 0;
  insertValues.length = 0;
  conflictOptions.length = 0;
  updateSets.length = 0;
  lockModes.length = 0;
  vi.clearAllMocks();
});

describe("voteOnCatalogItem", () => {
  it("inserts a new upvote and increments the catalog item's score", async () => {
    insertedVoteRows.push({ id: "vote-1" });

    await voteOnCatalogItem(SUPABASE_USER_ID, CATALOG_ITEM_ID, 1);

    expect(transactionStarted).toHaveBeenCalledOnce();
    expect(lockModes).toEqual(["update"]);
    expect(insertValues[0]).toMatchObject({
      catalogItemId: CATALOG_ITEM_ID,
      supabaseUserId: SUPABASE_USER_ID,
      value: 1,
    });
    expectOnlyScoreUpdate(1);
  });

  it("inserts a new downvote and decrements the catalog item's score", async () => {
    insertedVoteRows.push({ id: "vote-1" });

    await voteOnCatalogItem(SUPABASE_USER_ID, CATALOG_ITEM_ID, -1);

    expect(insertValues[0]).toMatchObject({
      catalogItemId: CATALOG_ITEM_ID,
      supabaseUserId: SUPABASE_USER_ID,
      value: -1,
    });
    expectOnlyScoreUpdate(-1);
  });

  it("flips an existing upvote to a downvote with a -2 score delta", async () => {
    existingVoteRows.push({ id: "vote-1", value: 1 });

    await voteOnCatalogItem(SUPABASE_USER_ID, CATALOG_ITEM_ID, -1);

    expect(insertValues).toHaveLength(0);
    expect(updateSets).toHaveLength(2);
    expect(updateSets[0]).toMatchObject({ value: -1 });
    expect(getScoreDelta(updateSets[1])).toBe(-2);
  });

  it("flips an existing downvote to an upvote with a +2 score delta", async () => {
    existingVoteRows.push({ id: "vote-1", value: -1 });

    await voteOnCatalogItem(SUPABASE_USER_ID, CATALOG_ITEM_ID, 1);

    expect(insertValues).toHaveLength(0);
    expect(updateSets).toHaveLength(2);
    expect(updateSets[0]).toMatchObject({ value: 1 });
    expect(getScoreDelta(updateSets[1])).toBe(2);
  });

  it("leaves score and vote rows untouched when the same vote is repeated", async () => {
    existingVoteRows.push({ id: "vote-1", value: 1 });

    await voteOnCatalogItem(SUPABASE_USER_ID, CATALOG_ITEM_ID, 1);

    expect(insertValues).toHaveLength(0);
    expect(updateSets).toHaveLength(0);
  });

  it("does not change the score when a concurrent insert already won the vote conflict", async () => {
    await voteOnCatalogItem(SUPABASE_USER_ID, CATALOG_ITEM_ID, 1);

    expect(insertValues[0]).toMatchObject({
      catalogItemId: CATALOG_ITEM_ID,
      supabaseUserId: SUPABASE_USER_ID,
      value: 1,
    });
    expect(conflictOptions).toHaveLength(1);
    expect(conflictOptions[0]).toHaveProperty("target");
    expect(updateSets).toHaveLength(0);
  });
});
