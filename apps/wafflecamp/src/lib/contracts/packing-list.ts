/**
 * Design by Contract: Packing List
 *
 * Defines state machines and business rules for:
 * - Personal packing list item status tracking
 * - Priority levels
 * - Progress calculation
 * - Category management
 */

import { ContractError, requires } from "./index";

// =============================================================================
// PACKING ITEM PRIORITY
// =============================================================================

/**
 * Priority levels for packing items
 * - must: Essential item, cannot attend without it
 * - nice: Nice to have but not critical
 * - optional: Only if space/weight allows
 * - na: Not applicable to this member
 */
export const PACKING_PRIORITIES = ["must", "nice", "optional", "na"] as const;
export type PackingPriority = (typeof PACKING_PRIORITIES)[number];

/**
 * Assert valid packing priority
 */
export function assertValidPackingPriority(priority: string): asserts priority is PackingPriority {
  if (!PACKING_PRIORITIES.includes(priority as PackingPriority)) {
    throw new ContractError(
      `Invalid packing priority: ${priority}. Must be one of: ${PACKING_PRIORITIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Priority weights for sorting/scoring (higher = more important)
 */
export const PRIORITY_WEIGHTS: Record<PackingPriority, number> = {
  must: 4,
  nice: 3,
  optional: 2,
  na: 0,
};

/**
 * Check if priority indicates item should be packed
 */
export function shouldBePacked(priority: PackingPriority): boolean {
  return priority !== "na";
}

// =============================================================================
// PACKING ITEM STATUS STATE MACHINE
// =============================================================================

/**
 * Packing item statuses
 * - review: Initial state - user needs to decide
 * - camp_has: Camp provides this item (no action needed)
 * - have: User already owns this item
 * - need: User needs to acquire this item
 * - nope: User does not need this item
 * - packed: Item is packed and ready to go
 */
export const PACKING_STATUSES = ["review", "camp_has", "have", "need", "nope", "packed"] as const;
export type PackingStatus = (typeof PACKING_STATUSES)[number];

/**
 * Terminal statuses (no further action needed)
 */
export const PACKING_TERMINAL_STATUSES: PackingStatus[] = ["camp_has", "nope", "packed"];

/**
 * Valid status transitions
 *
 * review -> camp_has (camp provides it)
 * review -> have (already own it)
 * review -> need (need to buy/get)
 * review -> packed (have it and packed it immediately)
 * review -> nope (not needed)
 * have -> packed (pack it)
 * have -> need (realized don't have it)
 * have -> nope (doesn't apply)
 * need -> have (acquired it)
 * need -> packed (acquired and packed)
 * need -> camp_has (found out camp has it)
 * need -> nope (doesn't apply)
 * packed -> have (unpacked for some reason)
 * packed -> need (lost/damaged)
 * packed -> nope (doesn't apply)
 * camp_has -> need (camp no longer provides)
 * camp_has -> have (got own copy)
 * camp_has -> nope (doesn't apply)
 * nope -> review (reconsider)
 * nope -> have (actually need it after all)
 * nope -> need (actually need to acquire it)
 * nope -> packed (it turns out they do want it and it's packed)
 */
export const PACKING_STATUS_TRANSITIONS: Record<PackingStatus, PackingStatus[]> = {
  review: ["camp_has", "have", "need", "nope", "packed"],
  camp_has: ["need", "have", "review", "nope"], // Can reconsider
  have: ["packed", "need", "review", "nope"],
  need: ["have", "packed", "camp_has", "review", "nope"],
  nope: ["review", "have", "need", "packed"], // Can reconsider
  packed: ["have", "need", "review", "nope"], // Can unpack or reconsider
};

/**
 * Check if status transition is valid
 */
export function isValidPackingStatusTransition(from: PackingStatus, to: PackingStatus): boolean {
  if (from === to) return true;
  return PACKING_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Assert status transition is valid
 */
export function assertValidPackingStatusTransition(from: PackingStatus | null, to: PackingStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidPackingStatusTransition(from, to)) {
    throw new ContractError(`Invalid packing status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid packing status
 */
export function assertValidPackingStatus(status: string): asserts status is PackingStatus {
  if (!PACKING_STATUSES.includes(status as PackingStatus)) {
    throw new ContractError(
      `Invalid packing status: ${status}. Must be one of: ${PACKING_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Get next possible statuses
 */
export function getNextPackingStatuses(current: PackingStatus): PackingStatus[] {
  return PACKING_STATUS_TRANSITIONS[current];
}

/**
 * Check if item needs action (not yet resolved)
 */
export function itemNeedsAction(status: PackingStatus): boolean {
  return status === "review" || status === "need";
}

/**
 * Check if item is resolved (no further action needed before event)
 */
export function itemIsResolved(status: PackingStatus): boolean {
  return status === "packed" || status === "camp_has" || status === "nope";
}

/**
 * Check if item is ready (packed, camp provides, or explicitly not needed)
 */
export function itemIsReady(status: PackingStatus, priority: PackingPriority): boolean {
  if (priority === "na") return true; // N/A items are always "ready"
  return status === "packed" || status === "camp_has" || status === "nope";
}

// =============================================================================
// PACKING CATEGORIES
// =============================================================================

/**
 * Default packing categories (from schema seed)
 */
export const DEFAULT_PACKING_CATEGORIES = [
  "Shelter & Sleeping",
  "Clothing",
  "Footwear",
  "Sun & Dust Protection",
  "Hydration & Food",
  "Lighting",
  "Hygiene & Health",
  "Tools & Supplies",
  "Electronics",
  "Transportation",
  "Fun & Expression",
  "Documents & Money",
  "Other",
] as const;
export type DefaultPackingCategory = (typeof DEFAULT_PACKING_CATEGORIES)[number];

/**
 * Category sort order
 */
export const CATEGORY_SORT_ORDER: Record<DefaultPackingCategory, number> = {
  "Shelter & Sleeping": 1,
  Clothing: 2,
  Footwear: 3,
  "Sun & Dust Protection": 4,
  "Hydration & Food": 5,
  Lighting: 6,
  "Hygiene & Health": 7,
  "Tools & Supplies": 8,
  Electronics: 9,
  Transportation: 10,
  "Fun & Expression": 11,
  "Documents & Money": 12,
  Other: 99,
};

// =============================================================================
// PACKING ITEM INTERFACE
// =============================================================================

export interface PackingItem {
  id: string;
  name: string;
  category_id: string;
  category_name?: string;
  priority: PackingPriority;
  status: PackingStatus;
  notes: string | null;
  is_custom: boolean;
}

/**
 * Assert item name is valid
 */
export function assertValidItemName(name: string): void {
  requires(name.trim().length > 0, "Item name cannot be empty");
  requires(name.length <= 200, "Item name is too long (max 200 characters)");
}

// =============================================================================
// PACKING PROGRESS CALCULATION
// =============================================================================

export interface PackingProgress {
  total_items: number;
  packed_count: number;
  camp_has_count: number;
  have_count: number;
  need_count: number;
  nope_count: number;
  review_count: number;
  na_count: number;

  // Priority breakdowns
  must_total: number;
  must_ready: number;
  nice_total: number;
  nice_ready: number;
}

/**
 * Calculate packing progress from list of items
 */
export function calculatePackingProgress(items: PackingItem[]): PackingProgress {
  const progress: PackingProgress = {
    total_items: items.length,
    packed_count: 0,
    camp_has_count: 0,
    have_count: 0,
    need_count: 0,
    nope_count: 0,
    review_count: 0,
    na_count: 0,
    must_total: 0,
    must_ready: 0,
    nice_total: 0,
    nice_ready: 0,
  };

  for (const item of items) {
    // Count by status
    switch (item.status) {
      case "packed":
        progress.packed_count++;
        break;
      case "camp_has":
        progress.camp_has_count++;
        break;
      case "have":
        progress.have_count++;
        break;
      case "need":
        progress.need_count++;
        break;
      case "nope":
        progress.nope_count++;
        break;
      case "review":
        progress.review_count++;
        break;
    }

    // Count N/A items
    if (item.priority === "na") {
      progress.na_count++;
    }

    // Priority breakdowns
    if (item.priority === "must") {
      progress.must_total++;
      if (itemIsReady(item.status, item.priority)) {
        progress.must_ready++;
      }
    } else if (item.priority === "nice") {
      progress.nice_total++;
      if (itemIsReady(item.status, item.priority)) {
        progress.nice_ready++;
      }
    }
  }

  return progress;
}

/**
 * Calculate overall completion percentage
 * Only counts items that should be packed (excludes N/A)
 */
export function calculatePackingCompletionPercentage(progress: PackingProgress): number {
  const relevantItems = progress.total_items - progress.na_count;
  if (relevantItems === 0) return 100;

  const readyItems = progress.packed_count + progress.camp_has_count + progress.nope_count;
  return Math.round((readyItems / relevantItems) * 100);
}

/**
 * Calculate must-have completion percentage
 */
export function calculateMustHavePercentage(progress: PackingProgress): number {
  if (progress.must_total === 0) return 100;
  return Math.round((progress.must_ready / progress.must_total) * 100);
}

/**
 * Check if packing is complete (all must-haves ready)
 */
export function isPackingComplete(progress: PackingProgress): boolean {
  return progress.must_ready === progress.must_total;
}

/**
 * Check if there are items needing review
 */
export function hasItemsToReview(progress: PackingProgress): boolean {
  return progress.review_count > 0;
}

/**
 * Check if there are items to acquire
 */
export function hasItemsToBuy(progress: PackingProgress): boolean {
  return progress.need_count > 0;
}

/**
 * Get items by status
 */
export function getItemsByStatus(items: PackingItem[], status: PackingStatus): PackingItem[] {
  return items.filter((item) => item.status === status);
}

/**
 * Get items by priority
 */
export function getItemsByPriority(items: PackingItem[], priority: PackingPriority): PackingItem[] {
  return items.filter((item) => item.priority === priority);
}

/**
 * Get items needing action (review or need to buy)
 */
export function getItemsNeedingAction(items: PackingItem[]): PackingItem[] {
  return items.filter((item) => itemNeedsAction(item.status) && item.priority !== "na");
}

/**
 * Get must-have items not yet ready
 */
export function getUnreadyMustHaves(items: PackingItem[]): PackingItem[] {
  return items.filter((item) => item.priority === "must" && !itemIsReady(item.status, item.priority));
}

// =============================================================================
// SHOPPING LIST GENERATION
// =============================================================================

/**
 * Get items that need to be purchased
 */
export function getShoppingList(items: PackingItem[]): PackingItem[] {
  return items.filter((item) => item.status === "need" && item.priority !== "na");
}

// =============================================================================
// CATEGORY PROGRESS
// =============================================================================

export interface CategoryProgress {
  category_id: string;
  category_name: string;
  total_items: number;
  ready_count: number;
  need_count: number;
  review_count: number;
  completion_percentage: number;
}

/**
 * Calculate progress per category
 */
export function calculateCategoryProgress(items: PackingItem[]): CategoryProgress[] {
  const categoryMap = new Map<
    string,
    { category_name: string; total: number; ready: number; need: number; review: number; na: number }
  >();

  for (const item of items) {
    const catId = item.category_id;
    const catName = item.category_name ?? "Unknown";

    if (!categoryMap.has(catId)) {
      categoryMap.set(catId, { category_name: catName, total: 0, ready: 0, need: 0, review: 0, na: 0 });
    }

    const cat = categoryMap.get(catId);
    if (!cat) continue;
    cat.total++;

    if (item.priority === "na") {
      cat.na++;
    } else if (itemIsReady(item.status, item.priority)) {
      cat.ready++;
    } else if (item.status === "need") {
      cat.need++;
    } else if (item.status === "review") {
      cat.review++;
    }
  }

  const results: CategoryProgress[] = [];
  for (const [catId, data] of categoryMap) {
    const relevantItems = data.total - data.na;
    const percentage = relevantItems === 0 ? 100 : Math.round((data.ready / relevantItems) * 100);

    results.push({
      category_id: catId,
      category_name: data.category_name,
      total_items: data.total,
      ready_count: data.ready,
      need_count: data.need,
      review_count: data.review,
      completion_percentage: percentage,
    });
  }

  return results;
}

// =============================================================================
// PACKING READINESS CHECKS
// =============================================================================

/**
 * Packing readiness assessment
 */
export interface PackingReadiness {
  is_ready: boolean;
  must_haves_ready: boolean;
  all_reviewed: boolean;
  shopping_complete: boolean;
  warnings: string[];
}

/**
 * Assess overall packing readiness
 */
export function assessPackingReadiness(items: PackingItem[]): PackingReadiness {
  const progress = calculatePackingProgress(items);
  const warnings: string[] = [];

  const mustHavesReady = progress.must_ready === progress.must_total;
  const allReviewed = progress.review_count === 0;
  const shoppingComplete = progress.need_count === 0;

  if (!mustHavesReady) {
    const missing = progress.must_total - progress.must_ready;
    warnings.push(`${missing} must-have item(s) not yet packed`);
  }

  if (!allReviewed) {
    warnings.push(`${progress.review_count} item(s) still need review`);
  }

  if (!shoppingComplete) {
    warnings.push(`${progress.need_count} item(s) still need to be acquired`);
  }

  return {
    is_ready: mustHavesReady && allReviewed && shoppingComplete,
    must_haves_ready: mustHavesReady,
    all_reviewed: allReviewed,
    shopping_complete: shoppingComplete,
    warnings,
  };
}

/**
 * Get countdown to event with packing warnings
 */
export function getPackingUrgency(
  eventDate: string,
  progress: PackingProgress,
): { days_until: number; urgency: "relaxed" | "normal" | "urgent" | "critical" } {
  const today = new Date();
  const event = new Date(eventDate);
  const diffTime = event.getTime() - today.getTime();
  const daysUntil = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  // Determine urgency based on days and progress
  let urgency: "relaxed" | "normal" | "urgent" | "critical";

  const mustHavePercent = calculateMustHavePercentage(progress);
  const overallPercent = calculatePackingCompletionPercentage(progress);

  if (daysUntil > 30) {
    urgency = "relaxed";
  } else if (daysUntil > 14) {
    urgency = mustHavePercent < 50 ? "urgent" : "normal";
  } else if (daysUntil > 7) {
    urgency = mustHavePercent < 80 ? "urgent" : "normal";
  } else if (daysUntil > 3) {
    urgency = mustHavePercent < 100 ? "critical" : overallPercent < 80 ? "urgent" : "normal";
  } else {
    urgency = mustHavePercent < 100 ? "critical" : "urgent";
  }

  return { days_until: daysUntil, urgency };
}
