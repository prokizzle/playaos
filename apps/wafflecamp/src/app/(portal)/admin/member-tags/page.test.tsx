import type { ReactElement } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminMemberTagsPageData: vi.fn(),
}));

vi.mock("./data", () => ({
  getAdminMemberTagsPageData: mocks.getAdminMemberTagsPageData,
}));

vi.mock("./actions", () => ({
  assignTag: vi.fn(),
  createTag: vi.fn(),
  deleteTag: vi.fn(),
  removeTag: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("./member-tags-manager", () => ({
  MemberTagsManager: vi.fn(() => null),
}));

import AdminMemberTagsPage from "./page";

describe("AdminMemberTagsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAdminMemberTagsPageData.mockResolvedValue({
      tags: [
        {
          id: "t1",
          name: "VIP",
          description: null,
          color: "neutral",
          memberCount: 2,
        },
      ],
      members: [{ id: "p1", name: "Ada", email: "a@test.com", status: "active", tags: [] }],
    });
  });

  it("passes loaded tags and members to the manager", async () => {
    const tree = (await AdminMemberTagsPage()) as ReactElement<{ children?: unknown }>;
    const pageChildren = tree.props.children;
    const managerEl = Array.isArray(pageChildren) ? pageChildren[1] : pageChildren;
    const props = (managerEl as ReactElement<{ tags: unknown; members: unknown }>).props;

    expect(props.tags).toEqual([
      {
        id: "t1",
        name: "VIP",
        description: null,
        color: "neutral",
        memberCount: 2,
      },
    ]);
    expect(props.members).toEqual([{ id: "p1", name: "Ada", email: "a@test.com", status: "active", tags: [] }]);
  });
});
