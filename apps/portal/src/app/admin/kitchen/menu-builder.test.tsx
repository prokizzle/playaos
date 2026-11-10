import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  createMenuItem: vi.fn(),
  deleteMenuItem: vi.fn(),
  addIngredient: vi.fn(),
  removeIngredient: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { MenuBuilder } from "./menu-builder";
import { FORBIDDEN, READ_ONLY } from "./menu-form-errors.test-helpers";
import { MENU_ACTION_FALLBACK_ERROR } from "./run-menu-action";

const item = {
  id: "item-1",
  date: "2026-08-25",
  meal_type: "dinner",
  name: "Tacos",
  description: null,
  is_vegan: null,
  is_vegetarian: null,
  is_gluten_free: null,
  ingredients: [],
};

function openAndSubmit() {
  fireEvent.click(screen.getByRole("button", { name: /Add Menu Item/ }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-08-25" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Tacos" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockReset().mockResolvedValue({ success: true, data: undefined });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe("MenuBuilder add form (playa-0i3qp.11.20)", () => {
  it.each([
    ["EVENT_READ_ONLY", READ_ONLY],
    ["FORBIDDEN", FORBIDDEN],
  ])("stays open and shows the %s message", async (_code, failure) => {
    actions.createMenuItem.mockResolvedValue(failure);
    render(<MenuBuilder menuItems={[]} scopeToken="scope-1" />);

    openAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(failure.error);
    // The draft survives the refusal (#2394 review).
    expect(screen.getByLabelText("Name")).toHaveValue("Tacos");
    expect(screen.getByLabelText("Date")).toHaveValue("2026-08-25");
    expect(actions.createMenuItem).toHaveBeenCalledWith("scope-1", expect.any(FormData));
  });

  it("stays open with a fallback message when the action throws", async () => {
    actions.createMenuItem.mockRejectedValue(new Error("network"));
    render(<MenuBuilder menuItems={[]} scopeToken="scope-1" />);

    openAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(MENU_ACTION_FALLBACK_ERROR);
    // The draft survives the refusal (#2394 review).
    expect(screen.getByLabelText("Name")).toHaveValue("Tacos");
    expect(screen.getByLabelText("Date")).toHaveValue("2026-08-25");
  });

  it("closes when the item saves", async () => {
    render(<MenuBuilder menuItems={[]} scopeToken="scope-1" />);

    openAndSubmit();

    await waitFor(() => expect(screen.queryByLabelText("Name")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("MenuBuilder item actions (playa-0i3qp.11.20)", () => {
  it("shows the error when deleting an item is refused", async () => {
    actions.deleteMenuItem.mockResolvedValue(READ_ONLY);
    render(<MenuBuilder menuItems={[item]} scopeToken="scope-1" />);

    const card = screen.getByRole("button", { name: /Tacos/ });
    const deleteButton = card.querySelector("button");
    if (!deleteButton) throw new Error("delete button not rendered");
    fireEvent.click(deleteButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(READ_ONLY.error);
    expect(actions.deleteMenuItem).toHaveBeenCalledWith("scope-1", "item-1");
  });

  it("shows the error when adding an ingredient is refused", async () => {
    actions.addIngredient.mockResolvedValue(FORBIDDEN);
    render(<MenuBuilder menuItems={[item]} scopeToken="scope-1" />);

    fireEvent.click(screen.getByRole("button", { name: /Tacos/ }));
    fireEvent.change(screen.getByLabelText("Ingredient name"), { target: { value: "Tortillas" } });
    fireEvent.click(screen.getByRole("button", { name: "Add ingredient" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(FORBIDDEN.error);
    expect(screen.getByLabelText("Ingredient name")).toHaveValue("Tortillas");
  });

  it("clears the ingredient field once it saves", async () => {
    render(<MenuBuilder menuItems={[item]} scopeToken="scope-1" />);

    fireEvent.click(screen.getByRole("button", { name: /Tacos/ }));
    fireEvent.change(screen.getByLabelText("Ingredient name"), { target: { value: "Tortillas" } });
    fireEvent.click(screen.getByRole("button", { name: "Add ingredient" }));

    await waitFor(() => expect(screen.getByLabelText("Ingredient name")).toHaveValue(""));
    expect(actions.addIngredient).toHaveBeenCalledWith("scope-1", "item-1", expect.any(FormData));
  });
});
