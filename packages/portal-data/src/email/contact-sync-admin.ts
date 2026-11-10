import { dbAdmin } from "@playa-os/db/client";
import { campYears, events, orgIntegrations } from "@playa-os/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { SEGMENT_LABELS } from "../contracts/segments";
import { EmailAdminError } from "./admin-delivery";
import type { EmailAudienceScope } from "./admin-recipients";
import { marketingContext, marketingMetadataSchema } from "./marketing-context";
import {
  CAMP_WIDE_SEGMENT_KEYS,
  type ContactSyncScope,
  contactScopeKey,
  createResendSegments,
  eventPropertySuffix,
  SCOPED_SEGMENT_KEYS,
  setupResendContactSync,
  syncAllContacts,
} from "./resend-contacts";

/** A contact sync stops starting Resend calls after this, inside the route budget; resume to finish. */
const CONTACT_SYNC_BUDGET_MS = 45_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Guard: mirrors member_dues_status's LATERAL; remove when dues become year-scoped.
 *
 * The camp year `member_dues_status` reads: the org's newest `active` camp year, or null without
 * one. The view has no year parameter, so an annual contact sync is correct only for this year.
 * This is a deliberate active-year read (ADR-128/ADR-132): it decides nothing about scope, it only
 * refuses an annual year the view cannot serve. It is inline rather than `getActiveCampYear`, which
 * is deprecated and falls back to the server clock. It is not on `ACTIVE_YEAR_READERS`, which
 * tracks importers of the legacy helpers (#2374 review).
 */
async function memberDuesStatusYearGuard(orgId: string): Promise<number | null> {
  const [row] = await dbAdmin
    .select({ year: campYears.year })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), eq(campYears.status, "active")))
    .orderBy(desc(campYears.year))
    .limit(1);
  return row?.year ?? null;
}

/**
 * The resolved request scope, with the event's slug and name for its Resend segments and properties.
 * An annual scope must be the configured camp year: its dues and RV properties come from
 * `member_dues_status`, which reads only that year, so another year would sync the wrong year's
 * dues under its own name. Refused before any Resend or database write. An event reads the
 * event-keyed `event_member_dues_status` and has no such limit.
 */
async function contactSyncScope(orgId: string, scope: EmailAudienceScope): Promise<ContactSyncScope> {
  if (!scope.eventId) {
    if ((await memberDuesStatusYearGuard(orgId)) !== scope.year)
      throw new EmailAdminError(
        "validation",
        `Contact sync for ${scope.year} is not available: annual contacts sync only for the configured camp year`,
      );
    return { year: scope.year };
  }
  const [event] = await dbAdmin
    .select({ id: events.id, slug: events.slug, name: events.name })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, scope.eventId)))
    .limit(1);
  if (!event) throw new EmailAdminError("not_found", "Event not found");
  return { year: scope.year, event };
}

function pick(ids: Record<string, string> | undefined, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.flatMap((key) => (ids?.[key] ? [[key, ids[key]]] : [])));
}

/** Where an event's setup-time property suffix lives inside its `segmentIdsByScope` entry. */
const PROPERTY_SUFFIX_KEY = "propertySuffix";

function nonEmpty(ids: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(ids).filter(([, id]) => Boolean(id)));
}

/**
 * Merge one setup's segment ids into the integration's metadata in a single UPDATE and return what
 * was stored. The new value is computed from the row's own `metadata` column, not from a value read
 * earlier, so Postgres evaluates it against the latest row version under the UPDATE's row lock: two
 * setups for different events (or a setup racing another metadata write) each keep the other's keys.
 *
 * An empty id never wins over a non-empty one (#2374 review): a failed setup reports "" for a
 * segment it could not create, and that must not clobber a working id, stored or incoming. Empty
 * incoming ids are dropped, and a stored empty id is replaced by this setup's.
 *
 * `preserveCampWide` (event setups): a non-empty camp-wide id already stored wins over this
 * setup's, so two first-time event setups that both created a missing camp-wide segment agree on
 * the first one stored, the one a sync or broadcast may already use. An annual setup's non-empty
 * ids replace the stored ones. The scope's entry merges the same way, its new ids over the old.
 */
export async function storeContactSegmentIds(
  orgId: string,
  integrationId: string,
  ids: {
    campWide: Record<string, string>;
    scopeKey: string;
    scoped: Record<string, string>;
    preserveCampWide?: boolean;
  },
): Promise<{ campWide: Record<string, string>; scoped: Record<string, string> }> {
  const existing = sql`coalesce((
    select jsonb_object_agg(entry.key, entry.value)
    from jsonb_each(coalesce(${orgIntegrations.metadata} -> 'segmentIds', '{}'::jsonb)) as entry
    where entry.value <> to_jsonb(''::text)
  ), '{}'::jsonb)`;
  const incoming = sql`${JSON.stringify(nonEmpty(ids.campWide))}::jsonb`;
  const campWide = ids.preserveCampWide ? sql`${incoming} || ${existing}` : sql`${existing} || ${incoming}`;
  const scopes = sql`coalesce(${orgIntegrations.metadata} -> 'segmentIdsByScope', '{}'::jsonb)`;
  const entry = sql`coalesce(${scopes} -> ${ids.scopeKey}::text, '{}'::jsonb) || ${JSON.stringify(nonEmpty(ids.scoped))}::jsonb`;
  const [row] = await dbAdmin
    .update(orgIntegrations)
    .set({
      metadata: sql`jsonb_set(
        coalesce(${orgIntegrations.metadata}, '{}'::jsonb) || jsonb_build_object('segmentIds', ${campWide}),
        '{segmentIdsByScope}',
        ${scopes} || jsonb_build_object(${ids.scopeKey}::text, ${entry}),
        true
      )`,
    })
    .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.id, integrationId)))
    .returning({ metadata: orgIntegrations.metadata });
  const stored = marketingMetadataSchema.parse(row?.metadata ?? {});
  return { campWide: stored.segmentIds ?? {}, scoped: stored.segmentIdsByScope?.[ids.scopeKey] ?? {} };
}

/**
 * Store an event's property suffix in its scope entry unless one is already there, and return the
 * stored one. For an entry set up before suffixes were stored: computed once, then reused (#2374).
 */
export async function storeEventPropertySuffix(
  orgId: string,
  integrationId: string,
  scopeKey: string,
  suffix: string,
): Promise<string> {
  const path = sql`ARRAY['segmentIdsByScope', ${scopeKey}::text, ${PROPERTY_SUFFIX_KEY}::text]`;
  const [row] = await dbAdmin
    .update(orgIntegrations)
    .set({
      metadata: sql`jsonb_set(coalesce(${orgIntegrations.metadata}, '{}'::jsonb), ${path},
        to_jsonb(coalesce(${orgIntegrations.metadata} #>> ${path}, ${suffix}::text)), true)`,
    })
    .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.id, integrationId)))
    .returning({ metadata: orgIntegrations.metadata });
  return (
    marketingMetadataSchema.parse(row?.metadata ?? {}).segmentIdsByScope?.[scopeKey]?.[PROPERTY_SUFFIX_KEY] ?? suffix
  );
}

/**
 * Create this scope's Resend properties and segments and store their ids (playa-0i3qp.11.4.13).
 *
 * A year without an event runs the full setup as before events existed: every segment, stored in
 * `segmentIds` (which camp-wide broadcasts read), and its scoped ones also under
 * `segmentIdsByScope["year:<n>"]`. An event creates only its scoped segments, named with the event,
 * under `segmentIdsByScope["event:<id>"]`, plus any camp-wide segment the camp does not have yet.
 * Both writes merge into the integration's metadata, so another scope's ids survive.
 *
 * An event's entry also records the property suffix its setup used (an earlier one is reused), and
 * sync names the properties from it, so a renamed slug keeps writing the keys setup created. Its
 * empty (failed) ids are not stored, and the result is the ids as stored.
 */
export async function setupEmailContacts(orgId: string, scope: EmailAudienceScope) {
  const resolved = await contactSyncScope(orgId, scope);
  const context = await marketingContext(orgId);
  const prefix = `[${context.org.slug}] `;
  const scopeKey = contactScopeKey(resolved);
  if (!resolved.event) {
    const result = await setupResendContactSync({ resend: context.resend, prefix });
    const scoped = pick(result.segmentIds, SCOPED_SEGMENT_KEYS);
    const stored = await storeContactSegmentIds(orgId, context.integration.id, {
      campWide: result.segmentIds,
      scopeKey,
      scoped,
    });
    return {
      segmentIds: stored.campWide,
      failedSegments: result.failedSegments,
      scope: scopeKey,
    };
  }
  const propertySuffix =
    context.metadata.segmentIdsByScope?.[scopeKey]?.[PROPERTY_SUFFIX_KEY] ?? eventPropertySuffix(resolved.event);
  const event = { ...resolved.event, propertySuffix };
  const result = await setupResendContactSync({ resend: context.resend, prefix, event });
  const existing = pick(context.metadata.segmentIds, CAMP_WIDE_SEGMENT_KEYS);
  const missing = CAMP_WIDE_SEGMENT_KEYS.filter((key) => !existing[key]);
  const created = await createResendSegments(
    context.resend,
    missing.map((key) => ({ key, name: `${prefix}${SEGMENT_LABELS[key]}` })),
  );
  const stored = await storeContactSegmentIds(orgId, context.integration.id, {
    campWide: created.segmentIds,
    scopeKey,
    scoped: { ...pick(result.segmentIds, SCOPED_SEGMENT_KEYS), [PROPERTY_SUFFIX_KEY]: propertySuffix },
    preserveCampWide: true,
  });
  return {
    segmentIds: { ...pick(stored.campWide, CAMP_WIDE_SEGMENT_KEYS), ...pick(stored.scoped, SCOPED_SEGMENT_KEYS) },
    failedSegments: [...result.failedSegments, ...created.failedSegments],
    scope: scopeKey,
  };
}

interface ContactSyncCursor {
  scope: string;
  after: string | null;
  removalDone: boolean;
}

/**
 * Opaque resume token for a partial contact sync: its scope, the last processed profile id (or none
 * yet) and whether the stale-removal pass has already finished, so a resumed call does not redo it.
 * Version 2 carries the scope; a version 1 token predates scoped sync and is refused.
 */
function encodeContactSyncCursor(cursor: ContactSyncCursor): string {
  return Buffer.from(JSON.stringify({ v: 2, ...cursor }), "utf8").toString("base64url");
}
function decodeContactSyncCursor(cursor: string, scopeKey: string): ContactSyncCursor {
  let parsed: ContactSyncCursor;
  try {
    parsed = z
      .object({
        v: z.literal(2),
        scope: z.string().min(1).max(64),
        after: z.string().regex(UUID_RE).nullable(),
        removalDone: z.boolean(),
      })
      .parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
  } catch {
    throw new EmailAdminError("validation", "Invalid contact sync cursor; start a fresh sync without one");
  }
  if (parsed.scope !== scopeKey)
    throw new EmailAdminError("validation", "The contact sync cursor belongs to another event or year");
  return { scope: parsed.scope, after: parsed.after, removalDone: parsed.removalDone };
}

/**
 * The segments one scope's sync manages: the camp-wide ones, plus the scope's own. A year with no
 * entry of its own falls back to the camp-wide `segmentIds`, which is where setup stored them
 * before scoped segments existed, so an annual sync runs as before. An event never falls back.
 */
function scopeSegmentIds(
  metadata: Awaited<ReturnType<typeof marketingContext>>["metadata"],
  scope: ContactSyncScope,
): Record<string, string> {
  const own = metadata.segmentIdsByScope?.[contactScopeKey(scope)];
  if (scope.event && !own)
    throw new EmailAdminError("validation", "Run contact setup for this event before syncing its contacts");
  return {
    ...pick(metadata.segmentIds, CAMP_WIDE_SEGMENT_KEYS),
    ...pick(own ?? metadata.segmentIds, SCOPED_SEGMENT_KEYS),
  };
}

/**
 * Sync this camp's members into its own Resend account for one resolved scope (ADR-132). A run
 * that hits its time limit returns `skipped: true` and a `cursor`; pass that cursor back, with the
 * same scope, to continue after the last processed member. A complete run returns `cursor: null`.
 */
export async function syncEmailContacts(
  orgId: string,
  scope: EmailAudienceScope,
  options?: { cursor?: string | null },
) {
  const resolved = await contactSyncScope(orgId, scope);
  const scopeKey = contactScopeKey(resolved);
  const resume = options?.cursor
    ? decodeContactSyncCursor(options.cursor, scopeKey)
    : { scope: scopeKey, after: null, removalDone: false };
  const context = await marketingContext(orgId);
  const segmentIds = scopeSegmentIds(context.metadata, resolved);
  if (!Object.values(segmentIds).some(Boolean))
    throw new EmailAdminError("validation", "Run contact setup before syncing contacts");
  const syncScope = resolved.event
    ? {
        ...resolved,
        event: {
          ...resolved.event,
          propertySuffix:
            context.metadata.segmentIdsByScope?.[scopeKey]?.[PROPERTY_SUFFIX_KEY] ??
            (await storeEventPropertySuffix(
              orgId,
              context.integration.id,
              scopeKey,
              eventPropertySuffix(resolved.event),
            )),
        },
      }
    : resolved;
  const result = await syncAllContacts({
    orgId,
    resend: context.resend,
    scope: syncScope,
    segmentIds,
    deadlineAt: Date.now() + CONTACT_SYNC_BUDGET_MS,
    after: resume.after,
    removalDone: resume.removalDone,
  });
  return {
    synced: result.synced,
    failed: result.failed,
    skipped: result.partial,
    cursor: result.partial
      ? encodeContactSyncCursor({ scope: scopeKey, after: result.resumeAfter, removalDone: result.removalDone })
      : null,
    message: result.partial
      ? `Synced ${result.synced} contacts before the time limit; run the sync again with the returned cursor to continue.`
      : `Synced ${result.synced} contacts${result.failed ? `; ${result.failed} failed` : ""}.`,
  };
}
