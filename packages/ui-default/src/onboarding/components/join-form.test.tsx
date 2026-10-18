import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { ShelterSearchResult, ShelterWizardActions } from "../shelter-wizard.types";
import { JoinForm } from "./join-form";

vi.mock("../flow-context", () => ({ useOnboardingNavigation: () => ({ refresh: vi.fn() }) }));
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
it("does not repopulate selectable shelters after the query is cleared", async () => {
  let finish: ((rows: ShelterSearchResult[]) => void) | undefined;
  const searchShelters = vi.fn(
    () =>
      new Promise<ShelterSearchResult[]>((resolve) => {
        finish = resolve;
      }),
  );
  const actions = { searchShelters } as unknown as ShelterWizardActions;
  render(<JoinForm actions={actions} onBack={vi.fn()} />);
  const input = screen.getByRole("textbox", { name: "Search shelters by name" });
  fireEvent.change(input, { target: { value: "Old" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  fireEvent.change(input, { target: { value: "" } });
  await act(async () =>
    finish?.([{ id: "old", name: "Old shelter", owner_name: null, shelter_type: "tent", current_occupants: 1 }]),
  );
  expect(screen.queryByText("Old shelter")).toBeNull();
  expect(screen.queryByRole("button", { name: /request to join/i })).toBeNull();
});
