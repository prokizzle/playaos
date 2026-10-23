import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockLogError = vi.fn();
const mockLogWarning = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

import { cleanupProfileForeignKeys } from "./profile-cleanup";

function buildClient(deleteError: unknown = null, updateError: unknown = null): SupabaseClient {
  const deleteIn = vi.fn().mockResolvedValue({ error: deleteError });
  const deleteFn = vi.fn().mockReturnValue({ in: deleteIn });

  const updateIn = vi.fn().mockResolvedValue({ error: updateError });
  const updateFn = vi.fn().mockReturnValue({ in: updateIn });

  const from = vi.fn().mockReturnValue({
    delete: deleteFn,
    update: updateFn,
  });

  return { from } as unknown as SupabaseClient;
}

describe("cleanupProfileForeignKeys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("completes without errors when all operations succeed", async () => {
    const client = buildClient(null, null);

    await expect(cleanupProfileForeignKeys(client, ["user-1"], "testContext")).resolves.toBeUndefined();
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("logs error for failed delete operations but does not throw", async () => {
    const dbError = new Error("delete failed");
    const client = buildClient(dbError, null);

    await expect(cleanupProfileForeignKeys(client, ["user-1"], "deleteTest")).resolves.toBeUndefined();

    expect(mockLogError).toHaveBeenCalledWith(dbError, expect.objectContaining({ action: "deleteTest.fkCleanup" }));
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("warns (not errors) when a referenced table is missing from the schema cache (PGRST205)", async () => {
    // Schema drift: a stale FK entry or a preview branch behind on migrations. There are no
    // rows to clean up, so this is a benign no-op — must not page Sentry (logError).
    const missingTable = {
      code: "PGRST205",
      message: "Could not find the table 'public.tasks' in the schema cache",
    };
    const client = buildClient(missingTable, null);

    await expect(cleanupProfileForeignKeys(client, ["user-1"], "deleteTest")).resolves.toBeUndefined();

    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("Skipped FK cleanup"),
      expect.objectContaining({ action: "deleteTest.fkCleanup" }),
    );
  });

  it("warns (not errors) when a referenced column is undefined (42703)", async () => {
    const missingColumn = { code: "42703", message: 'column "completed_by" does not exist' };
    const client = buildClient(null, missingColumn);

    await expect(cleanupProfileForeignKeys(client, ["user-1"], "updateTest")).resolves.toBeUndefined();

    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("Skipped FK cleanup"),
      expect.objectContaining({ action: "updateTest.fkCleanup" }),
    );
  });

  it("logs error for failed update (nullify) operations but does not throw", async () => {
    const dbError = new Error("update failed");
    const client = buildClient(null, dbError);

    await expect(cleanupProfileForeignKeys(client, ["user-1"], "updateTest")).resolves.toBeUndefined();

    expect(mockLogError).toHaveBeenCalledWith(dbError, expect.objectContaining({ action: "updateTest.fkCleanup" }));
  });

  it("processes multiple profile IDs", async () => {
    const client = buildClient(null, null);

    await cleanupProfileForeignKeys(client, ["user-1", "user-2", "user-3"], "bulkTest");

    expect(mockLogError).not.toHaveBeenCalled();
  });
});
