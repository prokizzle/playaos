import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProfileForm } from "./profile-form";

// Mock next/image to render a plain img
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill: _fill, ...rest } = props;
    // biome-ignore lint: test mock
    return <img {...(rest as any)} />;
  },
}));

// Mock the server actions
vi.mock("./actions", () => ({
  updateProfile: vi.fn(async () => ({ success: true })),
  searchMembers: vi.fn(async () => []),
}));

function makeMember(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    email: "test@example.com",
    orgId: "org-1",
    createdAt: null,
    updatedAt: null,
    // camelCase — Drizzle inferred column names (ProfileRow)
    firstName: "Jane",
    lastName: "Doe",
    name: "Jane Doe",
    playaName: "",
    phone: "",
    emergencyContactName: "",
    emergencyContactRelationship: "",
    emergencyContactPhone: "",
    birthday: "",
    is747Alumni: false,
    yearJoined: null,
    profilePhotoPath: null,
    role: "member",
    socialMedia: null,
    showSocialsInDirectory: false,
    referredByUserId: null,
    teamInterests: [],
    referralCode: "abc",
    selectedDuesTier: null,
    status: "active",
    adminTitle: "",
    bio: "",
    homeCity: "",
    dietaryRestrictions: [],
    otherAllergies: "",
    hasEpipen: false,
    tshirtSize: "",
    // snake_case — CampYearFields interface
    arrival_date: "",
    arrival_time: "",
    departure_date: "",
    departure_time: "",
    attendance_response: null,
    is_build_week: false,
    build_arrival_date: "",
    is_strike: false,
    transport_mode: null,
    burner_bus_arrival_date: "",
    burner_bus_arrival_time: "",
    departure_transport_mode: null,
    burner_bus_departure_date: "",
    burner_bus_departure_time: "",
    container_service: "",
    container_item_count: 0,
    container_shipping_notes: "",
    wants_bike_rental: false,
    bike_type_preference: null,
    cook_or_clean_preference: null,
    years_attended: [],
    is_attending_this_year: false,
    ...overrides,
  };
}

describe("ProfileForm", () => {
  it("renders basic form fields", () => {
    render(<ProfileForm member={makeMember() as never} initialReferrer={null} />);

    expect(screen.getByLabelText("First Name *")).toBeTruthy();
    expect(screen.getByLabelText("Last Name *")).toBeTruthy();
    expect(screen.getByLabelText("Phone", { selector: "#phone" })).toBeTruthy();
    expect(screen.getByText("Save Profile")).toBeTruthy();
  });

  it("shows the preview button that opens a modal", () => {
    render(<ProfileForm member={makeMember() as never} initialReferrer={null} />);

    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
    // Modal dialog is rendered in the DOM
    expect(screen.getByText("Directory Preview")).toBeTruthy();
  });

  it("preview modal contains directory card with profile data", () => {
    render(
      <ProfileForm
        member={makeMember({ bio: "Hello world" }) as never}
        initialReferrer={null}
        gravatarUrl="https://gravatar.com/test"
      />,
    );

    // Dialog content is in the DOM (JSDOM doesn't support open/close)
    expect(screen.getByText("This is how your profile appears to other campmates in the directory.")).toBeTruthy();
    // Bio appears in both the textarea (controlled input) and the preview card
    expect(screen.getAllByText("Hello world").length).toBeGreaterThanOrEqual(1);
  });

  it("preview shows composed name from first_name and last_name", () => {
    render(
      <ProfileForm member={makeMember({ firstName: "Alice", lastName: "Smith" }) as never} initialReferrer={null} />,
    );

    expect(screen.getByText("Alice S.")).toBeTruthy();
  });

  it("preview updates live as user types", async () => {
    render(<ProfileForm member={makeMember() as never} initialReferrer={null} />);

    // Type in bio field
    const bioField = screen.getByLabelText("About Me");
    fireEvent.change(bioField, { target: { value: "New bio text" } });

    // Preview should show the updated bio (also appears in the controlled textarea)
    await waitFor(() => {
      expect(screen.getAllByText("New bio text").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("shows admin title field for admin members", () => {
    render(<ProfileForm member={makeMember({ role: "admin" }) as never} initialReferrer={null} />);

    expect(screen.getByLabelText("Title / Position *")).toBeTruthy();
  });

  it("hides admin title field for regular members", () => {
    render(<ProfileForm member={makeMember({ role: "member" }) as never} initialReferrer={null} />);

    expect(screen.queryByLabelText("Title / Position *")).toBeNull();
  });

  it("calls onSave with form data on submit", async () => {
    const onSave = vi.fn(async () => ({ success: true }));

    render(<ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  it("displays success message after save", async () => {
    const onSave = vi.fn(async () => ({ success: true }));

    render(<ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Profile updated!")).toBeTruthy();
    });
  });

  it("displays error message when save fails", async () => {
    const onSave = vi.fn(async () => ({ error: "Something went wrong" }));

    render(<ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Something went wrong")).toBeTruthy();
    });
  });

  it("validates admin title is required for admin users", async () => {
    const onSave = vi.fn(async () => ({ success: true }));

    render(
      <ProfileForm
        member={makeMember({ role: "admin", adminTitle: "" }) as never}
        initialReferrer={null}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Title/Position is required for camp leadership")).toBeTruthy();
    });

    // onSave should not have been called
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows referrer badge when initialReferrer is provided", () => {
    render(
      <ProfileForm
        member={makeMember({ referred_by_user_id: "ref-1" }) as never}
        initialReferrer={{ id: "ref-1", displayName: "Bob S.", fullName: "Bob Smith" }}
      />,
    );

    expect(screen.getByText("Referred by Bob S.")).toBeTruthy();
  });
});
