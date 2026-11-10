import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Resend } from "resend";

import { SEGMENT_KEYS, SEGMENT_LABELS, type SegmentKey } from "../contracts/segments";
import { enqueueResend, getResend } from "./resend-client";
import { type ContactSyncEvent, type ContactSyncScope, loadSyncRows, type SyncRow } from "./resend-contact-rows";

export type { ContactSyncEvent, ContactSyncScope } from "./resend-contact-rows";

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

/**
 * Segments this sync owns, with the same membership rules as `getEmailComposerOptions` counts.
 * Resend segments are static lists, so membership must be pushed (and pulled) explicitly; segments
 * not listed here are left untouched.
 */
const MANAGED_SEGMENTS: Partial<Record<SegmentKey, (row: SyncRow) => boolean>> = {
  allMembers: (row) => row.status === "active",
  admins: (row) => row.role === "admin" || row.role === "super_admin",
  unpaidDues: (row) => row.inScope && !row.hasPaidBaseDues,
  rvFeesOwed: (row) => row.inScope && row.ownsRvShelter && !row.hasPaidRvDues,
  needsTicket: (row) => row.hasScopeRecord && row.ticketStatus === null,
  attendingBuildWeek: (row) => row.hasScopeRecord && row.isBuildWeek === true,
};

/**
 * Managed segments whose membership depends on the scope (playa-0i3qp.11.4.13). Each event and
 * each year keeps its own Resend segment for these, so two same-year events never overwrite each
 * other's memberships. `allMembers` and `admins` are camp-wide and stay single.
 */
export const SCOPED_SEGMENT_KEYS = ["unpaidDues", "rvFeesOwed", "needsTicket", "attendingBuildWeek"] as const;
export const CAMP_WIDE_SEGMENT_KEYS = ["allMembers", "admins"] as const;

/** The `segmentIdsByScope` key of a scope: `event:<id>` or `year:<n>`. */
export function contactScopeKey(scope: ContactSyncScope): string {
  return scope.event ? `event:${scope.event.id}` : `year:${scope.year}`;
}

/** Contact properties whose value depends on the scope; an event's copies carry its suffix. */
export const SCOPED_PROPERTIES = [
  "has_paid_base_dues",
  "has_paid_rv_dues",
  "owns_rv_shelter",
  "is_attending",
  "ticket_status",
  "is_build_week",
] as const;
type ScopedProperty = (typeof SCOPED_PROPERTIES)[number];
/** Resend refuses a contact property key longer than this. */
export const MAX_RESEND_PROPERTY_KEY = 50;
/** The longest suffix that keeps every scoped key, plus its `_`, within Resend's limit (31). */
const MAX_EVENT_SUFFIX = MAX_RESEND_PROPERTY_KEY - Math.max(...SCOPED_PROPERTIES.map((key) => key.length)) - 1;

/**
 * The suffix of an event's contact properties: its slug reduced to `[a-z0-9]`, cut to fit, then
 * `_` and the event id's first 8 hex digits, so `burn-2041` makes `is_attending_burn2041_1a2b3c4d`.
 * The slug part holds no `_`, so the last `_` always separates it from the id and two events never
 * share a suffix, whatever their slugs. A slug with no letters or digits leaves the id alone.
 */
export function eventPropertySuffix(event: Pick<ContactSyncEvent, "id" | "slug">): string {
  const slug = event.slug.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const id8 = event.id.replace(/-/g, "").slice(0, 8);
  if (!slug) return id8;
  return `${slug.slice(0, MAX_EVENT_SUFFIX - id8.length - 1)}_${id8}`;
}

function scopedPropertyKey(key: ScopedProperty, event: ContactSyncEvent | undefined): string {
  return event ? `${key}_${event.propertySuffix ?? eventPropertySuffix(event)}` : key;
}

function contactProperties(row: SyncRow, scope: ContactSyncScope): Record<string, string> {
  const scoped: Record<ScopedProperty, string> = {
    has_paid_base_dues: String(row.hasPaidBaseDues),
    has_paid_rv_dues: String(row.hasPaidRvDues),
    owns_rv_shelter: String(row.ownsRvShelter),
    is_attending: String(row.attendanceResponse === "attending"),
    ticket_status: row.ticketStatus ?? "unknown",
    is_build_week: String(row.isBuildWeek === true),
  };
  return {
    member_status: row.status ?? "unknown",
    role: row.role ?? "member",
    ...Object.fromEntries(SCOPED_PROPERTIES.map((key) => [scopedPropertyKey(key, scope.event), scoped[key]])),
  };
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
 * `scope` picks what the scope-dependent properties and segments say. An event's sync reads its
 * visible participants and writes its own suffixed properties (`is_attending_<event>`) into its own
 * segments, so two same-year events stay distinct; a year's sync reads that year's members and
 * writes the unsuffixed properties, as before events existed. `segmentIds` holds the camp-wide
 * segments plus this scope's scoped ones.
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
  scope: ContactSyncScope;
  segmentIds: Partial<Record<string, string>>;
  deadlineAt?: number;
  /** Resume after this profile id (from a previous partial run's `resumeAfter`). */
  after?: string | null;
  /** The stale-removal pass already completed for this sync (from a previous run's `removalDone`). */
  removalDone?: boolean;
}): Promise<ContactSyncResult> {
  const { orgId, resend, scope, segmentIds, deadlineAt } = input;
  const after = input.after ?? null;
  const rows = await loadSyncRows(orgId, scope);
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
    const properties = contactProperties(row, scope);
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

/** A scoped property must be one of SCOPED_PROPERTIES, so its event key is typed, not cast. */
type PropertyDef =
  | { key: ScopedProperty; fallbackValue: string; scoped: true }
  | { key: string; fallbackValue: string; scoped: false };

/** Every contact property setup creates, in setup order; `scoped` ones get an event's suffix. */
const PROPERTY_DEFS = [
  { key: "has_paid_base_dues", fallbackValue: "false", scoped: true },
  { key: "has_paid_rv_dues", fallbackValue: "false", scoped: true },
  { key: "owns_rv_shelter", fallbackValue: "false", scoped: true },
  { key: "shelter_type", fallbackValue: "none", scoped: false },
  { key: "member_status", fallbackValue: "unknown", scoped: false },
  { key: "role", fallbackValue: "member", scoped: false },
  { key: "is_attending", fallbackValue: "false", scoped: true },
  { key: "has_logged_in", fallbackValue: "false", scoped: false },
  { key: "ticket_status", fallbackValue: "unknown", scoped: true },
  { key: "is_build_week", fallbackValue: "false", scoped: true },
  { key: "has_unsigned_documents", fallbackValue: "false", scoped: false },
] as const satisfies readonly PropertyDef[];

/** The properties a scope's sync writes: the camp-wide ones, and the scoped ones under its keys. */
function contactPropertyDefs(event: ContactSyncEvent | undefined) {
  return PROPERTY_DEFS.map((def: PropertyDef) => ({
    key: def.scoped ? scopedPropertyKey(def.key, event) : def.key,
    type: "string" as const,
    fallbackValue: def.fallbackValue,
  }));
}

/** Creates one Resend segment per entry; a failure (an error or no id) leaves an empty id and is reported by name. */
export async function createResendSegments(
  resend: Resend,
  defs: readonly { key: string; name: string }[],
): Promise<{ segmentIds: Record<string, string>; failedSegments: string[] }> {
  const segmentIds: Record<string, string> = {};
  const failedSegments: string[] = [];
  for (const seg of defs) {
    const { data, error } = await enqueueResend(() => resend.segments.create({ name: seg.name }));
    // A response with no segment id is a failure too: storing "" would read as configured-but-empty.
    if (error || !data?.id) {
      logError(error?.message ?? "Resend returned no segment id", {
        action: "setupResendContactSync.segment",
        extra: { name: seg.name },
      });
      segmentIds[seg.key] = "";
      failedSegments.push(seg.name);
    } else {
      segmentIds[seg.key] = data.id;
    }
  }
  return { segmentIds, failedSegments };
}

/**
 * Setup: create contact properties and segments in Resend.
 *
 * Without an event, every segment in SEGMENT_KEYS, named by label, and the unsuffixed properties,
 * as before events existed. With an event, only its scoped segments (named with the event) and its
 * suffixed properties; the camp-wide segments come from the annual setup.
 *
 * Safe to re-run — properties that already exist will log a warning and continue.
 * Segments are always created fresh (Resend allows duplicate names), so only run
 * segment creation once or delete old segments in the Resend dashboard first.
 */
export async function setupResendContactSync(options?: {
  resend: Resend;
  prefix: string;
  event?: ContactSyncEvent;
}): Promise<{
  segmentIds: Record<string, string>;
  failedSegments: string[];
}> {
  const resend = options?.resend ?? getResend();
  const event = options?.event;
  for (const prop of contactPropertyDefs(event)) {
    const { error } = await enqueueResend(() => resend.contactProperties.create(prop));
    if (error) {
      // Property may already exist — log but continue
      logError(error.message, { action: "setupResendContactSync.property", extra: { key: prop.key } });
    }
  }
  const prefix = options?.prefix ?? "";
  const keys: readonly SegmentKey[] = event ? SCOPED_SEGMENT_KEYS : SEGMENT_KEYS;
  return createResendSegments(
    resend,
    keys.map((key) => ({
      key,
      name: event ? `${prefix}${event.name} · ${SEGMENT_LABELS[key]}` : `${prefix}${SEGMENT_LABELS[key]}`,
    })),
  );
}
