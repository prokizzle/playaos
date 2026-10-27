import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/playaos/flag", () => ({ resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => ({
    member: { id: "member", name: "Camp Member" },
    domains: {
      memberBikes: {
        getVendorPage: async () => ({
          disabled: true,
          catalog: [],
          reservations: [],
          waiver: { text: "", checkboxes: [] },
          catalogError: false,
          reservationsError: false,
        }),
      },
    },
  }),
}));
vi.mock("@/lib/dustjunkie/bikes", () => ({ getDustjunkieCatalog: vi.fn() }));
vi.mock("@/lib/dustjunkie/reservations", () => ({ findMemberReservations: vi.fn(), getCampReservations: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/queries/profiles", () => ({ getProfileById: vi.fn(), PROFILE_FIELDS: {} }));
vi.mock("./actions", () => ({ createMyBikeReservation: vi.fn() }));
vi.mock("./dustjunkie-catalog-section", () => ({ DustjunkieCatalogSection: () => <div>Booking catalog</div> }));
vi.mock("./my-bike-reservation", () => ({ MyBikeReservation: () => <div>Reservations</div> }));

import MemberBikesPage from "./page";

it("shows disabled rentals without booking controls or a misleading load error", async () => {
  render(await MemberBikesPage());
  expect(screen.getByRole("heading", { name: "Bike Rentals" })).toBeInTheDocument();
  expect(screen.getByText("Bike rentals aren’t enabled for this camp.")).toBeInTheDocument();
  expect(screen.queryByText("Booking catalog")).not.toBeInTheDocument();
  expect(screen.queryByText("Reservations")).not.toBeInTheDocument();
});
