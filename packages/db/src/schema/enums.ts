/**
 * Shared Postgres enums for Drizzle tables and views (PLA-913).
 * Kept separate so `views.ts` can import without cycling through `schema.ts`.
 */
import { pgEnum } from "drizzle-orm/pg-core";

export const appRole = pgEnum("app_role", ["applicant", "member", "admin", "super_admin"]);
export const bikeOwnership = pgEnum("bike_ownership", ["camp_owned", "member_stored"]);
export const budgetCategory = pgEnum("budget_category", [
  "infrastructure",
  "kitchen",
  "entertainment",
  "sanitation",
  "power",
  "water",
  "supplies",
  "transportation",
  "contingency",
  "other",
]);
export const duesType = pgEnum("dues_type", [
  "base_dues",
  "rv_30amp",
  "rv_50amp",
  "donation",
  "other",
  "standard_dues",
  "supporter_dues",
  "patron_dues",
  "tier_dues",
]);
export const inventoryCategory = pgEnum("inventory_category", [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "swag",
  "tools",
  "safety",
  "decor",
  "other",
]);
export const inventoryCondition = pgEnum("inventory_condition", ["functional", "needs_repair", "inaccurate", "broken"]);
export const inventoryUsageCategory = pgEnum("inventory_usage_category", [
  "general",
  "external_gifts",
  "medical",
  "restricted",
  "consumable",
]);
export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "overdue", "cancelled"]);
export const scholarshipStatus = pgEnum("scholarship_status", ["assigned", "used", "expired"]);
export const taskPhase = pgEnum("task_phase", ["pre_event", "build_week", "burn_week", "strike"]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high", "urgent"]);
export const taskStatus = pgEnum("task_status", ["not_started", "in_progress", "completed", "blocked", "cancelled"]);
export const taskTeam = pgEnum("task_team", [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "entertainment",
  "logistics",
  "placement",
  "general",
  "lounge",
]);
export const ticketStatus = pgEnum("ticket_status", [
  "have_ticket",
  "need_ticket",
  "step_enrolled",
  "low_income_approved",
]);
export const vehiclePassStatus = pgEnum("vehicle_pass_status", ["need_pass", "have_pass"]);
export const transportMode = pgEnum("transport_mode", [
  "personal_vehicle",
  "rv",
  "burner_bus",
  "rideshare",
  "other",
  "burner_air",
  "private_plane",
]);
export const vendorServiceType = pgEnum("vendor_service_type", [
  "power",
  "water",
  "sanitation",
  "waste",
  "rental",
  "food",
  "supplies",
  "entertainment",
  "other",
]);

export const emailRetryStatus = pgEnum("email_retry_status", [
  "pending",
  "in_progress",
  "delivered",
  "soft_bounced",
  "hard_bounced",
  "complained",
  "suppressed",
  "dead",
]);

export const emailFailureClass = pgEnum("email_failure_class", [
  "transient",
  "permanent_invalid",
  "permanent_complaint",
  "permanent_suppressed",
]);
