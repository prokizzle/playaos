import { flagLegacyMirrorWrite, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { campYears, eventMigrationMappings, events } from "@playa-os/db/schema";
import { and, eq, gt, sql } from "drizzle-orm";

import { sameUuid } from "../org/uuid";
import { lockOrgYearOwnership } from "../participation/org-lock";
import { SettingsError } from "./admin";
import { campYearEvent } from "./camp-year-event";
import {
  ACTIVE_YEAR_NEEDS_DATES,
  linkYearEvent,
  lockYearEventSet,
  mappedYearEventId,
  mirrorYearProvenance,
  syncYearEvent,
  YEAR_EVENT_ARCHIVED,
  type YearEventSync,
  type YearEventTarget,
} from "./camp-year-event-sync";
import { ImportedYearCompletionError } from "./camp-year-import-completion";
import { hasImportIntent, unverifiedImportedYearBlocker } from "./camp-year-import-intent";

/**
 * The camp-year lifecycle (playa-0i3qp.11.5.6): planning → active → finalized, then rollover into
 * the next year, which the rollover also makes active. The only writer of `camp_years`; the portal
 * bookkeeping and settings pages and the REST bookkeeping operation are thin adapters over it.
 *
 * Each transition is one transaction that keeps the year's main event in step (ADR-132):
 * planning → draft, active → published when the event already has dates and a timezone (else it
 * stays draft and the result says `needs_dates`), finalized → archived. Rollover mints or adopts
 * the next year's event and links it to this year's as its source.
 *
 * Lock order: the org FOR NO KEY UPDATE (`lockOrgYearOwnership`, the year-ownership lock), then
 * the camp_years rows FOR UPDATE (a year before the next one), then every event the transition
 * touches FOR UPDATE in uuid order (`lockYearEventSet`: the years' events and the rollover
 * predecessor), then provenance and mapping, and rollover_year_into_event last, with the selected
 * event. See context/knowledge/patterns/event-row-lock-order.md.
 */

export interface CampYearTransition {
  year: number;
  /** The year's main event after the transition. */
  event: YearEventSync;
}

/**
 * Why a rollover left the next year in planning. The year exists and `activateCampYear` is the way
 * forward. Only `another_year_active` has to be dealt with first; the others wait for an admin to
 * ask for the year by name:
 * - `another_year_active`: the org has at most one active year.
 * - `later_year_finalized`: the camp already finished a later year, so this one fills a gap in the past.
 * - `import_unverified`: the importer created the year and its rows are not verified.
 * - `event_archived`: its event is archived, so the year can never publish it.
 * - `event_unresolved`: no single usable event; the event's `link` and `blocker` say why.
 */
export const NEXT_YEAR_ACTIVATION_BLOCKERS = [
  "another_year_active",
  "later_year_finalized",
  "import_unverified",
  "event_archived",
  "event_unresolved",
] as const;
export type NextYearActivationBlocker = (typeof NEXT_YEAR_ACTIVATION_BLOCKERS)[number];

/** The year a rollover started: active, or still planning with the reason. */
export interface NextCampYear extends CampYearTransition {
  activationBlocker: NextYearActivationBlocker | null;
}

export interface CampYearClose extends CampYearTransition {
  /** The next year, when the close also rolled over. Null when it was already finalized. */
  next: NextCampYear | null;
}

/** Bootstrap the first camp year of an org that has none, directly as active. */
export async function startCampYear(orgId: string, year: number): Promise<CampYearTransition> {
  return inLifecycle(orgId, async (tx) => {
    const [existing] = await tx
      .select({ year: campYears.year })
      .from(campYears)
      .where(eq(campYears.orgId, orgId))
      .limit(1);
    if (existing) {
      throw new SettingsError("conflict", "This org already has camp years. Use the year lifecycle to manage them.");
    }
    await flagLegacyMirrorWrite(tx);
    await tx.insert(campYears).values({ year, status: "active", startedAt: new Date().toISOString(), orgId });
    await lockYearEventSet(tx, orgId, [year], []);
    return { year, event: await syncYear(tx, orgId, year) };
  });
}

/**
 * planning → active. A year already active is a no-op apart from re-syncing its event.
 *
 * An archived event does not refuse it. Archiving is terminal and the year keeps its mapping, so a
 * refusal would leave the year in planning for good, and with it the camp: a planning year can be
 * neither finalized nor rolled over. The year becomes active with its event reported as blocked, as
 * when an active year's event is archived.
 */
export async function activateCampYear(orgId: string, year: number): Promise<CampYearTransition> {
  return inLifecycle(orgId, async (tx) => {
    const active = await activeYear(tx, orgId);
    if (active !== null && active !== year) {
      throw new SettingsError("conflict", `Year ${active} is already active. Finalize it first.`);
    }
    const { status, rolledFromYear } = await lockCampYear(tx, orgId, year);
    await lockYearEventSet(tx, orgId, [year], predecessorOf(rolledFromYear));
    if (status !== "active" && status !== "planning") {
      throw new SettingsError("conflict", `Camp year ${year} is ${status}; only a planning year can be activated.`);
    }
    const target = await linkYearEvent(tx, orgId, year);
    if (status === "planning") {
      await updateCampYear(tx, orgId, year, { status: "active", startedAt: new Date().toISOString() });
    }
    return { year, event: await syncYearEvent(tx, orgId, year, target) };
  });
}

/** The org's active camp year, or null. The caller holds the org lock, so it stays so. */
async function activeYear(tx: Tx, orgId: string): Promise<number | null> {
  const [active] = await tx
    .select({ year: campYears.year })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), eq(campYears.status, "active")))
    .limit(1);
  return active?.year ?? null;
}

/**
 * An archived event is read-only and archiving is terminal, so a year whose target is archived can
 * never publish it. A rollover leaves such a year for an explicit activation.
 */
async function isArchivedTarget(tx: Tx, orgId: string, target: YearEventTarget): Promise<boolean> {
  if (target.blocker === YEAR_EVENT_ARCHIVED) return true;
  if (!target.eventId) return false;
  const [event] = await tx
    .select({ status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, target.eventId)));
  return event?.status === "archived";
}

/**
 * active → finalized, archiving the year's event. With `rollover`, the next year starts and becomes
 * active in the same transaction, so the org is never without an active year between the two. A next
 * year that cannot be activated does not undo the close: `next.activationBlocker` says why.
 */
export async function finalizeCampYear(
  orgId: string,
  year: number,
  options: { rollover: boolean },
): Promise<CampYearClose> {
  return inLifecycle(orgId, async (tx) => {
    const { status, rolledFromYear } = await lockCampYear(tx, orgId, year);
    if (status !== "active") {
      throw new SettingsError(
        "conflict",
        `Camp year ${year} is ${status}, not active. Only active years can be closed.`,
      );
    }
    const imported = await unverifiedImportedYearBlocker(tx, orgId, year);
    if (imported) throw new SettingsError("conflict", imported);
    // A rollover in the same transaction also touches next year: lock its row, then both years' events.
    const following = options.rollover ? await lockExistingCampYear(tx, orgId, year + 1) : null;
    const years = options.rollover ? [year, year + 1] : [year];
    await lockYearEventSet(tx, orgId, years, [
      ...predecessorOf(rolledFromYear),
      ...predecessorOf(following?.rolledFromYear ?? null),
    ]);
    await updateCampYear(tx, orgId, year, { status: "finalized", finalizedAt: new Date().toISOString() });
    const event = await syncYear(tx, orgId, year);
    const next = options.rollover ? await rolloverInTransaction(tx, orgId, year, "keep") : null;
    return { year, event, next };
  });
}

/**
 * Start the year after a finalized one, cloning its catalog through rollover_year_into_event, and
 * make it active. A next year already in planning is made active without cloning, so a camp that
 * closed its year and stayed without an active one recovers by rolling over. A new year that cannot
 * be activated stays in planning with its `activationBlocker`; an existing one refuses with the reason.
 */
export async function rolloverCampYear(orgId: string, fromYear: number): Promise<NextCampYear> {
  return inLifecycle(orgId, async (tx) => {
    const next = await rolloverInTransaction(tx, orgId, fromYear, "conflict");
    // "conflict" never returns null: an existing next year throws.
    if (!next) throw new SettingsError("conflict", `Year ${fromYear + 1} already exists`);
    return next;
  });
}

/**
 * Re-run an open year's event link and sync, as its transitions do, without changing its status.
 * The way back for a lifecycle-owned year whose mapping is unresolved: the backfill never reconciles
 * an owned year, and nothing reconciles one when a candidate event changes (several events claimed
 * it, then an admin re-dated or archived the extras). An explicit admin action, not a hook on every
 * event writer. Same lock order and outcome as a transition.
 *
 * Planning and active years only. A finalized year's sync archives its event, and archiving is
 * terminal, so a re-check must never do it as a side effect: an unresolved finalized year is the
 * preflight's to report and an operator's to fix deliberately.
 */
export async function resyncCampYear(orgId: string, year: number): Promise<CampYearTransition> {
  return inLifecycle(orgId, async (tx) => {
    const { status, rolledFromYear } = await lockCampYear(tx, orgId, year);
    if (!RESYNCABLE_STATUSES.has(status)) {
      throw new SettingsError(
        "conflict",
        `Camp year ${year} is ${status}; only a planning or active year's event link can be re-checked.`,
      );
    }
    await lockYearEventSet(tx, orgId, [year], predecessorOf(rolledFromYear));
    return { year, event: await syncYear(tx, orgId, year) };
  });
}

/** The statuses `resyncCampYear` accepts: open years, whose sync never archives. */
export const RESYNCABLE_STATUSES: ReadonlySet<string> = new Set(["planning", "active"]);

/** The org's camp years whose event mapping is unresolved; `resyncCampYear` re-checks the open ones. */
export async function campYearsWithUnresolvedEvent(orgId: string): Promise<number[]> {
  const rows = await dbAdmin
    .select({ year: eventMigrationMappings.sourceKey })
    .from(eventMigrationMappings)
    .where(
      and(
        eq(eventMigrationMappings.sourceTable, "camp_years"),
        eq(eventMigrationMappings.orgId, orgId),
        eq(eventMigrationMappings.status, "unresolved"),
      ),
    );
  return rows.map((row) => Number(row.year)).filter(Number.isInteger);
}

/**
 * Save a year's lessons. A lessons edit is not a lifecycle transition: it never mints an event,
 * and never changes one's status. When the year has a mapped event it mirrors the lessons onto the
 * provenance and refreshes the mapping fingerprint only (`mirrorYearProvenance`), so there is no
 * event outcome to report.
 */
export async function saveCampYearLessons(
  orgId: string,
  year: number,
  text: string,
): Promise<{ year: number; event: YearEventSync | null }> {
  return inLifecycle(orgId, async (tx) => {
    const { rolledFromYear } = await lockCampYear(tx, orgId, year);
    await lockYearEventSet(tx, orgId, [year], predecessorOf(rolledFromYear));
    await updateCampYear(tx, orgId, year, { lessonsLearned: text });
    const mapped = await mappedYearEventId(tx, orgId, year);
    if (mapped) await mirrorYearProvenance(tx, orgId, year, mapped);
    return { year, event: null };
  });
}

/**
 * Publish or archive the event a lifecycle-owned camp year maps to, and re-sync the year's mapping
 * in the same transaction, so the mapping's blocker follows the event: publishing an active year's
 * event clears `needs_dates`, archiving an open year's event records `camp_year_event_archived`.
 * `org/event-writes.ts` `transitionOrgEvent` calls it for a lifecycle target; the backfill no longer
 * reconciles owned years, so nothing else would.
 *
 * Takes the lifecycle lock order (org, camp_years row, the year's events) before `transition` locks
 * the event again. Returns null, writing nothing, when the year's mapping no longer targets
 * `eventId`; the caller re-reads the target and retries. An archive of a year the importer
 * provisioned is refused with `importRefusal`'s error (`unverifiedImportedYearBlocker`).
 */
export async function transitionLifecycleYearEvent<T>(
  orgId: string,
  year: number,
  eventId: string,
  transition: (tx: Tx) => Promise<T>,
  options: { archives: boolean; importRefusal: (message: string) => Error },
): Promise<{ value: T } | null> {
  return inLifecycle(orgId, async (tx) => {
    const { rolledFromYear } = await lockCampYear(tx, orgId, year);
    await lockYearEventSet(tx, orgId, [year], predecessorOf(rolledFromYear));
    // Postgres matched the caller's id case-insensitively to find this year; compare the same way.
    const mapped = await mappedYearEventId(tx, orgId, year);
    if (!mapped || !sameUuid(mapped, eventId)) return null;
    const imported = options.archives ? await unverifiedImportedYearBlocker(tx, orgId, year) : null;
    if (imported) throw options.importRefusal(imported);
    const value = await transition(tx);
    await syncYearEvent(tx, orgId, year, { link: "adopted", eventId: mapped, blocker: null });
    return { value };
  });
}

/** A source camp year the platform importer brings in (playa-0i3qp.11.5.16). */
export interface ImportedCampYear {
  year: number;
  /** The source year's status; the import records it in its intent and leaves the year planning. */
  status: "planning" | "active" | "finalized";
  startedAt: string | null;
  finalizedAt: string | null;
  rolledFromYear: number | null;
  lessonsLearned: string | null;
}

/** Why an imported year's rows cannot be written to its event. */
export type ImportedYearRefusal = "year_finalized" | "event_unresolved" | "event_not_draft";

export interface ImportedYearOpen {
  year: number;
  /** True when this call created the camp_years row (as planning, with a draft event). */
  created: boolean;
  /** The event the year's rows are written to, or null when they must not be written. */
  eventId: string | null;
  refusal: ImportedYearRefusal | null;
  /** The year's event link, or null for a finalized year, which is never re-synced. */
  event: YearEventSync | null;
}

export interface OpenImportedCampYearOptions {
  /**
   * Runs in the open's transaction when it creates the year, after the event is linked. The importer
   * records there that it provisioned the year, so the record commits if and only if the year does.
   */
  onCreated?: (tx: Tx, eventId: string) => Promise<void>;
  /** Runs first in the open's transaction, after the org lock: the import lease's write fence. */
  fence?: (tx: Tx) => Promise<void>;
}

export interface CompleteImportedCampYearOptions {
  /** Runs first in the transaction, after the org lock: the import lease's write fence. */
  fence?: (tx: Tx) => Promise<void>;
  /**
   * Runs in the transaction once the year is at its source status, with the year's event id, also when
   * it already was. The operator finalize records the verified marker there, so the marker commits if
   * and only if the transition does, and a rerun after a crash still records it.
   */
  onCompleted?: (tx: Tx, eventId: string) => Promise<void>;
}

/**
 * Open an imported year for writing. A year the org lacks is created as planning, so its event is
 * minted (or adopted) as a draft: drafts are admin-only (ADR-128), so members never see it as an
 * open event while the import writes into it. The import never moves it further
 * (playa-0i3qp.11.5.13): the portal and the API refuse to finalize it, or archive its event, while
 * its intent record stands (`unverifiedImportedYearBlocker`). `completeImportedCampYear` is the
 * operator's later step.
 *
 * A year the org already has keeps its status. A planning or active one is re-linked as
 * `resyncCampYear` does. A finalized one is refused (`year_finalized`) and not synced, because its
 * event is archived and read-only and reopening it is not a lifecycle transition.
 *
 * A refusal writes nothing: a year with no usable event (`event_unresolved`: several events claim
 * it, or its only one is blocked) rolls the whole transaction back, the camp_years insert included.
 * So does a year this call would create whose event is not a draft (`event_not_draft`): the org
 * already runs that event for members, and the import must not write into it while it is visible.
 */
export async function openImportedCampYear(
  orgId: string,
  source: ImportedCampYear,
  options: OpenImportedCampYearOptions = {},
): Promise<ImportedYearOpen> {
  try {
    return await openImportedYearInTransaction(orgId, source, options);
  } catch (err) {
    if (err instanceof ImportedYearRefused) return err.result;
    throw err;
  }
}

/** Thrown inside the transaction to roll back a refused open, then returned as its result. */
class ImportedYearRefused extends Error {
  constructor(readonly result: ImportedYearOpen) {
    super(`Camp year ${result.year} import refused: ${result.refusal}`);
  }
}

function openImportedYearInTransaction(
  orgId: string,
  source: ImportedCampYear,
  options: OpenImportedCampYearOptions,
): Promise<ImportedYearOpen> {
  return inLifecycle(orgId, async (tx) => {
    await options.fence?.(tx);
    const { year } = source;
    const [existing] = await tx
      .select({ status: campYears.status, rolledFromYear: campYears.rolledFromYear })
      .from(campYears)
      .where(and(eq(campYears.orgId, orgId), eq(campYears.year, year)))
      .limit(1)
      .for("update");
    if (existing?.status === "finalized") {
      return { year, created: false, eventId: null, refusal: "year_finalized", event: null };
    }
    const rolledFromYear = existing ? existing.rolledFromYear : await importedPredecessor(tx, orgId, source);
    if (!existing) {
      // A sanctioned camp_years write, as startCampYear's: the legacy annual audit skips it.
      await flagLegacyMirrorWrite(tx);
      await tx.insert(campYears).values({
        orgId,
        year,
        status: "planning",
        rolledFromYear,
        lessonsLearned: source.lessonsLearned,
      });
    }
    await lockYearEventSet(tx, orgId, [year], predecessorOf(rolledFromYear));
    const event = await syncYear(tx, orgId, year);
    // A rollover blocker leaves the event usable; an ambiguous or blocked link has no usable event.
    const usable = event.eventId !== null && event.link !== "ambiguous" && event.link !== "blocked";
    // A refused year leaves nothing behind: no planning row, minted event or mapping (playa-0i3qp.11.5.16).
    if (!usable) {
      throw new ImportedYearRefused({ year, created: false, eventId: null, refusal: "event_unresolved", event });
    }
    // A new year is written while its event is admin-only. An adopted live event is not; leave it as is.
    if (!existing && event.eventId && !(await isDraftEvent(tx, orgId, event.eventId))) {
      throw new ImportedYearRefused({ year, created: false, eventId: null, refusal: "event_not_draft", event });
    }
    if (!existing && event.eventId) await options.onCreated?.(tx, event.eventId);
    return { year, created: !existing, eventId: event.eventId, refusal: null, event };
  });
}

async function isDraftEvent(tx: Tx, orgId: string, eventId: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1);
  return row?.status === "draft";
}

/**
 * Move a year `openImportedCampYear` created to its source status once its rows are written: active
 * publishes a dated event (else it stays a draft, `needs_dates`), finalized archives it with the
 * source's finalized_at. Idempotent: a year already at `source.status` changes nothing, so a rerun
 * after a crash between the archive and the session update is a no-op.
 *
 * A planning year completes, which for a finalized source is the import's planning → finalized step
 * the admin lifecycle never takes (a finalize needs an active year). So does an active year whose
 * source is finalized and that the import created (its intent record): an admin may activate an
 * unverified imported year, and only its terminal steps wait for this. An active imported year whose
 * source is still planning is verified without a status change: a locally advanced year is never
 * moved back. A year the org had before the import is never completed here.
 *
 * Its one caller is the operator finalize under Org > Import (playa-0i3qp.11.5.13). The importer
 * run must never call it: an imported year stays planning until an operator finalizes it. It does not
 * read the intent record or the import's rows, so call it only after the recompute check that every
 * source row is mapped, under the import lease (`fence`). `importer-never-completes.test.ts` in apps/platform
 * fails if the importer run imports it.
 */
export async function completeImportedCampYear(
  orgId: string,
  source: ImportedCampYear,
  options: CompleteImportedCampYearOptions = {},
): Promise<CampYearTransition | null> {
  return inLifecycle(orgId, async (tx) => {
    await options.fence?.(tx);
    const { year } = source;
    const { status, rolledFromYear } = await lockImportedYear(tx, orgId, year);
    if (status === source.status) {
      await completed(tx, orgId, year, options);
      return null;
    }
    // An admin may activate an unverified imported year (only its terminal steps are refused). For a
    // year the import created (its intent record), finishing a source-finalized one is the active →
    // finalized step, and one still planning in the source is only verified: a year advanced here is
    // never moved back. A year the org already ran (no intent record) is never completed.
    const imported = status === "active" && source.status !== "active" && (await hasImportIntent(tx, orgId, year));
    if (imported && source.status === "planning") {
      await completed(tx, orgId, year, options);
      return null;
    }
    const fromActive = imported && source.status === "finalized";
    if (status !== "planning" && !fromActive) {
      throw new ImportedYearCompletionError(
        year,
        { refusal: "year_not_completable", status },
        `Camp year ${year} is ${status}; only an imported planning year, or an active one finalized in the source, completes.`,
      );
    }
    if (source.status === "active") {
      const [active] = await tx
        .select({ year: campYears.year })
        .from(campYears)
        .where(and(eq(campYears.orgId, orgId), eq(campYears.status, "active")))
        .limit(1);
      if (active) {
        throw new ImportedYearCompletionError(
          year,
          { refusal: "another_year_active", activeYear: active.year },
          `Year ${active.year} is already active.`,
        );
      }
    }
    await lockYearEventSet(tx, orgId, [year], predecessorOf(rolledFromYear));
    const now = new Date().toISOString();
    await updateCampYear(tx, orgId, year, {
      status: source.status,
      // A source year with no start keeps none: the import time would put the start after a
      // historical finalization. camp_years.started_at is nullable.
      // An activated year keeps the start its activation stamped unless the source has one.
      ...(fromActive && source.startedAt === null ? {} : { startedAt: source.startedAt }),
      ...(source.status === "finalized" ? { finalizedAt: source.finalizedAt ?? now } : {}),
    });
    const event = await syncYear(tx, orgId, year);
    await completed(tx, orgId, year, options);
    return { year, event };
  });
}

/** Hand the completed year's event to `onCompleted`; a year with no event to verify cannot complete. */
async function completed(tx: Tx, orgId: string, year: number, options: CompleteImportedCampYearOptions) {
  if (!options.onCompleted) return;
  const verifiable = await verifiableYearEventId(tx, orgId, year);
  if (!verifiable.eventId) {
    throw new ImportedYearCompletionError(
      year,
      { refusal: "year_event_unmapped", eventReason: verifiable.reason },
      `Camp year ${year} has no mapped event, so it cannot be verified.`,
    );
  }
  await options.onCompleted(tx, verifiable.eventId);
}

/**
 * The event a completed year is verified against. A mapped year has one. So does an active year whose
 * event has no dates yet: `syncYearEvent` keeps it draft and leaves the mapping unresolved with
 * {@link ACTIVE_YEAR_NEEDS_DATES}, which stays as the date blocker. Any other unresolved or missing
 * mapping has no event to verify.
 */
async function verifiableYearEventId(
  tx: Tx,
  orgId: string,
  year: number,
): Promise<{ eventId: string; reason: null } | { eventId: null; reason: string | null }> {
  const resolution = await campYearEvent(tx, orgId, year);
  if (resolution.status === "mapped") return { eventId: resolution.event.id, reason: null };
  if (resolution.status === "missing") return { eventId: null, reason: null };
  if (resolution.reason !== ACTIVE_YEAR_NEEDS_DATES) return { eventId: null, reason: resolution.reason };
  const eventId = await mappedYearEventId(tx, orgId, year);
  return eventId ? { eventId, reason: null } : { eventId: null, reason: resolution.reason };
}

/** The source's rolled-from year when the org has that year, else null (its FK needs the row). */
async function importedPredecessor(tx: Tx, orgId: string, source: ImportedCampYear): Promise<number | null> {
  if (source.rolledFromYear === null) return null;
  const [row] = await tx
    .select({ year: campYears.year })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), eq(campYears.year, source.rolledFromYear)))
    .limit(1);
  return row ? source.rolledFromYear : null;
}

/**
 * What a rollover does when the next year already exists and cannot be made active. A standalone
 * rollover refuses (`conflict`), because it would change nothing. A finalize with rollover keeps the
 * close (`keep`). Either way an existing next year is never cloned into, and its event is synced only
 * while that year is planning, so nothing is archived.
 */
type ExistingNextYear = "conflict" | "keep";

const NEXT_YEAR_REFUSALS: Record<NextYearActivationBlocker, string> = {
  another_year_active: "another camp year is active. Finalize it first",
  later_year_finalized: "a later camp year is already finalized. Make the year active yourself if you need it",
  import_unverified:
    "it was imported and is not verified yet. Ask a platform admin to verify it, or make the year active yourself",
  event_archived: "its event is archived and stays read-only. Make the year active yourself to use it anyway",
  event_unresolved: "it is not linked to one usable event. Keep one event for the year, then make it active",
};

async function rolloverInTransaction(
  tx: Tx,
  orgId: string,
  fromYear: number,
  whenNextExists: ExistingNextYear,
): Promise<NextCampYear | null> {
  const { status } = await lockCampYear(tx, orgId, fromYear);
  if (status !== "finalized") {
    throw new SettingsError("conflict", "Finalize the current year before starting the next");
  }
  const toYear = fromYear + 1;
  const existing = await lockExistingCampYear(tx, orgId, toYear);
  // The next year's event links to this year's. In a finalize with rollover these are already held.
  await lockYearEventSet(tx, orgId, [toYear], [fromYear, ...predecessorOf(existing?.rolledFromYear ?? null)]);
  if (existing) {
    if (existing.status === "planning") {
      const next = await startNextYear(tx, orgId, toYear, await linkYearEvent(tx, orgId, toYear));
      if (next.activationBlocker && whenNextExists === "conflict") {
        throw new SettingsError(
          "conflict",
          `Year ${toYear} is still in planning: ${NEXT_YEAR_REFUSALS[next.activationBlocker]}.`,
        );
      }
      return next;
    }
    if (whenNextExists === "conflict") throw new SettingsError("conflict", `Year ${toYear} already exists`);
    return null;
  }
  // The event first, then the clones join it. A blocked or ambiguous link has no event id, so the
  // cloned important dates stay annual rather than joining an event the link refused.
  const target = await linkYearEvent(tx, orgId, toYear);
  // rollover_year_into_event inserts the next camp_years row.
  await flagLegacyMirrorWrite(tx);
  await tx.execute(
    sql`SELECT rollover_year_into_event(${orgId}::uuid, ${fromYear}, ${toYear}, ${target.eventId}::uuid)`,
  );
  return startNextYear(tx, orgId, toYear, target);
}

/** Make the planning year a rollover leads into active when nothing blocks it, then sync its event. */
async function startNextYear(tx: Tx, orgId: string, year: number, target: YearEventTarget): Promise<NextCampYear> {
  const activationBlocker = await nextYearActivationBlocker(tx, orgId, year, target);
  if (!activationBlocker) {
    await updateCampYear(tx, orgId, year, { status: "active", startedAt: new Date().toISOString() });
  }
  return { year, event: await syncYearEvent(tx, orgId, year, target), activationBlocker };
}

/**
 * Stricter than `activateCampYear`: nobody asked for this year by name, so a gap year in the past, an
 * unverified import, or an archived or unsettled event waits for an explicit activation.
 */
async function nextYearActivationBlocker(
  tx: Tx,
  orgId: string,
  year: number,
  target: YearEventTarget,
): Promise<NextYearActivationBlocker | null> {
  if ((await activeYear(tx, orgId)) !== null) return "another_year_active";
  if (await hasLaterFinalizedYear(tx, orgId, year)) return "later_year_finalized";
  if (await unverifiedImportedYearBlocker(tx, orgId, year)) return "import_unverified";
  if (await isArchivedTarget(tx, orgId, target)) return "event_archived";
  return target.eventId ? null : "event_unresolved";
}

/** Later planning years do not count: the camp has not moved past `year` by only preparing one. */
async function hasLaterFinalizedYear(tx: Tx, orgId: string, year: number): Promise<boolean> {
  const [later] = await tx
    .select({ year: campYears.year })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), gt(campYears.year, year), eq(campYears.status, "finalized")))
    .limit(1);
  return !!later;
}

async function syncYear(tx: Tx, orgId: string, year: number): Promise<YearEventSync> {
  return syncYearEvent(tx, orgId, year, await linkYearEvent(tx, orgId, year));
}

function inLifecycle<T>(orgId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgYearOwnership(tx, orgId);
    return run(tx);
  });
}

/** {@link lockCampYear} for a completion: a missing year is the named `year_missing` refusal. */
async function lockImportedYear(tx: Tx, orgId: string, year: number) {
  try {
    return await lockCampYear(tx, orgId, year);
  } catch (err) {
    if (err instanceof SettingsError && err.code === "not_found") {
      throw new ImportedYearCompletionError(year, { refusal: "year_missing" }, err.message);
    }
    throw err;
  }
}

/** The camp_years row FOR UPDATE: its status and the year it rolled from, or not_found. */
async function lockCampYear(
  tx: Tx,
  orgId: string,
  year: number,
): Promise<{ status: string; rolledFromYear: number | null }> {
  const row = await lockExistingCampYear(tx, orgId, year);
  if (!row) throw new SettingsError("not_found", `Camp year ${year} not found`);
  return row;
}

/** The camp_years row FOR UPDATE, or null when the org has no such year. */
async function lockExistingCampYear(
  tx: Tx,
  orgId: string,
  year: number,
): Promise<{ status: string; rolledFromYear: number | null } | null> {
  const [row] = await tx
    .select({ status: campYears.status, rolledFromYear: campYears.rolledFromYear })
    .from(campYears)
    .where(and(eq(campYears.orgId, orgId), eq(campYears.year, year)))
    .limit(1)
    .for("update");
  return row ?? null;
}

/** The year a rollover links this year's event to, as a predecessor list for `lockYearEventSet`. */
function predecessorOf(rolledFromYear: number | null): number[] {
  return rolledFromYear === null ? [] : [rolledFromYear];
}

async function updateCampYear(tx: Tx, orgId: string, year: number, values: Partial<typeof campYears.$inferInsert>) {
  await flagLegacyMirrorWrite(tx);
  await tx
    .update(campYears)
    .set(values)
    .where(and(eq(campYears.orgId, orgId), eq(campYears.year, year)));
}
