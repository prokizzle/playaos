import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { memberDuesStatus } from "@playa-os/db/schema/views";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Resend } from "resend";

import { SEGMENT_KEYS, SEGMENT_LABELS, type SegmentKey } from "../contracts/segments";
import { getActiveCampYear } from "../queries/active-year";
import { enqueueResend, getResend } from "./resend-client";

export interface ContactSyncResult {
  synced: number;
  failed: number;
  /** True when the run stopped at its deadline before every contact was synced. */
  partial: boolean;
  /**
   * Profile id to pass back as `after` to resume a partial run (null: start from the beginning).
   * Always null when `partial` is false.
   */
  resumeAfter: string | null;
  /**
   * True once the stale-removal pass has finished during this sync; pass it back as `removalDone`
   * when resuming so later calls spend their budget on the upsert pass instead of redoing removals.
   */
  removalDone: boolean;
}

interface SyncRow {
  id: string;
  email: string;
  name: string | null;
  role: string | null;
  status: string | null;
  hasPaidBaseDues: boolean;
  hasPaidRvDues: boolean;
  ownsRvShelter: boolean;
  attendanceResponse: string | null;
  isBuildWeek: boolean | null;
  ticketStatus: string | null;
  hasCampYear: boolean;
}

/**
 * Segments this sync owns, with the same membership rules as `getEmailComposerOptions` counts.
 * Resend segments are static lists, so membership must be pushed (and pulled) explicitly; segments
 * not listed here are left untouched.
 */
const MANAGED_SEGMENTS: Partial<Record<SegmentKey, (row: SyncRow) => boolean>> = {
  allMembers: (row) => row.status === "active",
  admins: (row) => row.role === "admin" || row.role === "super_admin",
  unpaidDues: (row) => !row.hasPaidBaseDues,
  rvFeesOwed: (row) => row.ownsRvShelter && !row.hasPaidRvDues,
  needsTicket: (row) => row.hasCampYear && row.ticketStatus === null,
  attendingBuildWeek: (row) => row.isBuildWeek === true,
};

function contactProperties(row: SyncRow): Record<string, string> {
  return {
    has_paid_base_dues: String(row.hasPaidBaseDues),
    has_paid_rv_dues: String(row.hasPaidRvDues),
    owns_rv_shelter: String(row.ownsRvShelter),
    member_status: row.status ?? "unknown",
    role: row.role ?? "member",
    is_attending: String(row.attendanceResponse === "attending"),
    ticket_status: row.ticketStatus ?? "unknown",
    is_build_week: String(row.isBuildWeek === true),
  };
}

async function loadSyncRows(orgId: string): Promise<SyncRow[]> {
  const year = await getActiveCampYear(orgId);
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      email: profiles.email,
      name: profiles.name,
      role: profiles.role,
      status: profiles.status,
      hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
      hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
      ownsRvShelter: memberDuesStatus.ownsRvShelter,
      campYearId: memberCampYears.id,
      attendanceResponse: memberCampYears.attendanceResponse,
      isBuildWeek: memberCampYears.isBuildWeek,
      ticketStatus: memberCampYears.ticketStatus,
    })
    .from(profiles)
    .leftJoin(memberDuesStatus, and(eq(memberDuesStatus.userId, profiles.id), eq(memberDuesStatus.orgId, orgId)))
    .leftJoin(
      memberCampYears,
      and(eq(memberCampYears.userId, profiles.id), eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year)),
    )
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, ["active", "approved"])))
    .orderBy(asc(profiles.id));
  return rows
    .filter((row) => Boolean(row.email?.trim()))
    .map((row) => ({
      id: row.id,
      email: (row.email as string).trim().toLowerCase(),
      name: row.name,
      role: row.role,
      status: row.status,
      hasPaidBaseDues: row.hasPaidBaseDues === true,
      hasPaidRvDues: row.hasPaidRvDues === true,
      ownsRvShelter: row.ownsRvShelter === true,
      attendanceResponse: row.attendanceResponse,
      isBuildWeek: row.isBuildWeek,
      ticketStatus: row.ticketStatus,
      hasCampYear: row.campYearId !== null,
    }));
}

/** Every contact currently in a segment, keyed by lowercased email. */
async function listSegmentContacts(resend: Resend, segmentId: string): Promise<Map<string, string>> {
  const members = new Map<string, string>();
  let after: string | undefined;
  for (;;) {
    const page = await enqueueResend(() =>
      resend.contacts.list({ segmentId, limit: 100, ...(after ? { after } : {}) }),
    );
    if (page.error || !page.data) throw new Error(`Failed to list segment contacts: ${page.error?.message}`);
    for (const contact of page.data.data) members.set(contact.email.toLowerCase(), contact.id);
    const last = page.data.data.at(-1);
    if (!page.data.has_more || !last) return members;
    after = last.id;
  }
}

/**
 * Sync one camp's active/approved members into that camp's own Resend account: contact properties
 * plus membership of the segments in {@link MANAGED_SEGMENTS} that `setupResendContactSync` created.
 *
 * Stale memberships are removed first, so a departed member stops receiving segment broadcasts
 * even if the run later stops at `deadlineAt`. Resend allows 2 requests/second, so a large camp
 * may need more than one run (`partial: true`): pass the returned `resumeAfter` back as `after` and
 * the upsert pass continues with the next profile id (members are processed in profile-id order, a
 * stable key). The stale-removal pass runs over the full member set, since segment membership is
 * decided camp-wide; once it completes the result carries `removalDone: true`, and a resumed call
 * that passes it back skips removal and goes straight to the upsert pass. Segment membership is
 * still listed on every call so the upsert pass only adds missing memberships. Per-contact failures are counted, not thrown, and do not block the cursor from advancing.
 */
export async function syncAllContacts(input: {
  orgId: string;
  resend: Resend;
  segmentIds: Partial<Record<string, string>>;
  deadlineAt?: number;
  /** Resume after this profile id (from a previous partial run's `resumeAfter`). */
  after?: string | null;
  /** The stale-removal pass already completed for this sync (from a previous run's `removalDone`). */
  removalDone?: boolean;
}): Promise<ContactSyncResult> {
  const { orgId, resend, segmentIds, deadlineAt } = input;
  const after = input.after ?? null;
  const rows = await loadSyncRows(orgId);
  const segments = Object.entries(MANAGED_SEGMENTS).flatMap(([key, rule]) => {
    const id = segmentIds[key];
    return id && rule ? [{ key, id, wanted: new Set(rows.filter(rule).map((row) => row.email)) }] : [];
  });
  const outOfTime = () => deadlineAt !== undefined && Date.now() >= deadlineAt;

  let failed = 0;
  const current = new Map<string, Map<string, string>>();
  for (const segment of segments) {
    const members = await listSegmentContacts(resend, segment.id);
    current.set(segment.id, members);
    if (input.removalDone) continue;
    for (const [email, contactId] of members) {
      if (segment.wanted.has(email)) continue;
      if (outOfTime()) return { synced: 0, failed, partial: true, resumeAfter: after, removalDone: false };
      const removed = await enqueueResend(() => resend.contacts.segments.remove({ contactId, segmentId: segment.id }));
      if (removed.error) {
        failed++;
        logError(removed.error.message, {
          action: "syncAllContacts.removeSegment",
          extra: { orgId, key: segment.key },
        });
      }
    }
  }

  let synced = 0;
  let lastDone = after;
  for (const row of rows) {
    // Postgres orders uuids bytewise, which matches comparing their lowercase hex strings.
    if (after !== null && row.id <= after) continue;
    if (outOfTime()) return { synced, failed, partial: true, resumeAfter: lastDone, removalDone: true };
    const properties = contactProperties(row);
    const firstName = row.name?.split(" ")[0] ?? "";
    const wanted = segments.filter((segment) => segment.wanted.has(row.email));
    try {
      const updated = await enqueueResend(() => resend.contacts.update({ email: row.email, firstName, properties }));
      if (updated.error?.statusCode === 404) {
        const created = await enqueueResend(() =>
          resend.contacts.create({
            email: row.email,
            firstName,
            properties,
            segments: wanted.map((segment) => ({ id: segment.id })),
          }),
        );
        if (created.error) throw new Error(created.error.message);
      } else if (updated.error) {
        throw new Error(updated.error.message);
      } else {
        for (const segment of wanted) {
          if (current.get(segment.id)?.has(row.email)) continue;
          const added = await enqueueResend(() =>
            resend.contacts.segments.add({ email: row.email, segmentId: segment.id }),
          );
          if (added.error) throw new Error(added.error.message);
        }
      }
      synced++;
    } catch (error) {
      failed++;
      logError(error, { action: "syncAllContacts.contact", extra: { orgId, profileId: row.id } });
    }
    lastDone = row.id;
  }
  return { synced, failed, partial: false, resumeAfter: null, removalDone: true };
}

/**
 * One-time setup: create contact properties and segments in Resend.
 * Returns segment IDs to store in environment variables.
 *
 * Safe to re-run — properties that already exist will log a warning and continue.
 * Segments are always created fresh (Resend allows duplicate names), so only run
 * segment creation once or delete old segments in the Resend dashboard first.
 */
export async function setupResendContactSync(options?: { resend: Resend; prefix: string }): Promise<{
  segmentIds: Record<string, string>;
  failedSegments: string[];
}> {
  const resend = options?.resend ?? getResend();

  // Create contact properties
  const propertyDefs = [
    { key: "has_paid_base_dues", type: "string" as const, fallbackValue: "false" },
    { key: "has_paid_rv_dues", type: "string" as const, fallbackValue: "false" },
    { key: "owns_rv_shelter", type: "string" as const, fallbackValue: "false" },
    { key: "shelter_type", type: "string" as const, fallbackValue: "none" },
    { key: "member_status", type: "string" as const, fallbackValue: "unknown" },
    { key: "role", type: "string" as const, fallbackValue: "member" },
    { key: "is_attending", type: "string" as const, fallbackValue: "false" },
    { key: "has_logged_in", type: "string" as const, fallbackValue: "false" },
    { key: "ticket_status", type: "string" as const, fallbackValue: "unknown" },
    { key: "is_build_week", type: "string" as const, fallbackValue: "false" },
    { key: "has_unsigned_documents", type: "string" as const, fallbackValue: "false" },
  ];

  for (const prop of propertyDefs) {
    const { error } = await enqueueResend(() => resend.contactProperties.create(prop));
    if (error) {
      // Property may already exist — log but continue
      logError(error.message, { action: "setupResendContactSync.property", extra: { key: prop.key } });
    }
  }

  // Create segments — keys derived from shared SEGMENT_KEYS / SEGMENT_LABELS
  const segmentDefs = SEGMENT_KEYS.map((key) => ({
    name: `${options?.prefix ?? ""}${SEGMENT_LABELS[key]}`,
    envKey: key,
  }));

  const segmentIds: Record<string, string> = {};
  const failedSegments: string[] = [];

  for (const seg of segmentDefs) {
    const { data, error } = await enqueueResend(() => resend.segments.create({ name: seg.name }));
    if (error) {
      logError(error.message, { action: "setupResendContactSync.segment", extra: { name: seg.name } });
      segmentIds[seg.envKey] = "";
      failedSegments.push(seg.name);
    } else {
      segmentIds[seg.envKey] = data?.id ?? "";
    }
  }

  return { segmentIds, failedSegments };
}
