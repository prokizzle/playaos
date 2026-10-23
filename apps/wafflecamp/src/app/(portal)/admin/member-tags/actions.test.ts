import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { adminMemberTags: vi.fn() } }));

const mockRequireAdminProfile = vi.fn();
vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

import { AuthError } from "@/lib/errors/errors";

import { assignTag, createTag, deleteTag, removeTag, updateTag } from "./actions";

describe("member-tags admin actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("when requireAuth throws", () => {
    it.each([
      [
        "createTag",
        async () => {
          const fd = new FormData();
          fd.set("name", "test-tag");
          fd.set("description", "");
          fd.set("color", "neutral");
          return createTag(fd);
        },
      ],
      [
        "updateTag",
        async () => {
          const fd = new FormData();
          fd.set("name", "x");
          fd.set("description", "");
          fd.set("color", "neutral");
          return updateTag("tag-1", fd);
        },
      ],
      ["deleteTag", async () => deleteTag("tag-1")],
      ["assignTag", async () => assignTag("user-1", "tag-1")],
      ["removeTag", async () => removeTag("user-1", "tag-1")],
    ])("does not call requireAdminProfile for %s", async (_label, invoke) => {
      const { requireAuth } = await import("@/lib/errors/helpers");
      vi.mocked(requireAuth).mockRejectedValue(new AuthError());

      await expect(invoke()).resolves.toEqual({ error: "Not authenticated" });
      expect(mockRequireAdminProfile).not.toHaveBeenCalled();
    });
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
