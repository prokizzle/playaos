import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  createMenuItem: vi.fn(),
  deleteMenuItem: vi.fn(),
  addIngredient: vi.fn(),
  removeIngredient: vi.fn(),
}));
vi.mock("../actions", () => actions);

import { FORBIDDEN, READ_ONLY } from "../menu-form-errors.test-helpers";
import { MENU_ACTION_FALLBACK_ERROR } from "../run-menu-action";
import { MenuPlanningClient } from "./menu-planning-client";

function renderClient() {
  render(<MenuPlanningClient menuItems={[]} dailyNotes={{}} eventDates={[]} headcounts={{}} scopeToken="scope-1" />);
}

function openAndSubmit() {
  fireEvent.click(screen.getByRole("button", { name: "Add Menu Item" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-08-25" } });
  fireEvent.change(screen.getByLabelText("Dish Name"), { target: { value: "Tacos" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
}

beforeEach(() => {
  actions.createMenuItem.mockReset().mockResolvedValue({ success: true, data: undefined });
});

describe("MenuPlanningClient add form (playa-0i3qp.11.20)", () => {
  it.each([
    ["EVENT_READ_ONLY", READ_ONLY],
    ["FORBIDDEN", FORBIDDEN],
  ])("stays open and shows the %s message", async (_code, failure) => {
    actions.createMenuItem.mockResolvedValue(failure);
    renderClient();

    openAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(failure.error);
    // The draft survives the refusal (#2394 review).
    expect(screen.getByLabelText("Dish Name")).toHaveValue("Tacos");
    expect(screen.getByLabelText("Date")).toHaveValue("2026-08-25");
    expect(actions.createMenuItem).toHaveBeenCalledWith("scope-1", expect.any(FormData));
  });

  it("stays open with a fallback message when the action throws", async () => {
    actions.createMenuItem.mockRejectedValue(new Error("network"));
    renderClient();

    openAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(MENU_ACTION_FALLBACK_ERROR);
    expect(screen.getByLabelText("Dish Name")).toHaveValue("Tacos");
  });

  it("closes when the item saves", async () => {
    renderClient();

    openAndSubmit();

    await waitFor(() => expect(screen.queryByLabelText("Dish Name")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears an old error when the form is reopened", async () => {
    actions.createMenuItem.mockResolvedValue(READ_ONLY);
    renderClient();
    openAndSubmit();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Add Menu Item" })); // close
    fireEvent.click(screen.getByRole("button", { name: "Add Menu Item" })); // reopen

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
