import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShiftRosterTab } from "./shift-roster-tab";

const m = vi.hoisted(() => ({ backend: "playaos", createClient: vi.fn() }));
vi.mock("@/lib/playaos/backend-context", () => ({ usePlayaosBackend: () => m.backend }));
vi.mock("@/lib/supabase/client", () => ({ createClient: m.createClient }));
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  m.backend = "playaos";
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("roster refresh after cutover", () => {
  it("refreshes the member-bound roster every 15 seconds without opening a legacy subscription", async () => {
    const fetchRoster = vi.fn().mockResolvedValue({ roster: [] });
    const view = render(<ShiftRosterTab actions={{ fetchRoster, onAssignSelected: vi.fn() }} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchRoster).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(fetchRoster).toHaveBeenCalledTimes(2);
    expect(m.createClient).not.toHaveBeenCalled();
    view.unmount();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fetchRoster).toHaveBeenCalledTimes(2);
  });
  it("retains roster controls while a background refresh is pending", async () => {
    let finish: ((value: { roster: [] }) => void) | undefined;
    const pending = new Promise<{ roster: [] }>((resolve) => {
      finish = resolve;
    });
    const fetchRoster = vi.fn().mockResolvedValueOnce({ roster: [] }).mockReturnValueOnce(pending);
    const view = render(<ShiftRosterTab actions={{ fetchRoster, onAssignSelected: vi.fn() }} />);
    await act(async () => {
      await Promise.resolve();
    });
    const all = screen.getByRole("button", { name: "All", exact: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.getByRole("button", { name: "All", exact: true })).toBe(all);
    await act(async () => {
      finish?.({ roster: [] });
    });
    view.unmount();
  });
});
