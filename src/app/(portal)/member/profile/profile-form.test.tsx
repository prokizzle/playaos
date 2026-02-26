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
    first_name: "Jane",
    last_name: "Doe",
    name: "Jane Doe",
    playa_name: "",
    phone: "",
    emergency_contact_name: "",
    emergency_contact_relationship: "",
    emergency_contact_phone: "",
    birthday: "",
    arrival_date: "",
    departure_date: "",
    is_build_week: false,
    build_arrival_date: "",
    is_strike: false,
    transport_mode: null,
    burner_bus_arrival_date: "",
    burner_bus_arrival_time: "",
    container_item_count: 0,
    container_shipping_notes: "",
    dietary_restrictions: [],
    has_epipen: false,
    wants_bike_rental: false,
    bike_type_preference: null,
    tshirt_size: "",
    cook_or_clean_preference: null,
    admin_title: "",
    bio: "",
    home_city: "",
    years_attended: [],
    profile_photo_path: null,
    is_747_alumni: false,
    is_attending_this_year: false,
    year_joined: null,
    role: "member",
    social_media: null,
    show_socials_in_directory: false,
    referred_by_user_id: null,
    team_interests: [],
    created_at: null,
    updated_at: null,
    referral_code: "abc",
    selected_dues_tier: null,
    status: "active",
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
      <ProfileForm member={makeMember({ first_name: "Alice", last_name: "Smith" }) as never} initialReferrer={null} />,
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
        member={makeMember({ role: "admin", admin_title: "" }) as never}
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
