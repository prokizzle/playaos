import { describe, expect, it, vi } from "vitest";

const { mockOnConflictDoUpdate, mockValues, mockInsert } = vi.hoisted(() => {
  const mockOnConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
  const mockValues = vi.fn().mockReturnValue({ onConflictDoUpdate: mockOnConflictDoUpdate });
  const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
  return { mockOnConflictDoUpdate, mockValues, mockInsert };
});

vi.mock("@/lib/drizzle", () => ({
  db: { insert: mockInsert },
}));

vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "user-1" }),
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  emailTemplates: Symbol("emailTemplates"),
}));

import { getTemplateVariables, saveEmailTemplate } from "./actions";

describe("saveEmailTemplate", () => {
  it("upserts email template by key", async () => {
    const body = { type: "doc", content: [] };
    await saveEmailTemplate("member_approved", "Welcome!", body);
    expect(mockInsert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ templateKey: "member_approved", subject: "Welcome!", orgId: "org-1" }),
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalled();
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
