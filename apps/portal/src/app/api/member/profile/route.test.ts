// @vitest-environment node
/** PATCH /api/member/profile refuses non-canonical dates before any write. */
import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  upsertCampYear: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: m.getAuthenticatedUser,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json({ data }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { update: m.update } }));
vi.mock("@playa-os/db/queries", () => ({ formatAdminTeamLabel: vi.fn(), getAdminTeamNamesByProfile: vi.fn() }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2026) }));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  getCampYear: vi.fn(),
  getYearsAttended: vi.fn(),
  upsertCampYear: m.upsertCampYear,
}));

const { PATCH } = await import("./route");

function patch(body: unknown): Promise<Response> {
  const request = new Request("https://camp.playaos.app/api/member/profile", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(request as unknown as NextRequest);
}

beforeEach(() => {
  m.getAuthenticatedUser.mockReset().mockResolvedValue({ user: { id: "member-1", orgId: "org-1" }, error: null });
  m.upsertCampYear.mockReset();
  m.update.mockReset();
});

describe("PATCH /api/member/profile date validation", () => {
  it.each([
    ["arrivalDate", "2026-9-30"],
    ["departureDate", "2026-02-31"],
    ["buildArrivalDate", "08/20/2026"],
    ["burnerBusArrivalDate", "2026-8-22"],
  ])("refuses a non-canonical %s with 400 and writes nothing", async (field, value) => {
    // Act
    const response = await patch({ [field]: value });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Use a date in YYYY-MM-DD form" });
    expect(m.upsertCampYear).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });

  it("refuses an inverted pair sent together with 400 and writes nothing (playa-0i3qp.11.2.36)", async () => {
    const response = await patch({ arrivalDate: "2026-09-01", departureDate: "2026-08-25" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Arrival date must be on or before departure date" });
    expect(m.upsertCampYear).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });
});
