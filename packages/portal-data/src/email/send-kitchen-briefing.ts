/**
 * Per-camp scheduled kitchen briefing (PLA-1215).
 *
 * ADR-089 Node job: for each org with an active camp year and opt-in enabled,
 * generate an AI prep briefing for the camp's local date and email the configured
 * recipient (or all admins). Claims kitchen_briefing_sends (org, date) before the
 * AI call so a rerun never re-sends or re-bills.
 */

import { dbAdmin } from "@playa-os/db/client";
import {
  campSettings,
  campYears,
  dailyHeadcount,
  kitchenBriefingSends,
  menuItems,
  organizations,
  profiles,
} from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { formatInTimeZone } from "date-fns-tz";
import { and, eq, inArray } from "drizzle-orm";

import { generateKitchenBriefing } from "../ai";
import { getKitchenBriefingSetting } from "../settings/kitchen-briefing-settings";
import { sendEmail } from "./client";
import { KitchenBriefingEmail } from "./templates/kitchen-briefing";

/** De-facto camp timezone until org-wide tz is always set (mirrors portal helpers). */
export const DEFAULT_CAMP_TZ = "America/Los_Angeles";

export interface OrgKitchenBriefingStats {
  orgId: string;
  year: number;
  localDate: string | null;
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
  orgs: number;
  sent: number;
  claimed: number;
  skipped: number;
  skippedNoMenu: number;
  skippedDisabled: number;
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

export function resolveTimeZone(candidate: string | undefined | null, fallback: string = DEFAULT_CAMP_TZ): string {
  if (!candidate) return fallback;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return fallback;
  }
}

/** Camp-local calendar date YYYY-MM-DD. */
export function campLocalDate(timeZone: string, now: Date = new Date()): string {
  return formatInTimeZone(now, timeZone, "yyyy-MM-dd");
}

async function getCampTimezone(orgId: string): Promise<string> {
  const row = await dbAdmin.query.campSettings.findFirst({
    where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, "timezone")),
    columns: { value: true },
  });
  return resolveTimeZone(row?.value ?? null);
}

export async function claimKitchenBriefingSend(params: { orgId: string; briefingDate: string }): Promise<boolean> {
  const inserted = await dbAdmin
    .insert(kitchenBriefingSends)
    .values({
      orgId: params.orgId,
      briefingDate: params.briefingDate,
    })
    .onConflictDoNothing({
      target: [kitchenBriefingSends.orgId, kitchenBriefingSends.briefingDate],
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

export async function listOrgsWithActiveCampYear(): Promise<Array<{ orgId: string; slug: string; year: number }>> {
  const rows = await dbAdmin
    .select({
      orgId: campYears.orgId,
      year: campYears.year,
      slug: organizations.slug,
    })
    .from(campYears)
    .innerJoin(organizations, eq(organizations.id, campYears.orgId))
    .where(eq(campYears.status, "active"));

  return rows.map((r) => ({ orgId: r.orgId, slug: r.slug, year: r.year }));
}

export async function runOrgKitchenBriefing(
  orgId: string,
  year: number,
  opts: KitchenBriefingRunOptions = {},
): Promise<OrgKitchenBriefingStats> {
  const stats: OrgKitchenBriefingStats = {
    orgId,
    year,
    localDate: null,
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

  const tz = await getCampTimezone(orgId);
  const localDate = campLocalDate(tz, opts.now ?? new Date());
  stats.localDate = localDate;

  // Menu rows are keyed to the active camp year (same as kitchen views / admin UI).
  const menuRows = await dbAdmin
    .select({
      mealType: menuItems.mealType,
      name: menuItems.name,
      description: menuItems.description,
    })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.orgId, orgId),
        eq(menuItems.year, year),
        eq(menuItems.date, localDate),
        eq(menuItems.isActive, true),
      ),
    );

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
  const headcountRow = await dbAdmin
    .select({
      totalPresent: dailyHeadcount.totalPresent,
      vegans: dailyHeadcount.vegans,
      vegetarians: dailyHeadcount.vegetarians,
      glutenFree: dailyHeadcount.glutenFree,
      dairyFree: dailyHeadcount.dairyFree,
      nutAllergies: dailyHeadcount.nutAllergies,
    })
    .from(dailyHeadcount)
    .where(and(eq(dailyHeadcount.orgId, orgId), eq(dailyHeadcount.dateValue, localDate)))
    .limit(1);

  // Re-check after pre-AI reads so a slow query cannot start a claim past the budget.
  if (pastDeadline(opts.deadlineAt)) {
    stats.deadlineHit = true;
    return stats;
  }

  // Claim before AI so a rerun never re-bills.
  const claimedOk = await claimKitchenBriefingSend({ orgId, briefingDate: localDate });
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

  const hc = headcountRow[0];
  const headcount = {
    total_present: hc?.totalPresent ?? 0,
    vegans: hc?.vegans ?? 0,
    vegetarians: hc?.vegetarians ?? 0,
    gluten_free: hc?.glutenFree ?? 0,
    dairy_free: hc?.dairyFree ?? 0,
    nut_allergies: hc?.nutAllergies ?? 0,
  };

  let briefingContent: string;
  try {
    briefingContent = await withDeadlineBudget(
      () =>
        generateKitchenBriefing({
          date: localDate,
          menuItems: menuRows.map((m) => ({
            meal_type: m.mealType,
            name: m.name,
            description: m.description,
          })),
          headcount,
        }),
      opts.deadlineAt,
    );
  } catch (error) {
    logError(error, { action: "runOrgKitchenBriefing.ai", extra: { orgId, localDate } });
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
            subject: `Kitchen prep briefing — ${localDate}`,
            react: KitchenBriefingEmail({ date: localDate, briefingContent }),
            emailType: "kitchen_briefing",
            orgId,
          }),
        opts.deadlineAt,
      );
      if (result.success) anySent = true;
    } catch (error) {
      logError(error, { action: "runOrgKitchenBriefing.send", extra: { orgId, to, localDate } });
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
    sent: 0,
    claimed: 0,
    skipped: 0,
    skippedNoMenu: 0,
    skippedDisabled: 0,
    orgErrors: 0,
    truncated: false,
    deadlineHit: false,
  };

  const camps = await listOrgsWithActiveCampYear();
  stats.orgs = camps.length;

  for (const camp of camps) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      break;
    }

    try {
      const orgStats = await runOrgKitchenBriefing(camp.orgId, camp.year, opts);
      stats.sent += orgStats.sent;
      stats.claimed += orgStats.claimed;
      stats.skipped += orgStats.skipped;
      stats.skippedNoMenu += orgStats.skippedNoMenu;
      stats.skippedDisabled += orgStats.skippedDisabled;
      if (orgStats.aiFailed && !orgStats.deadlineHit) stats.orgErrors++;
      if (orgStats.deadlineHit) {
        stats.deadlineHit = true;
        stats.truncated = true;
        break;
      }
    } catch (error) {
      stats.orgErrors++;
      logError(error, { action: "runKitchenBriefing.org", extra: { orgId: camp.orgId } });
    }
  }

  return stats;
}
