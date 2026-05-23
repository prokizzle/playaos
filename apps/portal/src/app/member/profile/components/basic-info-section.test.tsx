import { useForm } from "@tanstack/react-form";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ProfileFormData } from "../actions";
import type { Profile } from "../profile.types";
import { BasicInfoSection } from "./basic-info-section";

// Mock the server actions
vi.mock("../actions", () => ({
  updateProfile: vi.fn(async () => ({ success: true })),
  searchMembers: vi.fn(async () => []),
}));

function defaultValues(): ProfileFormData {
  return {
    first_name: "Jane",
    last_name: "Doe",
    playa_name: "",
    phone: "555-1234",
    referred_by_user_id: null,
    emergency_contact_name: "",
    emergency_contact_relationship: "",
    emergency_contact_phone: "",
    birthday: "",
    arrival_date: "",
    arrival_time: "",
    departure_date: "",
    departure_time: "",
    attendance_response: "undecided",
    is_build_week: false,
    build_arrival_date: "",
    is_strike: false,
    transport_mode: undefined,
    burner_bus_arrival_date: "",
    burner_bus_arrival_time: "",
    departure_transport_mode: undefined,
    burner_bus_departure_date: "",
    burner_bus_departure_time: "",
    container_service: "",
    container_item_count: 0,
    container_shipping_notes: "",
    dietary_restrictions: [],
    other_allergies: "",
    has_epipen: false,
    wants_bike_rental: false,
    bike_type_preference: undefined,
    tshirt_size: "",
    cook_or_clean_preference: undefined,
    team_interests: [],
    admin_title: "",
    bio: "",
    home_city: "",
    social_media: { instagram: "", twitter: "", tiktok: "", facebook: "" },
    show_socials_in_directory: false,
    directory_name_display: "name",
  };
}

function makeMember(overrides: Record<string, unknown> = {}): Profile {
  return {
    id: "user-1",
    email: "test@example.com",
    orgId: "org-1",
    createdAt: null,
    updatedAt: null,
    firstName: "Jane",
    lastName: "Doe",
    name: "Jane Doe",
    playaName: "",
    phone: "555-1234",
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
    directoryNameDisplay: "name",
    ...overrides,
  } as unknown as Profile;
}

interface WrapperProps {
  memberOverrides?: Record<string, unknown>;
  isAdmin?: boolean;
  initialReferrer?: { id: string; displayName: string; fullName: string | null } | null;
  formOverrides?: Partial<ProfileFormData>;
}

function Wrapper({ memberOverrides = {}, isAdmin = false, initialReferrer = null, formOverrides = {} }: WrapperProps) {
  const member = makeMember(memberOverrides);
  const form = useForm({
    defaultValues: { ...defaultValues(), ...formOverrides },
    onSubmit: async () => {
      /* no-op */
    },
  });
  return <BasicInfoSection form={form} member={member} isAdmin={isAdmin} initialReferrer={initialReferrer} />;
}

describe("BasicInfoSection", () => {
  it("renders first name, last name, phone, email fields", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("First Name *")).toBeTruthy();
    expect(screen.getByLabelText("Last Name *")).toBeTruthy();
    expect(document.getElementById("phone")).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
  });

  it("displays email as disabled field with member email", () => {
    render(<Wrapper />);
    const emailInput = screen.getByLabelText("Email") as HTMLInputElement;
    expect(emailInput.disabled).toBe(true);
    expect(emailInput.value).toBe("test@example.com");
  });

  it("renders playa name field", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Playa Name")).toBeTruthy();
  });

  it("allows changing first name", async () => {
    render(<Wrapper />);
    const firstNameInput = screen.getByLabelText("First Name *") as HTMLInputElement;
    fireEvent.change(firstNameInput, { target: { value: "Alice" } });
    await waitFor(() => {
      expect(firstNameInput.value).toBe("Alice");
    });
  });

  it("allows changing last name", async () => {
    render(<Wrapper />);
    const lastNameInput = screen.getByLabelText("Last Name *") as HTMLInputElement;
    fireEvent.change(lastNameInput, { target: { value: "Smith" } });
    await waitFor(() => {
      expect(lastNameInput.value).toBe("Smith");
    });
  });

  it("allows changing phone", async () => {
    render(<Wrapper />);
    const phoneInput = document.getElementById("phone") as HTMLInputElement;
    fireEvent.change(phoneInput, { target: { value: "555-9999" } });
    await waitFor(() => {
      expect(phoneInput.value).toBe("555-9999");
    });
  });

  it("allows changing playa name", async () => {
    render(<Wrapper />);
    const playaNameInput = screen.getByLabelText("Playa Name") as HTMLInputElement;
    fireEvent.change(playaNameInput, { target: { value: "Sparkle" } });
    await waitFor(() => {
      expect(playaNameInput.value).toBe("Sparkle");
    });
  });

  it("renders directory display name select", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Directory Display Name")).toBeTruthy();
  });

  it("allows changing directory display name", async () => {
    render(<Wrapper />);
    const select = screen.getByLabelText("Directory Display Name") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "playa_name" } });
    await waitFor(() => {
      expect(select.value).toBe("playa_name");
    });
  });

  it("shows admin title field when isAdmin is true", () => {
    render(<Wrapper isAdmin={true} />);
    expect(screen.getByLabelText("Title / Position *")).toBeTruthy();
  });

  it("hides admin title field when isAdmin is false", () => {
    render(<Wrapper isAdmin={false} />);
    expect(screen.queryByLabelText("Title / Position *")).toBeNull();
  });

  it("allows changing admin title", async () => {
    render(<Wrapper isAdmin={true} />);
    const input = screen.getByLabelText("Title / Position *") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Camp Lead" } });
    await waitFor(() => {
      expect(input.value).toBe("Camp Lead");
    });
  });

  it("renders bio textarea", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("About Me")).toBeTruthy();
  });

  it("allows changing bio and shows character count", async () => {
    render(<Wrapper />);
    const bioTextarea = screen.getByLabelText("About Me") as HTMLTextAreaElement;
    fireEvent.change(bioTextarea, { target: { value: "Hello world" } });
    await waitFor(() => {
      expect(bioTextarea.value).toBe("Hello world");
      expect(screen.getByText("11/500 characters")).toBeTruthy();
    });
  });

  it("renders home city field", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Where are you from?")).toBeTruthy();
  });

  it("allows changing home city", async () => {
    render(<Wrapper />);
    const input = screen.getByLabelText("Where are you from?") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Los Angeles, CA" } });
    await waitFor(() => {
      expect(input.value).toBe("Los Angeles, CA");
    });
  });

  it("renders emergency contact fields", () => {
    render(<Wrapper />);
    const nameInput = document.getElementById("emergency_contact_name");
    const relInput = document.getElementById("emergency_contact_relationship");
    const phoneInput = document.getElementById("emergency_contact_phone");
    expect(nameInput).toBeTruthy();
    expect(relInput).toBeTruthy();
    expect(phoneInput).toBeTruthy();
  });

  it("allows changing emergency contact fields", async () => {
    render(<Wrapper />);
    const nameInput = document.getElementById("emergency_contact_name") as HTMLInputElement;
    const relInput = document.getElementById("emergency_contact_relationship") as HTMLInputElement;
    const phoneInput = document.getElementById("emergency_contact_phone") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Mom" } });
    fireEvent.change(relInput, { target: { value: "Mother" } });
    fireEvent.change(phoneInput, { target: { value: "555-0000" } });
    await waitFor(() => {
      expect(nameInput.value).toBe("Mom");
      expect(relInput.value).toBe("Mother");
      expect(phoneInput.value).toBe("555-0000");
    });
  });

  it("renders birthday field", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Birthday")).toBeTruthy();
  });

  it("allows changing birthday", async () => {
    render(<Wrapper />);
    const input = screen.getByLabelText("Birthday") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "1990-01-15" } });
    await waitFor(() => {
      expect(input.value).toBe("1990-01-15");
    });
  });

  it("renders tshirt size select", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("T-Shirt Size")).toBeTruthy();
  });

  it("allows changing tshirt size", async () => {
    render(<Wrapper />);
    const select = screen.getByLabelText("T-Shirt Size") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "L" } });
    await waitFor(() => {
      expect(select.value).toBe("L");
    });
  });

  it("shows referrer badge when initialReferrer is provided", () => {
    render(<Wrapper initialReferrer={{ id: "ref-1", displayName: "Bob S.", fullName: "Bob Smith" }} />);
    expect(screen.getByText("Referred by Bob S.")).toBeTruthy();
  });

  it("shows referrer search input when no referrer is set", () => {
    render(<Wrapper />);
    expect(screen.getByPlaceholderText("Search for a member...")).toBeTruthy();
  });

  it("clears referrer when X button is clicked", async () => {
    render(<Wrapper initialReferrer={{ id: "ref-1", displayName: "Bob S.", fullName: "Bob Smith" }} />);
    expect(screen.getByText("Referred by Bob S.")).toBeTruthy();

    // Click the X button to clear the referrer
    const clearButtons = screen.getAllByRole("button");
    const clearButton = clearButtons.find((btn) => btn.closest(".btn-circle"));
    expect(clearButton).toBeTruthy();
    fireEvent.click(clearButton!);

    await waitFor(() => {
      expect(screen.queryByText("Referred by Bob S.")).toBeNull();
      expect(screen.getByPlaceholderText("Search for a member...")).toBeTruthy();
    });
  });

  it("shows search results and allows selecting a referrer", async () => {
    const { searchMembers } = await import("../actions");
    vi.mocked(searchMembers).mockResolvedValue([{ id: "ref-2", displayName: "Alice W.", fullName: "Alice Wonder" }]);

    render(<Wrapper />);
    const searchInput = screen.getByPlaceholderText("Search for a member...");
    fireEvent.change(searchInput, { target: { value: "Alice" } });

    await waitFor(() => {
      expect(screen.getByText("Alice W.")).toBeTruthy();
    });

    // Click search result to select
    fireEvent.click(screen.getByText("Alice W."));

    await waitFor(() => {
      expect(screen.getByText("Referred by Alice W.")).toBeTruthy();
      expect(screen.queryByPlaceholderText("Search for a member...")).toBeNull();
    });
  });

  it("does not search when query is less than 2 characters", async () => {
    const { searchMembers } = await import("../actions");
    vi.mocked(searchMembers).mockClear();

    render(<Wrapper />);
    const searchInput = screen.getByPlaceholderText("Search for a member...");
    fireEvent.change(searchInput, { target: { value: "A" } });

    // Wait a bit for debounce
    await new Promise((r) => setTimeout(r, 400));
    expect(searchMembers).not.toHaveBeenCalled();
  });

  it("renders years attended badges when member has years", () => {
    render(<Wrapper memberOverrides={{ years_attended: [2023, 2024, 2025] }} />);
    expect(screen.getByText("2025")).toBeTruthy();
    expect(screen.getByText("2024")).toBeTruthy();
    expect(screen.getByText("2023")).toBeTruthy();
  });

  it("does not render years attended section when member has no years", () => {
    render(<Wrapper memberOverrides={{ years_attended: [] }} />);
    expect(screen.queryByText("Years at camp")).toBeNull();
  });

  it("renders directory display name with all three options", () => {
    render(<Wrapper />);
    const select = screen.getByLabelText("Directory Display Name") as HTMLSelectElement;
    const options = Array.from(select.querySelectorAll("option"));
    expect(options.some((o) => o.value === "name")).toBe(true);
    expect(options.some((o) => o.value === "playa_name")).toBe(true);
    expect(options.some((o) => o.value === "both")).toBe(true);
  });
});
