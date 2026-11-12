/**
 * SQL views extracted from the Drizzle schema monolith (PLA-913).
 * Column shapes + raw SQL `.as(...)` only — no table FKs. Continues ADR-064
 * incremental domain split; after `db:pull`, re-home any regenerated views here.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgView,
  text,
  time,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { citext } from "./citext";
import {
  budgetCategory,
  inventoryCategory,
  inventoryCondition,
  inventoryUsageCategory,
  taskPhase,
  taskPriority,
  taskStatus,
  taskTeam,
  ticketStatus,
  transportMode,
  vendorServiceType,
} from "./enums";

export const bikeFleetAvailability = pgView("bike_fleet_availability", {
  typeId: uuid("type_id"),
  typeName: text("type_name"),
  dailyRate: numeric("daily_rate", { precision: 10, scale: 2 }),
  depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  availableCount: bigint("available_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  fleetCount: bigint("fleet_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  memberStoredCount: bigint("member_stored_count", { mode: "number" }),
  orgId: uuid("org_id"),
}).as(
  sql`SELECT bt.id AS type_id, bt.name AS type_name, bt.daily_rate, bt.deposit_amount, count(bi.id) FILTER (WHERE ((bi.status = 'available'::text) AND (bi.ownership_type = 'camp_owned'::bike_ownership))) AS available_count, count(bi.id) FILTER (WHERE (bi.ownership_type = 'camp_owned'::bike_ownership)) AS fleet_count, count(bi.id) FILTER (WHERE (bi.ownership_type = 'member_stored'::bike_ownership)) AS member_stored_count, bt.org_id FROM (bike_types bt LEFT JOIN bike_inventory bi ON (((bi.type_id = bt.id) AND (bi.org_id = bt.org_id)))) WHERE (bt.is_active = true) GROUP BY bt.id, bt.name, bt.daily_rate, bt.deposit_amount, bt.org_id`,
);

export const budgetSummary = pgView("budget_summary", {
  year: integer(),
  category: budgetCategory("category"),
  orgId: uuid("org_id"),
  totalEstimated: numeric("total_estimated"),
  totalActual: numeric("total_actual"),
  variance: numeric(),
}).as(
  sql`SELECT year, category, org_id, sum(estimated_amount) AS total_estimated, sum(COALESCE(actual_amount, 0::numeric)) AS total_actual, sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS variance FROM budget_items GROUP BY year, category, org_id ORDER BY year DESC, category`,
);

export const budgetTotals = pgView("budget_totals", {
  year: integer(),
  orgId: uuid("org_id"),
  totalBudget: numeric("total_budget"),
  totalSpent: numeric("total_spent"),
  remaining: numeric(),
}).as(
  sql`SELECT year, org_id, sum(estimated_amount) AS total_budget, sum(COALESCE(actual_amount, 0::numeric)) AS total_spent, sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS remaining FROM budget_items GROUP BY year, org_id ORDER BY year DESC`,
);

/** Event-keyed budget categories; legacy annual items with no event are excluded. */
export const eventBudgetSummary = pgView("event_budget_summary", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  category: budgetCategory("category").notNull(),
  totalEstimated: numeric("total_estimated").notNull(),
  totalActual: numeric("total_actual").notNull(),
  variance: numeric().notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT bi.org_id, bi.event_id, bi.category,
      sum(bi.estimated_amount) AS total_estimated,
      sum(COALESCE(bi.actual_amount, 0::numeric)) AS total_actual,
      sum(bi.estimated_amount) - sum(COALESCE(bi.actual_amount, 0::numeric)) AS variance
      FROM public.budget_items bi WHERE bi.event_id IS NOT NULL
      GROUP BY bi.org_id, bi.event_id, bi.category`,
  );

/** Event-keyed budget totals retain events that do not have budget items yet. */
export const eventBudgetTotals = pgView("event_budget_totals", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  totalBudget: numeric("total_budget").notNull(),
  totalSpent: numeric("total_spent").notNull(),
  remaining: numeric().notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id,
      COALESCE(sum(bi.estimated_amount), 0::numeric) AS total_budget,
      COALESCE(sum(bi.actual_amount), 0::numeric) AS total_spent,
      COALESCE(sum(bi.estimated_amount), 0::numeric) - COALESCE(sum(bi.actual_amount), 0::numeric) AS remaining
      FROM public.events e
      LEFT JOIN public.budget_items bi ON bi.org_id = e.org_id AND bi.event_id = e.id
      GROUP BY e.org_id, e.id`,
  );

/** Event-keyed vendor liabilities; legacy unassigned payments are excluded. */
export const eventVendorPaymentSummary = pgView("event_vendor_payment_summary", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  vendorId: uuid("vendor_id").notNull(),
  vendorName: text("vendor_name").notNull(),
  serviceType: vendorServiceType("service_type").notNull(),
  vendorType: text("vendor_type"),
  totalPayments: bigint("total_payments", { mode: "number" }).notNull(),
  paidCount: bigint("paid_count", { mode: "number" }).notNull(),
  pendingCount: bigint("pending_count", { mode: "number" }).notNull(),
  overdueCount: bigint("overdue_count", { mode: "number" }).notNull(),
  totalAmount: numeric("total_amount").notNull(),
  paidAmount: numeric("paid_amount").notNull(),
  outstandingAmount: numeric("outstanding_amount").notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT vp.org_id, vp.event_id, vp.vendor_id, v.name AS vendor_name,
      v.service_type, v.vendor_type,
      count(vp.id) AS total_payments,
      count(vp.id) FILTER (WHERE vp.status = 'paid'::payment_status) AS paid_count,
      count(vp.id) FILTER (WHERE vp.status = 'pending'::payment_status) AS pending_count,
      count(vp.id) FILTER (WHERE vp.status = 'overdue'::payment_status) AS overdue_count,
      sum(vp.amount) AS total_amount,
      sum(CASE WHEN vp.status = 'paid'::payment_status THEN vp.amount ELSE 0::numeric END) AS paid_amount,
      sum(CASE WHEN vp.status IN ('pending'::payment_status, 'overdue'::payment_status)
        THEN vp.amount ELSE 0::numeric END) AS outstanding_amount
      FROM public.vendor_payments vp
      JOIN public.vendors v ON v.org_id = vp.org_id AND v.id = vp.vendor_id
      WHERE vp.event_id IS NOT NULL
      GROUP BY vp.org_id, vp.event_id, vp.vendor_id, v.name, v.service_type, v.vendor_type`,
  );

export const buildWeekTasksByDay = pgView("build_week_tasks_by_day", {
  dueDate: date("due_date"),
  dayName: text("day_name"),
  buildDayNumber: integer("build_day_number"),
  id: uuid(),
  title: text(),
  description: text(),
  team: taskTeam(),
  priority: taskPriority(),
  status: taskStatus(),
  sortOrder: integer("sort_order"),
  assigneeId: uuid("assignee_id"),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  needsFollowup: boolean("needs_followup"),
  notes: text(),
  orgId: uuid("org_id"),
  assigneeName: text("assignee_name"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.due_date, to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name, t.due_date - (( SELECT min(tasks.due_date) AS min FROM tasks WHERE tasks.phase = 'build_week'::task_phase AND tasks.year = t.year AND tasks.org_id = t.org_id AND tasks.event_id IS NULL)) + 1 AS build_day_number, t.id, t.title, t.description, t.team, t.priority, t.status, t.sort_order, t.assignee_id, t.min_people_required, t.is_safety_critical, t.needs_followup, t.notes, t.org_id, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id AND p.org_id = t.org_id WHERE (t.phase = ANY (ARRAY['pre_event'::task_phase, 'build_week'::task_phase])) AND t.event_id IS NULL AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.sort_order, t.priority DESC`,
  );

export const emailBroadcastStats = pgView("email_broadcast_stats", {
  id: uuid(),
  subject: text(),
  sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
  recipientCount: integer("recipient_count"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalSent: bigint("total_sent", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  delivered: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  opened: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  clicked: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  bounced: bigint({ mode: "number" }),
  openRate: numeric("open_rate"),
  clickRate: numeric("click_rate"),
}).as(
  sql`SELECT eb.id, eb.subject, eb.sent_at, eb.recipient_count, count(ebr.id) AS total_sent, count(ebr.delivered_at) AS delivered, count(ebr.opened_at) AS opened, count(ebr.clicked_at) AS clicked, count(ebr.bounced_at) AS bounced, CASE WHEN COALESCE(eb.recipient_count, 0) > 0 THEN round(count(ebr.opened_at)::numeric / eb.recipient_count::numeric * 100::numeric, 1) ELSE 0::numeric END AS open_rate, CASE WHEN count(ebr.opened_at) > 0 THEN round(count(ebr.clicked_at)::numeric / count(ebr.opened_at)::numeric * 100::numeric, 1) ELSE 0::numeric END AS click_rate FROM email_broadcasts eb LEFT JOIN email_broadcast_recipients ebr ON ebr.broadcast_id = eb.id GROUP BY eb.id, eb.subject, eb.sent_at, eb.recipient_count ORDER BY eb.sent_at DESC NULLS LAST`,
);

export const interviewerWorkload = pgView("interviewer_workload", {
  interviewerId: uuid("interviewer_id"),
  interviewerName: text("interviewer_name"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  pendingInterviews: bigint("pending_interviews", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completedInterviews: bigint("completed_interviews", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalAssigned: bigint("total_assigned", { mode: "number" }),
  lastAssignedAt: timestamp("last_assigned_at", { withTimezone: true, mode: "string" }),
  orgId: uuid("org_id"),
}).as(
  sql`SELECT p.id AS interviewer_id, p.name AS interviewer_name, count(a.id) FILTER (WHERE (a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text]))) AS pending_interviews, count(a.id) FILTER (WHERE (a.status = 'interviewed'::text)) AS completed_interviews, count(a.id) AS total_assigned, max(a.reviewed_at) AS last_assigned_at, p.org_id FROM (profiles p LEFT JOIN applications a ON (((a.assigned_interviewer_id = p.id) AND (a.org_id = p.org_id) AND ((a.year)::numeric = EXTRACT(year FROM CURRENT_DATE))))) WHERE (p.role = 'admin'::text) GROUP BY p.id, p.name, p.org_id ORDER BY (count(a.id) FILTER (WHERE (a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text])))), (max(a.reviewed_at)) NULLS FIRST`,
);

export const memberStoredBikes = pgView("member_stored_bikes", {
  id: uuid(),
  bikeId: text("bike_id"),
  bikeType: text("bike_type"),
  ownerName: text("owner_name"),
  notes: text(),
}).as(
  sql`SELECT bi.id, bi.bike_id, bt.name AS bike_type, p.name AS owner_name, bi.notes FROM bike_inventory bi JOIN bike_types bt ON bt.id = bi.type_id LEFT JOIN profiles p ON p.id = bi.owner_id WHERE bi.ownership_type = 'member_stored'::bike_ownership ORDER BY p.name, bi.bike_id`,
);

export const mobRequiredTasks = pgView("mob_required_tasks", {
  id: uuid(),
  title: text(),
  description: text(),
  phase: taskPhase(),
  priority: taskPriority(),
  status: taskStatus(),
  team: taskTeam(),
  estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
  dueDate: date("due_date"),
  assigneeId: uuid("assignee_id"),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedBy: uuid("completed_by"),
  dependencies: uuid(),
  notes: text(),
  year: integer(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  assigneeName: text("assignee_name"),
  coordinationLevel: text("coordination_level"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name, CASE WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text WHEN t.min_people_required >= 4 THEN 'Mob Required'::text ELSE 'Standard'::text END AS coordination_level FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id AND p.org_id = t.org_id WHERE t.event_id IS NULL AND t.min_people_required > 1 AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.min_people_required DESC, t.priority DESC`,
  );

export const overdueTasks = pgView("overdue_tasks", {
  id: uuid(),
  title: text(),
  description: text(),
  phase: taskPhase(),
  priority: taskPriority(),
  status: taskStatus(),
  team: taskTeam(),
  estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
  dueDate: date("due_date"),
  assigneeId: uuid("assignee_id"),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedBy: uuid("completed_by"),
  dependencies: uuid(),
  notes: text(),
  year: integer(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  assigneeName: text("assignee_name"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id AND p.org_id = t.org_id WHERE t.event_id IS NULL AND t.due_date < CURRENT_DATE AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.priority DESC`,
  );

export const sapSummary = pgView("sap_summary", {
  year: integer(),
  totalAllocated: integer("total_allocated"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  assignedCount: bigint("assigned_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  remaining: bigint({ mode: "number" }),
  assignments: jsonb(),
}).as(
  sql`SELECT sa.year, alloc.total_allocated, count(sa.id) AS assigned_count, alloc.total_allocated - count(sa.id) AS remaining, array_agg(jsonb_build_object('user_id', sa.user_id, 'name', p.name, 'vehicle', sa.vehicle_description)) AS assignments FROM sap_allocations alloc LEFT JOIN sap_assignments sa ON sa.year = alloc.year LEFT JOIN profiles p ON p.id = sa.user_id GROUP BY sa.year, alloc.total_allocated, alloc.year`,
);

export const shiftDetails = pgView("shift_details", {
  id: uuid(),
  shiftDate: date("shift_date"),
  startTime: time("start_time"),
  endTime: time("end_time"),
  maxSlots: integer("max_slots"),
  notes: text(),
  year: integer(),
  shiftTypeId: uuid("shift_type_id"),
  shiftTypeName: text("shift_type_name"),
  shiftTypeDescription: text("shift_type_description"),
  durationHours: numeric("duration_hours", { precision: 4, scale: 2 }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  currentSignups: bigint("current_signups", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  availableSlots: bigint("available_slots", { mode: "number" }),
}).as(
  sql`SELECT s.id, s.shift_date, s.start_time, s.end_time, s.max_slots, s.notes, s.year, st.id AS shift_type_id, st.name AS shift_type_name, st.description AS shift_type_description, st.duration_hours, count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS current_signups, s.max_slots - count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS available_slots FROM shifts s JOIN shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id LEFT JOIN shift_signups ss ON ss.org_id = s.org_id AND ss.shift_id = s.id WHERE s.event_id IS NULL GROUP BY s.id, st.id`,
);

export const shiftEligibilityPool = pgView("shift_eligibility_pool", {
  shiftId: uuid("shift_id"),
  shiftDate: date("shift_date"),
  shiftType: text("shift_type"),
  profileId: uuid("profile_id"),
  memberName: text("member_name"),
  isEligible: boolean("is_eligible"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT s.id AS shift_id, s.shift_date, st.name AS shift_type, p.id AS profile_id, p.name AS member_name, CASE WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true ELSE false END AS is_eligible FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year JOIN shifts s ON s.org_id = p.org_id AND s.year = active_cy.year AND s.event_id IS NULL JOIN shift_types st ON st.id = s.shift_type_id AND st.org_id = s.org_id WHERE p.role = ANY (ARRAY['member'::text, 'admin'::text]) ORDER BY s.shift_date, st.name, p.name`,
  );

export const taskTree = pgView("task_tree", {
  id: uuid(),
  title: text(),
  parentTaskId: uuid("parent_task_id"),
  team: taskTeam(),
  phase: taskPhase(),
  status: taskStatus(),
  priority: taskPriority(),
  dueDate: date("due_date"),
  sortOrder: integer("sort_order"),
  needsFollowup: boolean("needs_followup"),
  year: integer(),
  depth: integer(),
  path: uuid(),
  parentTitle: text("parent_title"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  childCount: bigint("child_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completedChildCount: bigint("completed_child_count", { mode: "number" }),
})
  .with({ securityInvoker: true })
  .as(
    sql`WITH RECURSIVE tree AS ( SELECT tasks.id, tasks.org_id, tasks.title, tasks.parent_task_id, tasks.team, tasks.phase, tasks.status, tasks.priority, tasks.due_date, tasks.sort_order, tasks.needs_followup, tasks.year, 0 AS depth, ARRAY[tasks.id] AS path FROM tasks WHERE tasks.parent_task_id IS NULL AND tasks.event_id IS NULL UNION ALL SELECT t.id, t.org_id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority, t.due_date, t.sort_order, t.needs_followup, t.year, tree_1.depth + 1, tree_1.path || t.id FROM tasks t JOIN tree tree_1 ON t.org_id = tree_1.org_id AND t.event_id IS NULL AND t.parent_task_id = tree_1.id WHERE NOT (t.id = ANY (tree_1.path)) ) SELECT tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase, tree.status, tree.priority, tree.due_date, tree.sort_order, tree.needs_followup, tree.year, tree.depth, tree.path, parent.title AS parent_title, ( SELECT count(*) AS count FROM tasks c WHERE c.org_id = tree.org_id AND c.event_id IS NULL AND c.parent_task_id = tree.id) AS child_count, ( SELECT count(*) AS count FROM tasks c WHERE c.org_id = tree.org_id AND c.event_id IS NULL AND c.parent_task_id = tree.id AND c.status = 'completed'::task_status) AS completed_child_count FROM tree LEFT JOIN tasks parent ON parent.org_id = tree.org_id AND parent.event_id IS NULL AND parent.id = tree.parent_task_id ORDER BY tree.path, tree.sort_order`,
  );

export const tasksByPhase = pgView("tasks_by_phase", {
  phase: taskPhase(),
  status: taskStatus(),
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  taskCount: bigint("task_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completedCount: bigint("completed_count", { mode: "number" }),
  totalHours: numeric("total_hours"),
  completedHours: numeric("completed_hours"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT phase, status, org_id, count(*) AS task_count, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed_count, sum(estimated_duration_hours) AS total_hours, sum(estimated_duration_hours) FILTER (WHERE status = 'completed'::task_status) AS completed_hours FROM tasks WHERE event_id IS NULL GROUP BY phase, status, org_id ORDER BY phase, status`,
  );

export const tasksByTeam = pgView("tasks_by_team", {
  team: taskTeam(),
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalTasks: bigint("total_tasks", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  open: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  completed: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  cancelled: bigint({ mode: "number" }),
  totalHours: numeric("total_hours"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT team, org_id, count(*) AS total_tasks, count(*) FILTER (WHERE status = 'open'::task_status) AS open, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed, count(*) FILTER (WHERE status = 'cancelled'::task_status) AS cancelled, sum(estimated_duration_hours) AS total_hours FROM tasks WHERE event_id IS NULL GROUP BY team, org_id ORDER BY team`,
  );

export const userShiftEligibility = pgView("user_shift_eligibility", {
  userId: uuid("user_id"),
  shiftId: uuid("shift_id"),
  shiftDate: date("shift_date"),
  isEligible: boolean("is_eligible"),
  isBuildWeekShift: boolean("is_build_week_shift"),
}).as(
  sql`SELECT p.id AS user_id, s.id AS shift_id, s.shift_date, CASE WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true ELSE false END AS is_eligible, CASE WHEN cy.is_build_week = true AND s.shift_date < eb.event_start THEN true ELSE false END AS is_build_week_shift FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(p.org_id, active_cy.year) eb JOIN shifts s ON s.org_id = p.org_id AND s.year = active_cy.year AND s.event_id IS NULL WHERE p.status = 'active'::text`,
);

export const vendorPaymentSummary = pgView("vendor_payment_summary", {
  vendorId: uuid("vendor_id"),
  vendorName: text("vendor_name"),
  serviceType: vendorServiceType("service_type"),
  vendorType: text("vendor_type"),
  year: integer(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalPayments: bigint("total_payments", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  paidCount: bigint("paid_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  pendingCount: bigint("pending_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  overdueCount: bigint("overdue_count", { mode: "number" }),
  totalAmount: numeric("total_amount"),
  paidAmount: numeric("paid_amount"),
  outstandingAmount: numeric("outstanding_amount"),
}).as(
  sql`SELECT v.id AS vendor_id, v.name AS vendor_name, v.service_type, v.vendor_type, v.year, count(vp.id) AS total_payments, sum( CASE WHEN vp.status = 'paid'::payment_status THEN 1 ELSE 0 END) AS paid_count, sum( CASE WHEN vp.status = 'pending'::payment_status THEN 1 ELSE 0 END) AS pending_count, sum( CASE WHEN vp.status = 'overdue'::payment_status THEN 1 ELSE 0 END) AS overdue_count, sum(vp.amount) AS total_amount, sum( CASE WHEN vp.status = 'paid'::payment_status THEN vp.amount ELSE 0::numeric END) AS paid_amount, sum( CASE WHEN vp.status = ANY (ARRAY['pending'::payment_status, 'overdue'::payment_status]) THEN vp.amount ELSE 0::numeric END) AS outstanding_amount FROM vendors v LEFT JOIN vendor_payments vp ON vp.vendor_id = v.id GROUP BY v.id, v.name, v.service_type, v.vendor_type, v.year`,
);

export const containerManifest = pgView("container_manifest", {
  orgId: uuid("org_id"),
  id: uuid(),
  name: text(),
  location: text(),
  quantityOnHand: integer("quantity_on_hand"),
  conditionStatus: inventoryCondition("condition_status"),
  packingPriority: integer("packing_priority"),
  loadLast: boolean("load_last"),
  usageCategory: inventoryUsageCategory("usage_category"),
  loadInstruction: text("load_instruction"),
}).as(
  sql`SELECT i.org_id, i.id, i.name, il.slug AS location, i.quantity_on_hand, i.condition_status, i.packing_priority, i.load_last, i.usage_category, CASE WHEN i.load_last = true THEN 'LOAD LAST - Keep Accessible'::text WHEN i.packing_priority < 25 THEN 'Load First'::text WHEN i.packing_priority < 75 THEN 'Normal'::text ELSE 'Load Near End'::text END AS load_instruction FROM inventory_items i JOIN inventory_locations il ON il.id = i.location_id WHERE i.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND il.slug <> 'unknown'::text ORDER BY i.org_id, il.slug, i.packing_priority, i.name`,
);

export const inventoryByLocation = pgView("inventory_by_location", {
  orgId: uuid("org_id"),
  location: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  itemCount: bigint("item_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalItems: bigint("total_items", { mode: "number" }),
  totalValue: numeric("total_value"),
}).as(
  sql`SELECT i.org_id, il.slug AS location, count(*) AS item_count, sum(i.quantity_on_hand) AS total_items, sum(i.quantity_on_hand::numeric * COALESCE(i.unit_cost, 0::numeric)) AS total_value FROM inventory_items i JOIN inventory_locations il ON il.id = i.location_id GROUP BY i.org_id, il.slug ORDER BY i.org_id, il.slug`,
);

export const inventoryShoppingList = pgView("inventory_shopping_list", {
  id: uuid(),
  orgId: uuid("org_id"),
  name: text(),
  category: inventoryCategory(),
  quantityOnHand: integer("quantity_on_hand"),
  quantityNeeded: integer("quantity_needed"),
  quantityToBuy: integer("quantity_to_buy"),
  unitCost: numeric("unit_cost", { precision: 10, scale: 2 }),
  estimatedCost: numeric("estimated_cost"),
  purchaseUrl: text("purchase_url"),
  notes: text(),
  location: text(),
  lastAuditedAt: timestamp("last_audited_at", { withTimezone: true, mode: "string" }),
  lastAuditedBy: uuid("last_audited_by"),
}).as(
  sql`SELECT i.id, i.org_id, i.name, i.category, i.quantity_on_hand, i.quantity_needed, GREATEST(0, i.quantity_needed - i.quantity_on_hand) AS quantity_to_buy, i.unit_cost, GREATEST(0, i.quantity_needed - i.quantity_on_hand)::numeric * COALESCE(i.unit_cost, 0::numeric) AS estimated_cost, i.purchase_url, i.notes, il.slug AS location, al.audited_at AS last_audited_at, al.audited_by AS last_audited_by FROM inventory_items i JOIN inventory_locations il ON il.id = i.location_id LEFT JOIN LATERAL ( SELECT inventory_audit_logs.audited_at, inventory_audit_logs.audited_by FROM inventory_audit_logs WHERE inventory_audit_logs.item_id = i.id ORDER BY inventory_audit_logs.audited_at DESC LIMIT 1) al ON true WHERE i.quantity_on_hand < i.quantity_needed ORDER BY i.category, i.name`,
);

export const inventoryByCategory = pgView("inventory_by_category", {
  orgId: uuid("org_id"),
  category: inventoryCategory(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  itemCount: bigint("item_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalItems: bigint("total_items", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  itemsToPurchase: bigint("items_to_purchase", { mode: "number" }),
}).as(
  sql`SELECT org_id, category, count(*) AS item_count, sum(quantity_on_hand) AS total_items, sum( CASE WHEN quantity_on_hand < quantity_needed THEN 1 ELSE 0 END) AS items_to_purchase FROM inventory_items GROUP BY org_id, category ORDER BY org_id, category`,
);

export const duesSummary = pgView("dues_summary", {
  year: integer(),
  duesType: text("dues_type"),
  displayName: text("display_name"),
  tierPrice: numeric("tier_price"),
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  memberCount: bigint("member_count", { mode: "number" }),
  totalCollected: numeric("total_collected"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  paymentCount: bigint("payment_count", { mode: "number" }),
}).as(
  sql`WITH clean_dues_payments AS ( SELECT dp.id, dp.payment_id, dp.user_id, dp.description, dp.item_type, dp.price, dp.discount, dp.total, dp.quantity, dp.category, dp.created_at, dp.givebutter_ticket_id, dp.dues_type, dp.fee_tier_id, dp.year, dp.paid_by_user_id, dp.refunded, dp.org_id FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE pay.payment_status = 'succeeded'::text AND pay.refunded_at IS NULL AND dp.refunded = false ), active_tiers AS ( SELECT ft.year, ft.org_id, ft.display_name, ft.amount, ft.name AS tier_name, CASE ft.name WHEN 'base_dues'::text THEN 'base_dues'::text WHEN 'standard'::text THEN 'standard_dues'::text WHEN 'supporter'::text THEN 'supporter_dues'::text WHEN 'patron'::text THEN 'patron_dues'::text ELSE NULL::text END AS dues_type_key FROM fee_tiers ft WHERE ft.is_active = true AND (ft.name = ANY (ARRAY['base_dues'::text, 'standard'::text, 'supporter'::text, 'patron'::text])) ) SELECT t.year, t.dues_type_key AS dues_type, t.display_name, t.amount AS tier_price, t.org_id, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM active_tiers t LEFT JOIN clean_dues_payments dp ON dp.dues_type::text = t.dues_type_key AND dp.year = t.year AND dp.org_id = t.org_id GROUP BY t.year, t.tier_name, t.dues_type_key, t.display_name, t.amount, t.org_id UNION ALL SELECT dp.year, dp.dues_type::text AS dues_type, 'Donations'::text AS display_name, NULL::numeric AS tier_price, dp.org_id, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM clean_dues_payments dp WHERE dp.dues_type = 'donation'::dues_type GROUP BY dp.year, dp.dues_type, dp.org_id UNION ALL SELECT dp.year, dp.dues_type::text AS dues_type, 'Other'::text AS display_name, NULL::numeric AS tier_price, dp.org_id, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM clean_dues_payments dp WHERE dp.dues_type = 'other'::dues_type GROUP BY dp.year, dp.dues_type, dp.org_id ORDER BY 1 DESC, 2`,
);

export const eventDuesSummary = pgView("event_dues_summary", {
  year: integer(),
  duesType: text("dues_type"),
  displayName: text("display_name"),
  tierPrice: numeric("tier_price"),
  orgId: uuid("org_id"),
  memberCount: bigint("member_count", { mode: "number" }),
  totalCollected: numeric("total_collected"),
  paymentCount: bigint("payment_count", { mode: "number" }),
  eventId: uuid("event_id"),
})
  .with({ securityInvoker: true })
  .as(
    sql`WITH clean_dues_payments AS (SELECT dp.id, dp.payment_id, dp.user_id, dp.description, dp.item_type, dp.price, dp.discount, dp.total, dp.quantity, dp.category, dp.created_at, dp.givebutter_ticket_id, dp.dues_type, dp.fee_tier_id, dp.event_id, dp.refunded, dp.org_id FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = dp.org_id WHERE pay.payment_status = 'succeeded'::text AND pay.refunded_at IS NULL AND dp.refunded = false), active_tiers AS (SELECT ft.event_id, ft.org_id, ft.display_name, ft.amount, ft.name AS tier_name, CASE ft.name WHEN 'base_dues'::text THEN 'base_dues'::text WHEN 'standard'::text THEN 'standard_dues'::text WHEN 'supporter'::text THEN 'supporter_dues'::text WHEN 'patron'::text THEN 'patron_dues'::text END AS dues_type_key FROM fee_tiers ft WHERE ft.is_active = true AND ft.event_id IS NOT NULL AND ft.name = ANY (ARRAY['base_dues'::text, 'standard'::text, 'supporter'::text, 'patron'::text])) SELECT NULL::integer AS year, t.dues_type_key AS dues_type, t.display_name, t.amount AS tier_price, t.org_id, count(DISTINCT dp.user_id) AS member_count, coalesce(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count, t.event_id FROM active_tiers t LEFT JOIN clean_dues_payments dp ON dp.org_id = t.org_id AND dp.dues_type::text = t.dues_type_key AND dp.event_id = t.event_id GROUP BY t.event_id, t.tier_name, t.dues_type_key, t.display_name, t.amount, t.org_id UNION ALL SELECT NULL::integer, dp.dues_type::text, 'Donations'::text, NULL::numeric, dp.org_id, count(DISTINCT dp.user_id), coalesce(sum(dp.total), 0::numeric), count(dp.id), dp.event_id FROM clean_dues_payments dp WHERE dp.dues_type = 'donation'::dues_type AND dp.event_id IS NOT NULL GROUP BY dp.event_id, dp.dues_type, dp.org_id UNION ALL SELECT NULL::integer, dp.dues_type::text, 'Other'::text, NULL::numeric, dp.org_id, count(DISTINCT dp.user_id), coalesce(sum(dp.total), 0::numeric), count(dp.id), dp.event_id FROM clean_dues_payments dp WHERE dp.dues_type = 'other'::dues_type AND dp.event_id IS NOT NULL GROUP BY dp.event_id, dp.dues_type, dp.org_id ORDER BY 1 DESC NULLS LAST, 9, 2`,
  );

export const liabilityAlerts = pgView("liability_alerts", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  phone: text(),
  arrivalDate: date("arrival_date"),
  daysUntilArrival: integer("days_until_arrival"),
  urgency: text(),
  unsignedDocuments: text("unsigned_documents"),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, p.phone, cy.arrival_date, cy.arrival_date - CURRENT_DATE AS days_until_arrival, CASE WHEN cy.arrival_date = CURRENT_DATE THEN 'arriving_today'::text WHEN cy.arrival_date = (CURRENT_DATE + 1) THEN 'arriving_tomorrow'::text ELSE 'arriving_soon'::text END AS urgency, COALESCE(( SELECT array_agg(d.name ORDER BY d.name) AS array_agg FROM documents d WHERE d.document_type = 'required'::text AND d.is_active = true AND d.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND NOT (EXISTS ( SELECT 1 FROM document_signatures ds WHERE ds.document_id = d.id AND ds.user_id = p.id))), ARRAY[]::text[]) AS unsigned_documents FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text])) AND cy.arrival_date IS NOT NULL AND cy.arrival_date <= (CURRENT_DATE + '2 days'::interval) AND cy.arrival_date >= CURRENT_DATE AND (EXISTS ( SELECT 1 FROM documents d WHERE d.document_type = 'required'::text AND d.is_active = true AND d.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND NOT (EXISTS ( SELECT 1 FROM document_signatures ds WHERE ds.document_id = d.id AND ds.user_id = p.id)))) ORDER BY cy.arrival_date, p.name`,
);

/** Server-only alerts for confirmed attendees arriving soon without an event-required signature. */
export const eventLiabilityAlerts = pgView("event_liability_alerts", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  profileId: uuid("profile_id").notNull(),
  name: text(),
  email: citext("email"),
  phone: text(),
  arrivalDate: date("arrival_date").notNull(),
  daysUntilArrival: integer("days_until_arrival").notNull(),
  urgency: text().notNull(),
  unsignedDocuments: text("unsigned_documents").array().notNull(),
})
  .with({ securityInvoker: true })
  .as(sql`SELECT p.org_id, p.event_id, p.profile_id, profile.name, profile.email, profile.phone,
      p.arrival_date,
      p.arrival_date - event_today.today AS days_until_arrival,
      CASE WHEN p.arrival_date = event_today.today THEN 'arriving_today'::text
        WHEN p.arrival_date = event_today.today + 1 THEN 'arriving_tomorrow'::text
        ELSE 'arriving_soon'::text END AS urgency,
      missing.unsigned_documents
    FROM public.event_participations p
    JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
    JOIN public.events e ON e.org_id = p.org_id AND e.id = p.event_id
    CROSS JOIN LATERAL (
      SELECT (CURRENT_TIMESTAMP AT TIME ZONE e.timezone)::date AS today
    ) event_today
    CROSS JOIN LATERAL (
      SELECT array_agg(d.name ORDER BY d.name) AS unsigned_documents
      FROM public.documents d
      WHERE d.org_id = p.org_id AND d.event_id = p.event_id
        AND d.document_type IN ('required', 'waiver') AND d.is_active = true AND d.published_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.document_signatures ds
          WHERE ds.org_id = d.org_id AND ds.event_id = p.event_id AND ds.document_id = d.id
            AND (ds.user_id = p.profile_id OR (ds.user_id IS NULL AND EXISTS (
              SELECT 1 FROM public.applications a
              WHERE a.id = ds.application_id AND a.org_id = p.org_id
                AND a.event_id = p.event_id AND a.user_id = p.profile_id
            )))
        )
    ) missing
    WHERE p.status = 'confirmed' AND p.attendance_response = 'attending'
      AND p.arrival_date BETWEEN event_today.today AND event_today.today + 2
      AND cardinality(missing.unsigned_documents) > 0`);

export const memberCurrentYear = pgView("member_current_year", {
  id: uuid(),
  email: citext("email"),
  phone: text(),
  emergencyContact: text("emergency_contact"),
  birthday: date(),
  profilePhotoPath: text("profile_photo_path"),
  role: text(),
  status: text(),
  yearJoined: integer("year_joined"),
  referralCode: varchar("referral_code", { length: 12 }),
  dietaryRestrictions: text("dietary_restrictions"),
  hasEpipen: boolean("has_epipen"),
  tshirtSize: text("tshirt_size"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }),
  shiftCapabilities: text("shift_capabilities"),
  adminRoles: text("admin_roles"),
  emergencyContactName: text("emergency_contact_name"),
  emergencyContactRelationship: text("emergency_contact_relationship"),
  emergencyContactPhone: text("emergency_contact_phone"),
  bio: text(),
  is747Alumni: boolean("is_747_alumni"),
  isDeveloper: boolean("is_developer"),
  referredByUserId: uuid("referred_by_user_id"),
  playaName: text("playa_name"),
  homeCity: text("home_city"),
  socialMedia: jsonb("social_media"),
  showSocialsInDirectory: boolean("show_socials_in_directory"),
  emailMarketingOptIn: boolean("email_marketing_opt_in"),
  smsOptIn: boolean("sms_opt_in"),
  whatsappOptIn: boolean("whatsapp_opt_in"),
  marketingOptInAt: timestamp("marketing_opt_in_at", { withTimezone: true, mode: "string" }),
  marketingOptOutAt: timestamp("marketing_opt_out_at", { withTimezone: true, mode: "string" }),
  adminNotificationPrefs: jsonb("admin_notification_prefs"),
  whatsappJoinedAt: timestamp("whatsapp_joined_at", { withTimezone: true, mode: "string" }),
  meownualAcknowledgedAt: timestamp("meownual_acknowledged_at", { withTimezone: true, mode: "string" }),
  bikeRentalInterest: boolean("bike_rental_interest"),
  selectedDuesTier: text("selected_dues_tier"),
  otherAllergies: text("other_allergies"),
  teamInterests: text("team_interests"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  name: text(),
  invitedAt: timestamp("invited_at", { withTimezone: true, mode: "string" }),
  directoryNameDisplay: text("directory_name_display"),
  pushNotificationPrefs: jsonb("push_notification_prefs"),
  burningManBefore: boolean("burning_man_before"),
  campYear: integer("camp_year"),
  isBuildWeek: boolean("is_build_week"),
  isStrike: boolean("is_strike"),
  arrivalDate: date("arrival_date"),
  arrivalTime: text("arrival_time"),
  buildArrivalDate: date("build_arrival_date"),
  transportMode: transportMode("transport_mode"),
  burnerBusArrivalDate: date("burner_bus_arrival_date"),
  burnerBusArrivalTime: time("burner_bus_arrival_time"),
  burnerAirArrivalDate: date("burner_air_arrival_date"),
  burnerAirArrivalTime: time("burner_air_arrival_time"),
  privatePlaneArrivalDate: date("private_plane_arrival_date"),
  privatePlaneArrivalTime: time("private_plane_arrival_time"),
  departureDate: date("departure_date"),
  departureTime: text("departure_time"),
  departureTransportMode: transportMode("departure_transport_mode"),
  burnerBusDepartureDate: date("burner_bus_departure_date"),
  burnerBusDepartureTime: time("burner_bus_departure_time"),
  burnerAirDepartureDate: date("burner_air_departure_date"),
  burnerAirDepartureTime: time("burner_air_departure_time"),
  privatePlaneDepartureDate: date("private_plane_departure_date"),
  privatePlaneDepartureTime: time("private_plane_departure_time"),
  ticketStatus: ticketStatus("ticket_status"),
  ticketConfirmationNumber: text("ticket_confirmation_number"),
  ticketNotes: text("ticket_notes"),
  hasWillCallTicket: boolean("has_will_call_ticket"),
  wantsBikeRental: boolean("wants_bike_rental"),
  bikeTypePreference: text("bike_type_preference"),
  cookOrCleanPreference: text("cook_or_clean_preference"),
  containerService: text("container_service"),
  containerItemCount: integer("container_item_count"),
  containerShippingNotes: text("container_shipping_notes"),
  isAttendingThisYear: boolean("is_attending_this_year"),
  attendanceResponse: text("attendance_response"),
}).as(
  sql`SELECT p.id, p.email, p.phone, p.emergency_contact, p.birthday, p.profile_photo_path, p.role, p.status, p.year_joined, p.referral_code, p.dietary_restrictions, p.has_epipen, p.tshirt_size, p.created_at, p.updated_at, p.shift_capabilities, p.admin_roles, p.emergency_contact_name, p.emergency_contact_relationship, p.emergency_contact_phone, p.bio, p.is_747_alumni, p.is_developer, p.referred_by_user_id, p.playa_name, p.home_city, p.social_media, p.show_socials_in_directory, p.email_marketing_opt_in, p.sms_opt_in, p.whatsapp_opt_in, p.marketing_opt_in_at, p.marketing_opt_out_at, p.admin_notification_prefs, p.whatsapp_joined_at, p.meownual_acknowledged_at, p.bike_rental_interest, p.selected_dues_tier, p.other_allergies, p.team_interests, p.first_name, p.last_name, p.name, p.invited_at, p.directory_name_display, p.push_notification_prefs, p.burning_man_before, cy.year AS camp_year, cy.is_build_week, cy.is_strike, cy.arrival_date, cy.arrival_time, cy.build_arrival_date, cy.transport_mode, cy.burner_bus_arrival_date, cy.burner_bus_arrival_time, cy.burner_air_arrival_date, cy.burner_air_arrival_time, cy.private_plane_arrival_date, cy.private_plane_arrival_time, cy.departure_date, cy.departure_time, cy.departure_transport_mode, cy.burner_bus_departure_date, cy.burner_bus_departure_time, cy.burner_air_departure_date, cy.burner_air_departure_time, cy.private_plane_departure_date, cy.private_plane_departure_time, cy.ticket_status, cy.ticket_confirmation_number, cy.ticket_notes, cy.has_will_call_ticket, cy.wants_bike_rental, cy.bike_type_preference, cy.cook_or_clean_preference, cy.container_service, cy.container_item_count, cy.container_shipping_notes, cy.attendance_response = 'attending'::text AS is_attending_this_year, cy.attendance_response FROM profiles p LEFT JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id AND cy.year = ( SELECT ac.year FROM camp_years ac WHERE ac.org_id = p.org_id AND ac.status = 'active'::text ORDER BY ac.year DESC LIMIT 1)`,
);

export const shiftGapMembers = pgView("shift_gap_members", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  phone: text(),
  arrivalDate: date("arrival_date"),
  departureDate: date("departure_date"),
  daysAttending: integer("days_attending"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  shiftCount: bigint("shift_count", { mode: "number" }),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.id AS user_id, p.name, p.email, p.phone, cy.arrival_date, cy.departure_date, cy.departure_date - cy.arrival_date AS days_attending, sc.shift_count FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL ( SELECT count(*) AS shift_count FROM shift_signups ss JOIN shifts sh ON sh.id = ss.shift_id AND sh.org_id = p.org_id AND sh.year = active_cy.year AND sh.event_id IS NULL WHERE ss.user_id = p.id AND ss.org_id = p.org_id AND ss.event_id IS NULL AND ss.canceled_at IS NULL) sc WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text])) AND p.status = 'active'::text AND cy.arrival_date IS NOT NULL AND cy.departure_date IS NOT NULL AND sc.shift_count = 0 ORDER BY p.name`,
  );

export const ticketGaps = pgView("ticket_gaps", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  ticketStatus: ticketStatus("ticket_status"),
  memberStatus: text("member_status"),
  applicationStatus: text("application_status"),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, cy.ticket_status, p.status AS member_status, a.status AS application_status FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE) LEFT JOIN applications a ON a.user_id = p.id AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE (cy.ticket_status = 'need_ticket'::ticket_status OR cy.ticket_status IS NULL) AND (p.status = 'active'::text OR a.status = 'approved'::text) ORDER BY p.name`,
);

export const userPaymentBreakdown = pgView("user_payment_breakdown", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  year: integer(),
  baseDuesOwed: numeric("base_dues_owed"),
  addonDuesOwed: numeric("addon_dues_owed"),
  baseDuesPaid: numeric("base_dues_paid"),
  rvDuesPaid: numeric("rv_dues_paid"),
  donationsPaid: numeric("donations_paid"),
  orgId: uuid("org_id"),
}).as(
  sql`SELECT p.id AS user_id, p.name, p.email, cy.year, COALESCE(( SELECT sum(ft.amount) AS sum FROM (fee_assignments fa JOIN fee_tiers ft ON (((ft.id = fa.fee_tier_id) AND (ft.org_id = fa.org_id)))) WHERE ((fa.user_id = p.id) AND (fa.org_id = p.org_id) AND (fa.year = cy.year) AND (fa.fee_type = 'base'::text))), (0)::numeric) AS base_dues_owed, COALESCE(( SELECT sum(ft.amount) AS sum FROM (fee_assignments fa JOIN fee_tiers ft ON (((ft.id = fa.fee_tier_id) AND (ft.org_id = fa.org_id)))) WHERE ((fa.user_id = p.id) AND (fa.org_id = p.org_id) AND (fa.year = cy.year) AND (fa.fee_type = 'addon'::text))), (0)::numeric) AS addon_dues_owed, COALESCE(( SELECT sum(dp.total) AS sum FROM (dues_payments dp JOIN payments pay ON (((pay.id = dp.payment_id) AND (pay.org_id = dp.org_id)))) WHERE ((dp.user_id = p.id) AND (dp.org_id = p.org_id) AND (dp.dues_type = 'base_dues'::dues_type) AND (pay.payment_status = 'succeeded'::text) AND (dp.year = cy.year))), (0)::numeric) AS base_dues_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM (dues_payments dp JOIN payments pay ON (((pay.id = dp.payment_id) AND (pay.org_id = dp.org_id)))) WHERE ((dp.user_id = p.id) AND (dp.org_id = p.org_id) AND (dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AND (pay.payment_status = 'succeeded'::text) AND (dp.year = cy.year))), (0)::numeric) AS rv_dues_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM (dues_payments dp JOIN payments pay ON (((pay.id = dp.payment_id) AND (pay.org_id = dp.org_id)))) WHERE ((dp.user_id = p.id) AND (dp.org_id = p.org_id) AND (dp.dues_type = 'donation'::dues_type) AND (pay.payment_status = 'succeeded'::text) AND (dp.year = cy.year))), (0)::numeric) AS donations_paid, p.org_id FROM (profiles p LEFT JOIN LATERAL ( SELECT c.year FROM camp_years c WHERE ((c.org_id = p.org_id) AND (c.status = 'active'::text)) ORDER BY c.year DESC LIMIT 1) cy ON (true))`,
);

export const userPaymentStatus = pgView("user_payment_status", {
  userId: uuid("user_id"),
  orgId: uuid("org_id"),
  name: text(),
  email: citext("email"),
  year: integer(),
  amountOwed: numeric("amount_owed"),
  amountPaid: numeric("amount_paid"),
  balance: numeric(),
  paymentStatus: text("payment_status"),
}).as(
  sql`SELECT p.id AS user_id, p.org_id, p.name, p.email, cy.year, amt.owed AS amount_owed, amt.paid AS amount_paid, COALESCE(amt.owed, 0::numeric) - COALESCE(amt.paid, 0::numeric) AS balance, get_payment_status(p.id, cy.year) AS payment_status FROM profiles p LEFT JOIN LATERAL (SELECT c.year FROM camp_years c WHERE c.org_id = p.org_id AND c.status = 'active' ORDER BY c.year DESC LIMIT 1) cy ON true LEFT JOIN LATERAL (SELECT get_amount_owed(p.id, cy.year) AS owed, get_amount_paid(p.id, cy.year) AS paid) amt ON true`,
);

export const memberDuesStatus = pgView("member_dues_status", {
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  memberStatus: text("member_status"),
  orgId: uuid("org_id"),
  year: integer(),
  hasPaidBaseDues: boolean("has_paid_base_dues"),
  hasPaidRvDues: boolean("has_paid_rv_dues"),
  rvType: text("rv_type"),
  totalPaid: numeric("total_paid"),
  totalDonations: numeric("total_donations"),
  ownsRvShelter: boolean("owns_rv_shelter"),
  rvAmperage: integer("rv_amperage"),
  attendanceResponse: text("attendance_response"),
  hasLoggedIn: boolean("has_logged_in"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.id AS user_id, p.name, p.email, p.status AS member_status, p.org_id, cy.year, COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues, COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues, dp_agg.rv_type, COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid, COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations, COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter, s_agg.rv_amperage, att.attendance_response, COALESCE(has_user_logged_in(p.supabase_user_id), false) AS has_logged_in FROM profiles p LEFT JOIN LATERAL ( SELECT c.year FROM camp_years c WHERE c.org_id = p.org_id AND c.status = 'active'::text ORDER BY c.year DESC LIMIT 1) cy ON true LEFT JOIN LATERAL ( SELECT (COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])), 0::numeric) > 0 OR (COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type]) AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type]) AND dp.total < 0), false))) AS has_paid_base_dues, (CASE WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text END) IS NOT NULL AS has_paid_rv_dues, CASE WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text END AS rv_type, COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])), 0::numeric) AS total_paid, COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::dues_type), 0::numeric) AS total_donations FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id WHERE dp.user_id = p.id AND dp.org_id = p.org_id AND pay.payment_status = 'succeeded'::text AND pay.refunded_at IS NULL AND dp.refunded = false AND dp.year = cy.year AND dp.event_id IS NULL) dp_agg ON true LEFT JOIN LATERAL ( SELECT count(*) > 0 AS owns_rv_shelter, (array_agg(s.rv_amperage))[1] AS rv_amperage FROM shelters s WHERE s.owner_user_id = p.id AND s.org_id = p.org_id AND (s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])) AND s.year = cy.year AND s.event_id IS NULL) s_agg ON true LEFT JOIN LATERAL ( SELECT mcy.attendance_response FROM member_camp_years mcy WHERE mcy.user_id = p.id AND mcy.org_id = p.org_id AND mcy.year = cy.year LIMIT 1) att ON true WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text])) OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text])) ORDER BY p.name`,
  );

/** Event-keyed member status; year is deliberately retained only as payment metadata. */
export const eventMemberDuesStatus = pgView("event_member_dues_status", {
  orgId: uuid("org_id"),
  eventId: uuid("event_id"),
  userId: uuid("user_id"),
  name: text(),
  email: citext("email"),
  memberStatus: text("member_status"),
  participationStatus: text("participation_status"),
  attendanceResponse: text("attendance_response"),
  hasPaidBaseDues: boolean("has_paid_base_dues"),
  hasPaidRvDues: boolean("has_paid_rv_dues"),
  rvType: text("rv_type"),
  totalPaid: numeric("total_paid"),
  totalDonations: numeric("total_donations"),
  ownsRvShelter: boolean("owns_rv_shelter"),
  rvAmperage: integer("rv_amperage"),
})
  .with({ securityInvoker: true })
  .as(sql`
  SELECT
    ep.org_id,
    ep.event_id,
    p.id AS user_id,
    p.name,
    p.email,
    p.status AS member_status,
    ep.status AS participation_status,
    ep.attendance_response,
    COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues,
    COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues,
    dp_agg.rv_type,
    COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid,
    COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations,
    COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter,
    s_agg.rv_amperage
  FROM public.event_participations ep
  JOIN public.profiles p ON p.org_id = ep.org_id AND p.id = ep.profile_id
  LEFT JOIN LATERAL (
    SELECT
      (COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type])), 0::numeric) > 0
        OR (COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type]) AND dp.total = 0), false)
        AND NOT COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type]) AND dp.total < 0), false))) AS has_paid_base_dues,
      (CASE
        WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text
        WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text
        WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text
        WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text
        END) IS NOT NULL AS has_paid_rv_dues,
      CASE
        WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text
        WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text
        WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text
        WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text
        END AS rv_type,
      COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type, 'rv_30amp'::public.dues_type, 'rv_50amp'::public.dues_type])), 0::numeric) AS total_paid,
      COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::public.dues_type), 0::numeric) AS total_donations
    FROM public.dues_payments dp
    JOIN public.payments pay ON pay.org_id = dp.org_id AND pay.id = dp.payment_id
    WHERE dp.org_id = ep.org_id
      AND dp.event_id = ep.event_id
      AND dp.user_id = ep.profile_id
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
  ) dp_agg ON true
  LEFT JOIN LATERAL (
    SELECT count(*) > 0 AS owns_rv_shelter, (array_agg(s.rv_amperage))[1] AS rv_amperage
    FROM public.shelters s
    WHERE s.org_id = ep.org_id
      AND s.event_id = ep.event_id
      AND s.owner_user_id = ep.profile_id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
  ) s_agg ON true
`);

export const rvAmperageTotals = pgView("rv_amperage_totals", {
  orgId: uuid("org_id"),
  amperage: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  rvCount: bigint("rv_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalLengthFt: bigint("total_length_ft", { mode: "number" }),
}).as(
  sql`SELECT s.org_id, COALESCE(s.rv_amperage::text, 'Unknown'::text) AS amperage, count(*) AS rv_count, COALESCE(sum(s.rv_length_ft), 0::bigint) AS total_length_ft FROM shelters s JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year WHERE s.shelter_type = 'rv'::text GROUP BY s.org_id, s.rv_amperage ORDER BY s.org_id, s.rv_amperage`,
);

export const shelterTypeDistribution = pgView("shelter_type_distribution", {
  orgId: uuid("org_id"),
  shelterType: text("shelter_type"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  shelterCount: bigint("shelter_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalCapacity: bigint("total_capacity", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  currentOccupants: bigint("current_occupants", { mode: "number" }),
}).as(
  sql`SELECT s.org_id, s.shelter_type, count(*) AS shelter_count, COALESCE(sum(s.max_occupants), 0::bigint) AS total_capacity, count(DISTINCT sa.user_id) AS current_occupants FROM shelters s JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id AND sa.org_id = s.org_id GROUP BY s.org_id, s.shelter_type ORDER BY s.org_id, (count(*)) DESC`,
);

export const dailyHeadcount = pgView("daily_headcount", {
  orgId: uuid("org_id"),
  dateValue: date("date_value"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalPresent: bigint("total_present", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  vegans: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  vegetarians: bigint({ mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  glutenFree: bigint("gluten_free", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  dairyFree: bigint("dairy_free", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  nutAllergies: bigint("nut_allergies", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  otherRestrictions: bigint("other_restrictions", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  unknownDates: bigint("unknown_dates", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  projectedPresent: bigint("projected_present", { mode: "number" }),
}).as(
  sql`WITH org_totals AS ( SELECT p_1.org_id, count(DISTINCT p_1.id) FILTER (WHERE cy_1.arrival_date IS NOT NULL AND cy_1.departure_date IS NOT NULL) AS total_known, count(DISTINCT p_1.id) FILTER (WHERE cy_1.arrival_date IS NULL OR cy_1.departure_date IS NULL) AS unknown_dates FROM profiles p_1 JOIN member_camp_years cy_1 ON cy_1.user_id = p_1.id AND cy_1.org_id = p_1.org_id JOIN camp_years active_cy_1 ON active_cy_1.org_id = p_1.org_id AND active_cy_1.status = 'active'::text AND cy_1.year = active_cy_1.year WHERE is_camp_headcount_profile_role(p_1.role) AND cy_1.attendance_response = 'attending'::text GROUP BY p_1.org_id ) SELECT p.org_id, d.date_value, count(DISTINCT p.id) AS total_present, count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans, count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians, count(DISTINCT CASE WHEN 'gluten_free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free, count(DISTINCT CASE WHEN 'dairy_free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free, count(DISTINCT CASE WHEN 'nut_allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies, count(DISTINCT CASE WHEN p.other_allergies IS NOT NULL AND btrim(p.other_allergies) <> ''::text THEN p.id ELSE NULL::uuid END) AS other_restrictions, max(ot.unknown_dates) AS unknown_dates, count(DISTINCT p.id) + COALESCE(round(count(DISTINCT p.id)::numeric / NULLIF(max(ot.total_known), 0)::numeric * max(ot.unknown_dates)::numeric), 0::numeric)::bigint AS projected_present FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(p.org_id, active_cy.year) eb(event_start, event_end) CROSS JOIN LATERAL ( SELECT generate_series((eb.event_start - 5)::timestamp without time zone, (eb.event_end + 7)::timestamp without time zone, '1 day'::interval)::date AS date_value) d LEFT JOIN org_totals ot ON ot.org_id = p.org_id WHERE is_camp_headcount_profile_role(p.role) AND cy.attendance_response = 'attending'::text AND cy.arrival_date IS NOT NULL AND cy.departure_date IS NOT NULL AND cy.arrival_date <= d.date_value AND cy.departure_date >= d.date_value GROUP BY p.org_id, d.date_value ORDER BY p.org_id, d.date_value`,
);

/** Event-keyed participation counts; unlike annual legacy views, no active event is inferred. */
export const eventParticipationSummary = pgView("event_participation_summary", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  confirmedParticipants: bigint("confirmed_participants", { mode: "number" }).notNull(),
  attendingParticipants: bigint("attending_participants", { mode: "number" }).notNull(),
  awaitingAttendanceResponse: bigint("awaiting_attendance_response", { mode: "number" }).notNull(),
  notAttendingParticipants: bigint("not_attending_participants", { mode: "number" }).notNull(),
  waitlistedParticipants: bigint("waitlisted_participants", { mode: "number" }).notNull(),
  pendingParticipants: bigint("pending_participants", { mode: "number" }).notNull(),
  legacyUnknownParticipants: bigint("legacy_unknown_participants", { mode: "number" }).notNull(),
  confirmedBuildCrew: bigint("confirmed_build_crew", { mode: "number" }).notNull(),
  confirmedStrikeCrew: bigint("confirmed_strike_crew", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT
      e.org_id,
      e.id AS event_id,
      count(p.id) FILTER (WHERE p.status = 'confirmed') AS confirmed_participants,
      count(p.id) FILTER (WHERE p.status = 'confirmed' AND p.attendance_response = 'attending') AS attending_participants,
      count(p.id) FILTER (WHERE p.status = 'confirmed' AND (p.attendance_response IS NULL OR p.attendance_response = 'undecided')) AS awaiting_attendance_response,
      count(p.id) FILTER (WHERE p.status = 'confirmed' AND p.attendance_response = 'not_attending') AS not_attending_participants,
      count(p.id) FILTER (WHERE p.status = 'waitlisted') AS waitlisted_participants,
      count(p.id) FILTER (WHERE p.status = 'pending') AS pending_participants,
      count(p.id) FILTER (WHERE p.status = 'legacy_unknown') AS legacy_unknown_participants,
      count(p.id) FILTER (WHERE p.status = 'confirmed' AND cp.is_build_crew = true) AS confirmed_build_crew,
      count(p.id) FILTER (WHERE p.status = 'confirmed' AND cp.is_strike_crew = true) AS confirmed_strike_crew
    FROM public.events e
    LEFT JOIN public.event_participations p ON p.org_id = e.org_id AND p.event_id = e.id
    LEFT JOIN public.camp_participation_details cp ON cp.org_id = p.org_id AND cp.event_id = p.event_id AND cp.participation_id = p.id
    GROUP BY e.org_id, e.id`,
  );

/** Event-keyed daily attendance and dietary counts; event phases extend the report window. */
export const eventDailyHeadcount = pgView("event_daily_headcount", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  dateValue: date("date_value").notNull(),
  totalPresent: bigint("total_present", { mode: "number" }).notNull(),
  vegans: bigint({ mode: "number" }).notNull(),
  vegetarians: bigint({ mode: "number" }).notNull(),
  glutenFree: bigint("gluten_free", { mode: "number" }).notNull(),
  dairyFree: bigint("dairy_free", { mode: "number" }).notNull(),
  nutAllergies: bigint("nut_allergies", { mode: "number" }).notNull(),
  otherRestrictions: bigint("other_restrictions", { mode: "number" }).notNull(),
  unknownDates: bigint("unknown_dates", { mode: "number" }).notNull(),
  projectedPresent: bigint("projected_present", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`WITH event_windows AS (
      SELECT e.org_id, e.id AS event_id,
        least(e.start_date, min(ep.start_date)) AS window_start,
        greatest(e.end_date, max(ep.end_date)) AS window_end
      FROM public.events e
      LEFT JOIN public.event_phases ep ON ep.org_id = e.org_id AND ep.event_id = e.id
      GROUP BY e.org_id, e.id, e.start_date, e.end_date
    ), event_attendee_totals AS (
      SELECT p.org_id, p.event_id,
        count(p.id) FILTER (WHERE p.arrival_date IS NOT NULL AND p.departure_date IS NOT NULL) AS known_attendees,
        count(p.id) FILTER (WHERE p.arrival_date IS NULL OR p.departure_date IS NULL) AS unknown_attendees
      FROM public.event_participations p
      WHERE p.status = 'confirmed' AND p.attendance_response = 'attending'
      GROUP BY p.org_id, p.event_id
    ), event_days AS (
      SELECT w.org_id, w.event_id,
        w.window_start,
        (w.window_end - w.window_start + 1)::bigint AS window_days,
        generate_series(w.window_start::timestamp, w.window_end::timestamp, interval '1 day')::date AS date_value
      FROM event_windows w
      WHERE w.window_start IS NOT NULL AND w.window_end IS NOT NULL
    )
    SELECT d.org_id, d.event_id, d.date_value,
      count(p.id) AS total_present,
      count(p.id) FILTER (WHERE 'vegan' = ANY (diet.restrictions)) AS vegans,
      count(p.id) FILTER (WHERE 'vegetarian' = ANY (diet.restrictions)) AS vegetarians,
      count(p.id) FILTER (WHERE 'gluten_free' = ANY (diet.restrictions)) AS gluten_free,
      count(p.id) FILTER (WHERE 'dairy_free' = ANY (diet.restrictions)) AS dairy_free,
      count(p.id) FILTER (WHERE 'nut_allergy' = ANY (diet.restrictions)) AS nut_allergies,
      count(p.id) FILTER (WHERE EXISTS (
        SELECT 1 FROM unnest(COALESCE(diet.restrictions, ARRAY[]::text[])) restriction
        WHERE restriction NOT IN ('none', 'vegan', 'vegetarian', 'gluten_free', 'dairy_free', 'nut_allergy')
      )) AS other_restrictions,
      COALESCE(t.unknown_attendees, 0) AS unknown_dates,
      count(p.id) + CASE
        WHEN COALESCE(t.known_attendees, 0) > 0 THEN COALESCE(
          round(count(p.id)::numeric / NULLIF(t.known_attendees, 0) * t.unknown_attendees), 0
        )::bigint
        ELSE COALESCE(
          floor(COALESCE(t.unknown_attendees, 0)::numeric / NULLIF(d.window_days, 0)), 0
        )::bigint + CASE
          WHEN (d.date_value - d.window_start) < COALESCE(
            mod(COALESCE(t.unknown_attendees, 0), NULLIF(d.window_days, 0)), 0
          ) THEN 1
          ELSE 0
        END
      END AS projected_present
    FROM event_days d
    LEFT JOIN public.event_participations p
      ON p.org_id = d.org_id AND p.event_id = d.event_id
      AND p.status = 'confirmed' AND p.attendance_response = 'attending'
      AND p.arrival_date IS NOT NULL AND p.departure_date IS NOT NULL
      AND p.arrival_date <= d.date_value AND p.departure_date >= d.date_value
    LEFT JOIN public.profiles pr ON pr.org_id = p.org_id AND pr.id = p.profile_id
    LEFT JOIN LATERAL (SELECT COALESCE(p.dietary_restrictions, pr.dietary_restrictions) AS restrictions) diet ON true
    LEFT JOIN event_attendee_totals t ON t.org_id = d.org_id AND t.event_id = d.event_id
    GROUP BY d.org_id, d.event_id, d.date_value, t.known_attendees, t.unknown_attendees, d.window_start, d.window_days`,
  );

/** Event menu quantities are joined to attendance using org, event, and service date. */
export const eventKitchenIngredientNeeds = pgView("event_kitchen_ingredient_needs", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  menuItemId: uuid("menu_item_id").notNull(),
  menuItem: text("menu_item").notNull(),
  mealType: text("meal_type").notNull(),
  date: date().notNull(),
  headcount: bigint({ mode: "number" }),
  perCapitaQuantity: numeric("per_capita_quantity", { precision: 8, scale: 3 }),
  quantityNeeded: numeric("quantity_needed"),
  description: text(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT m.org_id, m.event_id, m.id AS menu_item_id, m.name AS menu_item, m.meal_type, m.date,
      h.total_present AS headcount, m.per_capita_quantity,
      ceiling(h.projected_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
      m.description
    FROM public.menu_items m
    LEFT JOIN public.event_daily_headcount h
      ON h.org_id = m.org_id AND h.event_id = m.event_id AND h.date_value = m.date
    WHERE m.event_id IS NOT NULL`,
  );

/** Event shelter occupants never combine placements from another event in the same organization. */
export const eventShelterOccupancy = pgView("event_shelter_occupancy", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  shelterId: uuid("shelter_id").notNull(),
  shelterName: text("shelter_name"),
  shelterType: text("shelter_type").notNull(),
  rvAmperage: integer("rv_amperage"),
  maxOccupants: integer("max_occupants"),
  ownerName: text("owner_name"),
  ownerId: uuid("owner_id"),
  members: text().array(),
  occupantCount: bigint("occupant_count", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT s.org_id, s.event_id, s.id AS shelter_id, s.name AS shelter_name, s.shelter_type,
      s.rv_amperage, s.max_occupants, owner.name AS owner_name, owner.id AS owner_id,
      array_agg(member.name ORDER BY member.name, sa.user_id)
        FILTER (WHERE member.name IS NOT NULL AND sa.status = 'confirmed') AS members,
      count(DISTINCT sa.user_id) FILTER (WHERE sa.status = 'confirmed') AS occupant_count
    FROM public.shelters s
    LEFT JOIN public.profiles owner ON owner.id = s.owner_user_id AND owner.org_id = s.org_id
    LEFT JOIN public.shelter_assignments sa
      ON sa.org_id = s.org_id AND sa.event_id = s.event_id AND sa.shelter_id = s.id
    LEFT JOIN public.profiles member ON member.id = sa.user_id AND member.org_id = sa.org_id
    WHERE s.event_id IS NOT NULL
    GROUP BY s.org_id, s.event_id, s.id, s.name, s.shelter_type, s.rv_amperage,
      s.max_occupants, owner.name, owner.id`,
  );

/** Event-level RV power demand, grouped by the selected event and amperage. */
export const eventRvAmperageTotals = pgView("event_rv_amperage_totals", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  amperage: text().notNull(),
  rvCount: bigint("rv_count", { mode: "number" }).notNull(),
  totalLengthFt: bigint("total_length_ft", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT s.org_id, s.event_id, COALESCE(s.rv_amperage::text, 'Unknown'::text) AS amperage,
      count(*) AS rv_count, COALESCE(sum(s.rv_length_ft), 0::bigint) AS total_length_ft
    FROM public.shelters s
    WHERE s.event_id IS NOT NULL AND s.shelter_type = 'rv'
    GROUP BY s.org_id, s.event_id, s.rv_amperage`,
  );

/** Event-level shelter types roll up only the selected event's confirmed placements. */
export const eventShelterTypeDistribution = pgView("event_shelter_type_distribution", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  shelterType: text("shelter_type").notNull(),
  shelterCount: bigint("shelter_count", { mode: "number" }).notNull(),
  totalCapacity: bigint("total_capacity", { mode: "number" }).notNull(),
  currentOccupants: bigint("current_occupants", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT o.org_id, o.event_id, o.shelter_type, count(*) AS shelter_count,
      COALESCE(sum(o.max_occupants), 0::bigint) AS total_capacity,
      COALESCE(sum(o.occupant_count), 0::bigint) AS current_occupants
    FROM public.event_shelter_occupancy o
    GROUP BY o.org_id, o.event_id, o.shelter_type`,
  );

/** Event-specific dietary and EpiPen alerts for confirmed attendees; medical detail stays server-only. */
export const eventKitchenAllergyAlerts = pgView("event_kitchen_allergy_alerts", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  date: date().notNull(),
  dietaryRestrictions: text("dietary_restrictions").array(),
  epipenCount: bigint("epipen_count", { mode: "number" }).notNull(),
  totalWithRestrictions: bigint("total_with_restrictions", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.org_id, p.event_id, p.arrival_date AS date, COALESCE(array_agg(DISTINCT btrim(restriction.value) ORDER BY (btrim(restriction.value))) FILTER (WHERE btrim(restriction.value) <> ''::text AND lower(btrim(restriction.value)) <> 'none'::text), ARRAY[]::text[]) AS dietary_restrictions, count(DISTINCT p.profile_id) FILTER (WHERE profile.has_epipen = true) AS epipen_count, count(DISTINCT p.profile_id) FILTER (WHERE btrim(restriction.value) <> ''::text AND lower(btrim(restriction.value)) <> 'none'::text) AS total_with_restrictions FROM event_participations p JOIN profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id LEFT JOIN LATERAL unnest(COALESCE(p.dietary_restrictions, profile.dietary_restrictions)) restriction(value) ON true WHERE p.event_id IS NOT NULL AND p.status = 'confirmed'::text AND p.attendance_response = 'attending'::text AND p.arrival_date IS NOT NULL AND (profile.has_epipen = true OR btrim(restriction.value) <> ''::text AND lower(btrim(restriction.value)) <> 'none'::text) GROUP BY p.org_id, p.event_id, p.arrival_date`,
  );

/** Attendee shirt counts are grouped by event, while shirt size remains a reusable profile fact. */
export const eventTshirtSizeTotals = pgView("event_tshirt_size_totals", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  size: text().notNull(),
  count: bigint({ mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.org_id, p.event_id, COALESCE(profile.tshirt_size, 'Not specified'::text) AS size, count(*) AS count
    FROM public.event_participations p
    JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
    WHERE p.event_id IS NOT NULL AND p.status = 'confirmed' AND p.attendance_response = 'attending'
    GROUP BY p.org_id, p.event_id, COALESCE(profile.tshirt_size, 'Not specified'::text)`,
  );

/** Event-keyed staffing capacity, excluding cancelled and waitlisted signups from filled slots. */
export const eventShiftCoverageSummary = pgView("event_shift_coverage_summary", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  scheduledShifts: bigint("scheduled_shifts", { mode: "number" }).notNull(),
  publishedShifts: bigint("published_shifts", { mode: "number" }).notNull(),
  filledSlots: bigint("filled_slots", { mode: "number" }).notNull(),
  capacitySlots: bigint("capacity_slots", { mode: "number" }).notNull(),
  openSlots: bigint("open_slots", { mode: "number" }).notNull(),
  unlimitedShifts: bigint("unlimited_shifts", { mode: "number" }).notNull(),
  waitlistedSignups: bigint("waitlisted_signups", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`WITH shift_occupancy AS (
      SELECT s.org_id, s.event_id, s.id AS shift_id, s.is_published, s.max_slots,
        count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL) AS filled_slots,
        count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NOT NULL) AS waitlisted_signups
      FROM public.shifts s
      LEFT JOIN public.shift_signups ss
        ON ss.org_id = s.org_id AND ss.shift_id = s.id AND (ss.event_id = s.event_id OR ss.event_id IS NULL)
      WHERE s.event_id IS NOT NULL
      GROUP BY s.org_id, s.event_id, s.id, s.is_published, s.max_slots
    )
    SELECT e.org_id, e.id AS event_id,
      count(o.shift_id) AS scheduled_shifts,
      count(o.shift_id) FILTER (WHERE o.is_published = true) AS published_shifts,
      COALESCE(sum(o.filled_slots), 0) AS filled_slots,
      COALESCE(sum(o.max_slots), 0) AS capacity_slots,
      COALESCE(sum(greatest(o.max_slots - o.filled_slots, 0)), 0) AS open_slots,
      count(o.shift_id) FILTER (WHERE o.max_slots IS NULL) AS unlimited_shifts,
      COALESCE(sum(o.waitlisted_signups), 0) AS waitlisted_signups
    FROM public.events e
    LEFT JOIN shift_occupancy o ON o.org_id = e.org_id AND o.event_id = e.id
    GROUP BY e.org_id, e.id`,
  );

/** Shift details for one explicitly selected event; organizer access is provided through server-side readers. */
export const eventShiftDetails = pgView("event_shift_details", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  id: uuid().notNull(),
  shiftDate: date("shift_date").notNull(),
  startTime: time("start_time"),
  endTime: time("end_time"),
  maxSlots: integer("max_slots"),
  requiredWorkers: integer("required_workers").notNull(),
  notes: text(),
  year: integer().notNull(),
  isPublished: boolean("is_published"),
  shiftTypeId: uuid("shift_type_id").notNull(),
  shiftTypeName: text("shift_type_name").notNull(),
  shiftTypeDescription: text("shift_type_description"),
  durationHours: numeric("duration_hours", { precision: 4, scale: 2 }),
  currentSignups: bigint("current_signups", { mode: "number" }).notNull(),
  availableSlots: bigint("available_slots", { mode: "number" }),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT s.org_id, s.event_id, s.id, s.shift_date, s.start_time, s.end_time, s.max_slots,
      s.required_workers, s.notes, s.year, s.is_published, st.id AS shift_type_id, st.name AS shift_type_name,
      st.description AS shift_type_description, st.duration_hours,
      count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL) AS current_signups,
      CASE WHEN s.max_slots IS NULL THEN NULL::bigint
        ELSE greatest(s.max_slots - count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL), 0)
      END AS available_slots
    FROM public.shifts s
    JOIN public.events e ON e.org_id = s.org_id AND e.id = s.event_id
    JOIN public.shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id
    LEFT JOIN public.shift_signups ss
      ON ss.org_id = s.org_id AND ss.shift_id = s.id AND (ss.event_id = s.event_id OR ss.event_id IS NULL)
    WHERE s.event_id IS NOT NULL
    GROUP BY s.org_id, s.event_id, s.id, st.id`,
  );

/** Organizer shift eligibility for confirmed attendees on one selected event shift. */
export const eventShiftEligibilityPool = pgView("event_shift_eligibility_pool", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  shiftId: uuid("shift_id").notNull(),
  shiftDate: date("shift_date").notNull(),
  shiftType: text("shift_type").notNull(),
  profileId: uuid("profile_id").notNull(),
  memberName: text("member_name"),
  isEligible: boolean("is_eligible").notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id, s.id AS shift_id, s.shift_date, st.name AS shift_type,
      p.id AS profile_id, p.name AS member_name,
      CASE WHEN ep.arrival_date IS NULL OR ep.departure_date IS NULL THEN false
        ELSE s.shift_date BETWEEN ep.arrival_date AND ep.departure_date END AS is_eligible
    FROM public.events e
    JOIN public.shifts s ON s.org_id = e.org_id AND s.event_id = e.id
    JOIN public.shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id
    JOIN public.event_participations ep ON ep.org_id = e.org_id AND ep.event_id = e.id
      AND ep.status = 'confirmed' AND ep.attendance_response = 'attending'
    JOIN public.profiles p ON p.org_id = ep.org_id AND p.id = ep.profile_id`,
  );

/** Per-user event eligibility also reports pre-event shifts for camp build crew. */
export const eventUserShiftEligibility = pgView("event_user_shift_eligibility", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  shiftId: uuid("shift_id").notNull(),
  shiftDate: date("shift_date").notNull(),
  isEligible: boolean("is_eligible").notNull(),
  isBuildWeekShift: boolean("is_build_week_shift").notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id, ep.profile_id AS user_id, s.id AS shift_id, s.shift_date,
      CASE WHEN ep.arrival_date IS NULL OR ep.departure_date IS NULL THEN false
        ELSE s.shift_date BETWEEN ep.arrival_date AND ep.departure_date END AS is_eligible,
      CASE WHEN cp.is_build_crew = true AND s.shift_date < e.start_date THEN true ELSE false END AS is_build_week_shift
    FROM public.events e
    JOIN public.shifts s ON s.org_id = e.org_id AND s.event_id = e.id
    JOIN public.event_participations ep ON ep.org_id = e.org_id AND ep.event_id = e.id
      AND ep.status = 'confirmed' AND ep.attendance_response = 'attending'
    JOIN public.profiles p ON p.org_id = ep.org_id AND p.id = ep.profile_id
    LEFT JOIN public.camp_participation_details cp
      ON cp.org_id = ep.org_id AND cp.event_id = ep.event_id AND cp.participation_id = ep.id`,
  );

/** Organizer report for confirmed attendees without an assigned shift in one selected event. */
export const eventShiftGapMembers = pgView("event_shift_gap_members", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  name: text(),
  email: citext("email"),
  phone: text(),
  arrivalDate: date("arrival_date"),
  departureDate: date("departure_date"),
  daysAttending: integer("days_attending"),
  shiftCount: bigint("shift_count", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id, ep.profile_id AS user_id, p.name, p.email, p.phone,
      ep.arrival_date, ep.departure_date, ep.departure_date - ep.arrival_date + 1 AS days_attending,
      signup_totals.shift_count
    FROM public.events e
    JOIN public.event_participations ep ON ep.org_id = e.org_id AND ep.event_id = e.id
      AND ep.status = 'confirmed' AND ep.attendance_response = 'attending'
    JOIN public.profiles p ON p.org_id = ep.org_id AND p.id = ep.profile_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS shift_count
      FROM public.shift_signups ss
      JOIN public.shifts s ON s.org_id = e.org_id AND s.event_id = e.id AND s.id = ss.shift_id
      WHERE ss.org_id = e.org_id AND (ss.event_id = e.id OR ss.event_id IS NULL) AND ss.user_id = ep.profile_id
        AND ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL
    ) signup_totals
    WHERE signup_totals.shift_count = 0`,
  );

/** Event-scoped task board grouped by its own earliest task date, never the current calendar year. */
export const eventBuildWeekTasksByDay = pgView("event_build_week_tasks_by_day", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  dueDate: date("due_date"),
  dayName: text("day_name"),
  buildDayNumber: integer("build_day_number"),
  id: uuid().notNull(),
  title: text().notNull(),
  description: text(),
  team: taskTeam().notNull(),
  priority: taskPriority().notNull(),
  status: taskStatus().notNull(),
  sortOrder: integer("sort_order"),
  assigneeId: uuid("assignee_id"),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  needsFollowup: boolean("needs_followup").notNull(),
  notes: text(),
  assigneeName: text("assignee_name"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.org_id, t.event_id, t.due_date,
      to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name,
      t.due_date - MIN(t.due_date) OVER (PARTITION BY t.org_id, t.event_id) + 1 AS build_day_number,
      t.id, t.title, t.description, t.team, t.priority, t.status, t.sort_order, t.assignee_id,
      t.min_people_required, t.is_safety_critical, t.needs_followup, t.notes, p.name AS assignee_name
    FROM public.tasks t
    LEFT JOIN public.profiles p ON p.org_id = t.org_id AND p.id = t.assignee_id
    WHERE t.event_id IS NOT NULL AND t.phase IN ('pre_event'::task_phase, 'build_week'::task_phase)
    ORDER BY t.due_date, t.sort_order, t.priority DESC`,
  );

/** Event-scoped coordination list for tasks that require multiple people. */
export const eventMobRequiredTasks = pgView("event_mob_required_tasks", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  id: uuid().notNull(),
  title: text().notNull(),
  description: text(),
  phase: taskPhase().notNull(),
  priority: taskPriority().notNull(),
  status: taskStatus().notNull(),
  team: taskTeam().notNull(),
  estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
  dueDate: date("due_date"),
  assigneeId: uuid("assignee_id"),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedBy: uuid("completed_by"),
  dependencies: uuid().array(),
  notes: text(),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  assigneeName: text("assignee_name"),
  coordinationLevel: text("coordination_level"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.org_id, t.event_id, t.id, t.title, t.description, t.phase, t.priority, t.status, t.team,
      t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies,
      t.notes, t.min_people_required, t.is_safety_critical, p.name AS assignee_name,
      CASE WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text
        WHEN t.min_people_required >= 4 THEN 'Mob Required'::text ELSE 'Standard'::text END AS coordination_level
    FROM public.tasks t
    LEFT JOIN public.profiles p ON p.org_id = t.org_id AND p.id = t.assignee_id
    WHERE t.event_id IS NOT NULL AND t.min_people_required > 1
      AND t.status NOT IN ('completed'::task_status, 'cancelled'::task_status)
    ORDER BY t.min_people_required DESC, t.priority DESC`,
  );

/** Event-scoped overdue work; due dates are compared directly and never used to infer event identity. */
export const eventOverdueTasks = pgView("event_overdue_tasks", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  id: uuid().notNull(),
  title: text().notNull(),
  description: text(),
  phase: taskPhase().notNull(),
  priority: taskPriority().notNull(),
  status: taskStatus().notNull(),
  team: taskTeam().notNull(),
  estimatedDurationHours: numeric("estimated_duration_hours", { precision: 4, scale: 1 }),
  dueDate: date("due_date"),
  assigneeId: uuid("assignee_id"),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedBy: uuid("completed_by"),
  dependencies: uuid().array(),
  notes: text(),
  minPeopleRequired: integer("min_people_required"),
  isSafetyCritical: boolean("is_safety_critical"),
  assigneeName: text("assignee_name"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.org_id, t.event_id, t.id, t.title, t.description, t.phase, t.priority, t.status, t.team,
      t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies,
      t.notes, t.min_people_required, t.is_safety_critical, p.name AS assignee_name
    FROM public.tasks t
    LEFT JOIN public.profiles p ON p.org_id = t.org_id AND p.id = t.assignee_id
    WHERE t.event_id IS NOT NULL AND t.due_date < CURRENT_DATE
      AND t.status NOT IN ('completed'::task_status, 'cancelled'::task_status)
    ORDER BY t.due_date, t.priority DESC`,
  );

/** Recursive task hierarchy constrained at every step to one organization and event. */
export const eventTaskTree = pgView("event_task_tree", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  id: uuid().notNull(),
  title: text().notNull(),
  parentTaskId: uuid("parent_task_id"),
  team: taskTeam().notNull(),
  phase: taskPhase().notNull(),
  status: taskStatus().notNull(),
  priority: taskPriority().notNull(),
  dueDate: date("due_date"),
  sortOrder: integer("sort_order"),
  needsFollowup: boolean("needs_followup").notNull(),
  depth: integer().notNull(),
  path: uuid().array().notNull(),
  parentTitle: text("parent_title"),
  childCount: bigint("child_count", { mode: "number" }).notNull(),
  completedChildCount: bigint("completed_child_count", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`WITH RECURSIVE tree AS (
      SELECT t.org_id, t.event_id, t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority,
        t.due_date, t.sort_order, t.needs_followup, 0 AS depth, ARRAY[t.id] AS path
      FROM public.tasks t WHERE t.event_id IS NOT NULL AND t.parent_task_id IS NULL
      UNION ALL
      SELECT t.org_id, t.event_id, t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority,
        t.due_date, t.sort_order, t.needs_followup, tree.depth + 1, tree.path || t.id
      FROM public.tasks t JOIN tree ON t.org_id = tree.org_id AND t.event_id = tree.event_id
        AND t.parent_task_id = tree.id
      WHERE NOT t.id = ANY(tree.path)
    )
    SELECT tree.org_id, tree.event_id, tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase,
      tree.status, tree.priority, tree.due_date, tree.sort_order, tree.needs_followup, tree.depth, tree.path,
      parent.title AS parent_title,
      (SELECT count(*) FROM public.tasks child
        WHERE child.org_id = tree.org_id AND child.event_id = tree.event_id AND child.parent_task_id = tree.id)
        AS child_count,
      (SELECT count(*) FROM public.tasks child
        WHERE child.org_id = tree.org_id AND child.event_id = tree.event_id
          AND child.parent_task_id = tree.id AND child.status = 'completed'::task_status) AS completed_child_count
    FROM tree
    LEFT JOIN public.tasks parent ON parent.org_id = tree.org_id AND parent.event_id = tree.event_id
      AND parent.id = tree.parent_task_id
    ORDER BY tree.event_id, tree.path, tree.sort_order`,
  );

/** Event task phase/status counters, independent of active camp year. */
export const eventTasksByPhase = pgView("event_tasks_by_phase", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  phase: taskPhase().notNull(),
  status: taskStatus().notNull(),
  taskCount: bigint("task_count", { mode: "number" }).notNull(),
  completedCount: bigint("completed_count", { mode: "number" }).notNull(),
  totalHours: numeric("total_hours"),
  completedHours: numeric("completed_hours"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.org_id, t.event_id, t.phase, t.status, count(*) AS task_count,
      count(*) FILTER (WHERE t.status = 'completed'::task_status) AS completed_count,
      sum(t.estimated_duration_hours) AS total_hours,
      sum(t.estimated_duration_hours) FILTER (WHERE t.status = 'completed'::task_status) AS completed_hours
    FROM public.tasks t WHERE t.event_id IS NOT NULL
    GROUP BY t.org_id, t.event_id, t.phase, t.status ORDER BY t.phase, t.status`,
  );

/** Event task team counters, independent of active camp year. */
export const eventTasksByTeam = pgView("event_tasks_by_team", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  team: taskTeam().notNull(),
  totalTasks: bigint("total_tasks", { mode: "number" }).notNull(),
  open: bigint({ mode: "number" }).notNull(),
  completed: bigint({ mode: "number" }).notNull(),
  cancelled: bigint({ mode: "number" }).notNull(),
  totalHours: numeric("total_hours"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT t.org_id, t.event_id, t.team, count(*) AS total_tasks,
      count(*) FILTER (WHERE t.status = 'open'::task_status) AS open,
      count(*) FILTER (WHERE t.status = 'completed'::task_status) AS completed,
      count(*) FILTER (WHERE t.status = 'cancelled'::task_status) AS cancelled,
      sum(t.estimated_duration_hours) AS total_hours
    FROM public.tasks t WHERE t.event_id IS NOT NULL
    GROUP BY t.org_id, t.event_id, t.team ORDER BY t.team`,
  );

/** Confirmed, not-declined participants of one event whose ticket is still needed or unknown. Server-only. */
export const eventTicketGaps = pgView("event_ticket_gaps", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  name: text(),
  email: citext("email"),
  ticketStatus: ticketStatus("ticket_status"),
  memberStatus: text("member_status"),
  participationStatus: text("participation_status").notNull(),
  attendanceResponse: text("attendance_response"),
  applicationStatus: text("application_status"),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.org_id, p.event_id, profile.id AS user_id, profile.name, profile.email, detail.ticket_status,
      profile.status AS member_status, p.status AS participation_status, p.attendance_response,
      app.status AS application_status
    FROM public.event_participations p
    JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
    LEFT JOIN public.camp_participation_details detail
      ON detail.org_id = p.org_id AND detail.event_id = p.event_id AND detail.participation_id = p.id
    LEFT JOIN public.applications app
      ON app.org_id = p.org_id AND app.event_id = p.event_id AND app.user_id = p.profile_id
    WHERE p.status = 'confirmed' AND p.attendance_response IS DISTINCT FROM 'not_attending'
      AND (detail.ticket_status = 'need_ticket'::public.ticket_status OR detail.ticket_status IS NULL)`,
  );

/** Per-participant event dues owed and paid by type; refunded lines are excluded. Server-only finance. */
export const eventUserPaymentBreakdown = pgView("event_user_payment_breakdown", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  name: text(),
  email: citext("email"),
  participationStatus: text("participation_status").notNull(),
  baseDuesOwed: numeric("base_dues_owed").notNull(),
  addonDuesOwed: numeric("addon_dues_owed").notNull(),
  baseDuesPaid: numeric("base_dues_paid").notNull(),
  rvDuesPaid: numeric("rv_dues_paid").notNull(),
  donationsPaid: numeric("donations_paid").notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.org_id, p.event_id, profile.id AS user_id, profile.name, profile.email, p.status AS participation_status,
      COALESCE(owed.base_dues_owed, 0::numeric) AS base_dues_owed,
      COALESCE(owed.addon_dues_owed, 0::numeric) AS addon_dues_owed,
      COALESCE(paid.base_dues_paid, 0::numeric) AS base_dues_paid,
      COALESCE(paid.rv_dues_paid, 0::numeric) AS rv_dues_paid,
      COALESCE(paid.donations_paid, 0::numeric) AS donations_paid
    FROM public.event_participations p
    JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
    LEFT JOIN LATERAL (
      SELECT sum(ft.amount) FILTER (WHERE fa.fee_type = 'base') AS base_dues_owed,
        sum(ft.amount) FILTER (WHERE fa.fee_type = 'addon') AS addon_dues_owed
      FROM public.fee_assignments fa
      JOIN public.fee_tiers ft ON ft.org_id = fa.org_id AND ft.id = fa.fee_tier_id
      WHERE fa.org_id = p.org_id AND fa.event_id = p.event_id AND fa.user_id = p.profile_id
    ) owed ON true
    LEFT JOIN LATERAL (
      SELECT sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type])) AS base_dues_paid,
        sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp'::public.dues_type, 'rv_50amp'::public.dues_type]))
          AS rv_dues_paid,
        sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::public.dues_type) AS donations_paid
      FROM public.dues_payments dp
      JOIN public.payments pay ON pay.org_id = dp.org_id AND pay.id = dp.payment_id
      WHERE dp.org_id = p.org_id AND dp.event_id = p.event_id AND dp.user_id = p.profile_id
        AND pay.payment_status = 'succeeded' AND pay.refunded_at IS NULL AND dp.refunded = false
    ) paid ON true`,
  );

/** Per-participant event balance and get_payment_status-equivalent status, without a year. Server-only finance. */
export const eventUserPaymentStatus = pgView("event_user_payment_status", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  userId: uuid("user_id").notNull(),
  name: text(),
  email: citext("email"),
  participationStatus: text("participation_status").notNull(),
  amountOwed: numeric("amount_owed"),
  amountPaid: numeric("amount_paid").notNull(),
  balance: numeric().notNull(),
  paymentStatus: text("payment_status").$type<"paid" | "partial" | "unpaid">().notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.org_id, p.event_id, profile.id AS user_id, profile.name, profile.email, p.status AS participation_status,
      amt.owed AS amount_owed, amt.paid AS amount_paid, COALESCE(amt.owed, 0::numeric) - amt.paid AS balance,
      CASE
        WHEN COALESCE(amt.owed, 0::numeric) = 0 AND amt.paid = 0 THEN 'unpaid'
        WHEN amt.paid >= COALESCE(amt.owed, 0::numeric) THEN 'paid'
        WHEN amt.paid > 0 THEN 'partial'
        ELSE 'unpaid'
      END AS payment_status
    FROM public.event_participations p
    JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
    CROSS JOIN LATERAL (
      SELECT
        (SELECT sum(ft.amount)
          FROM public.fee_assignments fa
          JOIN public.fee_tiers ft ON ft.org_id = fa.org_id AND ft.id = fa.fee_tier_id
          WHERE fa.org_id = p.org_id AND fa.event_id = p.event_id AND fa.user_id = p.profile_id) AS owed,
        (SELECT COALESCE(sum(dp.total), 0::numeric)
          FROM public.dues_payments dp
          JOIN public.payments pay ON pay.org_id = dp.org_id AND pay.id = dp.payment_id
          WHERE dp.org_id = p.org_id AND dp.event_id = p.event_id AND dp.user_id = p.profile_id
            AND pay.payment_status = 'succeeded' AND pay.refunded_at IS NULL AND dp.refunded = false) AS paid
    ) amt`,
  );

/** Event vehicle-pass capacity and assignees; every event appears with zero capacity when unallocated. Server-only. */
export const eventSapSummary = pgView("event_sap_summary", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  totalAllocated: integer("total_allocated").notNull(),
  assignedCount: bigint("assigned_count", { mode: "number" }).notNull(),
  remaining: bigint({ mode: "number" }).notNull(),
  assignments: jsonb().$type<Array<{ user_id: string; name: string | null; vehicle: string | null }>>().notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id, COALESCE(alloc.total_allocated, 0) AS total_allocated,
      count(sa.id) AS assigned_count, COALESCE(alloc.total_allocated, 0) - count(sa.id) AS remaining,
      COALESCE(
        jsonb_agg(
          jsonb_build_object('user_id', sa.user_id, 'name', profile.name, 'vehicle', sa.vehicle_description)
          ORDER BY profile.name, sa.user_id
        ) FILTER (WHERE sa.id IS NOT NULL),
        '[]'::jsonb
      ) AS assignments
    FROM public.events e
    LEFT JOIN public.sap_allocations alloc ON alloc.org_id = e.org_id AND alloc.event_id = e.id
    LEFT JOIN public.sap_assignments sa ON sa.org_id = e.org_id AND sa.event_id = e.id
    LEFT JOIN public.profiles profile ON profile.org_id = sa.org_id AND profile.id = sa.user_id
    GROUP BY e.org_id, e.id, alloc.total_allocated`,
  );

/** Event build-window headcount: build crew or arriving before the event's own start date. */
export const eventBuildWeekHeadcount = pgView("event_build_week_headcount", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  buildWindowCount: bigint("build_window_count", { mode: "number" }).notNull(),
  confirmedBuildCrew: bigint("confirmed_build_crew", { mode: "number" }).notNull(),
  hasBuildArrival: bigint("has_build_arrival", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id,
      count(p.id) FILTER (WHERE detail.is_build_crew = true OR p.arrival_date < e.start_date) AS build_window_count,
      count(p.id) FILTER (WHERE detail.is_build_crew = true) AS confirmed_build_crew,
      count(p.id) FILTER (
        WHERE (detail.is_build_crew = true OR p.arrival_date < e.start_date) AND detail.build_arrival_date IS NOT NULL
      ) AS has_build_arrival
    FROM public.events e
    LEFT JOIN public.event_participations p
      ON p.org_id = e.org_id AND p.event_id = e.id AND p.status = 'confirmed' AND p.attendance_response = 'attending'
    LEFT JOIN public.camp_participation_details detail
      ON detail.org_id = p.org_id AND detail.event_id = p.event_id AND detail.participation_id = p.id
    GROUP BY e.org_id, e.id`,
  );

/** Event strike-window headcount: strike crew or departing after the event's own end date. */
export const eventStrikeCrewHeadcount = pgView("event_strike_crew_headcount", {
  orgId: uuid("org_id").notNull(),
  eventId: uuid("event_id").notNull(),
  strikeCrewCount: bigint("strike_crew_count", { mode: "number" }).notNull(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT e.org_id, e.id AS event_id,
      count(p.id) FILTER (WHERE detail.is_strike_crew = true OR p.departure_date > e.end_date) AS strike_crew_count
    FROM public.events e
    LEFT JOIN public.event_participations p
      ON p.org_id = e.org_id AND p.event_id = e.id AND p.status = 'confirmed' AND p.attendance_response = 'attending'
    LEFT JOIN public.camp_participation_details detail
      ON detail.org_id = p.org_id AND detail.event_id = p.event_id AND detail.participation_id = p.id
    GROUP BY e.org_id, e.id`,
  );

export const kitchenIngredientNeeds = pgView("kitchen_ingredient_needs", {
  orgId: uuid("org_id"),
  menuItem: text("menu_item"),
  mealType: text("meal_type"),
  date: date(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  headcount: bigint({ mode: "number" }),
  perCapitaQuantity: numeric("per_capita_quantity", { precision: 8, scale: 3 }),
  quantityNeeded: numeric("quantity_needed"),
  description: text(),
}).as(
  sql`SELECT m.org_id, m.name AS menu_item, m.meal_type, m.date, h.total_present AS headcount, m.per_capita_quantity, ceiling(h.projected_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed, m.description FROM menu_items m JOIN camp_years active_cy ON active_cy.org_id = m.org_id AND active_cy.status = 'active'::text LEFT JOIN daily_headcount h ON h.date_value = m.date AND h.org_id = m.org_id WHERE m.year = active_cy.year ORDER BY m.org_id, m.date, m.meal_type`,
);

/**
 * Annual dietary and EpiPen alerts per arrival date, counted over the annual headcount: attending
 * members with a headcount role (playa-0i3qp.11.46). Mirrors event_kitchen_allergy_alerts.
 */
export const kitchenAllergyAlerts = pgView("kitchen_allergy_alerts", {
  orgId: uuid("org_id"),
  date: date(),
  year: integer(),
  dietaryRestrictions: text("dietary_restrictions").array(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  epipenCount: bigint("epipen_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  totalWithRestrictions: bigint("total_with_restrictions", { mode: "number" }),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT p.org_id, cy.arrival_date AS date, cy.year, COALESCE(array_agg(DISTINCT btrim(restriction.value) ORDER BY (btrim(restriction.value))) FILTER (WHERE btrim(restriction.value) <> ''::text AND lower(btrim(restriction.value)) <> 'none'::text), ARRAY[]::text[]) AS dietary_restrictions, count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count, count(DISTINCT p.id) FILTER (WHERE btrim(restriction.value) <> ''::text AND lower(btrim(restriction.value)) <> 'none'::text) AS total_with_restrictions FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id LEFT JOIN LATERAL unnest(p.dietary_restrictions) restriction(value) ON true WHERE cy.arrival_date IS NOT NULL AND cy.attendance_response = 'attending'::text AND is_camp_headcount_profile_role(p.role) AND (p.has_epipen = true OR btrim(restriction.value) <> ''::text AND lower(btrim(restriction.value)) <> 'none'::text) GROUP BY p.org_id, cy.year, cy.arrival_date`,
  );

export const buildWeekHeadcount = pgView("build_week_headcount", {
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  sapCount: bigint("sap_count", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  confirmedBuildWeek: bigint("confirmed_build_week", { mode: "number" }),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  hasBuildArrival: bigint("has_build_arrival", { mode: "number" }),
}).as(
  sql`SELECT cy.org_id, count(DISTINCT p.id) AS sap_count, count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id ELSE NULL::uuid END) AS confirmed_build_week, count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id ELSE NULL::uuid END) AS has_build_arrival FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(cy.org_id, active_cy.year) eb WHERE is_camp_headcount_profile_role(p.role) AND cy.attendance_response = 'attending'::text AND (cy.is_build_week = true OR cy.arrival_date < eb.event_start) GROUP BY cy.org_id ORDER BY cy.org_id`,
);

export const strikeCrewHeadcount = pgView("strike_crew_headcount", {
  orgId: uuid("org_id"),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  strikeCrewCount: bigint("strike_crew_count", { mode: "number" }),
}).as(
  sql`SELECT cy.org_id, count(DISTINCT p.id) AS strike_crew_count FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year CROSS JOIN LATERAL org_event_bounds(cy.org_id, active_cy.year) eb WHERE is_camp_headcount_profile_role(p.role) AND cy.attendance_response = 'attending'::text AND (cy.is_strike = true OR cy.departure_date > eb.event_end) GROUP BY cy.org_id ORDER BY cy.org_id`,
);

export const tshirtSizeTotals = pgView("tshirt_size_totals", {
  orgId: uuid("org_id"),
  size: text(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  count: bigint({ mode: "number" }),
}).as(
  sql`SELECT org_id, size_label AS size, count(*) AS count FROM (SELECT cy.org_id, COALESCE(p.tshirt_size, 'Not specified'::text) AS size_label FROM profiles p JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year WHERE is_camp_headcount_profile_role(p.role) AND cy.attendance_response = 'attending'::text) sized GROUP BY org_id, size_label ORDER BY org_id, (min(CASE size_label WHEN 'XS'::text THEN 1 WHEN 'S'::text THEN 2 WHEN 'M'::text THEN 3 WHEN 'L'::text THEN 4 WHEN 'XL'::text THEN 5 WHEN '2XL'::text THEN 6 WHEN '3XL'::text THEN 7 ELSE 8 END))`,
);

export const shelterOccupancy = pgView("shelter_occupancy", {
  orgId: uuid("org_id"),
  shelterId: uuid("shelter_id"),
  shelterName: text("shelter_name"),
  shelterType: text("shelter_type"),
  rvAmperage: integer("rv_amperage"),
  maxOccupants: integer("max_occupants"),
  ownerName: text("owner_name"),
  ownerId: uuid("owner_id"),
  // array_agg(...) produces a real Postgres text[], not a scalar — the drizzle-kit pull mistypes
  // this as bare text() (same class of gotcha as dietaryRestrictions above); declare it correctly
  // as the first live consumer (PLA-216) needs to iterate over actual occupant names.
  members: text().array(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  occupantCount: bigint("occupant_count", { mode: "number" }),
}).as(
  sql`SELECT s.org_id, s.id AS shelter_id, s.name AS shelter_name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name AS owner_name, owner.id AS owner_id, array_agg(DISTINCT member.name ORDER BY member.name) FILTER (WHERE member.name IS NOT NULL) AS members, count(DISTINCT sa.user_id) AS occupant_count FROM shelters s JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year LEFT JOIN profiles owner ON owner.id = s.owner_user_id AND owner.org_id = s.org_id LEFT JOIN shelter_assignments sa ON sa.shelter_id = s.id AND sa.org_id = s.org_id LEFT JOIN profiles member ON member.id = sa.user_id AND member.org_id = s.org_id GROUP BY s.org_id, s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id ORDER BY s.org_id, s.name`,
);
