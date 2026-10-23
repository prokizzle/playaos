import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { adminMemberTags: vi.fn() } }));

const mockRequireAdminProfile = vi.fn();
vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(),
}));

import { AuthError, ForbiddenError } from "@/lib/errors/errors";

import { assignTag, createTag, deleteTag, removeTag, updateTag } from "./actions";

async function setupAuth() {
  const { requireAuth } = await import("@/lib/errors/helpers");
  vi.mocked(requireAuth).mockResolvedValue({ id: "admin-1" } as never);
  mockRequireAdminProfile.mockResolvedValue(undefined);
}

function buildClient(mocks: {
  member_tags?: {
    insert?: { error: { code?: string; message: string } | null };
    update?: { error: { message: string } | null };
    delete?: { error: { message: string } | null };
  };
  member_tag_assignments?: {
    insert?: { error: { code?: string; message: string } | null };
    delete?: { error: { message: string } | null };
  };
}) {
  const mt = mocks.member_tags ?? {};
  const ma = mocks.member_tag_assignments ?? {};

  return {
    from: vi.fn((table: string) => {
      if (table === "member_tags") {
        return {
          insert: vi.fn().mockResolvedValue(mt.insert ?? { error: null }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(mt.update ?? { error: null }),
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(mt.delete ?? { error: null }),
          }),
        };
      }
      if (table === "member_tag_assignments") {
        const secondEq = vi.fn().mockResolvedValue(ma.delete ?? { error: null });
        const firstEq = vi.fn().mockReturnValue({ eq: secondEq });
        return {
          insert: vi.fn().mockResolvedValue(ma.insert ?? { error: null }),
          delete: vi.fn().mockReturnValue({ eq: firstEq }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
  };
}

describe("member-tags mutations (supabase paths)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await setupAuth();
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(buildClient({}) as never);
  });

  it("createTag succeeds and invalidates", async () => {
    const { invalidate } = await import("@/lib/cache");
    const fd = new FormData();
    fd.set("name", "VIP");
    fd.set("description", "desc");
    fd.set("color", "success");
    await expect(createTag(fd)).resolves.toEqual({});
    expect(invalidate.adminMemberTags).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin-1");
  });

  it("createTag returns friendly error on unique violation", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tags: { insert: { error: { code: "23505", message: "dup" } } },
      }) as never,
    );
    const fd = new FormData();
    fd.set("name", "VIP");
    fd.set("description", "");
    fd.set("color", "neutral");
    await expect(createTag(fd)).resolves.toEqual({ error: "A tag with this name already exists" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("createTag returns message on other insert errors", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tags: { insert: { error: { message: "nope" } } },
      }) as never,
    );
    const fd = new FormData();
    fd.set("name", "VIP");
    fd.set("description", "");
    fd.set("color", "neutral");
    await expect(createTag(fd)).resolves.toEqual({ error: "nope" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("updateTag succeeds and invalidates", async () => {
    const { invalidate } = await import("@/lib/cache");
    const fd = new FormData();
    fd.set("name", "Renamed");
    fd.set("description", "");
    fd.set("color", "warning");
    await expect(updateTag("tid", fd)).resolves.toEqual({});
    expect(invalidate.adminMemberTags).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin-1");
  });

  it("updateTag returns error on failure", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tags: { update: { error: { message: "fail" } } },
      }) as never,
    );
    const fd = new FormData();
    fd.set("name", "x");
    fd.set("description", "");
    fd.set("color", "neutral");
    await expect(updateTag("tid", fd)).resolves.toEqual({ error: "fail" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("deleteTag succeeds and invalidates", async () => {
    const { invalidate } = await import("@/lib/cache");
    await expect(deleteTag("tid")).resolves.toEqual({});
    expect(invalidate.adminMemberTags).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin-1");
  });

  it("deleteTag returns error on failure", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tags: { delete: { error: { message: "no" } } },
      }) as never,
    );
    await expect(deleteTag("tid")).resolves.toEqual({ error: "no" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("assignTag succeeds, sets assigned_by from session, and invalidates", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    const assignmentInsert = vi.fn().mockResolvedValue({ error: null });
    const secondEq = vi.fn().mockResolvedValue({ error: null });
    const firstEq = vi.fn().mockReturnValue({ eq: secondEq });
    vi.mocked(createServiceClient).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "member_tags") {
          return {
            insert: vi.fn().mockResolvedValue({ error: null }),
            update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
            delete: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          };
        }
        if (table === "member_tag_assignments") {
          return {
            insert: assignmentInsert,
            delete: vi.fn().mockReturnValue({ eq: firstEq }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      }),
    } as never);

    await expect(assignTag("uid", "tid")).resolves.toEqual({});
    expect(assignmentInsert).toHaveBeenCalledWith({
      user_id: "uid",
      tag_id: "tid",
      assigned_by: "admin-1",
    });
    expect(invalidate.adminMemberTags).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin-1");
  });

  it("assignTag handles duplicate assignment", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tag_assignments: { insert: { error: { code: "23505", message: "dup" } } },
      }) as never,
    );
    await expect(assignTag("uid", "tid")).resolves.toEqual({ error: "Member already has this tag" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("assignTag returns message on other insert errors", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tag_assignments: { insert: { error: { message: "bad" } } },
      }) as never,
    );
    await expect(assignTag("uid", "tid")).resolves.toEqual({ error: "bad" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("removeTag succeeds and invalidates", async () => {
    const { invalidate } = await import("@/lib/cache");
    await expect(removeTag("uid", "tid")).resolves.toEqual({});
    expect(invalidate.adminMemberTags).toHaveBeenCalledOnce();
    expect(mockRequireAdminProfile).toHaveBeenCalledWith(expect.anything(), "admin-1");
  });

  it("removeTag returns error on failure", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValue(
      buildClient({
        member_tag_assignments: { delete: { error: { message: "n" } } },
      }) as never,
    );
    await expect(removeTag("uid", "tid")).resolves.toEqual({ error: "n" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("createTag returns not authenticated when requireAuth rejects", async () => {
    const { invalidate } = await import("@/lib/cache");
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValueOnce(new AuthError());
    const fd = new FormData();
    fd.set("name", "VIP");
    fd.set("description", "");
    fd.set("color", "neutral");
    await expect(createTag(fd)).resolves.toEqual({ error: "Not authenticated" });
    expect(mockRequireAdminProfile).not.toHaveBeenCalled();
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });

  it("createTag returns admin required when requireAdminProfile rejects", async () => {
    const { invalidate } = await import("@/lib/cache");
    mockRequireAdminProfile.mockRejectedValueOnce(new ForbiddenError());
    const fd = new FormData();
    fd.set("name", "VIP");
    fd.set("description", "");
    fd.set("color", "neutral");
    await expect(createTag(fd)).resolves.toEqual({ error: "Admin access required" });
    expect(invalidate.adminMemberTags).not.toHaveBeenCalled();
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const { requireAdminProfile } = await import("@/lib/queries/profiles");
    const { createServiceClient } = await import("@/lib/supabase/server");
    const { buildTagsDomain } = await import("@/lib/playaos/domains/tags");
    const user = await requireAuth();
    await requireAdminProfile(createServiceClient(), user.id);
    return {
      tags: buildTagsDomain(() => {
        throw new Error("Unexpected API call");
      }, "legacy"),
      session: { getCurrentMember: async () => ({ id: user.id }) },
    };
  },
}));
