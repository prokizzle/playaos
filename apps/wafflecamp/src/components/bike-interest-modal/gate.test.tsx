import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const { mockBackend, mockCreateClient } = vi.hoisted(() => ({
  mockBackend: vi.fn(() => "legacy"),
  mockCreateClient: vi.fn(),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: mockBackend }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient.mockImplementation(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockMaybeSingle })),
          })),
        })),
      })),
    }),
  ),
}));

vi.mock("./gate-client", () => ({
  BikeInterestModalClient: () => <div data-testid="modal-open" />,
}));

import { BikeInterestModalGate } from "./gate";

const makeActions = () => ({ submitBikeInterest: vi.fn() });

describe("BikeInterestModalGate", () => {
  it("renders nothing when no user is signed in", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("renders nothing when no member_camp_years row exists for current year", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("renders the modal when row exists and wants_bike_rental is null", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: null, bike_type_preference: null, attendance_response: "attending" },
      error: null,
    });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { getByTestId } = render(ui);
    expect(getByTestId("modal-open")).toBeInTheDocument();
  });

  it("does NOT render the modal when wants_bike_rental is already true", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: true, bike_type_preference: "ebike", attendance_response: "attending" },
      error: null,
    });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("does NOT render the modal when wants_bike_rental is false", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: false, bike_type_preference: null, attendance_response: "attending" },
      error: null,
    });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("does NOT render the modal when attendance_response is not_attending", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: null, bike_type_preference: null, attendance_response: "not_attending" },
      error: null,
    });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("does NOT render the modal when attendance_response is null", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: null, bike_type_preference: null, attendance_response: null },
      error: null,
    });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("renders nothing if the query throws (graceful degradation)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  // The modal reads and writes the legacy clock-year row. Under PlayaOS its submit has no scope and
  // would save to the configured year, not the event the shell shows (#2509 review round 3), and the
  // shell's own bike page already asks under the selected event. So it never opens there, even with a
  // legacy Supabase session left over from before the cutover.
  it("renders nothing and opens no legacy client under the PlayaOS backend", async () => {
    mockBackend.mockReturnValueOnce("playaos");
    mockCreateClient.mockClear();
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: null, bike_type_preference: null, attendance_response: "attending" },
      error: null,
    });
    const ui = await BikeInterestModalGate({ actions: makeActions() });
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
