/**
 * Per-camp scheduled kitchen briefing (PLA-1215), scoped to events (playa-0i3qp.11.4.4).
 *
 * ADR-089 Node job: for each published event whose operating envelope covers its own local date
 * (see event-windows.ts), and whose org opted in, generate an AI prep briefing from that event's
 * menu and headcount and email the configured recipient (or all admins). Claims
 * kitchen_briefing_sends (org, event, date) before the AI call so a rerun never re-sends or
 * re-bills, and two events covering the same date each get their own briefing.
 */

import { dbAdmin } from "@playa-os/db/client";
import { eventDailyHeadcount, kitchenBriefingSends, menuItems, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { generateKitchenBriefing } from "../ai";
import { getKitchenBriefingSetting } from "../settings/kitchen-briefing-settings";
import { sendEmail } from "./client";
import { type EventWindow, eventCoversDate, eventLocalDate, listPublishedEventWindows } from "./event-windows";
import { KitchenBriefingEmail } from "./templates/kitchen-briefing";

export { campLocalDate, DEFAULT_CAMP_TZ, resolveTimeZone } from "./event-windows";

export interface EventKitchenBriefingStats {
  orgId: string;
  eventId: string;
  localDate: string;
  sent: number;
  claimed: number;
  skipped: number;
  skippedNoMenu: number;
  skippedDisabled: number;
  /** Claim retained after AI failure — same-day rerun cannot reclaim; surface as orgErrors. */
  aiFailed: boolean;
  deadlineHit: boolean;
}

export interface KitchenBriefingRunStats {
  /** Distinct orgs with at least one event covering today. */
  orgs: number;
  /** Events whose operating envelope covers their local date. */
  events: number;
  sent: number;
  claimed: number;
  skipped: number;
  skippedNoMenu: number;
  skippedDisabled: number;
  /** Event runs that failed (AI failure or thrown error); name kept for the job registry contract. */
  orgErrors: number;
  truncated: boolean;
  deadlineHit: boolean;
}

export interface KitchenBriefingRunOptions {
  deadlineAt?: number;
  /** Injected for tests. */
  now?: Date;
}

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

/** Remaining ms until deadlineAt, or undefined when no deadline is set. */
const msUntilDeadline = (deadlineAt: number | undefined): number | undefined => {
  if (typeof deadlineAt !== "number") return undefined;
  return Math.max(0, deadlineAt - Date.now());
};

/** Race a lazily-started promise against the remaining deadline budget. Losing work is not cancelled. */
async function withDeadlineBudget<T>(start: () => Promise<T>, deadlineAt: number | undefined): Promise<T> {
  const ms = msUntilDeadline(deadlineAt);
  if (ms === undefined) return start();
  if (ms <= 0) throw new Error("job deadline exceeded before start");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`job deadline exceeded after ${ms} ms`)), ms);
  });
  return Promise.race([start(), timeout]).finally(() => clearTimeout(timer));
}

/** Claim one event's briefing for a local date. Targets the event partial unique index. */
export async function claimKitchenBriefingSend(params: {
  orgId: string;
  eventId: string;
  briefingDate: string;
}): Promise<boolean> {
  const inserted = await dbAdmin
    .insert(kitchenBriefingSends)
    .values({
      orgId: params.orgId,
      eventId: params.eventId,
      briefingDate: params.briefingDate,
    })
    .onConflictDoNothing({
      target: [kitchenBriefingSends.orgId, kitchenBriefingSends.eventId, kitchenBriefingSends.briefingDate],
      where: sql`event_id IS NOT NULL`,
    })
    .returning({ id: kitchenBriefingSends.id });
  return inserted.length > 0;
}

async function listAdminEmails(orgId: string): Promise<string[]> {
  const rows = await dbAdmin
    .select({ email: profiles.email })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        inArray(profiles.role, ["admin", "super_admin"]),
        inArray(profiles.status, ["active", "approved"]),
      ),
    );
  return rows.map((r) => String(r.email)).filter((e) => e.includes("@"));
}

/** Published events whose operating envelope covers their own local date at `now`. */
export async function listEventsNeedingBriefing(now: Date = new Date()): Promise<EventWindow[]> {
  const windows = await listPublishedEventWindows();
  return windows.filter((event) => eventCoversDate(event, eventLocalDate(event, now)));
}

/** The AI briefing's menu input: one event's active menu rows for one local date. */
export interface KitchenBriefingMenuItem {
  meal_type: string;
  name: string;
  description: string | null;
}

/** The AI briefing's headcount input for one date; a missing day counts as zero. */
export interface KitchenBriefingHeadcount {
  total_present: number;
  vegans: number;
  vegetarians: number;
  gluten_free: number;
  dairy_free: number;
  nut_allergies: number;
}

/**
 * The menu the briefing reads for an event and local date (ADR-132). Shared by the scheduled email
 * and the admin preview (playa-0i3qp.11.17), so the preview always briefs the same rows. Menu rows
 * are keyed to the event; legacy year-only rows are not read.
 */
export async function readEventBriefingMenu(
  orgId: string,
  eventId: string,
  localDate: string,
): Promise<KitchenBriefingMenuItem[]> {
  const rows = await dbAdmin
    .select({
      mealType: menuItems.mealType,
      name: menuItems.name,
      description: menuItems.description,
    })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.orgId, orgId),
        eq(menuItems.eventId, eventId),
        eq(menuItems.date, localDate),
        eq(menuItems.isActive, true),
      ),
    )
    // A stable order, so the AI input (and the preview that shares this read) never reshuffles.
    .orderBy(asc(menuItems.mealType), asc(menuItems.name), asc(menuItems.id));
  return rows.map((m) => ({ meal_type: m.mealType, name: m.name, description: m.description }));
}

/** The event's headcount for a local date, as the briefing reads it. Shared like readEventBriefingMenu. */
export async function readEventBriefingHeadcount(
  orgId: string,
  eventId: string,
  localDate: string,
): Promise<KitchenBriefingHeadcount> {
  const [hc] = await dbAdmin
    .select({
      totalPresent: eventDailyHeadcount.totalPresent,
      vegans: eventDailyHeadcount.vegans,
      vegetarians: eventDailyHeadcount.vegetarians,
      glutenFree: eventDailyHeadcount.glutenFree,
      dairyFree: eventDailyHeadcount.dairyFree,
      nutAllergies: eventDailyHeadcount.nutAllergies,
    })
    .from(eventDailyHeadcount)
    .where(
      and(
        eq(eventDailyHeadcount.orgId, orgId),
        eq(eventDailyHeadcount.eventId, eventId),
        eq(eventDailyHeadcount.dateValue, localDate),
      ),
    )
    .limit(1);
  return {
    total_present: hc?.totalPresent ?? 0,
    vegans: hc?.vegans ?? 0,
    vegetarians: hc?.vegetarians ?? 0,
    gluten_free: hc?.glutenFree ?? 0,
    dairy_free: hc?.dairyFree ?? 0,
    nut_allergies: hc?.nutAllergies ?? 0,
  };
}

export async function runEventKitchenBriefing(
  event: Pick<EventWindow, "orgId" | "eventId" | "eventName" | "timezone">,
  opts: KitchenBriefingRunOptions = {},
): Promise<EventKitchenBriefingStats> {
  const { orgId, eventId, eventName } = event;
  const localDate = eventLocalDate(event, opts.now ?? new Date());
  const stats: EventKitchenBriefingStats = {
    orgId,
    eventId,
    localDate,
    sent: 0,
    claimed: 0,
    skipped: 0,
    skippedNoMenu: 0,
    skippedDisabled: 0,
    aiFailed: false,
    deadlineHit: false,
  };

  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    return stats;
  }

  const setting = await getKitchenBriefingSetting(orgId);
  if (!setting.enabled) {
    stats.skippedDisabled = 1;
    stats.skipped = 1;
    return stats;
  }

  const menuRows = await readEventBriefingMenu(orgId, eventId, localDate);

  if (menuRows.length === 0) {
    stats.skippedNoMenu = 1;
    stats.skipped = 1;
    return stats;
  }

  const recipients = setting.recipientEmail != null ? [setting.recipientEmail] : await listAdminEmails(orgId);

  if (recipients.length === 0) {
    stats.skipped = 1;
    return stats;
  }

  // Fetch headcount before claiming so a transient read failure cannot burn the day.
  const headcount = await readEventBriefingHeadcount(orgId, eventId, localDate);

  // Re-check after pre-AI reads so a slow query cannot start a claim past the budget.
  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    return stats;
  }

  // Claim before AI so a rerun never re-bills.
  const claimedOk = await claimKitchenBriefingSend({ orgId, eventId, briefingDate: localDate });
  if (!claimedOk) {
    stats.skipped = 1;
    return stats;
  }
  stats.claimed = 1;

  // Post-claim check: do not start AI if the claim itself consumed the budget.
  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    stats.skipped = 1;
    return stats;
  }

  let briefingContent: string;
  try {
    briefingContent = await withDeadlineBudget(
      () =>
        generateKitchenBriefing({
          date: localDate,
          menuItems: menuRows,
          headcount,
        }),
      opts.deadlineAt,
    );
  } catch (error) {
    logError(error, { action: "runEventKitchenBriefing.ai", extra: { orgId, eventId, localDate } });
    // Claim retained — do not re-bill on the next tick.
    const deadlineExceeded =
      pastDeadline(opts.deadlineAt) || (error instanceof Error && error.message.startsWith("job deadline exceeded"));
    if (deadlineExceeded) {
      // Truncation/partial via deadlineHit — not an orgErrors AI failure.
      stats.deadlineHit = true;
    } else {
      // Real AI/provider failure: surface as orgErrors so the job is partial.
      stats.aiFailed = true;
    }
    stats.skipped = 1;
    return stats;
  }

  let anySent = false;
  // Prefer the configured single recipient; admin-list fan-out can be large, so still
  // respect deadlineAt there. A truncated fan-out may leave some admins without mail
  // for the day (claim already taken) — acceptable vs blowing the 60s route budget.
  for (const to of recipients) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      break;
    }
    try {
      const result = await withDeadlineBudget(
        () =>
          sendEmail({
            to,
            subject: `Kitchen prep briefing — ${eventName} — ${localDate}`,
            react: KitchenBriefingEmail({ date: localDate, briefingContent }),
            emailType: "kitchen_briefing",
            orgId,
          }),
        opts.deadlineAt,
      );
      if (result.success) anySent = true;
    } catch (error) {
      logError(error, { action: "runEventKitchenBriefing.send", extra: { orgId, eventId, to, localDate } });
      if (error instanceof Error && error.message.startsWith("job deadline exceeded")) {
        stats.deadlineHit = true;
        break;
      }
    }
  }

  if (anySent) stats.sent = 1;
  else stats.skipped = 1;

  return stats;
}

export async function runKitchenBriefing(opts: KitchenBriefingRunOptions = {}): Promise<KitchenBriefingRunStats> {
  const stats: KitchenBriefingRunStats = {
    orgs: 0,
    events: 0,
    sent: 0,
    claimed: 0,
    skipped: 0,
    skippedNoMenu: 0,
    skippedDisabled: 0,
    orgErrors: 0,
    truncated: false,
    deadlineHit: false,
  };

  const coveringEvents = await listEventsNeedingBriefing(opts.now ?? new Date());
  stats.events = coveringEvents.length;
  stats.orgs = new Set(coveringEvents.map((event) => event.orgId)).size;

  for (const event of coveringEvents) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      break;
    }

    try {
      const eventStats = await runEventKitchenBriefing(event, opts);
      stats.sent += eventStats.sent;
      stats.claimed += eventStats.claimed;
      stats.skipped += eventStats.skipped;
      stats.skippedNoMenu += eventStats.skippedNoMenu;
      stats.skippedDisabled += eventStats.skippedDisabled;
      if (eventStats.aiFailed && !eventStats.deadlineHit) stats.orgErrors++;
      if (eventStats.deadlineHit) {
        stats.deadlineHit = true;
        stats.truncated = true;
        break;
      }
    } catch (error) {
      stats.orgErrors++;
      logError(error, { action: "runKitchenBriefing.event", extra: { orgId: event.orgId, eventId: event.eventId } });
    }
  }

  return stats;
}
