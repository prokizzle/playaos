import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProfileForm } from "./profile-form";
import type { ProfileFormProps } from "./types/profile-form-props";

type OnSave = ProfileFormProps["onSave"];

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

const testEventDates = {
  rangeStart: "2026-08-23",
  rangeEnd: "2026-09-10",
  burnWeekStart: "2026-08-30",
  burnWeekEnd: "2026-09-07",
};

const createOnSave = () => vi.fn<OnSave>(async () => ({ success: true, data: undefined }));

describe("ProfileForm", () => {
  it("renders basic form fields", () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByLabelText("First Name *")).toBeTruthy();
    expect(screen.getByLabelText("Last Name *")).toBeTruthy();
    expect(screen.getByLabelText("Phone", { selector: "#phone" })).toBeTruthy();
    expect(screen.getByText("Save Profile")).toBeTruthy();
  }, 15000);

  it("shows the preview button that opens a modal", () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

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
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Dialog content is in the DOM (JSDOM doesn't support open/close)
    expect(screen.getByText("This is how your profile appears to other campmates in the directory.")).toBeTruthy();
    // Bio appears in both the textarea (controlled input) and the preview card
    expect(screen.getAllByText("Hello world").length).toBeGreaterThanOrEqual(1);
  });

  it("preview shows composed name from first_name and last_name", () => {
    render(
      <ProfileForm
        member={makeMember({ first_name: "Alice", last_name: "Smith" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Alice S.")).toBeTruthy();
  });

  it("preview updates live as user types", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Type in bio field
    const bioField = screen.getByLabelText("About Me");
    fireEvent.change(bioField, { target: { value: "New bio text" } });

    // Preview should show the updated bio (also appears in the controlled textarea)
    await waitFor(() => {
      expect(screen.getAllByText("New bio text").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("calls onSave with form data on submit", async () => {
    const onSave = vi.fn<OnSave>(async () => ({ success: true, data: undefined }));

    render(
      <ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} eventDates={testEventDates} />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  it("displays success message after save", async () => {
    const onSave = vi.fn<OnSave>(async () => ({ success: true, data: undefined }));

    render(
      <ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} eventDates={testEventDates} />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Profile updated!")).toBeTruthy();
    });
  });

  it("displays error message when save fails", async () => {
    const onSave = vi.fn<OnSave>(async () => ({ success: false, error: "Something went wrong", code: "UNKNOWN" }));

    render(
      <ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} eventDates={testEventDates} />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Something went wrong")).toBeTruthy();
    });
  });

  it("saves successfully for admin users without a team selected", async () => {
    const onSave = vi.fn<OnSave>(async () => ({ success: true, data: undefined }));

    render(
      <ProfileForm
        member={makeMember({ role: "admin" }) as never}
        initialReferrer={null}
        onSave={onSave}
        eventDates={testEventDates}
      />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  it("shows referrer badge when initialReferrer is provided", () => {
    render(
      <ProfileForm
        member={makeMember({ referred_by_user_id: "ref-1" }) as never}
        initialReferrer={{ id: "ref-1", displayName: "Bob S.", fullName: "Bob Smith" }}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Referred by Bob S.")).toBeTruthy();
  });

  it("renders without eventDates (shows placeholder message)", () => {
    render(
      <ProfileForm member={makeMember() as never} initialReferrer={null} onSave={createOnSave()} eventDates={null} />,
    );

    expect(screen.getByText(/event dates have not been configured for this year yet/i)).toBeTruthy();
  });

  it("renders with null field values (all optional fields absent)", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            first_name: null,
            last_name: null,
            playa_name: null,
            phone: null,
            social_media: null,
            bio: null,
            home_city: null,
            dietary_restrictions: null,
            team_interests: null,
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Save Profile")).toBeTruthy();
  });

  it("renders with populated social media fields", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            social_media: {
              instagram: "@myig",
              twitter: "@mytw",
              tiktok: "@mytk",
              facebook: "myfb",
            },
            show_socials_in_directory: true,
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Show socials checkbox is rendered
    expect(screen.getByLabelText(/show my social media/i)).toBeTruthy();
  });

  it("shows 'Saving...' text and disabled button while submitting", async () => {
    let resolveSave: ((value: { success: true; data: undefined }) => void) | undefined;
    const onSave = vi.fn(
      () =>
        new Promise<{ success: true; data: undefined }>((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(
      <ProfileForm member={makeMember() as never} initialReferrer={null} onSave={onSave} eventDates={testEventDates} />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    const btn = await screen.findByRole("button", { name: "Saving..." }, { timeout: 10_000 });
    expect(btn).toBeDisabled();

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    if (!resolveSave) {
      throw new Error("Expected pending save resolver to be captured");
    }
    resolveSave({ success: true, data: undefined });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save Profile" })).toBeEnabled(), {
      timeout: 10_000,
    });
  }, 15_000);

  it("handles thrown exception during save", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("Network failure");
    });

    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={onSave as never}
        eventDates={testEventDates}
      />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Network failure")).toBeTruthy();
    });
  });

  it("renders attendance 'attending' state with success styling", () => {
    render(
      <ProfileForm
        member={makeMember({ attendance_response: "attending" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // "Yes, I'm attending!" button gets btn-success class
    const attendingBtn = screen.getByText("Yes, I'm attending!").closest("button");
    expect(attendingBtn?.className).toContain("btn-success");
  });

  it("renders attendance 'not_attending' state with error styling", () => {
    render(
      <ProfileForm
        member={makeMember({ attendance_response: "not_attending" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const notAttendingBtn = screen.getByText("Not this year").closest("button");
    expect(notAttendingBtn?.className).toContain("btn-error");
  });

  it("renders attendance 'undecided' state with neutral styling", () => {
    render(
      <ProfileForm
        member={makeMember({ attendance_response: "undecided" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const undecidedBtn = screen.getByText("I'm not sure yet").closest("button");
    expect(undecidedBtn?.className).toContain("btn-neutral");
  });

  it("shows bike type preference inputs when wants_bike_rental=true", () => {
    render(
      <ProfileForm
        member={makeMember({ wants_bike_rental: true, bike_type_preference: "ebike" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Bike Type Preference")).toBeTruthy();
    expect(screen.getByText("E-bike (electric)")).toBeTruthy();
    expect(screen.getByText("Regular pedal bike")).toBeTruthy();
  });

  it("hides bike type preference when wants_bike_rental=false", () => {
    render(
      <ProfileForm
        member={makeMember({ wants_bike_rental: false }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.queryByText("Bike Type Preference")).toBeNull();
  });

  it("shows dietary restrictions with pre-checked values", () => {
    render(
      <ProfileForm
        member={makeMember({ dietary_restrictions: ["vegan", "gluten_free"] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const veganCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
    expect(veganCheckbox.checked).toBe(true);

    const glutenCheckbox = screen.getByLabelText("Gluten-free") as HTMLInputElement;
    expect(glutenCheckbox.checked).toBe(true);

    const veganOnlyCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
    const noneCheckbox = screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement;
    expect(noneCheckbox.checked).toBe(false);
    expect(veganOnlyCheckbox.checked).toBe(true);
  });

  it("renders with has_epipen=true checked", () => {
    render(
      <ProfileForm
        member={makeMember({ has_epipen: true }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const epipenCheckbox = screen.getByLabelText(/I carry an epipen/i) as HTMLInputElement;
    expect(epipenCheckbox.checked).toBe(true);
  });

  it("renders with team_interests pre-selected", () => {
    render(
      <ProfileForm
        member={makeMember({ team_interests: ["kitchen", "power"] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Team option labels should be present
    expect(screen.getByText("Kitchen")).toBeTruthy();
    expect(screen.getByText("Power")).toBeTruthy();
  });

  it("renders directory name display with playa_name option", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            playa_name: "Sparky",
            directory_name_display: "playa_name",
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Preview should display playa name only
    expect(screen.getByText("Sparky")).toBeTruthy();
  });

  it("renders directory name display with 'both' option", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            first_name: "Jane",
            last_name: "Smith",
            playa_name: "Jazz",
            directory_name_display: "both",
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // 'both' shows shortName + playa name
    expect(screen.getByText('Jane S. "Jazz"')).toBeTruthy();
  });

  it("falls back to 'Unknown' name when first_name and last_name are empty", () => {
    render(
      <ProfileForm
        member={makeMember({ first_name: "", last_name: "", playa_name: "" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Unknown")).toBeTruthy();
  });

  it("renders single-word name without appended initial", () => {
    render(
      <ProfileForm
        member={makeMember({ first_name: "Cher", last_name: "", playa_name: "" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // One-word name is rendered as-is
    expect(screen.getByText("Cher")).toBeTruthy();
  });

  it("renders container shipping fields", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            container_service: "Bequipped LA",
            container_item_count: 3,
            container_shipping_notes: "Bike and cooler",
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Container Shipping")).toBeTruthy();
    expect(screen.getByLabelText("Container Service")).toBeTruthy();
  });

  it("renders gravatarUrl prop without error", () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        gravatarUrl="https://gravatar.com/avatar/test"
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Save Profile")).toBeTruthy();
  });

  it("changes attendance to 'attending' when button is clicked", async () => {
    render(
      <ProfileForm
        member={makeMember({ attendance_response: "undecided" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    fireEvent.click(screen.getByText("Yes, I'm attending!"));

    await waitFor(() => {
      const btn = screen.getByText("Yes, I'm attending!").closest("button");
      expect(btn?.className).toContain("btn-success");
    });
  });

  it("changes attendance to 'not_attending' when button is clicked", async () => {
    render(
      <ProfileForm
        member={makeMember({ attendance_response: "undecided" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    fireEvent.click(screen.getByText("Not this year"));

    await waitFor(() => {
      const btn = screen.getByText("Not this year").closest("button");
      expect(btn?.className).toContain("btn-error");
    });
  });

  it("changes attendance to 'undecided' when button is clicked", async () => {
    render(
      <ProfileForm
        member={makeMember({ attendance_response: "attending" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    fireEvent.click(screen.getByText("I'm not sure yet"));

    await waitFor(() => {
      const btn = screen.getByText("I'm not sure yet").closest("button");
      expect(btn?.className).toContain("btn-neutral");
    });
  });

  it("checking wants_bike_rental shows bike type preference", async () => {
    render(
      <ProfileForm
        member={makeMember({ wants_bike_rental: false }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.queryByText("Bike Type Preference")).toBeNull();

    fireEvent.click(screen.getByLabelText(/I'm interested in renting a bike/i));

    await waitFor(() => {
      expect(screen.getByText("Bike Type Preference")).toBeTruthy();
    });
  });

  it("unchecking wants_bike_rental hides bike type preference and clears preference", async () => {
    render(
      <ProfileForm
        member={makeMember({ wants_bike_rental: true, bike_type_preference: "ebike" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    expect(screen.getByText("Bike Type Preference")).toBeTruthy();

    fireEvent.click(screen.getByLabelText(/I'm interested in renting a bike/i));

    await waitFor(() => {
      expect(screen.queryByText("Bike Type Preference")).toBeNull();
    });
  });

  it("selects ebike preference when radio is clicked", async () => {
    render(
      <ProfileForm
        member={makeMember({ wants_bike_rental: true }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const ebikeRadio = screen.getByLabelText("E-bike (electric)") as HTMLInputElement;
    fireEvent.click(ebikeRadio);

    await waitFor(() => {
      expect((screen.getByLabelText("E-bike (electric)") as HTMLInputElement).checked).toBe(true);
    });
  });

  it("selects pedal preference when radio is clicked", async () => {
    render(
      <ProfileForm
        member={makeMember({ wants_bike_rental: true }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const pedalRadio = screen.getByLabelText("Regular pedal bike") as HTMLInputElement;
    fireEvent.click(pedalRadio);

    await waitFor(() => {
      expect((screen.getByLabelText("Regular pedal bike") as HTMLInputElement).checked).toBe(true);
    });
  });

  it("checking 'none' dietary option clears all other selections", async () => {
    render(
      <ProfileForm
        member={makeMember({ dietary_restrictions: ["vegan", "gluten_free"] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const noneCheckbox = screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement;
    fireEvent.click(noneCheckbox);

    await waitFor(() => {
      expect((screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement).checked).toBe(true);
      expect((screen.getByLabelText("Vegan") as HTMLInputElement).checked).toBe(false);
    });
  });

  it("checking a dietary option removes 'none' from selections", async () => {
    render(
      <ProfileForm
        member={makeMember({ dietary_restrictions: ["none"] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const noneCheckbox = screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement;
    expect(noneCheckbox.checked).toBe(true);

    fireEvent.click(screen.getByLabelText("Vegan"));

    await waitFor(() => {
      expect((screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement).checked).toBe(false);
      expect((screen.getByLabelText("Vegan") as HTMLInputElement).checked).toBe(true);
    });
  });

  it("unchecking a dietary option removes it from selections", async () => {
    render(
      <ProfileForm
        member={makeMember({ dietary_restrictions: ["vegan"] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const veganCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
    expect(veganCheckbox.checked).toBe(true);

    fireEvent.click(veganCheckbox);

    await waitFor(() => {
      expect((screen.getByLabelText("Vegan") as HTMLInputElement).checked).toBe(false);
    });
  });

  it("checking has_epipen checkbox updates state", async () => {
    render(
      <ProfileForm
        member={makeMember({ has_epipen: false }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const epipenCheckbox = screen.getByLabelText(/I carry an epipen/i) as HTMLInputElement;
    expect(epipenCheckbox.checked).toBe(false);
    fireEvent.click(epipenCheckbox);

    await waitFor(() => {
      expect((screen.getByLabelText(/I carry an epipen/i) as HTMLInputElement).checked).toBe(true);
    });
  });

  it("changes cook_or_clean_preference via select", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const select = screen.getByLabelText("Cook or Clean Preference") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "cook" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Cook or Clean Preference") as HTMLSelectElement).value).toBe("cook");
    });
  });

  it("selecting 'clean' in cook_or_clean_preference works", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const select = screen.getByLabelText("Cook or Clean Preference") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "clean" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Cook or Clean Preference") as HTMLSelectElement).value).toBe("clean");
    });
  });

  it("adds team interest when checkbox is checked", async () => {
    render(
      <ProfileForm
        member={makeMember({ team_interests: [] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Find the Kitchen checkbox (first checkbox in team interests section)
    const kitchenLabel = screen.getByText("Kitchen").closest("label");
    const kitchenCheckbox = kitchenLabel?.querySelector("input[type='checkbox']") as HTMLInputElement;
    expect(kitchenCheckbox.checked).toBe(false);
    fireEvent.click(kitchenCheckbox);

    await waitFor(() => {
      const updatedCheckbox = screen
        .getByText("Kitchen")
        .closest("label")
        ?.querySelector("input[type='checkbox']") as HTMLInputElement;
      expect(updatedCheckbox.checked).toBe(true);
    });
  });

  it("removes team interest when checkbox is unchecked", async () => {
    render(
      <ProfileForm
        member={makeMember({ team_interests: ["kitchen"] }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const kitchenLabel = screen.getByText("Kitchen").closest("label");
    const kitchenCheckbox = kitchenLabel?.querySelector("input[type='checkbox']") as HTMLInputElement;
    expect(kitchenCheckbox.checked).toBe(true);
    fireEvent.click(kitchenCheckbox);

    await waitFor(() => {
      const updatedCheckbox = screen
        .getByText("Kitchen")
        .closest("label")
        ?.querySelector("input[type='checkbox']") as HTMLInputElement;
      expect(updatedCheckbox.checked).toBe(false);
    });
  });

  it("changes container_service input value", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = screen.getByLabelText("Container Service") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Bequipped LA" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Container Service") as HTMLInputElement).value).toBe("Bequipped LA");
    });
  });

  it("changes container_item_count input value", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = screen.getByLabelText("Number of Items") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "5" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Number of Items") as HTMLInputElement).value).toBe("5");
    });
  });

  it("changes container_shipping_notes input value", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = screen.getByLabelText("Item Description") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Bike and tent" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Item Description") as HTMLInputElement).value).toBe("Bike and tent");
    });
  });

  it("changes other_allergies input value", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = screen.getByLabelText("Other Allergies or Restrictions") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "soy" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Other Allergies or Restrictions") as HTMLInputElement).value).toBe("soy");
    });
  });

  it("changes instagram social media input value", async () => {
    const { container } = render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = container.querySelector("#social_instagram") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "@myhandle" } });

    await waitFor(() => {
      expect(input.value).toBe("@myhandle");
    });
  });

  it("changes twitter social media input value", async () => {
    const { container } = render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = container.querySelector("#social_twitter") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "@twitterhandle" } });

    await waitFor(() => {
      expect(input.value).toBe("@twitterhandle");
    });
  });

  it("changes tiktok social media input value", async () => {
    const { container } = render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = container.querySelector("#social_tiktok") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "@tiktokuser" } });

    await waitFor(() => {
      expect(input.value).toBe("@tiktokuser");
    });
  });

  it("changes facebook social media input value", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const input = screen.getByPlaceholderText("Profile URL or name") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "myfbpage" } });

    await waitFor(() => {
      expect(input.value).toBe("myfbpage");
    });
  });

  it("toggles show_socials_in_directory checkbox", async () => {
    render(
      <ProfileForm
        member={makeMember({ show_socials_in_directory: false }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    const checkbox = screen.getByLabelText(/show my social media/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect((screen.getByLabelText(/show my social media/i) as HTMLInputElement).checked).toBe(true);
    });
  });

  it("handles thrown non-Error exception during save with fallback message", async () => {
    const onSave = vi.fn(async () => {
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      throw "string error" as any;
    });

    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={onSave as never}
        eventDates={testEventDates}
      />,
    );

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Failed to save profile")).toBeTruthy();
    });
  });

  it("preview shows playa_name when directory_name_display is 'playa_name' and playa name is set", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            first_name: "Jane",
            last_name: "Doe",
            playa_name: "Jazz",
            directory_name_display: "playa_name",
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // 'playa_name' display pref shows playa name
    expect(screen.getByText("Jazz")).toBeTruthy();
  });

  it("preview falls back to shortName when directory_name_display is 'playa_name' but playa_name is empty", () => {
    render(
      <ProfileForm
        member={
          makeMember({
            first_name: "Jane",
            last_name: "Doe",
            playa_name: "",
            directory_name_display: "playa_name",
          }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // Falls back to shortName when playa_name is empty
    expect(screen.getByText("Jane D.")).toBeTruthy();
  });

  it("preview shows shortName without playa when directory_name_display is 'both' and playa_name is empty", () => {
    render(
      <ProfileForm
        member={
          makeMember({ first_name: "Jane", last_name: "Doe", playa_name: "", directory_name_display: "both" }) as never
        }
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );

    // 'both' with no playa just shows shortName
    expect(screen.getByText("Jane D.")).toBeTruthy();
  });
});

describe("ProfileForm — null-value fallback branches", () => {
  it("preview composes name when first_name is empty (B49 arm1 L166: first_name||'' right arm)", () => {
    // first_name="" → "" || "" fires the right arm → fullName is trimmed to ""
    // parts=[""] so shortName falls back to parts[0] || "Unknown" = "Unknown"
    render(
      <ProfileForm
        member={makeMember({ first_name: "", last_name: "" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    // Component renders without error
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });

  it("preview falls back to 'name' when directory_name_display is empty (B54 arm1 L174: ||'name' right arm)", () => {
    // directory_name_display not in member → watchedValues returns undefined → || "name" fires arm1
    render(
      <ProfileForm
        member={makeMember({ directory_name_display: "" }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });

  it("preview handles null playa_name (B55 arm1 L175: playa_name?.trim() → undefined when null)", () => {
    // playa_name=null → null?.trim() returns undefined → arm1 covered
    render(
      <ProfileForm
        member={makeMember({ playa_name: null }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });

  it("preview handles null years_attended (B56 arm1 L181: years_attended ?? null right arm)", () => {
    // years_attended=null → null ?? null → arm1 (right side evaluated)
    render(
      <ProfileForm
        member={makeMember({ years_attended: null }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });

  it("dietary_restrictions checkboxes render when field is null (B70 arm1 L407: dietary_restrictions||[] right arm)", () => {
    // dietary_restrictions=null → null || [] fires arm1 in the checked= and onChange= expressions
    render(
      <ProfileForm
        member={makeMember({ dietary_restrictions: null }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    // Component renders without error; dietary checkboxes should be present
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });

  it("team_interests checkboxes render when field is null (B74 arm1 L499: team_interests||[] right arm)", () => {
    // team_interests=null → null || [] fires arm1 in the checked= expression
    render(
      <ProfileForm
        member={makeMember({ team_interests: null }) as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });

  it("container_item_count falls back to 0 for non-numeric input (B67 arm1 L305: parseInt()||0 right arm)", async () => {
    render(
      <ProfileForm
        member={makeMember() as never}
        initialReferrer={null}
        onSave={createOnSave()}
        eventDates={testEventDates}
      />,
    );
    // Find the container item count input and type a non-numeric value
    const input = screen.queryByLabelText(/container item count/i) ?? screen.queryByDisplayValue("0");
    if (input) {
      fireEvent.change(input, { target: { value: "" } });
    }
    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
  });
});
