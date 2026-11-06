// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Shift } from "@playaos/api-client";
import { ShiftTable } from "./shift-table";
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});
function shift(maxSlots: number | null): Shift {
  return {
    id: "shift",
    orgId: "camp",
    year: 2027,
    eventId: null,
    shiftDate: "2027-08-20",
    startTime: "09:00",
    endTime: "11:00",
    maxSlots,
    isPublished: true,
    shiftType: { id: "type", name: "Kitchen", description: null },
    shiftSignups: [
      { id: "active", userId: "active", status: "signed_up", role: null },
      { id: "canceled", userId: "canceled", status: "signed_up", role: null, canceledAt: "2027-01-01" },
      { id: "queued", userId: "queued", status: "signed_up", role: null, waitlistedAt: "2027-01-01" },
    ],
  };
}
it("counts only occupying signups instead of queued or canceled history", () => {
  render(<ShiftTable shifts={[shift(3)]} memberById={{}} />);
  expect(screen.getByText("1 / 3")).toBeTruthy();
  expect(screen.queryByText("3 / 3")).toBeNull();
});
it("keeps stored zero distinct from unspecified capacity", () => {
  render(<ShiftTable shifts={[shift(0), { ...shift(null), id: "unknown" }]} memberById={{}} />);
  expect(screen.getByText("1 / 0")).toBeTruthy();
  expect(screen.getByText("1 / capacity not specified")).toBeTruthy();
});
