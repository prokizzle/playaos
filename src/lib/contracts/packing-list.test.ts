import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidItemName,
  assertValidPackingPriority,
  assertValidPackingStatus,
  assertValidPackingStatusTransition,
  assessPackingReadiness,
  CATEGORY_SORT_ORDER,
  calculateCategoryProgress,
  calculateMustHavePercentage,
  calculatePackingCompletionPercentage,
  calculatePackingProgress,
  DEFAULT_PACKING_CATEGORIES,
  getItemsByPriority,
  getItemsByStatus,
  getItemsNeedingAction,
  getNextPackingStatuses,
  getPackingUrgency,
  getShoppingList,
  getUnreadyMustHaves,
  hasItemsToBuy,
  hasItemsToReview,
  isPackingComplete,
  isValidPackingStatusTransition,
  itemIsReady,
  itemIsResolved,
  itemNeedsAction,
  PACKING_PRIORITIES,
  PACKING_STATUS_TRANSITIONS,
  PACKING_STATUSES,
  type PackingItem,
  PRIORITY_WEIGHTS,
  shouldBePacked,
} from "./packing-list";

describe("Packing Priority", () => {
  describe("assertValidPackingPriority", () => {
    it("accepts valid priorities", () => {
      for (const priority of PACKING_PRIORITIES) {
        expect(() => assertValidPackingPriority(priority)).not.toThrow();
      }
    });

    it("rejects invalid priority", () => {
      expect(() => assertValidPackingPriority("critical")).toThrow(ContractError);
    });
  });

  describe("shouldBePacked", () => {
    it("returns true for must, nice, optional", () => {
      expect(shouldBePacked("must")).toBe(true);
      expect(shouldBePacked("nice")).toBe(true);
      expect(shouldBePacked("optional")).toBe(true);
    });

    it("returns false for na", () => {
      expect(shouldBePacked("na")).toBe(false);
    });
  });

  describe("PRIORITY_WEIGHTS", () => {
    it("has correct ordering", () => {
      expect(PRIORITY_WEIGHTS.must).toBeGreaterThan(PRIORITY_WEIGHTS.nice);
      expect(PRIORITY_WEIGHTS.nice).toBeGreaterThan(PRIORITY_WEIGHTS.optional);
      expect(PRIORITY_WEIGHTS.optional).toBeGreaterThan(PRIORITY_WEIGHTS.na);
    });
  });
});

describe("Packing Status State Machine", () => {
  describe("isValidPackingStatusTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of PACKING_STATUSES) {
        expect(isValidPackingStatusTransition(status, status)).toBe(true);
      }
    });

    it("allows review -> any status", () => {
      expect(isValidPackingStatusTransition("review", "camp_has")).toBe(true);
      expect(isValidPackingStatusTransition("review", "have")).toBe(true);
      expect(isValidPackingStatusTransition("review", "need")).toBe(true);
      expect(isValidPackingStatusTransition("review", "packed")).toBe(true);
    });

    it("allows have -> packed", () => {
      expect(isValidPackingStatusTransition("have", "packed")).toBe(true);
    });

    it("allows need -> have", () => {
      expect(isValidPackingStatusTransition("need", "have")).toBe(true);
    });

    it("allows need -> packed", () => {
      expect(isValidPackingStatusTransition("need", "packed")).toBe(true);
    });

    it("allows packed -> have (unpack)", () => {
      expect(isValidPackingStatusTransition("packed", "have")).toBe(true);
    });

    it("allows camp_has -> need (reconsider)", () => {
      expect(isValidPackingStatusTransition("camp_has", "need")).toBe(true);
    });
  });

  describe("assertValidPackingStatusTransition", () => {
    it("allows null -> any status", () => {
      for (const status of PACKING_STATUSES) {
        expect(() => assertValidPackingStatusTransition(null, status)).not.toThrow();
      }
    });

    it("throws for truly invalid transitions", () => {
      // Actually, looking at the state machine, most transitions are allowed
      // Let's verify the state machine is correctly defined
      for (const from of PACKING_STATUSES) {
        for (const to of PACKING_STATUSES) {
          if (from !== to && !PACKING_STATUS_TRANSITIONS[from].includes(to)) {
            expect(() => assertValidPackingStatusTransition(from, to)).toThrow(ContractError);
          }
        }
      }
    });
  });

  describe("assertValidPackingStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of PACKING_STATUSES) {
        expect(() => assertValidPackingStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidPackingStatus("done")).toThrow(ContractError);
    });
  });

  describe("getNextPackingStatuses", () => {
    it("returns correct transitions for review", () => {
      expect(getNextPackingStatuses("review")).toEqual(["camp_has", "have", "need", "packed"]);
    });

    it("returns correct transitions for have", () => {
      expect(getNextPackingStatuses("have")).toEqual(["packed", "need", "review"]);
    });
  });
});

describe("Status Helper Functions", () => {
  describe("itemNeedsAction", () => {
    it("returns true for review", () => {
      expect(itemNeedsAction("review")).toBe(true);
    });

    it("returns true for need", () => {
      expect(itemNeedsAction("need")).toBe(true);
    });

    it("returns false for other statuses", () => {
      expect(itemNeedsAction("packed")).toBe(false);
      expect(itemNeedsAction("have")).toBe(false);
      expect(itemNeedsAction("camp_has")).toBe(false);
    });
  });

  describe("itemIsResolved", () => {
    it("returns true for packed and camp_has", () => {
      expect(itemIsResolved("packed")).toBe(true);
      expect(itemIsResolved("camp_has")).toBe(true);
    });

    it("returns false for other statuses", () => {
      expect(itemIsResolved("review")).toBe(false);
      expect(itemIsResolved("have")).toBe(false);
      expect(itemIsResolved("need")).toBe(false);
    });
  });

  describe("itemIsReady", () => {
    it("returns true for packed", () => {
      expect(itemIsReady("packed", "must")).toBe(true);
    });

    it("returns true for camp_has", () => {
      expect(itemIsReady("camp_has", "must")).toBe(true);
    });

    it("returns true for N/A items regardless of status", () => {
      expect(itemIsReady("review", "na")).toBe(true);
      expect(itemIsReady("need", "na")).toBe(true);
    });

    it("returns false for have/need/review with non-na priority", () => {
      expect(itemIsReady("have", "must")).toBe(false);
      expect(itemIsReady("need", "must")).toBe(false);
      expect(itemIsReady("review", "must")).toBe(false);
    });
  });
});

describe("Item Validation", () => {
  describe("assertValidItemName", () => {
    it("accepts valid names", () => {
      expect(() => assertValidItemName("Tent")).not.toThrow();
      expect(() => assertValidItemName("Sleeping bag (warm)")).not.toThrow();
    });

    it("rejects empty names", () => {
      expect(() => assertValidItemName("")).toThrow(ContractError);
      expect(() => assertValidItemName("   ")).toThrow(ContractError);
    });

    it("rejects too-long names", () => {
      expect(() => assertValidItemName("x".repeat(201))).toThrow(ContractError);
    });
  });
});

describe("Packing Progress Calculation", () => {
  const createItem = (overrides: Partial<PackingItem> = {}): PackingItem => ({
    id: "1",
    name: "Test Item",
    category_id: "cat-1",
    priority: "must",
    status: "review",
    notes: null,
    is_custom: false,
    ...overrides,
  });

  describe("calculatePackingProgress", () => {
    it("counts statuses correctly", () => {
      const items = [
        createItem({ id: "1", status: "packed" }),
        createItem({ id: "2", status: "packed" }),
        createItem({ id: "3", status: "have" }),
        createItem({ id: "4", status: "need" }),
        createItem({ id: "5", status: "review" }),
        createItem({ id: "6", status: "camp_has" }),
      ];

      const progress = calculatePackingProgress(items);

      expect(progress.total_items).toBe(6);
      expect(progress.packed_count).toBe(2);
      expect(progress.have_count).toBe(1);
      expect(progress.need_count).toBe(1);
      expect(progress.review_count).toBe(1);
      expect(progress.camp_has_count).toBe(1);
    });

    it("counts N/A items", () => {
      const items = [
        createItem({ id: "1", priority: "na", status: "review" }),
        createItem({ id: "2", priority: "must", status: "packed" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(progress.na_count).toBe(1);
    });

    it("counts must-have items", () => {
      const items = [
        createItem({ id: "1", priority: "must", status: "packed" }),
        createItem({ id: "2", priority: "must", status: "need" }),
        createItem({ id: "3", priority: "nice", status: "packed" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(progress.must_total).toBe(2);
      expect(progress.must_ready).toBe(1);
    });
  });

  describe("calculatePackingCompletionPercentage", () => {
    it("returns 100 for empty list", () => {
      const progress = calculatePackingProgress([]);
      expect(calculatePackingCompletionPercentage(progress)).toBe(100);
    });

    it("calculates percentage correctly", () => {
      const items = [
        createItem({ id: "1", status: "packed" }),
        createItem({ id: "2", status: "camp_has" }),
        createItem({ id: "3", status: "need" }),
        createItem({ id: "4", status: "have" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(calculatePackingCompletionPercentage(progress)).toBe(50); // 2/4 ready
    });

    it("excludes N/A items from percentage", () => {
      const items = [
        createItem({ id: "1", status: "packed", priority: "must" }),
        createItem({ id: "2", status: "review", priority: "na" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(calculatePackingCompletionPercentage(progress)).toBe(100); // 1/1 relevant items ready
    });
  });

  describe("calculateMustHavePercentage", () => {
    it("returns 100 for no must-haves", () => {
      const items = [createItem({ priority: "nice", status: "review" })];
      const progress = calculatePackingProgress(items);
      expect(calculateMustHavePercentage(progress)).toBe(100);
    });

    it("calculates must-have percentage", () => {
      const items = [
        createItem({ id: "1", priority: "must", status: "packed" }),
        createItem({ id: "2", priority: "must", status: "need" }),
        createItem({ id: "3", priority: "must", status: "camp_has" }),
        createItem({ id: "4", priority: "must", status: "have" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(calculateMustHavePercentage(progress)).toBe(50); // 2/4 ready
    });
  });

  describe("isPackingComplete", () => {
    it("returns true when all must-haves ready", () => {
      const items = [
        createItem({ priority: "must", status: "packed" }),
        createItem({ priority: "must", status: "camp_has" }),
        createItem({ priority: "nice", status: "need" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(isPackingComplete(progress)).toBe(true);
    });

    it("returns false when must-haves not ready", () => {
      const items = [
        createItem({ priority: "must", status: "packed" }),
        createItem({ priority: "must", status: "need" }),
      ];

      const progress = calculatePackingProgress(items);
      expect(isPackingComplete(progress)).toBe(false);
    });
  });

  describe("hasItemsToReview", () => {
    it("returns true when items in review", () => {
      const items = [createItem({ status: "review" })];
      const progress = calculatePackingProgress(items);
      expect(hasItemsToReview(progress)).toBe(true);
    });

    it("returns false when no items in review", () => {
      const items = [createItem({ status: "packed" })];
      const progress = calculatePackingProgress(items);
      expect(hasItemsToReview(progress)).toBe(false);
    });
  });

  describe("hasItemsToBuy", () => {
    it("returns true when items need purchasing", () => {
      const items = [createItem({ status: "need" })];
      const progress = calculatePackingProgress(items);
      expect(hasItemsToBuy(progress)).toBe(true);
    });

    it("returns false when no items to buy", () => {
      const items = [createItem({ status: "have" })];
      const progress = calculatePackingProgress(items);
      expect(hasItemsToBuy(progress)).toBe(false);
    });
  });
});

describe("Item Filtering", () => {
  const items: PackingItem[] = [
    {
      id: "1",
      name: "Tent",
      category_id: "c1",
      priority: "must",
      status: "packed",
      notes: null,
      is_custom: false,
    },
    {
      id: "2",
      name: "Pillow",
      category_id: "c1",
      priority: "nice",
      status: "need",
      notes: null,
      is_custom: false,
    },
    {
      id: "3",
      name: "Fan",
      category_id: "c2",
      priority: "optional",
      status: "review",
      notes: null,
      is_custom: false,
    },
    {
      id: "4",
      name: "Costume",
      category_id: "c2",
      priority: "na",
      status: "review",
      notes: null,
      is_custom: true,
    },
    {
      id: "5",
      name: "Goggles",
      category_id: "c3",
      priority: "must",
      status: "need",
      notes: null,
      is_custom: false,
    },
  ];

  describe("getItemsByStatus", () => {
    it("filters by status", () => {
      const needItems = getItemsByStatus(items, "need");
      expect(needItems).toHaveLength(2);
      expect(needItems.map((i) => i.name)).toContain("Pillow");
      expect(needItems.map((i) => i.name)).toContain("Goggles");
    });
  });

  describe("getItemsByPriority", () => {
    it("filters by priority", () => {
      const mustItems = getItemsByPriority(items, "must");
      expect(mustItems).toHaveLength(2);
    });
  });

  describe("getItemsNeedingAction", () => {
    it("returns items in review or need (excluding N/A)", () => {
      const actionItems = getItemsNeedingAction(items);
      expect(actionItems).toHaveLength(3); // Pillow, Fan, Goggles (not Costume which is N/A)
    });
  });

  describe("getUnreadyMustHaves", () => {
    it("returns must-haves not yet ready", () => {
      const unready = getUnreadyMustHaves(items);
      expect(unready).toHaveLength(1);
      expect(unready[0].name).toBe("Goggles");
    });
  });
});

describe("Shopping List Generation", () => {
  const items: PackingItem[] = [
    {
      id: "1",
      name: "Tent",
      category_id: "c1",
      priority: "must",
      status: "packed",
      notes: null,
      is_custom: false,
    },
    {
      id: "2",
      name: "Pillow",
      category_id: "c1",
      priority: "nice",
      status: "need",
      notes: null,
      is_custom: false,
    },
    {
      id: "3",
      name: "Fan",
      category_id: "c2",
      priority: "na",
      status: "need",
      notes: null,
      is_custom: false,
    },
    {
      id: "4",
      name: "Goggles",
      category_id: "c3",
      priority: "must",
      status: "need",
      notes: null,
      is_custom: false,
    },
    {
      id: "5",
      name: "Sunscreen",
      category_id: "c3",
      priority: "must",
      status: "need",
      notes: null,
      is_custom: false,
    },
  ];

  describe("getShoppingList", () => {
    it("returns items with need status (excluding N/A)", () => {
      const shopping = getShoppingList(items);
      expect(shopping).toHaveLength(3); // Pillow, Goggles, Sunscreen (not Fan which is N/A)
    });
  });
});

describe("Category Progress", () => {
  const items: PackingItem[] = [
    {
      id: "1",
      name: "Tent",
      category_id: "c1",
      category_name: "Shelter",
      priority: "must",
      status: "packed",
      notes: null,
      is_custom: false,
    },
    {
      id: "2",
      name: "Sleeping bag",
      category_id: "c1",
      category_name: "Shelter",
      priority: "must",
      status: "need",
      notes: null,
      is_custom: false,
    },
    {
      id: "3",
      name: "Goggles",
      category_id: "c2",
      category_name: "Protection",
      priority: "must",
      status: "packed",
      notes: null,
      is_custom: false,
    },
  ];

  describe("calculateCategoryProgress", () => {
    it("calculates progress per category", () => {
      const progress = calculateCategoryProgress(items);

      expect(progress).toHaveLength(2);

      const shelter = progress.find((p) => p.category_name === "Shelter");
      expect(shelter).toBeDefined();
      expect(shelter?.total_items).toBe(2);
      expect(shelter?.ready_count).toBe(1);
      expect(shelter?.completion_percentage).toBe(50);

      const protection = progress.find((p) => p.category_name === "Protection");
      expect(protection).toBeDefined();
      expect(protection?.completion_percentage).toBe(100);
    });

    it("uses Unknown when category_name is undefined", () => {
      const itemsWithNullCategory: PackingItem[] = [
        {
          id: "1",
          name: "Item",
          category_id: "c1",
          priority: "must",
          status: "packed",
          notes: null,
          is_custom: false,
        },
      ];
      const progress = calculateCategoryProgress(itemsWithNullCategory);
      expect(progress).toHaveLength(1);
      expect(progress[0].category_name).toBe("Unknown");
    });
  });
});

describe("Packing Readiness", () => {
  describe("assessPackingReadiness", () => {
    it("returns ready when all conditions met", () => {
      const items: PackingItem[] = [
        {
          id: "1",
          name: "Tent",
          category_id: "c1",
          priority: "must",
          status: "packed",
          notes: null,
          is_custom: false,
        },
        {
          id: "2",
          name: "Pillow",
          category_id: "c1",
          priority: "nice",
          status: "packed",
          notes: null,
          is_custom: false,
        },
      ];

      const readiness = assessPackingReadiness(items);
      expect(readiness.is_ready).toBe(true);
      expect(readiness.must_haves_ready).toBe(true);
      expect(readiness.all_reviewed).toBe(true);
      expect(readiness.shopping_complete).toBe(true);
      expect(readiness.warnings).toHaveLength(0);
    });

    it("returns not ready with warnings", () => {
      const items: PackingItem[] = [
        {
          id: "1",
          name: "Tent",
          category_id: "c1",
          priority: "must",
          status: "need",
          notes: null,
          is_custom: false,
        },
        {
          id: "2",
          name: "Pillow",
          category_id: "c1",
          priority: "nice",
          status: "review",
          notes: null,
          is_custom: false,
        },
      ];

      const readiness = assessPackingReadiness(items);
      expect(readiness.is_ready).toBe(false);
      expect(readiness.must_haves_ready).toBe(false);
      expect(readiness.all_reviewed).toBe(false);
      expect(readiness.shopping_complete).toBe(false);
      expect(readiness.warnings.length).toBeGreaterThan(0);
    });
  });

  describe("getPackingUrgency", () => {
    const fullyPackedProgress = {
      total_items: 10,
      packed_count: 10,
      camp_has_count: 0,
      have_count: 0,
      need_count: 0,
      review_count: 0,
      na_count: 0,
      must_total: 5,
      must_ready: 5,
      nice_total: 5,
      nice_ready: 5,
    };

    const halfPackedProgress = {
      ...fullyPackedProgress,
      packed_count: 5,
      need_count: 5,
      must_ready: 2,
    };

    it("returns relaxed when > 30 days out", () => {
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 45);
      const result = getPackingUrgency(futureDate.toISOString(), halfPackedProgress);
      expect(result.urgency).toBe("relaxed");
    });

    it("returns critical when < 7 days and must-haves incomplete", () => {
      const soonDate = new Date();
      soonDate.setDate(soonDate.getDate() + 3);
      const result = getPackingUrgency(soonDate.toISOString(), halfPackedProgress);
      expect(result.urgency).toBe("critical");
    });

    it("calculates days until correctly", () => {
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 10);
      const result = getPackingUrgency(futureDate.toISOString(), fullyPackedProgress);
      expect(result.days_until).toBeGreaterThanOrEqual(9);
      expect(result.days_until).toBeLessThanOrEqual(11);
    });
  });
});

describe("Packing Urgency — additional branches", () => {
  const makeProgress = (overrides: Partial<ReturnType<typeof calculatePackingProgress>> = {}) => ({
    total_items: 10,
    packed_count: 5,
    camp_has_count: 0,
    have_count: 0,
    need_count: 5,
    review_count: 0,
    na_count: 0,
    must_total: 10,
    must_ready: 0,
    nice_total: 0,
    nice_ready: 0,
    ...overrides,
  });

  function daysFromNow(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString();
  }

  it("returns normal when 14-30 days out and must-haves >= 50%", () => {
    const result = getPackingUrgency(daysFromNow(20), makeProgress({ must_total: 10, must_ready: 5 }));
    expect(result.urgency).toBe("normal");
  });

  it("returns urgent when 14-30 days out and must-haves < 50%", () => {
    const result = getPackingUrgency(daysFromNow(20), makeProgress({ must_total: 10, must_ready: 4 }));
    expect(result.urgency).toBe("urgent");
  });

  it("returns normal when 7-14 days out and must-haves >= 80%", () => {
    const result = getPackingUrgency(daysFromNow(10), makeProgress({ must_total: 10, must_ready: 8 }));
    expect(result.urgency).toBe("normal");
  });

  it("returns urgent when 7-14 days out and must-haves < 80%", () => {
    const result = getPackingUrgency(daysFromNow(10), makeProgress({ must_total: 10, must_ready: 7 }));
    expect(result.urgency).toBe("urgent");
  });

  it("returns critical when 3-7 days out and must-haves < 100%", () => {
    const result = getPackingUrgency(daysFromNow(5), makeProgress({ must_total: 10, must_ready: 9 }));
    expect(result.urgency).toBe("critical");
  });

  it("returns urgent when 3-7 days out, must-haves 100%, overall < 80%", () => {
    const result = getPackingUrgency(
      daysFromNow(5),
      makeProgress({ must_total: 10, must_ready: 10, packed_count: 3, camp_has_count: 0, na_count: 0 }),
    );
    expect(result.urgency).toBe("urgent");
  });

  it("returns normal when 3-7 days out, must-haves 100%, overall >= 80%", () => {
    const result = getPackingUrgency(
      daysFromNow(5),
      makeProgress({ must_total: 10, must_ready: 10, packed_count: 8, camp_has_count: 0, na_count: 0 }),
    );
    expect(result.urgency).toBe("normal");
  });

  it("returns urgent when <= 3 days out and must-haves 100%", () => {
    const result = getPackingUrgency(daysFromNow(2), makeProgress({ must_total: 10, must_ready: 10 }));
    expect(result.urgency).toBe("urgent");
  });

  it("returns critical when <= 3 days out and must-haves < 100%", () => {
    const result = getPackingUrgency(daysFromNow(2), makeProgress({ must_total: 10, must_ready: 9 }));
    expect(result.urgency).toBe("critical");
  });
});

describe("calculatePackingProgress — nice priority branches", () => {
  const createItem = (overrides: Partial<PackingItem> = {}): PackingItem => ({
    id: "1",
    name: "Test Item",
    category_id: "cat-1",
    priority: "must",
    status: "review",
    notes: null,
    is_custom: false,
    ...overrides,
  });

  it("counts nice items total and ready", () => {
    const items = [
      createItem({ id: "1", priority: "nice", status: "packed" }),
      createItem({ id: "2", priority: "nice", status: "camp_has" }),
      createItem({ id: "3", priority: "nice", status: "need" }),
      createItem({ id: "4", priority: "optional", status: "packed" }),
    ];

    const progress = calculatePackingProgress(items);
    expect(progress.nice_total).toBe(3);
    expect(progress.nice_ready).toBe(2);
  });

  it("does not count optional priority in must or nice totals", () => {
    const items = [createItem({ id: "1", priority: "optional", status: "packed" })];

    const progress = calculatePackingProgress(items);
    expect(progress.must_total).toBe(0);
    expect(progress.nice_total).toBe(0);
  });
});

describe("calculateCategoryProgress — additional branches", () => {
  const createItem = (overrides: Partial<PackingItem> = {}): PackingItem => ({
    id: "1",
    name: "Test Item",
    category_id: "cat-1",
    category_name: "Test Category",
    priority: "must",
    status: "review",
    notes: null,
    is_custom: false,
    ...overrides,
  });

  it("counts items with 'have' status (not ready, need, or review)", () => {
    const items = [
      createItem({ id: "1", status: "have", priority: "must" }),
      createItem({ id: "2", status: "need", priority: "must" }),
      createItem({ id: "3", status: "review", priority: "must" }),
      createItem({ id: "4", status: "packed", priority: "must" }),
    ];

    const progress = calculateCategoryProgress(items);
    expect(progress).toHaveLength(1);
    // 4 total items, 1 ready (packed), 1 need, 1 review
    // "have" falls through all branches (not na, not ready, not need, not review)
    expect(progress[0].ready_count).toBe(1);
    expect(progress[0].need_count).toBe(1);
    expect(progress[0].review_count).toBe(1);
    expect(progress[0].total_items).toBe(4);
  });

  it("handles category with all N/A items (100% complete)", () => {
    const items = [
      createItem({ id: "1", priority: "na", status: "review" }),
      createItem({ id: "2", priority: "na", status: "need" }),
    ];

    const progress = calculateCategoryProgress(items);
    expect(progress[0].completion_percentage).toBe(100);
  });

  it("handles multiple categories with mixed items", () => {
    const items = [
      createItem({ id: "1", category_id: "c1", category_name: "Cat A", status: "packed", priority: "must" }),
      createItem({ id: "2", category_id: "c1", category_name: "Cat A", status: "camp_has", priority: "nice" }),
      createItem({ id: "3", category_id: "c2", category_name: "Cat B", status: "need", priority: "must" }),
      createItem({ id: "4", category_id: "c2", category_name: "Cat B", status: "have", priority: "optional" }),
    ];

    const progress = calculateCategoryProgress(items);
    expect(progress).toHaveLength(2);
    const catA = progress.find((p) => p.category_name === "Cat A");
    const catB = progress.find((p) => p.category_name === "Cat B");
    expect(catA?.completion_percentage).toBe(100); // 2/2 ready
    expect(catB?.completion_percentage).toBe(0); // 0/2 ready
  });
});

describe("assessPackingReadiness — individual warning branches", () => {
  const createItem = (overrides: Partial<PackingItem> = {}): PackingItem => ({
    id: "1",
    name: "Test",
    category_id: "c1",
    priority: "must",
    status: "packed",
    notes: null,
    is_custom: false,
    ...overrides,
  });

  it("only warns about must-haves when review and shopping are complete", () => {
    const items = [
      createItem({ id: "1", priority: "must", status: "have" }), // not ready
    ];
    const readiness = assessPackingReadiness(items);
    expect(readiness.must_haves_ready).toBe(false);
    expect(readiness.all_reviewed).toBe(true);
    expect(readiness.shopping_complete).toBe(true);
    expect(readiness.warnings).toHaveLength(1);
    expect(readiness.warnings[0]).toContain("must-have");
  });

  it("only warns about review when must-haves and shopping are done", () => {
    const items = [createItem({ id: "1", priority: "nice", status: "review" })];
    const readiness = assessPackingReadiness(items);
    expect(readiness.must_haves_ready).toBe(true);
    expect(readiness.all_reviewed).toBe(false);
    expect(readiness.shopping_complete).toBe(true);
    expect(readiness.warnings).toHaveLength(1);
    expect(readiness.warnings[0]).toContain("review");
  });

  it("only warns about shopping when must-haves are ready and all reviewed", () => {
    const items = [createItem({ id: "1", priority: "nice", status: "need" })];
    const readiness = assessPackingReadiness(items);
    expect(readiness.must_haves_ready).toBe(true);
    expect(readiness.all_reviewed).toBe(true);
    expect(readiness.shopping_complete).toBe(false);
    expect(readiness.warnings).toHaveLength(1);
    expect(readiness.warnings[0]).toContain("acquired");
  });
});

describe("assertValidPackingStatusTransition — same status branch", () => {
  it("does not throw when from === to", () => {
    for (const status of PACKING_STATUSES) {
      expect(() => assertValidPackingStatusTransition(status, status)).not.toThrow();
    }
  });
});

describe("Constants", () => {
  it("has all default categories", () => {
    expect(DEFAULT_PACKING_CATEGORIES).toContain("Shelter & Sleeping");
    expect(DEFAULT_PACKING_CATEGORIES).toContain("Clothing");
    expect(DEFAULT_PACKING_CATEGORIES).toContain("Sun & Dust Protection");
    expect(DEFAULT_PACKING_CATEGORIES).toContain("Documents & Money");
  });

  it("has sort order for all categories", () => {
    for (const cat of DEFAULT_PACKING_CATEGORIES) {
      expect(CATEGORY_SORT_ORDER[cat]).toBeDefined();
    }
  });

  it("has consistent transition tables", () => {
    for (const status of PACKING_STATUSES) {
      expect(PACKING_STATUS_TRANSITIONS[status]).toBeDefined();
    }
  });
});
