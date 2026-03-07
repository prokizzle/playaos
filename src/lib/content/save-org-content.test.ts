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

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "user-1" }),
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  orgContent: Symbol("orgContent"),
}));

import { saveOrgContent } from "./save-org-content";

describe("saveOrgContent", () => {
  it("upserts org content by key", async () => {
    await saveOrgContent("hero_title", { valueText: "Welcome to our camp" });
    expect(mockInsert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ key: "hero_title", valueText: "Welcome to our camp", orgId: "org-1" }),
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalled();
  });

  it("handles rich content (jsonb)", async () => {
    const richContent = { type: "doc", content: [{ type: "paragraph" }] };
    await saveOrgContent("about_body", { valueRich: richContent });
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ key: "about_body", valueRich: richContent }),
    );
  });
});
