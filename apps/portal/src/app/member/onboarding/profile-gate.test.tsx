// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProfileGate } from "./profile-gate";

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
vi.mock("next/image", () => ({ default: () => <span data-testid="profile-logo" /> }));

const profile = {
  first_name: "Ada",
  last_name: "Lovelace",
  phone: "555-0100",
  emergency_contact_name: "Bob",
  emergency_contact_phone: "555-0101",
  dietary_restrictions: null,
  tshirt_size: null,
  transport_mode: null,
};

describe("ProfileGate", () => {
  beforeEach(() => mockRefresh.mockClear());

  it("asks a camp event for dietary restrictions and shirt size", () => {
    render(
      <ProfileGate
        profile={profile}
        requireTransportMode={false}
        requireDietary
        requireTshirtSize
        actions={{ updateRequiredFields: vi.fn() }}
      />,
    );

    expect(screen.getByText("Dietary Restrictions")).toBeInTheDocument();
    expect(screen.getByLabelText("T-Shirt Size")).toBeInTheDocument();
    expect(screen.getByText("3 of 5 sections complete")).toBeInTheDocument();
  });

  it("asks a nonprofit event for neither and leaves both out of the save", async () => {
    const updateRequiredFields = vi.fn().mockResolvedValue({ success: true });
    render(
      <ProfileGate
        profile={{ ...profile, phone: null }}
        requireTransportMode={false}
        requireDietary={false}
        requireTshirtSize={false}
        actions={{ updateRequiredFields }}
      />,
    );

    expect(screen.queryByText("Dietary Restrictions")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("T-Shirt Size")).not.toBeInTheDocument();
    expect(screen.getByText("2 of 3 sections complete")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: "555-0199" } });
    fireEvent.submit(screen.getByLabelText(/phone/i).closest("form") as HTMLFormElement);

    await waitFor(() => expect(updateRequiredFields).toHaveBeenCalledTimes(1));
    const saved = updateRequiredFields.mock.calls[0][0];
    expect(saved.dietary_restrictions).toBeUndefined();
    expect(saved.tshirt_size).toBeUndefined();
    expect(saved.phone).toBe("555-0199");
  });
});
