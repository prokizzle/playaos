// @vitest-environment jsdom
import { useForm } from "@tanstack/react-form";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProfileFormData } from "../actions";
import { ArrivalDepartureSection } from "./arrival-departure-section";

function defaultValues(): ProfileFormData {
  return {
    first_name: "Jane",
    last_name: "Doe",
    playa_name: "",
    phone: "",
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
    bio: "",
    home_city: "",
    social_media: { instagram: "", twitter: "", tiktok: "", facebook: "" },
    show_socials_in_directory: false,
    directory_name_display: "name",
  };
}

/** Renders the section for the 2026 scope unless `withoutYear` (the admin editor, which has no scope). */
function Wrapper({ overrides, withoutYear = false }: { overrides?: Partial<ProfileFormData>; withoutYear?: boolean }) {
  const form = useForm({
    defaultValues: { ...defaultValues(), ...overrides },
    onSubmit: async () => {
      /* no-op */
    },
  });
  return <ArrivalDepartureSection form={form} year={withoutYear ? undefined : 2026} />;
}

function optionValues(select: HTMLSelectElement): string[] {
  return Array.from(select.querySelectorAll("option")).map((o) => o.value);
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("ArrivalDepartureSection", () => {
  it("renders arrival and departure date fields", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Arrival Date")).toBeTruthy();
    expect(screen.getByLabelText("Departure Date")).toBeTruthy();
  });

  it("renders arrival and departure time selects", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText(/Arrival Date/)).toBeTruthy();
    const arrivalTime = document.getElementById("arrival_time") as HTMLSelectElement;
    expect(arrivalTime).toBeTruthy();
    expect(arrivalTime.tagName).toBe("SELECT");
  });

  it("changes arrival date when user types", async () => {
    render(<Wrapper />);
    const arrivalDate = screen.getByLabelText("Arrival Date") as HTMLInputElement;
    fireEvent.change(arrivalDate, { target: { value: "2026-08-30" } });
    await waitFor(() => {
      expect(arrivalDate.value).toBe("2026-08-30");
    });
  });

  it("changes arrival time when user selects", async () => {
    render(<Wrapper />);
    const arrivalTime = document.getElementById("arrival_time") as HTMLSelectElement;
    fireEvent.change(arrivalTime, { target: { value: "morning" } });
    await waitFor(() => {
      expect(arrivalTime.value).toBe("morning");
    });
  });

  it("changes departure date when user types", async () => {
    render(<Wrapper />);
    const departureDate = screen.getByLabelText("Departure Date") as HTMLInputElement;
    fireEvent.change(departureDate, { target: { value: "2026-09-02" } });
    await waitFor(() => {
      expect(departureDate.value).toBe("2026-09-02");
    });
  });

  it("changes departure time when user selects", async () => {
    render(<Wrapper />);
    const departureTime = document.getElementById("departure_time") as HTMLSelectElement;
    fireEvent.change(departureTime, { target: { value: "evening" } });
    await waitFor(() => {
      expect(departureTime.value).toBe("evening");
    });
  });

  it("does not show build week date when unchecked", () => {
    render(<Wrapper />);
    expect(screen.queryByLabelText("When can you arrive for Build Week?")).toBeNull();
  });

  it("shows build week date options when build week is checked", async () => {
    render(<Wrapper />);
    const buildWeekCheckbox = screen.getByLabelText(/joining build week/i);
    fireEvent.click(buildWeekCheckbox);
    await waitFor(() => {
      expect(screen.getByLabelText("When can you arrive for Build Week?")).toBeTruthy();
    });
  });

  it("allows selecting a build week arrival date", async () => {
    render(<Wrapper overrides={{ is_build_week: true }} />);
    const select = screen.getByLabelText("When can you arrive for Build Week?") as HTMLSelectElement;
    expect(select).toBeTruthy();
    // Select first option after the "not sure" default
    const options = select.querySelectorAll("option");
    expect(options.length).toBeGreaterThan(1);
    fireEvent.change(select, { target: { value: options[1].value } });
    await waitFor(() => {
      expect(select.value).toBe(options[1].value);
    });
  });

  it("does not show strike date when unchecked", () => {
    render(<Wrapper />);
    expect(screen.queryByText(/helping with strike until/i)).toBeNull();
  });

  it("shows strike date options when strike is checked", async () => {
    render(<Wrapper />);
    const strikeCheckbox = screen.getByLabelText(/staying past the mandatory/i);
    fireEvent.click(strikeCheckbox);
    await waitFor(() => {
      expect(screen.getByText(/helping with strike until/i)).toBeTruthy();
    });
  });

  it("allows selecting a strike departure date", async () => {
    render(<Wrapper overrides={{ is_strike: true }} />);
    const select = screen.getByLabelText(/helping with strike until/i) as HTMLSelectElement;
    const options = select.querySelectorAll("option");
    expect(options.length).toBeGreaterThan(1);
    fireEvent.change(select, { target: { value: options[1].value } });
    await waitFor(() => {
      expect(select.value).toBe(options[1].value);
    });
  });

  it("builds the build-week and strike presets from the scope's year, not the clock", () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

    // Act
    render(<Wrapper overrides={{ is_build_week: true, is_strike: true }} />);

    // Assert
    const build = screen.getByLabelText("When can you arrive for Build Week?") as HTMLSelectElement;
    const strike = screen.getByLabelText(/helping with strike until/i) as HTMLSelectElement;
    expect(optionValues(build)).toEqual([
      "",
      "2026-08-22",
      "2026-08-23",
      "2026-08-24",
      "2026-08-25",
      "2026-08-26",
      "2026-08-27",
      "2026-08-28",
      "2026-08-29",
    ]);
    expect(optionValues(strike)[1]).toBe("2026-09-07");
    expect(optionValues(strike).at(-1)).toBe("2026-09-13");
    expect([...optionValues(build), ...optionValues(strike)].some((v) => v.startsWith("2031"))).toBe(false);
  });

  it("renders plain date inputs for build arrival and strike when there is no year (admin)", async () => {
    // Arrange
    render(
      <Wrapper
        withoutYear
        overrides={{
          is_build_week: true,
          is_strike: true,
          build_arrival_date: "2026-08-24",
          departure_date: "2026-09-10",
        }}
      />,
    );
    const build = screen.getByLabelText("When can you arrive for Build Week?") as HTMLInputElement;
    const strike = screen.getByLabelText(/helping with strike until/i) as HTMLInputElement;

    // Assert: stored values show as they are, not as "not sure"
    expect(build.tagName).toBe("INPUT");
    expect(build.type).toBe("date");
    expect(build.value).toBe("2026-08-24");
    expect(strike.tagName).toBe("INPUT");
    expect(strike.value).toBe("2026-09-10");

    // Act
    fireEvent.change(build, { target: { value: "2026-08-20" } });
    fireEvent.change(strike, { target: { value: "2026-09-12" } });

    // Assert: the strike input still drives the departure date
    await waitFor(() => {
      expect(build.value).toBe("2026-08-20");
      expect((screen.getByLabelText("Departure Date") as HTMLInputElement).value).toBe("2026-09-12");
    });
  });

  it("renders transport mode select", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("How are you getting to the burn?")).toBeTruthy();
  });

  it("changes transport mode when user selects", async () => {
    render(<Wrapper />);
    const transportSelect = screen.getByLabelText("How are you getting to the burn?") as HTMLSelectElement;
    fireEvent.change(transportSelect, { target: { value: "personal_vehicle" } });
    await waitFor(() => {
      expect(transportSelect.value).toBe("personal_vehicle");
    });
  });

  it("shows burner bus fields when transport mode is burner_bus", async () => {
    render(<Wrapper overrides={{ transport_mode: "burner_bus" }} />);
    expect(screen.getByLabelText("Burner Bus Arrival Date")).toBeTruthy();
    expect(screen.getByLabelText("Burner Bus Arrival Time")).toBeTruthy();
  });

  it("allows entering burner bus arrival date and time", async () => {
    render(<Wrapper overrides={{ transport_mode: "burner_bus" }} />);
    const dateInput = screen.getByLabelText("Burner Bus Arrival Date") as HTMLInputElement;
    const timeInput = screen.getByLabelText("Burner Bus Arrival Time") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-08-28" } });
    fireEvent.change(timeInput, { target: { value: "14:00" } });
    await waitFor(() => {
      expect(dateInput.value).toBe("2026-08-28");
      expect(timeInput.value).toBe("14:00");
    });
  });

  it("shows air travel notice for burner_air transport mode", () => {
    render(<Wrapper overrides={{ transport_mode: "burner_air" }} />);
    expect(screen.getByText(/Air travel to playa requires/i)).toBeTruthy();
    expect(screen.getByLabelText("Flight Arrival Date")).toBeTruthy();
    expect(screen.getByLabelText("Flight Arrival Time")).toBeTruthy();
  });

  it("shows air travel notice for private_plane transport mode", () => {
    render(<Wrapper overrides={{ transport_mode: "private_plane" }} />);
    expect(screen.getByText(/Air travel to playa requires/i)).toBeTruthy();
    expect(screen.getByLabelText("Flight Arrival Date")).toBeTruthy();
    expect(screen.getByLabelText("Flight Arrival Time")).toBeTruthy();
  });

  it("allows entering burner air arrival fields", async () => {
    render(<Wrapper overrides={{ transport_mode: "burner_air" }} />);
    const dateInput = screen.getByLabelText("Flight Arrival Date") as HTMLInputElement;
    const timeInput = screen.getByLabelText("Flight Arrival Time") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-08-29" } });
    fireEvent.change(timeInput, { target: { value: "10:00" } });
    await waitFor(() => {
      expect(dateInput.value).toBe("2026-08-29");
      expect(timeInput.value).toBe("10:00");
    });
  });

  it("allows entering private plane arrival fields", async () => {
    render(<Wrapper overrides={{ transport_mode: "private_plane" }} />);
    const dateInput = screen.getByLabelText("Flight Arrival Date") as HTMLInputElement;
    const timeInput = screen.getByLabelText("Flight Arrival Time") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-08-29" } });
    fireEvent.change(timeInput, { target: { value: "11:00" } });
    await waitFor(() => {
      expect(dateInput.value).toBe("2026-08-29");
      expect(timeInput.value).toBe("11:00");
    });
  });

  it("renders departure transport mode select", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("How are you leaving the burn?")).toBeTruthy();
  });

  it("changes departure transport mode", async () => {
    render(<Wrapper />);
    const select = screen.getByLabelText("How are you leaving the burn?") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "burner_bus" } });
    await waitFor(() => {
      expect(select.value).toBe("burner_bus");
    });
  });

  it("shows departure burner bus fields when departure_transport_mode is burner_bus", () => {
    render(<Wrapper overrides={{ departure_transport_mode: "burner_bus" }} />);
    expect(screen.getByLabelText("Burner Bus Departure Date")).toBeTruthy();
    expect(screen.getByLabelText("Burner Bus Departure Time")).toBeTruthy();
  });

  it("allows entering departure burner bus date and time", async () => {
    render(<Wrapper overrides={{ departure_transport_mode: "burner_bus" }} />);
    const dateInput = screen.getByLabelText("Burner Bus Departure Date") as HTMLInputElement;
    const timeInput = screen.getByLabelText("Burner Bus Departure Time") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-09-03" } });
    fireEvent.change(timeInput, { target: { value: "08:00" } });
    await waitFor(() => {
      expect(dateInput.value).toBe("2026-09-03");
      expect(timeInput.value).toBe("08:00");
    });
  });

  it("shows departure burner air fields when departure_transport_mode is burner_air", () => {
    render(<Wrapper overrides={{ departure_transport_mode: "burner_air" }} />);
    expect(screen.getByLabelText("Flight Departure Date")).toBeTruthy();
    expect(screen.getByLabelText("Flight Departure Time")).toBeTruthy();
  });

  it("allows entering departure burner air date and time", async () => {
    render(<Wrapper overrides={{ departure_transport_mode: "burner_air" }} />);
    const dateInput = screen.getByLabelText("Flight Departure Date") as HTMLInputElement;
    const timeInput = screen.getByLabelText("Flight Departure Time") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-09-04" } });
    fireEvent.change(timeInput, { target: { value: "15:00" } });
    await waitFor(() => {
      expect(dateInput.value).toBe("2026-09-04");
      expect(timeInput.value).toBe("15:00");
    });
  });

  it("shows departure private plane fields when departure_transport_mode is private_plane", () => {
    render(<Wrapper overrides={{ departure_transport_mode: "private_plane" }} />);
    expect(screen.getByLabelText("Flight Departure Date")).toBeTruthy();
    expect(screen.getByLabelText("Flight Departure Time")).toBeTruthy();
  });

  it("allows entering departure private plane date and time", async () => {
    render(<Wrapper overrides={{ departure_transport_mode: "private_plane" }} />);
    const dateInput = screen.getByLabelText("Flight Departure Date") as HTMLInputElement;
    const timeInput = screen.getByLabelText("Flight Departure Time") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-09-05" } });
    fireEvent.change(timeInput, { target: { value: "16:00" } });
    await waitFor(() => {
      expect(dateInput.value).toBe("2026-09-05");
      expect(timeInput.value).toBe("16:00");
    });
  });

  it("clears arrival date when unsure checkbox is checked", async () => {
    render(<Wrapper overrides={{ arrival_date: "2026-08-30" }} />);
    const arrivalDate = screen.getByLabelText("Arrival Date") as HTMLInputElement;
    expect(arrivalDate.value).toBe("2026-08-30");

    // Find the "Unsure" checkbox for arrival (first one)
    const unsureCheckboxes = screen.getAllByText("Unsure");
    const arrivalUnsureLabel = unsureCheckboxes[0].closest("label");
    const arrivalUnsureCheckbox = arrivalUnsureLabel?.querySelector("input[type='checkbox']") as HTMLInputElement;
    fireEvent.click(arrivalUnsureCheckbox);
    await waitFor(() => {
      expect(arrivalDate.value).toBe("");
    });
  });

  it("clears departure date when unsure checkbox is checked", async () => {
    render(<Wrapper overrides={{ departure_date: "2026-09-02" }} />);
    const departureDate = screen.getByLabelText("Departure Date") as HTMLInputElement;
    expect(departureDate.value).toBe("2026-09-02");

    const unsureCheckboxes = screen.getAllByText("Unsure");
    const departureUnsureLabel = unsureCheckboxes[1].closest("label");
    const departureUnsureCheckbox = departureUnsureLabel?.querySelector("input[type='checkbox']") as HTMLInputElement;
    fireEvent.click(departureUnsureCheckbox);
    await waitFor(() => {
      expect(departureDate.value).toBe("");
    });
  });

  it("does not show burner bus fields for personal_vehicle transport", () => {
    render(<Wrapper overrides={{ transport_mode: "personal_vehicle" }} />);
    expect(screen.queryByLabelText("Burner Bus Arrival Date")).toBeNull();
    expect(screen.queryByText(/Air travel to playa requires/i)).toBeNull();
  });

  it("hides departure-specific fields when departure mode is same as arrival (empty)", () => {
    render(<Wrapper />);
    expect(screen.queryByLabelText("Burner Bus Departure Date")).toBeNull();
    expect(screen.queryByLabelText("Flight Departure Date")).toBeNull();
  });

  it("renders unsure option in transport mode select", () => {
    render(<Wrapper />);
    const select = screen.getByLabelText("How are you getting to the burn?") as HTMLSelectElement;
    const options = Array.from(select.querySelectorAll("option"));
    expect(options.some((o) => o.value === "unsure")).toBe(true);
  });
});
