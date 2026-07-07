import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockOnConflictDoUpdate, mockValues, mockInsert } = vi.hoisted(() => {
  const mockOnConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
  const mockValues = vi.fn().mockReturnValue({ onConflictDoUpdate: mockOnConflictDoUpdate });
  const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
  return { mockOnConflictDoUpdate, mockValues, mockInsert };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { insert: mockInsert },
}));

vi.mock("@playa-os/portal-auth/context", () => {
  const ctx = { orgId: "org-1", profileId: "user-1", role: "admin" };
  return {
    requireAdminContext: vi.fn().mockResolvedValue(ctx),
    requireOrgContext: vi.fn().mockResolvedValue(ctx),
  };
});

// Schema module intentionally NOT mocked — its drizzle pgTable refs are
// import-safe and a partial mock breaks the transitive relations.ts load
// chain (would complain about missing oauthClients etc.).

import { getTemplateVariables, saveEmailTemplate } from "./actions";

describe("saveEmailTemplate", () => {
  beforeEach(() => {
    mockInsert.mockClear();
    mockValues.mockClear();
    mockOnConflictDoUpdate.mockClear();
  });

  it("upserts email template by key", async () => {
    const body = { type: "doc", content: [] };
    const result = await saveEmailTemplate("member_approved", "Welcome!", body);
    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ templateKey: "member_approved", subject: "Welcome!", orgId: "org-1" }),
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalled();
  });

  it("rejects unknown template keys with a validation error (no DB write)", async () => {
    const result = await saveEmailTemplate("totally_made_up", "Hi", { type: "doc", content: [] });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
    }
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("coerces null bodyRich to an empty Tiptap doc (DB column is jsonb NOT NULL)", async () => {
    const result = await saveEmailTemplate("member_approved", "Welcome!", null);
    expect(result.success).toBe(true);
    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ bodyRich: { type: "doc", content: [] } }));
  });
});

describe("getTemplateVariables", () => {
  it("returns variables for known template keys", async () => {
    const vars = await getTemplateVariables("member_approved");
    expect(vars).toContain("member_name");
    expect(vars).toContain("camp_name");
  });

  it("returns empty array for unknown template keys", async () => {
    const vars = await getTemplateVariables("unknown_template");
    expect(vars).toEqual([]);
  });
});
