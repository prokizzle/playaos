import { describe, expect, it, vi } from "vitest";

const { mockGetActiveYear, mockSelect, mockAction } = vi.hoisted(() => ({
  mockGetActiveYear: vi.fn(),
  mockSelect: vi.fn(),
  mockAction: vi.fn(),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));

vi.mock("@playa-os/db/schema", () => ({
  shelterAssignments: { shelterId: {}, orgId: {}, userId: {}, status: {}, createdAt: {} },
  shelters: { id: {}, name: {}, shelterType: {}, orgId: {}, year: {} },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: mockSelect },
}));

vi.mock("../../shelters/actions", () => ({ transferShelterOwnership: mockAction }));

vi.mock("./make-owner-button", () => ({
  MakeOwnerButton: ({ shelterId, memberId }: { shelterId: string; memberId: string }) => (
    <button type="button" data-shelter-id={shelterId} data-member-id={memberId}>
      Make Owner
    </button>
  ),
}));

import { AdminMemberShelterPanel } from "./admin-member-shelter-panel";

function queueSelect(rows: unknown[]) {
  mockSelect.mockReturnValue({
    from: () => ({
      innerJoin: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => Promise.resolve(rows),
          }),
        }),
      }),
    }),
  });
}

describe("AdminMemberShelterPanel", () => {
  it("renders nothing when there is no active camp year", async () => {
    mockGetActiveYear.mockResolvedValue(null);

    const tree = await AdminMemberShelterPanel({ memberId: "member-1", orgId: "org-1" });

    expect(tree).toBeNull();
  });

  it("renders nothing when the member has no confirmed shelter assignment", async () => {
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    queueSelect([]);

    const tree = await AdminMemberShelterPanel({ memberId: "member-1", orgId: "org-1" });

    expect(tree).toBeNull();
  });

  it("shows the Owner badge and no Make Owner button when the member is already the owner", async () => {
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    queueSelect([
      { shelterId: "shelter-1", shelterName: "Camp RV", shelterType: "rv", isOwner: true, status: "confirmed" },
    ]);

    const tree = await AdminMemberShelterPanel({ memberId: "member-1", orgId: "org-1" });
    const html = JSON.stringify(tree);

    expect(html).toContain("Owner");
    expect(html).toContain("Camp RV");
    // No MakeOwnerButton element in the tree at all when already the owner.
    expect(html).not.toContain("shelterId");
  });

  it("shows a Make Owner button when the member is a confirmed non-owner", async () => {
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    queueSelect([
      { shelterId: "shelter-1", shelterName: "Camp Tent", shelterType: "tent", isOwner: false, status: "confirmed" },
    ]);

    const tree = await AdminMemberShelterPanel({ memberId: "member-1", orgId: "org-1" });
    const html = JSON.stringify(tree);

    // The mocked MakeOwnerButton element isn't actually rendered here (the
    // server component's own tree is inspected directly, not via
    // react-dom) — assert on the props it was wired with instead of its
    // (unevaluated) child output.
    expect(html).toContain("Camp Tent");
    expect(html).toContain("shelter-1");
    expect(html).toContain("member-1");
  });
});
