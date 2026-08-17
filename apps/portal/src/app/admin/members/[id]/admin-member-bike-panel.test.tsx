import { describe, expect, it, vi } from "vitest";

const { mockGetActiveCampYear, mockGetCampYear, mockAction } = vi.hoisted(() => ({
  mockGetActiveCampYear: vi.fn(),
  mockGetCampYear: vi.fn(),
  mockAction: vi.fn(),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: mockGetActiveCampYear }));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({ getCampYear: mockGetCampYear }));
vi.mock("../actions", () => ({ setBikeInterest: mockAction }));

vi.mock("./bike-interest-toggle", () => ({
  BikeInterestToggle: ({
    memberId,
    wantsBikeRental,
    bikeTypePreference,
  }: {
    memberId: string;
    wantsBikeRental: boolean;
    bikeTypePreference: string | null;
  }) => (
    <div
      data-member-id={memberId}
      data-wants-bike-rental={String(wantsBikeRental)}
      data-bike-type-preference={String(bikeTypePreference)}
    />
  ),
}));

import { AdminMemberBikePanel } from "./admin-member-bike-panel";

describe("AdminMemberBikePanel", () => {
  it("passes the active year's camp-year values to the toggle", async () => {
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockGetCampYear.mockResolvedValue({ wantsBikeRental: true, bikeTypePreference: "pedal" });

    const tree = await AdminMemberBikePanel({ memberId: "member-1", orgId: "org-1" });
    const html = JSON.stringify(tree);

    expect(mockGetCampYear).toHaveBeenCalledWith("member-1", 2026, "org-1");
    expect(html).toContain("member-1");
    expect(html).toContain("true");
    expect(html).toContain("pedal");
  });

  it("defaults to false/null when the member has no camp-year row yet", async () => {
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockGetCampYear.mockResolvedValue(undefined);

    const tree = await AdminMemberBikePanel({ memberId: "member-2", orgId: "org-1" });
    const html = JSON.stringify(tree);

    expect(html).toContain("false");
    expect(html).toContain("null");
  });

  it("sanitizes an unexpected stored bikeTypePreference value to null instead of passing it through", async () => {
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockGetCampYear.mockResolvedValue({ wantsBikeRental: true, bikeTypePreference: "moped" });

    const tree = await AdminMemberBikePanel({ memberId: "member-3", orgId: "org-1" });
    const html = JSON.stringify(tree);

    expect(html).not.toContain("moped");
    expect(html).toContain("null");
  });
});
