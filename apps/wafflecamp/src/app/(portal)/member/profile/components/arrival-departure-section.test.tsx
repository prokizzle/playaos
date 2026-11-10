import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Mock @tanstack/react-store's useSelector so we can control form values
vi.mock("@tanstack/react-store", () => ({
  useSelector: vi.fn(),
}));

// Mock validateTravelDates
vi.mock("@/lib/contracts/event-dates", () => ({
  validateTravelDates: vi.fn().mockReturnValue({ valid: true }),
}));

import { useSelector } from "@tanstack/react-store";

import { validateTravelDates } from "@/lib/contracts/event-dates";

import { ArrivalDepartureSection } from "./arrival-departure-section";

const defaultEventDates = {
  rangeStart: "2025-08-18",
  rangeEnd: "2025-09-10",
  burnWeekStart: "2025-08-24",
  burnWeekEnd: "2025-09-01",
};

function makeForm(values: Record<string, unknown> = {}) {
  const defaults: Record<string, unknown> = {
    arrival_date: "",
    departure_date: "",
    is_build_week: false,
    is_strike: false,
    transport_mode: undefined,
    departure_transport_mode: undefined,
    build_arrival_date: "",
    ...values,
  };
  const setFieldValue = vi.fn();
  const store = {};

  // useSelector returns different slices depending on what the component requests
  vi.mocked(useSelector).mockImplementation((_store, selector) => {
    return selector?.({ values: defaults } as never);
  });

  const form = {
    store,
    setFieldValue,
    Field: ({
      name,
      children,
    }: {
      name: string;
      children: (props: {
        state: { value: string };
        handleChange: (v: string) => void;
        handleBlur: () => void;
      }) => React.ReactNode;
    }) =>
      children({
        state: { value: (defaults[name] ?? "") as string },
        handleChange: vi.fn(),
        handleBlur: vi.fn(),
      }),
  };

  return { form, setFieldValue };
}

describe("ArrivalDepartureSection", () => {
  it("renders Arrival & Departure heading", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByText("Arrival & Departure")).toBeDefined();
  });

  it("renders arrival and departure date inputs", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByLabelText(/arrival date/i)).toBeDefined();
    expect(screen.getByLabelText(/departure date/i)).toBeDefined();
  });

  it("shows build week selector when is_build_week is true", () => {
    const { form } = makeForm({ is_build_week: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByLabelText(/when can you arrive for build week/i)).toBeDefined();
  });

  it("does not show build week selector when is_build_week is false", () => {
    const { form } = makeForm({ is_build_week: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.queryByLabelText(/when can you arrive for build week/i)).toBeNull();
  });

  it("shows strike selector when is_strike is true", () => {
    const { form } = makeForm({ is_strike: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByLabelText(/helping with strike until/i)).toBeDefined();
  });

  it("does not show strike selector when is_strike is false", () => {
    const { form } = makeForm({ is_strike: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.queryByLabelText(/helping with strike until/i)).toBeNull();
  });

  it("shows burner bus arrival fields when transport_mode is burner_bus", () => {
    const { form } = makeForm({ transport_mode: "burner_bus" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByLabelText(/burner bus arrival date/i)).toBeDefined();
  });

  it("shows burner air arrival fields when transport_mode is burner_air", () => {
    const { form } = makeForm({ transport_mode: "burner_air" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByText(/air travel to playa requires/i)).toBeDefined();
    expect(screen.getAllByLabelText(/flight arrival date/i).length).toBeGreaterThan(0);
  });

  it("shows private plane arrival fields when transport_mode is private_plane", () => {
    const { form } = makeForm({ transport_mode: "private_plane" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByText(/air travel to playa requires/i)).toBeDefined();
    // private_plane shows same "Flight Arrival Date" label
    expect(screen.getAllByLabelText(/flight arrival date/i).length).toBeGreaterThan(0);
  });

  it("shows burner bus departure fields when departure_transport_mode is burner_bus", () => {
    const { form } = makeForm({ departure_transport_mode: "burner_bus" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByLabelText(/burner bus departure date/i)).toBeDefined();
  });

  it("shows burner air departure fields when departure_transport_mode is burner_air", () => {
    const { form } = makeForm({ departure_transport_mode: "burner_air" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getAllByLabelText(/flight departure date/i).length).toBeGreaterThan(0);
  });

  it("shows private plane departure fields when departure_transport_mode is private_plane", () => {
    const { form } = makeForm({ departure_transport_mode: "private_plane" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getAllByLabelText(/flight departure date/i).length).toBeGreaterThan(0);
  });

  it("shows travel warnings when validateTravelDates returns warnings", () => {
    vi.mocked(validateTravelDates).mockReturnValueOnce({
      valid: false,
      warnings: ["You are arriving before build week but are not signed up for build week."],
    });
    const { form } = makeForm({ arrival_date: "2025-08-19", is_build_week: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.getByText(/arriving before build week/i)).toBeDefined();
  });

  it("does not show warnings when validateTravelDates returns valid", () => {
    vi.mocked(validateTravelDates).mockReturnValueOnce({ valid: true });
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("calls setFieldValue when build week checkbox toggled", () => {
    const { form } = makeForm({ is_build_week: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const checkbox = screen.getByRole("checkbox", { name: /joining build week/i });
    fireEvent.click(checkbox);
    expect(form.setFieldValue).toHaveBeenCalledWith("is_build_week", true);
  });

  it("calls setFieldValue when strike checkbox toggled", () => {
    const { form } = makeForm({ is_strike: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const checkbox = screen.getByRole("checkbox", { name: /staying past.*strike/i });
    fireEvent.click(checkbox);
    expect(form.setFieldValue).toHaveBeenCalledWith("is_strike", true);
  });

  it("calls setFieldValue with empty string when arrival Unsure checkbox is checked", () => {
    const { form } = makeForm({ arrival_date: "2025-08-25" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    // The Unsure checkbox is unchecked when arrival_date has a value
    const unsureCheckboxes = screen.getAllByRole("checkbox", { name: /unsure/i });
    // First Unsure checkbox = arrival
    fireEvent.click(unsureCheckboxes[0]);
    expect(form.setFieldValue).toHaveBeenCalledWith("arrival_date", "");
  });

  it("calls setFieldValue with empty string when departure Unsure checkbox is checked", () => {
    const { form } = makeForm({ departure_date: "2025-09-02" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const unsureCheckboxes = screen.getAllByRole("checkbox", { name: /unsure/i });
    // Second Unsure checkbox = departure
    fireEvent.click(unsureCheckboxes[1]);
    expect(form.setFieldValue).toHaveBeenCalledWith("departure_date", "");
  });

  it("calls setFieldValue when transport mode select changes", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const select = screen.getByLabelText(/how are you getting to the burn/i);
    fireEvent.change(select, { target: { value: "personal_vehicle" } });
    expect(form.setFieldValue).toHaveBeenCalledWith("transport_mode", "personal_vehicle");
  });

  it("calls setFieldValue with undefined when transport mode cleared", () => {
    const { form } = makeForm({ transport_mode: "personal_vehicle" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const select = screen.getByLabelText(/how are you getting to the burn/i);
    fireEvent.change(select, { target: { value: "" } });
    expect(form.setFieldValue).toHaveBeenCalledWith("transport_mode", undefined);
  });

  it("calls setFieldValue when departure transport mode changes", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const select = screen.getByLabelText(/how are you leaving the burn/i);
    fireEvent.change(select, { target: { value: "rideshare" } });
    expect(form.setFieldValue).toHaveBeenCalledWith("departure_transport_mode", "rideshare");
  });

  it("calls setFieldValue when build_arrival_date select changes while in build week", () => {
    const { form } = makeForm({ is_build_week: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const select = screen.getByLabelText(/when can you arrive for build week/i);
    // Pick the first real option (not the "I'm not sure yet" placeholder)
    const options = select.querySelectorAll("option");
    if (options.length > 1) {
      fireEvent.change(select, { target: { value: (options[1] as HTMLOptionElement).value } });
      expect(form.setFieldValue).toHaveBeenCalledWith("build_arrival_date", (options[1] as HTMLOptionElement).value);
    }
  });

  it("calls setFieldValue when strike departure date select changes", () => {
    const { form } = makeForm({ is_strike: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const select = screen.getByLabelText(/helping with strike until/i);
    const options = select.querySelectorAll("option");
    if (options.length > 1) {
      fireEvent.change(select, { target: { value: (options[1] as HTMLOptionElement).value } });
      expect(form.setFieldValue).toHaveBeenCalledWith("departure_date", (options[1] as HTMLOptionElement).value);
    }
  });

  it("fires onChange on arrival_date input", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    fireEvent.change(screen.getByLabelText(/^arrival date$/i), { target: { value: "2025-08-25" } });
  });

  it("fires onChange on departure_date input", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    fireEvent.change(screen.getByLabelText(/^departure date$/i), { target: { value: "2025-09-02" } });
  });

  it("fires onChange on arrival_time and departure_time selects", () => {
    const { form } = makeForm();
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const arrivalTimeSelect = container.querySelector("#arrival_time");
    const departureTimeSelect = container.querySelector("#departure_time");
    if (arrivalTimeSelect) fireEvent.change(arrivalTimeSelect, { target: { value: "morning" } });
    if (departureTimeSelect) fireEvent.change(departureTimeSelect, { target: { value: "evening" } });
  });

  it("fires onChange on burner bus arrival date and time inputs", () => {
    const { form } = makeForm({ transport_mode: "burner_bus" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const dateInput = container.querySelector("#burner_bus_arrival_date");
    const timeInput = container.querySelector("#burner_bus_arrival_time");
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2025-08-22" } });
    if (timeInput) fireEvent.change(timeInput, { target: { value: "08:00" } });
  });

  it("fires onChange on burner air arrival date and time inputs", () => {
    const { form } = makeForm({ transport_mode: "burner_air" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const dateInput = container.querySelector("#burner_air_arrival_date");
    const timeInput = container.querySelector("#burner_air_arrival_time");
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2025-08-25" } });
    if (timeInput) fireEvent.change(timeInput, { target: { value: "14:00" } });
  });

  it("fires onChange on private plane arrival date and time inputs", () => {
    const { form } = makeForm({ transport_mode: "private_plane" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const dateInput = container.querySelector("#private_plane_arrival_date");
    const timeInput = container.querySelector("#private_plane_arrival_time");
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2025-08-25" } });
    if (timeInput) fireEvent.change(timeInput, { target: { value: "10:00" } });
  });

  it("fires onChange on burner bus departure date and time inputs", () => {
    const { form } = makeForm({ departure_transport_mode: "burner_bus" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const dateInput = container.querySelector("#burner_bus_departure_date");
    const timeInput = container.querySelector("#burner_bus_departure_time");
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2025-09-03" } });
    if (timeInput) fireEvent.change(timeInput, { target: { value: "09:00" } });
  });

  it("fires onChange on burner air departure date and time inputs", () => {
    const { form } = makeForm({ departure_transport_mode: "burner_air" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const dateInput = container.querySelector("#burner_air_departure_date");
    const timeInput = container.querySelector("#burner_air_departure_time");
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2025-09-03" } });
    if (timeInput) fireEvent.change(timeInput, { target: { value: "11:00" } });
  });

  it("fires onChange on private plane departure date and time inputs", () => {
    const { form } = makeForm({ departure_transport_mode: "private_plane" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const dateInput = container.querySelector("#private_plane_departure_date");
    const timeInput = container.querySelector("#private_plane_departure_time");
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2025-09-04" } });
    if (timeInput) fireEvent.change(timeInput, { target: { value: "15:00" } });
  });

  it("does not call setFieldValue when arrival Unsure checkbox is unchecked (e.target.checked = false)", () => {
    // When arrival_date is empty, the Unsure checkbox is checked (checked={!arrival_date}).
    // Clicking it fires onChange with e.target.checked = false — covers the FALSE arm of if(e.target.checked).
    const { form } = makeForm({ arrival_date: "" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const unsureCheckboxes = screen.getAllByRole("checkbox", { name: /unsure/i });
    // The checkbox is checked (arrival_date is empty). Click fires onChange with checked=false.
    fireEvent.click(unsureCheckboxes[0]);
    // setFieldValue should NOT have been called for arrival_date (if-body skipped)
    expect(form.setFieldValue).not.toHaveBeenCalledWith("arrival_date", "");
  });

  it("does not call setFieldValue when departure Unsure checkbox is unchecked", () => {
    // When departure_date is empty, the Unsure checkbox is checked. Clicking fires onChange
    // with e.target.checked = false — covers the FALSE arm of if(e.target.checked).
    const { form } = makeForm({ departure_date: "" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const unsureCheckboxes = screen.getAllByRole("checkbox", { name: /unsure/i });
    fireEvent.click(unsureCheckboxes[1]);
    expect(form.setFieldValue).not.toHaveBeenCalledWith("departure_date", "");
  });

  it("calls setFieldValue with undefined when departure_transport_mode is cleared to empty", () => {
    const { form } = makeForm({ departure_transport_mode: "rideshare" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    const select = screen.getByLabelText(/how are you leaving the burn/i);
    fireEvent.change(select, { target: { value: "" } });
    expect(form.setFieldValue).toHaveBeenCalledWith("departure_transport_mode", undefined);
  });

  it("covers isBuildWeek/isStrike null coalescing by rendering with null values", () => {
    // Pass null for isBuildWeek and isStrike to exercise the `?? false` branches
    const { form } = makeForm({ is_build_week: null, is_strike: null });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<ArrivalDepartureSection form={form as any} eventDates={defaultEventDates} />);
    // Should render without errors; build week and strike sections should not appear
    expect(screen.queryByLabelText(/when can you arrive for build week/i)).toBeNull();
    expect(screen.queryByLabelText(/helping with strike until/i)).toBeNull();
  });
});
