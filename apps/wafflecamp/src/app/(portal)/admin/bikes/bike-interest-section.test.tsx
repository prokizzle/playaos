import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BikeInterestRow } from "@/lib/queries/bike-interest";

import { BikeInterestSection } from "./bike-interest-section";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

const defaultProfile: NonNullable<BikeInterestRow["profiles"]> = {
  name: "Anon",
  email: "a@x",
  first_name: "Anon",
  last_name: "Member",
  phone: "555-555-0000",
  emergency_contact_name: "Emergency Contact",
  emergency_contact_phone: "555-555-9999",
  dietary_restrictions: ["none"],
  tshirt_size: "M",
  onboarding_password_done: true,
};

const makeRow = (
  overrides: Partial<Omit<BikeInterestRow, "profiles">> & {
    profiles?: Partial<NonNullable<BikeInterestRow["profiles"]>> | null;
  },
): BikeInterestRow => {
  const { profiles, ...rowOverrides } = overrides;
  return {
    user_id: "u",
    wants_bike_rental: null,
    bike_type_preference: null,
    arrival_date: null,
    attendance_response: "attending",
    transport_mode: "personal_vehicle",
    shelter_wizard_done: true,
    has_confirmed_shelter: false,
    has_unsigned_documents: false,
    profiles: profiles === null ? null : { ...defaultProfile, ...profiles },
    ...rowOverrides,
  };
};

describe("BikeInterestSection", () => {
  const findStat = (label: string) => {
    const labelEls = screen.getAllByText(label, { exact: true }).filter((el) => el.className.includes("uppercase"));
    expect(labelEls).toHaveLength(1);
    const container = labelEls[0].parentElement;
    if (!container) throw new Error(`No parent for stat label "${label}"`);
    const countEl = container.querySelector("span.text-2xl");
    if (!countEl) throw new Error(`No count span for stat "${label}"`);
    return Number(countEl.textContent);
  };

  it("renders zero state when no rows", () => {
    render(<BikeInterestSection year={2026} rows={[]} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(findStat("interested")).toBe(0);
    expect(screen.getByText(/0 of 0 members interested · 0 ready to nudge/i)).toBeInTheDocument();
  });

  it("counts ebike, pedal, unanswered correctly", () => {
    const rows = [
      makeRow({ wants_bike_rental: true, bike_type_preference: "ebike", profiles: { name: "Alex", email: "a@x" } }),
      makeRow({ wants_bike_rental: true, bike_type_preference: "ebike", profiles: { name: "Jordan", email: "j@x" } }),
      makeRow({ wants_bike_rental: true, bike_type_preference: "pedal", profiles: { name: "Pat", email: "p@x" } }),
      makeRow({ wants_bike_rental: false, profiles: { name: "Sam", email: "s@x" } }),
      makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } }),
      makeRow({ wants_bike_rental: null, profiles: { name: "Riley", email: "r@x" } }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(findStat("interested")).toBe(3);
    expect(findStat("ebike")).toBe(2);
    expect(findStat("pedal")).toBe(1);
    expect(findStat("ready to nudge")).toBe(2);
  });

  it("sorts top-5 by arrival_date NULLS LAST, then name asc", () => {
    const rows = [
      makeRow({
        wants_bike_rental: true,
        bike_type_preference: "ebike",
        arrival_date: "2026-08-26",
        profiles: { name: "Zed", email: "z@x" },
      }),
      makeRow({
        wants_bike_rental: true,
        bike_type_preference: "ebike",
        arrival_date: null,
        profiles: { name: "Andy", email: "a@x" },
      }),
      makeRow({
        wants_bike_rental: true,
        bike_type_preference: "pedal",
        arrival_date: "2026-08-24",
        profiles: { name: "Beth", email: "b@x" },
      }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    const names = screen.getAllByTestId("bike-interest-name").map((el) => el.textContent);
    expect(names).toEqual(["Beth", "Zed", "Andy"]);
  });

  it("shows nudge button with count when there are unanswered", () => {
    const rows = [
      makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } }),
      makeRow({ wants_bike_rental: null, profiles: { name: "Riley", email: "r@x" } }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(screen.getByRole("button", { name: /nudge ready \(2\)/i })).toBeInTheDocument();
  });

  it("excludes rows with unsigned required documents from the nudge count", () => {
    const rows = [
      makeRow({
        wants_bike_rental: null,
        has_unsigned_documents: false,
        profiles: { name: "Eligible", email: "e@x" },
      }),
      makeRow({
        wants_bike_rental: null,
        has_unsigned_documents: true,
        profiles: { name: "Blocked", email: "b@x" },
      }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(findStat("ready to nudge")).toBe(1);
  });

  it("excludes rows with null profiles from the nudge count without throwing", () => {
    const rows = [
      makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } }),
      makeRow({ user_id: "orphan", wants_bike_rental: null, profiles: null }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(findStat("ready to nudge")).toBe(1);
  });

  it("excludes rows without attendance from the nudge count", () => {
    const rows = [
      makeRow({ wants_bike_rental: null, attendance_response: "attending", profiles: { name: "Casey", email: "c@x" } }),
      makeRow({ wants_bike_rental: null, attendance_response: null, profiles: { name: "Riley", email: "r@x" } }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(findStat("ready to nudge")).toBe(1);
    expect(screen.getByRole("button", { name: /nudge ready \(1\)/i })).toBeInTheDocument();
  });

  it("hides nudge button when there are no unanswered", () => {
    const rows = [makeRow({ wants_bike_rental: true, bike_type_preference: "ebike" })];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(screen.queryByRole("button", { name: /nudge ready/i })).not.toBeInTheDocument();
  });

  describe("nudge feedback", () => {
    const confirmSpy = vi.spyOn(window, "confirm");

    beforeEach(() => {
      mockRefresh.mockClear();
      confirmSpy.mockReturnValue(true);
    });

    it("shows an accessible alert and refreshes rows after a successful nudge", async () => {
      const rows = [makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } })];
      const nudge = vi.fn().mockResolvedValue({ success: true, data: { sent: 1, failed: 0 } });
      render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: nudge }} />);
      fireEvent.click(screen.getByRole("button", { name: /nudge ready/i }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/Sent 1/);
      expect(alert.className).toContain("alert-success");
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });

    it("renders an error alert if the action throws (try/catch path)", async () => {
      const rows = [makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } })];
      const nudge = vi.fn().mockRejectedValue(new Error("network down"));
      render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: nudge }} />);
      fireEvent.click(screen.getByRole("button", { name: /nudge ready/i }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/network down/);
      expect(alert.className).toContain("alert-error");
      // Button must be re-enabled after the error so the admin can retry.
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /nudge ready/i })).not.toBeDisabled();
      });
    });
  });

  it("renders a load-error alert when loadError is true", () => {
    render(
      <BikeInterestSection year={2026} rows={[]} loadError={true} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Couldn't load bike interest data\. Try refreshing\./);
    expect(alert.className).toContain("alert-warning");
  });

  it("falls back to '—' when bike_type_preference is null or unexpected", () => {
    const rows = [
      makeRow({ wants_bike_rental: true, bike_type_preference: null, profiles: { name: "Nullie", email: "n@x" } }),
      makeRow({
        wants_bike_rental: true,
        bike_type_preference: "scooter",
        profiles: { name: "Weirdo", email: "w@x" },
      }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    const badges = screen.getAllByTestId("bike-interest-name").map((nameEl) => {
      const li = nameEl.closest("li");
      if (!li) throw new Error("expected list item parent");
      return li.querySelector(".badge")?.textContent;
    });
    expect(badges).toEqual(["—", "—"]);
  });
});
