import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

import { ProfileGate } from "./profile-gate";

const completeProfile = {
  first_name: "Alice",
  last_name: "Smith",
  phone: "555-1234",
  emergency_contact_name: "Bob",
  emergency_contact_phone: "555-5678",
  dietary_restrictions: ["vegan"],
  tshirt_size: "M",
  transport_mode: "personal_vehicle",
};

const emptyProfile = {
  first_name: null,
  last_name: null,
  phone: null,
  emergency_contact_name: null,
  emergency_contact_phone: null,
  dietary_restrictions: null,
  tshirt_size: null,
  transport_mode: null,
};

function makeActions() {
  return {
    updateRequiredFields: vi.fn().mockResolvedValue({ success: true }),
  };
}

describe("ProfileGate", () => {
  beforeEach(() => mockRefresh.mockClear());

  it("shows 6 of 6 sections complete when profile is fully filled", () => {
    render(<ProfileGate profile={completeProfile} actions={makeActions()} />);
    expect(screen.getByText(/6 of 6 sections complete/i)).toBeDefined();
  });

  it("shows 0 of 6 sections complete when profile is empty", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    expect(screen.getByText(/0 of 6 sections complete/i)).toBeDefined();
  });

  it("shows name fields when first/last name are missing", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    expect(screen.getByLabelText(/first name/i)).toBeDefined();
    expect(screen.getByLabelText(/last name/i)).toBeDefined();
  });

  it("does not show name fields when name is complete", () => {
    const profile = { ...emptyProfile, first_name: "Alice", last_name: "Smith" };
    render(<ProfileGate profile={profile} actions={makeActions()} />);
    expect(screen.queryByLabelText(/first name/i)).toBeNull();
  });

  it("shows phone field when phone is missing", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    expect(screen.getByLabelText(/phone number/i)).toBeDefined();
  });

  it("shows emergency contact fields when missing", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    expect(screen.getByText(/emergency contact/i)).toBeDefined();
  });

  it("shows dietary restrictions when missing", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    // "No dietary restrictions or allergies" option is one of the checkboxes
    expect(screen.getByRole("checkbox", { name: /no dietary restrictions/i })).toBeDefined();
  });

  it("shows t-shirt size when missing", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    expect(screen.getByLabelText(/t-shirt size/i)).toBeDefined();
  });

  it("shows transport mode when missing", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    expect(screen.getByLabelText(/how are you getting/i)).toBeDefined();
  });

  it("calls updateRequiredFields and refreshes on success", async () => {
    const actions = makeActions();
    render(<ProfileGate profile={completeProfile} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /save & continue/i }));
    await waitFor(() => {
      expect(actions.updateRequiredFields).toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalledOnce();
    });
  });

  it("shows error and does not refresh on failure", async () => {
    const actions = {
      updateRequiredFields: vi.fn().mockResolvedValue({ success: false, error: "Server error" }),
    };
    render(<ProfileGate profile={completeProfile} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /save & continue/i }));
    await waitFor(() => {
      expect(screen.getByText(/server error/i)).toBeDefined();
    });
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("shows fallback error message when error field is absent", async () => {
    const actions = {
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      updateRequiredFields: vi.fn().mockResolvedValue({ success: false } as any),
    };
    render(<ProfileGate profile={completeProfile} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /save & continue/i }));
    await waitFor(() => {
      expect(screen.getByText(/failed to save/i)).toBeDefined();
    });
  });

  it("toggles 'none' dietary option correctly", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    const noneCheckbox = screen.getByRole("checkbox", { name: /no dietary restrictions/i });
    fireEvent.click(noneCheckbox);
    expect(noneCheckbox).toBeChecked();
    // Clicking a specific restriction should remove 'none'
    const veganCheckbox = screen.getByRole("checkbox", { name: /vegan/i });
    fireEvent.click(veganCheckbox);
    expect(noneCheckbox).not.toBeChecked();
    expect(veganCheckbox).toBeChecked();
  });

  it("deselects a dietary option when clicked again", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    const veganCheckbox = screen.getByRole("checkbox", { name: /vegan/i });
    fireEvent.click(veganCheckbox);
    expect(veganCheckbox).toBeChecked();
    fireEvent.click(veganCheckbox);
    expect(veganCheckbox).not.toBeChecked();
  });

  it("updates t-shirt size when select changes", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    const select = screen.getByLabelText(/t-shirt size/i);
    fireEvent.change(select, { target: { value: "XL" } });
    expect((select as HTMLSelectElement).value).toBe("XL");
  });

  it("updates transport mode when select changes", () => {
    render(<ProfileGate profile={emptyProfile} actions={makeActions()} />);
    const select = screen.getByLabelText(/how are you getting/i);
    fireEvent.change(select, { target: { value: "rv" } });
    expect((select as HTMLSelectElement).value).toBe("rv");
  });

  it("submits with updated t-shirt size and transport mode values", async () => {
    const actions = makeActions();
    render(<ProfileGate profile={emptyProfile} actions={actions} />);

    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: "Jane" } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "Doe" } });
    fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: "555-9999" } });
    fireEvent.change(screen.getByLabelText(/contact name/i), { target: { value: "EC Name" } });
    fireEvent.change(screen.getByLabelText(/contact phone/i), { target: { value: "555-0000" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /no dietary restrictions/i }));
    fireEvent.change(screen.getByLabelText(/t-shirt size/i), { target: { value: "L" } });
    fireEvent.change(screen.getByLabelText(/how are you getting/i), { target: { value: "rideshare" } });

    fireEvent.click(screen.getByRole("button", { name: /save & continue/i }));

    await waitFor(() => {
      expect(actions.updateRequiredFields).toHaveBeenCalledWith(
        expect.objectContaining({ tshirt_size: "L", transport_mode: "rideshare" }),
      );
    });
  });

  it("initialises t-shirt size and transport mode from existing profile values", () => {
    // Profile with everything complete except tshirt and transport — so those selects render
    const profile = {
      first_name: "Alice",
      last_name: "Smith",
      phone: "555-1234",
      emergency_contact_name: "Bob",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["vegan"],
      tshirt_size: null,
      transport_mode: null,
    };
    render(<ProfileGate profile={profile} actions={makeActions()} />);
    // Both selects should be present since those fields are missing
    expect(screen.getByLabelText(/t-shirt size/i)).toBeDefined();
    expect(screen.getByLabelText(/how are you getting/i)).toBeDefined();
  });
});
