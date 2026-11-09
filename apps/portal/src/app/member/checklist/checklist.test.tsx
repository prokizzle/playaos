// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fake timers prevent ToastProvider's auto-dismiss setTimeouts from leaking
// across tests. shouldAdvanceTime keeps real wall-clock progression so
// findByText/findByRole polling still works.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  cleanup();
});

import { ToastProvider } from "@playa-os/portal-ui/ui/toast";

import { Checklist, type ChecklistActions } from "./checklist";

const ok = { success: true as const, data: undefined };
let actions: { [K in keyof ChecklistActions]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  actions = {
    toggleItem: vi.fn().mockResolvedValue(ok),
    toggleCustomItem: vi.fn().mockResolvedValue(ok),
    addCustomItem: vi.fn().mockResolvedValue(ok),
    deleteCustomItem: vi.fn().mockResolvedValue(ok),
  };
});

const categories = [{ id: "cat-1", name: "Packing" }];

function item(overrides: Partial<Parameters<typeof Checklist>[0]["items"][number]> = {}) {
  return {
    id: "item-1",
    category_id: "cat-1",
    name: "Bring water",
    notes: null,
    first_timer_only: false,
    completed: false,
    isCustom: false,
    ...overrides,
  };
}

function renderChecklist(items: ReturnType<typeof item>[]) {
  return render(
    <ToastProvider>
      <Checklist categories={categories} items={items} actions={actions as unknown as ChecklistActions} />
    </ToastProvider>,
  );
}

// These failures used to call sonner's `toast.error`, but no <Toaster/> is
// mounted in apps/portal — so every failure was silent. The tests render the
// real ToastProvider and assert its live region receives the message.
describe("Checklist actions", () => {
  it("calls the scope-bound toggle with only the item arguments", async () => {
    renderChecklist([item()]);

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox"));
    });

    expect(actions.toggleItem).toHaveBeenCalledWith("item-1", true);
    expect(actions.toggleCustomItem).not.toHaveBeenCalled();
  });
});

describe("Checklist failure feedback", () => {
  it("announces a failed template toggle", async () => {
    actions.toggleItem.mockResolvedValue({
      success: false,
      error: "Could not save that item.",
      code: "UNKNOWN",
    });

    renderChecklist([item()]);

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox"));
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save that item.");
  });

  it("announces a failed custom-item toggle", async () => {
    actions.toggleCustomItem.mockResolvedValue({
      success: false,
      error: "Custom item failed.",
      code: "UNKNOWN",
    });

    renderChecklist([item({ isCustom: true })]);

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox"));
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Custom item failed.");
  });

  it("announces a failed delete", async () => {
    actions.deleteCustomItem.mockResolvedValue({
      success: false,
      error: "Delete failed.",
      code: "UNKNOWN",
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderChecklist([item({ isCustom: true })]);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /delete item/i }));
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Delete failed.");
  });

  it("announces a failed add", async () => {
    actions.addCustomItem.mockResolvedValue({ success: false, error: "Add failed.", code: "UNKNOWN" });

    renderChecklist([item()]);

    // Reveal the add form, then submit it.
    fireEvent.click(screen.getByRole("button", { name: /^add$/i }));
    const form = screen.getByPlaceholderText(/new item/i).closest("form");
    expect(form).not.toBeNull();
    await act(async () => {
      fireEvent.submit(form as HTMLFormElement);
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Add failed.");
  });
});
