import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockInsert,
  mockUpdate,
  mockDelete,
  mockSelect,
  mockValues,
  mockSet,
  mockWhere,
  mockSelectLimit,
  mockInvalidateAdminMemberTags,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
  mockSelect: vi.fn(),
  mockValues: vi.fn(),
  mockSet: vi.fn(),
  mockWhere: vi.fn(),
  mockSelectLimit: vi.fn(),
  mockInvalidateAdminMemberTags: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  // Match the repo auth-test pattern — mock both to prevent fall-through
  // to the real helper if a future code path adds requireOrgContext.
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminMemberTags: mockInvalidateAdminMemberTags },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    select: mockSelect,
  },
}));

vi.mock("@playa-os/portal-infra/db/errors", async (importOriginal) => ({
  // Partial: the error boundary also reads isLockConflict from this module.
  ...(await importOriginal<typeof import("@playa-os/portal-infra/db/errors")>()),

  isUniqueViolation: (error: unknown) => error instanceof Error && error.message === "unique",
}));

const { createTag, updateTag, deleteTag, assignTag, removeTag } = await import("./actions");

function tagForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("name", "Core Crew");
  formData.set("description", "Leads");
  formData.set("color", "primary");
  for (const [key, value] of Object.entries(overrides ?? {})) {
    formData.set(key, value);
  }
  return formData;
}

function emptyTagForm() {
  const formData = new FormData();
  formData.set("name", "");
  formData.set("color", "primary");
  return formData;
}

describe("member tag actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockValues.mockResolvedValue(undefined);
    mockSet.mockReturnValue({ where: mockWhere });
    mockWhere.mockResolvedValue(undefined);
    mockInsert.mockReturnValue({ values: mockValues });
    mockUpdate.mockReturnValue({ set: mockSet });
    mockDelete.mockReturnValue({ where: mockWhere });
    // Default: tag + member lookups in assignTag find the row.
    mockSelectLimit.mockResolvedValue([{ id: "ok" }]);
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: mockSelectLimit }),
      }),
    });
  });

  it("requires admin context before creating a tag", async () => {
    await createTag(tagForm());

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockInsert).toHaveBeenCalledTimes(1);
  });

  it("validates tag form data with Zod", async () => {
    const result = await createTag(emptyTagForm());

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockInvalidateAdminMemberTags).not.toHaveBeenCalled();
  });

  it("maps duplicate tag names to a conflict result", async () => {
    mockValues.mockRejectedValueOnce(new Error("unique"));

    const result = await createTag(tagForm());

    expect(result).toEqual({ success: false, error: "A tag with this name already exists", code: "CONFLICT" });
    expect(mockInvalidateAdminMemberTags).not.toHaveBeenCalled();
  });

  it("creates tags with org scope and invalidates the member-tags cache", async () => {
    const result = await createTag(tagForm({ description: "" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockValues).toHaveBeenCalledWith({
      name: "Core Crew",
      description: null,
      color: "primary",
      orgId: "org-1",
    });
    expect(mockInvalidateAdminMemberTags).toHaveBeenCalledTimes(1);
  });

  it("updates a tag through the admin-gated action", async () => {
    const result = await updateTag("11111111-1111-4111-8111-111111111111", tagForm({ color: "warning" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ name: "Core Crew", description: "Leads", color: "warning" });
    expect(mockWhere).toHaveBeenCalledTimes(1);
  });

  it("deletes a tag with org scope", async () => {
    const result = await deleteTag("11111111-1111-4111-8111-111111111111");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockWhere).toHaveBeenCalledTimes(1);
  });

  it("assigns a tag with org scope and assignedBy metadata", async () => {
    const result = await assignTag("22222222-2222-4222-8222-222222222222", "11111111-1111-4111-8111-111111111111");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockValues).toHaveBeenCalledWith({
      userId: "22222222-2222-4222-8222-222222222222",
      tagId: "11111111-1111-4111-8111-111111111111",
      assignedBy: "admin-1",
      orgId: "org-1",
    });
  });

  it("maps duplicate assignments to a conflict result", async () => {
    mockValues.mockRejectedValueOnce(new Error("unique"));

    const result = await assignTag("22222222-2222-4222-8222-222222222222", "11111111-1111-4111-8111-111111111111");

    expect(result).toEqual({ success: false, error: "Member already has this tag", code: "CONFLICT" });
  });

  it("returns NOT_FOUND when the tag belongs to a different org", async () => {
    // Tag lookup empty → cross-org tagId rejected before insert.
    mockSelectLimit.mockResolvedValueOnce([]);
    const result = await assignTag("22222222-2222-4222-8222-222222222222", "11111111-1111-4111-8111-111111111111");
    expect(result).toMatchObject({ success: false, code: "NOT_FOUND", error: "Tag not found" });
    // NotFoundError formats as "<resource> not found"; the action passes just "Tag".
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND when the member belongs to a different org", async () => {
    // First lookup (tag) finds a row; second (member) empty → reject.
    mockSelectLimit.mockResolvedValueOnce([{ id: "tag-1" }]).mockResolvedValueOnce([]);
    const result = await assignTag("22222222-2222-4222-8222-222222222222", "11111111-1111-4111-8111-111111111111");
    expect(result).toMatchObject({ success: false, code: "NOT_FOUND", error: "Member not found" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("removes a tag assignment through the admin-gated action", async () => {
    const result = await removeTag("22222222-2222-4222-8222-222222222222", "11111111-1111-4111-8111-111111111111");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockWhere).toHaveBeenCalledTimes(1);
  });
});
