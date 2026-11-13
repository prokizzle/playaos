import { ApiClientError, type MemberShiftView } from "@playaos/api-client";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MemberShiftsPage from "./page";

const read = vi.hoisted(() => vi.fn());
const configuredYear = vi.hoisted(() => vi.fn());
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(async () => ({
    domains: {
      shifts: { getMemberSchedule: read },
      importantDates: { getConfiguredActiveYear: configuredYear },
      memberPortal: { listPublishedEvents: vi.fn(async () => []) },
    },
  })),
}));
// The page reads the shell's selection (playa-0i3qp.11.140); none here, so it reads as on main.
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => ({ kind: "none" }) }));
// ShellScopeMatch reads the router to reload on a scope mismatch.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const data: MemberShiftView = {
  year: 2027,
  eventId: null,
  arrivalDate: "2027-08-20",
  departureDate: "2027-09-02",
  shifts: [
    {
      signupId: "yesterday",
      shiftId: "shift-1",
      shiftTypeName: "Yesterday's kitchen",
      shiftDate: "2027-08-24",
      startTime: "09:00:00",
      endTime: "13:00:00",
      status: "completed",
      coworkers: ["Past Friend"],
    },
    {
      signupId: "today",
      shiftId: "shift-2",
      shiftTypeName: "Today's kitchen",
      shiftDate: "2027-08-25",
      startTime: null,
      endTime: null,
      status: "assigned",
      coworkers: ["Camp Friend"],
    },
  ],
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // UTC is August 26, while camp's Pacific date is still August 25.
  vi.setSystemTime(new Date("2027-08-26T02:00:00Z"));
  read.mockReset();
  read.mockResolvedValue(data);
  configuredYear.mockReset();
  configuredYear.mockResolvedValue(2027);
});
afterEach(() => vi.useRealTimers());

describe("Wafflecamp shared member shift schedule", () => {
  it("renders canonical own shifts readonly using camp-local today and preserves coworkers/history", async () => {
    render(await MemberShiftsPage());
    const upcoming = screen.getByRole("heading", { name: "Upcoming Shifts" }).closest("section");
    expect(within(upcoming as HTMLElement).getByText("Today's kitchen")).toBeInTheDocument();
    expect(screen.getByText("Camp Friend")).toBeInTheDocument();
    expect(screen.getByText("Past Friend")).toBeInTheDocument();
    expect(screen.getByText("Yesterday's kitchen")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(read).toHaveBeenCalledOnce();
  });

  it("retains the host travel-date gate instead of rendering assignments or enabling signup", async () => {
    read.mockResolvedValue({ ...data, departureDate: null });
    render(await MemberShiftsPage());
    expect(screen.getByRole("heading", { name: "Set Your Travel Dates" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Set departure date" })).toHaveAttribute("href", "/member/profile");
    expect(screen.queryByText("Today's kitchen")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sign up/i })).not.toBeInTheDocument();
  });

  it("propagates unavailable reads rather than showing an empty or unlocked schedule", async () => {
    read.mockRejectedValue(new Error("Schedule unavailable"));
    await expect(MemberShiftsPage()).rejects.toThrow("Schedule unavailable");
  });

  it("shows an unconfigured state without reading the schedule when no camp year is configured", async () => {
    configuredYear.mockResolvedValue(null);
    render(await MemberShiftsPage());
    expect(screen.getByRole("alert")).toHaveTextContent("No active camp year is configured");
    expect(read).not.toHaveBeenCalled();
  });

  it("shows an unavailable state instead of throwing when the camp year has several events", async () => {
    read.mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event"));
    render(await MemberShiftsPage());
    expect(screen.getByRole("alert")).toHaveTextContent("more than one camp event");
    expect(screen.queryByText("Today's kitchen")).not.toBeInTheDocument();
  });
});
