import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidShoppingCategory,
  assertValidShoppingCost,
  assertValidShoppingQuantity,
  calculateActualShoppingCost,
  calculateEstimatedShoppingCost,
  calculateShoppingProgress,
  getShoppingItemsForUser,
  getUnassignedShoppingItems,
  getUnpurchasedShoppingItems,
  groupShoppingByAssignee,
  groupShoppingByCategory,
  isShoppingItemAssigned,
  isShoppingItemComplete,
  SHOPPING_CATEGORIES,
} from "./summer-camp";

describe("Shopping List", () => {
  describe("assertValidShoppingCategory", () => {
    it("accepts valid categories", () => {
      for (const cat of SHOPPING_CATEGORIES) {
        expect(() => assertValidShoppingCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidShoppingCategory("frozen")).toThrow(ContractError);
    });
  });

  describe("assertValidShoppingQuantity", () => {
    it("accepts valid quantities", () => {
      expect(() => assertValidShoppingQuantity(1)).not.toThrow();
      expect(() => assertValidShoppingQuantity(100)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidShoppingQuantity(0)).toThrow(ContractError);
      expect(() => assertValidShoppingQuantity(-1)).toThrow(ContractError);
    });

    it("rejects unreasonably high", () => {
      expect(() => assertValidShoppingQuantity(1001)).toThrow(ContractError);
    });
  });

  describe("assertValidShoppingCost", () => {
    it("accepts null", () => {
      expect(() => assertValidShoppingCost(null)).not.toThrow();
    });

    it("accepts valid costs", () => {
      expect(() => assertValidShoppingCost(0)).not.toThrow();
      expect(() => assertValidShoppingCost(500)).not.toThrow();
    });

    it("rejects negative", () => {
      expect(() => assertValidShoppingCost(-10)).toThrow(ContractError);
    });

    it("rejects unreasonably high", () => {
      expect(() => assertValidShoppingCost(10001)).toThrow(ContractError);
    });
  });

  const createShoppingItem = (overrides = {}): import("./summer-camp").ShoppingListItem => ({
    id: "item-1",
    event_id: "event-1",
    name: "Eggs",
    category: "dairy",
    quantity_needed: 12,
    unit: "dozen",
    quantity_purchased: 0,
    estimated_cost: 5,
    actual_cost: null,
    assigned_to: null,
    purchased: false,
    purchase_location: null,
    notes: null,
    for_meal_date: null,
    for_meal_type: null,
    ...overrides,
  });

  describe("isShoppingItemAssigned", () => {
    it("returns true when assigned", () => {
      const item = createShoppingItem({ assigned_to: "user-1" });
      expect(isShoppingItemAssigned(item)).toBe(true);
    });

    it("returns false when not assigned", () => {
      const item = createShoppingItem();
      expect(isShoppingItemAssigned(item)).toBe(false);
    });
  });

  describe("isShoppingItemComplete", () => {
    it("returns true when purchased and quantity met", () => {
      const item = createShoppingItem({ purchased: true, quantity_purchased: 12 });
      expect(isShoppingItemComplete(item)).toBe(true);
    });

    it("returns false when not purchased", () => {
      const item = createShoppingItem({ purchased: false, quantity_purchased: 12 });
      expect(isShoppingItemComplete(item)).toBe(false);
    });

    it("returns false when quantity not met", () => {
      const item = createShoppingItem({ purchased: true, quantity_purchased: 6 });
      expect(isShoppingItemComplete(item)).toBe(false);
    });
  });

  describe("calculateShoppingProgress", () => {
    it("returns 100 for empty list", () => {
      expect(calculateShoppingProgress([])).toBe(100);
    });

    it("calculates percentage correctly", () => {
      const items = [
        createShoppingItem({ id: "1", purchased: true, quantity_purchased: 12 }),
        createShoppingItem({ id: "2", purchased: false }),
        createShoppingItem({ id: "3", purchased: false }),
        createShoppingItem({ id: "4", purchased: true, quantity_purchased: 12 }),
      ];
      expect(calculateShoppingProgress(items)).toBe(50);
    });
  });

  describe("calculateEstimatedShoppingCost", () => {
    it("sums estimated costs", () => {
      const items = [
        createShoppingItem({ estimated_cost: 10 }),
        createShoppingItem({ estimated_cost: 20 }),
        createShoppingItem({ estimated_cost: null }),
      ];
      expect(calculateEstimatedShoppingCost(items)).toBe(30);
    });
  });

  describe("calculateActualShoppingCost", () => {
    it("sums actual costs", () => {
      const items = [
        createShoppingItem({ actual_cost: 12 }),
        createShoppingItem({ actual_cost: 25 }),
        createShoppingItem({ actual_cost: null }),
      ];
      expect(calculateActualShoppingCost(items)).toBe(37);
    });
  });

  describe("getShoppingItemsForUser", () => {
    it("returns items assigned to user", () => {
      const items = [
        createShoppingItem({ id: "1", assigned_to: "user-1" }),
        createShoppingItem({ id: "2", assigned_to: "user-2" }),
        createShoppingItem({ id: "3", assigned_to: "user-1" }),
      ];
      const result = getShoppingItemsForUser(items, "user-1");
      expect(result).toHaveLength(2);
    });
  });

  describe("getUnassignedShoppingItems", () => {
    it("returns unassigned items", () => {
      const items = [
        createShoppingItem({ id: "1", assigned_to: "user-1" }),
        createShoppingItem({ id: "2", assigned_to: null }),
        createShoppingItem({ id: "3", assigned_to: null }),
      ];
      const result = getUnassignedShoppingItems(items);
      expect(result).toHaveLength(2);
    });
  });

  describe("getUnpurchasedShoppingItems", () => {
    it("returns unpurchased items", () => {
      const items = [
        createShoppingItem({ id: "1", purchased: true }),
        createShoppingItem({ id: "2", purchased: false }),
        createShoppingItem({ id: "3", purchased: false }),
      ];
      const result = getUnpurchasedShoppingItems(items);
      expect(result).toHaveLength(2);
    });
  });

  describe("groupShoppingByCategory", () => {
    it("groups items by category", () => {
      const items = [
        createShoppingItem({ id: "1", category: "produce" }),
        createShoppingItem({ id: "2", category: "dairy" }),
        createShoppingItem({ id: "3", category: "produce" }),
      ];
      const result = groupShoppingByCategory(items);
      expect(result.produce).toHaveLength(2);
      expect(result.dairy).toHaveLength(1);
      expect(result.meat_protein).toHaveLength(0);
    });
  });

  describe("groupShoppingByAssignee", () => {
    it("groups items by assignee", () => {
      const items = [
        createShoppingItem({ id: "1", assigned_to: "user-1" }),
        createShoppingItem({ id: "2", assigned_to: null }),
        createShoppingItem({ id: "3", assigned_to: "user-1" }),
      ];
      const result = groupShoppingByAssignee(items);
      expect(result.get("user-1")).toHaveLength(2);
      expect(result.get(null)).toHaveLength(1);
    });
  });
});
