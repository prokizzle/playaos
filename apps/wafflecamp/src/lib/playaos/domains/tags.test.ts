import {
  ApiClientError,
  type MemberTagAssignment,
  type MemberTagWithMemberCount,
  type PlayaOSClient,
} from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { buildTagsDomain } from "./tags";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

const tag: MemberTagWithMemberCount = {
  id: "tag-1",
  name: "VIP",
  description: null,
  color: "warning",
  orgId: "org-1",
  createdAt: null,
  memberCount: 2,
};

const assignment: MemberTagAssignment = {
  memberId: "member-1",
  tagId: "tag-1",
  tag: { id: "tag-1", name: "VIP", color: "warning" },
};

function fakeClient(client: Record<string, unknown>): () => PlayaOSClient {
  return () => client as unknown as PlayaOSClient;
}

interface LegacyResult {
  data: unknown;
  error: { message: string } | null;
}

function setupLegacyClient(results: Record<string, LegacyResult>) {
  const from = vi.fn((table: string) => {
    const result = Promise.resolve(results[table] ?? { data: [], error: null });
    if (table === "member_tags") return { select: () => ({ order: () => result }) };
    if (table === "profiles") return { select: () => ({ in: () => ({ order: () => result }) }) };
    return { select: () => result };
  });
  vi.mocked(createServiceClient).mockReturnValue({ from } as never);
  return from;
}

describe("tags domain — PlayaOS backend", () => {
  it("maps tag counts and assignment reads to the admin page shape", async () => {
    const listTags = vi.fn().mockResolvedValue([tag]);
    const listAssignments = vi.fn().mockResolvedValue([assignment]);
    const listMembers = vi.fn().mockResolvedValue({
      data: [
        { id: "member-1", name: "Alex Member", email: "alex@example.com", status: "active" },
        { id: "member-2", name: null, email: "unknown@example.com", status: "pending" },
      ],
      nextCursor: null,
      total: 2,
    });
    const domain = buildTagsDomain(
      fakeClient({ tags: { list: listTags, assignments: listAssignments }, members: { list: listMembers } }),
      "playaos",
    );

    await expect(domain.getAdminPageData()).resolves.toEqual({
      tags: [{ id: "tag-1", name: "VIP", description: null, color: "warning", memberCount: 2 }],
      members: [
        {
          id: "member-1",
          name: "Alex Member",
          email: "alex@example.com",
          status: "active",
          tags: [{ id: "tag-1", name: "VIP", color: "warning" }],
        },
        { id: "member-2", name: "Unknown", email: "unknown@example.com", status: "pending", tags: [] },
      ],
    });
    expect(listMembers).toHaveBeenCalledWith({ statuses: "active,pending", limit: 100, cursor: undefined });
  });

  it("paginates all active and pending profiles and sorts results like legacy page", async () => {
    const listTags = vi.fn().mockResolvedValue([
      { ...tag, id: "tag-z", name: "Zebra", color: null },
      { ...tag, id: "tag-a", name: "Apple", color: "unrecognized" },
    ]);
    const listAssignments = vi
      .fn()
      .mockResolvedValue([
        assignment,
        { ...assignment, memberId: "member-2", tag: { ...assignment.tag, color: null } },
      ]);
    const listMembers = vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ id: "member-2", name: "Zed", email: "zed@example.com", status: "pending" }],
        nextCursor: "next",
        total: 2,
      })
      .mockResolvedValueOnce({
        data: [{ id: "member-1", name: "Amy", email: "amy@example.com", status: "active" }],
        nextCursor: null,
        total: 2,
      });
    const domain = buildTagsDomain(
      fakeClient({ tags: { list: listTags, assignments: listAssignments }, members: { list: listMembers } }),
      "playaos",
    );

    const data = await domain.getAdminPageData();

    expect(data.tags.map(({ name, color }) => [name, color])).toEqual([
      ["Apple", "neutral"],
      ["Zebra", "neutral"],
    ]);
    expect(data.members.map(({ name }) => name)).toEqual(["Amy", "Zed"]);
    expect(listMembers).toHaveBeenNthCalledWith(2, { statuses: "active,pending", limit: 100, cursor: "next" });
  });
});

describe("tags domain — legacy backend", () => {
  it("keeps Supabase rows and assignment counts in the same admin-page shape", async () => {
    const from = setupLegacyClient({
      member_tags: {
        data: [
          {
            id: "tag-1",
            name: "VIP",
            description: null,
            color: "warning",
            member_tag_assignments: [{ count: 1 }],
          },
        ],
        error: null,
      },
      profiles: {
        data: [{ id: "member-1", name: null, email: "member@example.com", status: "active" }],
        error: null,
      },
      member_tag_assignments: {
        data: [{ user_id: "member-1", tag_id: "tag-1", tag: null }],
        error: null,
      },
    });
    const domain = buildTagsDomain(fakeClient({}), "legacy");

    await expect(domain.getAdminPageData()).resolves.toEqual({
      tags: [{ id: "tag-1", name: "VIP", description: null, color: "warning", memberCount: 1 }],
      members: [
        {
          id: "member-1",
          name: "Unknown",
          email: "member@example.com",
          status: "active",
          tags: [{ id: "tag-1", name: "Unknown", color: "neutral" }],
        },
      ],
    });
    expect(from).toHaveBeenCalledWith("member_tags");
    expect(from).toHaveBeenCalledWith("profiles");
    expect(from).toHaveBeenCalledWith("member_tag_assignments");
  });

  it.each([
    ["member_tags", "Failed to load member tags"],
    ["profiles", "Failed to load members"],
    ["member_tag_assignments", "Failed to load tag assignments"],
  ])("logs and reports errors from %s read", async (table, message) => {
    const error = { message: "database unavailable" };
    setupLegacyClient({ [table]: { data: null, error } });
    const domain = buildTagsDomain(fakeClient({}), "legacy");

    await expect(domain.getAdminPageData()).rejects.toThrow(`${message}: database unavailable`);
    expect(logError).toHaveBeenCalledWith(error, expect.objectContaining({ action: expect.any(String) }));
  });
});

describe("tag mutations", () => {
  it("maps API conflicts to existing duplicate messages and binds assignment actor to token", async () => {
    const create = vi.fn().mockRejectedValue(new ApiClientError(409, "CONFLICT", "duplicate"));
    const assign = vi.fn().mockRejectedValue(new ApiClientError(409, "CONFLICT", "duplicate"));
    const domain = buildTagsDomain(() => ({ tags: { create, assign } }) as unknown as PlayaOSClient, "playaos");
    await expect(domain.create({ name: "test", description: null, color: "neutral" })).resolves.toEqual({
      error: "A tag with this name already exists",
    });
    await expect(domain.assign("member-1", "tag-1", "legacy-admin")).resolves.toEqual({
      error: "Member already has this tag",
    });
    expect(assign).toHaveBeenCalledWith("member-1", "tag-1");
  });

  it("forwards edits, deletions and assignment removal without database access", async () => {
    const update = vi.fn().mockResolvedValue({});
    const remove = vi.fn().mockResolvedValue({});
    const deleteTag = vi.fn().mockResolvedValue({});
    const domain = buildTagsDomain(
      () => ({ tags: { update, remove, delete: deleteTag } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const input = { name: "new name", description: null, color: "neutral" as const };
    await expect(domain.update("tag-1", input)).resolves.toEqual({});
    await expect(domain.delete("tag-1")).resolves.toEqual({});
    await expect(domain.remove("member-1", "tag-1")).resolves.toEqual({});
    expect(update).toHaveBeenCalledWith("tag-1", input);
    expect(deleteTag).toHaveBeenCalledWith("tag-1");
    expect(remove).toHaveBeenCalledWith("member-1", "tag-1");
  });
});
