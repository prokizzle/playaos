import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getProfileById } from "../queries/profiles";
import { type BikeCatalogItem, getDustjunkieCatalog } from "./bikes";
import { requireDustjunkieConfig } from "./config";
import {
  deleteBikeRentalConsent,
  finalizeBikeRentalConsent,
  findRecentBikeRentalConsent,
  findRecentBikeRentalConsentByModel,
  recordBikeRentalConsent,
  waitForInFlightDuplicateRequestId,
} from "./consent";
import { DustjunkieHttpError, DustjunkieResponseError } from "./errors";
import { listBikeInterestForEvent, listBikeInterestForYear } from "./interest";
import type { DustjunkieDeliveryType } from "./pricing";
import {
  type CreateMyBikeReservationInput,
  myBikeReservationSchema,
  submitDustjunkieReservationRequest,
} from "./reservation";
import {
  type DustjunkieReservation,
  findInterestedNotReserved,
  findMemberReservations,
  getCampReservations,
  type InterestedNotReserved,
} from "./reservations";
import { DUSTJUNKIE_WAIVER_CHECKBOXES, DUSTJUNKIE_WAIVER_TEXT, dustjunkieWaiverVersion } from "./waiver";

/**
 * Route-facing DustJunkie bike-rental operations (PLA-1180). `services/api`
 * routes are thin adapters over these.
 *
 * Every function resolves the camp's config from the given `orgId` alone and
 * fails closed with `DustjunkieNotEnabledError` when there is none. Vendor
 * failures surface as `DustjunkieError` subclasses (routes map them to 502);
 * DB failures stay plain errors (500). DustJunkie remains the system of record
 * for the reservation itself; `submitMemberBikeRentalRequest` persists only a
 * consent-audit row after a successful vendor call (ADR-091, PLA-1205).
 */

// Members always request camp delivery — the only supported option (Waffles parity).
const MEMBER_DELIVERY: DustjunkieDeliveryType = "camp_delivery";

/** The camp's bookable DustJunkie catalog for a delivery mode. */
export async function getBikeRentalCatalog(
  orgId: string,
  delivery: DustjunkieDeliveryType = MEMBER_DELIVERY,
): Promise<BikeCatalogItem[]> {
  const config = await requireDustjunkieConfig(orgId);
  return getDustjunkieCatalog(config, delivery);
}

/**
 * Which reservations to return.
 * - `camp`: every renter for the camp. Only for admins.
 * - `member`: only the reservations whose renter email matches the member's.
 *   The member's email is their profile email, else `fallbackEmail`. Pass
 *   `fallbackEmail` (the member token's auth email) ONLY when `profileId` is the
 *   acting member, never when an admin looks up someone else.
 */
export type BikeRentalReservationScope =
  | { scope: "camp" }
  | { scope: "member"; profileId: string; fallbackEmail?: string | null };

/**
 * The camp's DustJunkie reservations, newest first. For a member scope the
 * email filter runs here, so other renters' rows never leave this function.
 * Throws `NotFoundError` when the member is not in this camp.
 */
export async function listBikeRentalReservations(
  orgId: string,
  target: BikeRentalReservationScope,
): Promise<DustjunkieReservation[]> {
  const config = await requireDustjunkieConfig(orgId);
  if (target.scope === "camp") return getCampReservations(config);

  const profile = await getProfileById(target.profileId, orgId);
  if (!profile) throw new NotFoundError("Member");
  const email = resolveEmail(profile.email, target.fallbackEmail);
  // No email means no possible match; don't fetch the camp's renters at all.
  if (!email) return [];
  await assertEmailIdentifiesOneMember(orgId, target.profileId, email);
  return findMemberReservations(await getCampReservations(config), email);
}

/**
 * Renter rows are matched to members by email alone, and profile emails are neither
 * unique nor required (ADR-060). If another profile in the camp carries the same
 * address, its renter rows would come back to this member too — someone else's payment,
 * waiver and rental status. Refuse instead of guessing (#1955 review). Runs before the
 * vendor call, so nothing is fetched for an ambiguous identity.
 *
 * The comparison normalizes exactly as `findMemberReservations` does (trim + lowercase).
 * citext covers case but not surrounding whitespace, so a plain `email = ?` would let a
 * profile stored as " member@example.com " slip past while the renter row still matched it.
 */
async function assertEmailIdentifiesOneMember(orgId: string, profileId: string, email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const others = await dbAdmin
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        sql`lower(btrim(${profiles.email}::text)) = ${normalized}`,
        ne(profiles.id, profileId),
      ),
    )
    .limit(1);
  if (others.length > 0) {
    throw new ConflictError(
      "Several camp profiles share this email address, so its bike reservations cannot be attributed to one member",
    );
  }
}

export interface SubmitMemberBikeRentalRequestInput {
  orgId: string;
  /** The acting member's profile id. Members request only for themselves. */
  profileId: string;
  /** The member token's auth email, used when the profile has no email. */
  fallbackEmail: string | null;
  /** Unvalidated request body; validated here with `myBikeReservationSchema`. */
  input: unknown;
}

export interface BikeRentalRequestResult {
  requestId: string | null;
  status: string | null;
  /** True when this was a short-window duplicate (ADR-091) and DustJunkie was not called again. */
  duplicate?: boolean;
}

/**
 * Submit a member's DustJunkie reservation request for camp delivery.
 *
 * Price, bike_type and frame come from the live catalog, never the client.
 * Backfills a blank first/last name on the profile, best-effort.
 *
 * Throws:
 * - `DustjunkieNotEnabledError` — the camp has no active DustJunkie config.
 * - `ValidationError` — invalid input (with `fields`), no email on file, or an
 *   unknown model ("That bike is no longer available to book").
 * - `NotFoundError` — the profile is not in this camp.
 * - `ConflictError` — the model is sold out ("That bike is sold out").
 * - `DustjunkieError` — the catalog fetch or the submit failed at the vendor.
 */

/** Only definite client-side vendor rejections are safe to roll back the dedupe placeholder. */
function shouldReleaseDedupeClaimAfterVendorError(err: unknown): boolean {
  return err instanceof DustjunkieHttpError && err.status >= 400 && err.status < 500;
}

async function duplicateResultFromConsent(
  orgId: string,
  profileId: string,
  bikeModel: string,
  bikeType: string,
  consent: { id: string; dustjunkieRequestId: string | null },
  retrySubmit: () => Promise<BikeRentalRequestResult>,
): Promise<BikeRentalRequestResult> {
  const wait = await waitForInFlightDuplicateRequestId(
    orgId,
    profileId,
    bikeModel,
    bikeType,
    consent.id,
    consent.dustjunkieRequestId,
  );
  if (wait.status === "ready") {
    return { requestId: wait.requestId, status: null, duplicate: true };
  }
  if (wait.status === "released") {
    return retrySubmit();
  }
  if (wait.status === "timeout") {
    throw new ConflictError("Your previous request is still being processed. Please wait a moment and try again.");
  }
  throw new ConflictError("Your previous request is still being processed. Please wait a moment and try again.");
}

export async function submitMemberBikeRentalRequest(
  args: SubmitMemberBikeRentalRequestInput,
): Promise<BikeRentalRequestResult> {
  return submitMemberBikeRentalRequestOnce(args, 0);
}

async function submitMemberBikeRentalRequestOnce(
  { orgId, profileId, fallbackEmail, input }: SubmitMemberBikeRentalRequestInput,
  attempt: number,
): Promise<BikeRentalRequestResult> {
  const retrySubmit = (): Promise<BikeRentalRequestResult> => {
    if (attempt >= 1) {
      throw new ConflictError("Your previous request is still being processed. Please wait a moment and try again.");
    }
    return submitMemberBikeRentalRequestOnce({ orgId, profileId, fallbackEmail, input }, attempt + 1);
  };
  const config = await requireDustjunkieConfig(orgId);

  const parsed = myBikeReservationSchema.safeParse(input);
  if (!parsed.success) {
    const fields = Object.fromEntries(
      Object.entries(z.flattenError(parsed.error).fieldErrors).map(([key, msgs]) => [key, msgs?.[0] ?? "Invalid"]),
    );
    throw new ValidationError("Please fill in the required details", fields);
  }
  const data = parsed.data;

  const profile = await getProfileById(profileId, orgId);
  if (!profile) throw new NotFoundError("Member");
  const email = resolveEmail(profile.email, fallbackEmail);
  if (!email) throw new ValidationError("Your account has no email address on file.");

  // Short-circuit retries before any vendor-dependent work (#1974 review): a
  // catalog outage or sold-out state must not mask an already-recorded consent.
  const earlyDuplicate = await findRecentBikeRentalConsentByModel(orgId, profileId, data.model);
  if (earlyDuplicate) {
    return duplicateResultFromConsent(
      orgId,
      profileId,
      earlyDuplicate.bikeModel,
      earlyDuplicate.bikeType,
      earlyDuplicate,
      retrySubmit,
    );
  }

  const catalog = await getDustjunkieCatalog(config, MEMBER_DELIVERY);
  const item = catalog.find((c) => c.model === data.model);
  if (!item) {
    throw new ValidationError("That bike is no longer available to book", { model: "Unavailable" });
  }

  // Short-window duplicate check (ADR-091) runs inside an advisory-locked
  // transaction (Sentry + Copilot, #1974 review): without the lock, two
  // concurrent submits for the same member + bike could both pass this check
  // before either's consent row was visible, and both would call DustJunkie.
  // `pg_advisory_xact_lock` blocks the second transaction until the first
  // commits, so its check then sees the first's committed row (READ
  // COMMITTED).
  //
  // The lock does NOT stay held across the vendor call (Copilot #1974 review):
  // `dbAdmin`'s pool caps at 3 connections, and DustJunkie can take up to ~12s
  // to respond, so holding a transaction connection open that long per
  // concurrent submit could exhaust the pool and starve unrelated requests
  // app-wide. Instead, this short transaction CLAIMS the dedupe slot by
  // inserting the consent row itself (with a null `dustjunkieRequestId`)
  // before the lock is released -- the row's existence, not the lock, is what
  // a concurrent submit's duplicate check sees. The vendor call and the
  // row's finalization happen after this transaction has already committed.
  //
  // The check runs BEFORE the sold-out rejection (Copilot #1974 review): a
  // retry of an already-successful submission can be the very thing that
  // consumed the last bike, so checking availability first would 409 the
  // retry instead of returning `duplicate: true`.
  const claim = await dbAdmin.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bike-rental-consent:${orgId}:${profileId}`}))`);

    const existing = await findRecentBikeRentalConsent(orgId, profileId, item.model, item.bikeType, tx);
    if (existing) {
      return { type: "duplicate" as const, existing };
    }

    if (item.ready <= 0) {
      return { type: "sold_out" as const };
    }

    const id = await recordBikeRentalConsent(
      {
        orgId,
        profileId,
        dustjunkieRequestId: null,
        waiverVersion: dustjunkieWaiverVersion(),
        waiverText: DUSTJUNKIE_WAIVER_TEXT,
        agreementCheckboxes: Object.fromEntries(
          DUSTJUNKIE_WAIVER_CHECKBOXES.map((label) => [label, data.agreementConfirmed]),
        ),
        bikeModel: item.model,
        bikeType: item.bikeType,
      },
      tx,
    );
    return { type: "claimed" as const, id };
  });

  if (claim.type === "duplicate") {
    return duplicateResultFromConsent(orgId, profileId, item.model, item.bikeType, claim.existing, retrySubmit);
  }
  if (claim.type === "sold_out") {
    throw new ConflictError("That bike is sold out");
  }

  let result: { requestId?: string; status?: string };
  try {
    result = await submitDustjunkieReservationRequest(config, {
      email,
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone,
      billing: {
        street: data.billingStreet,
        city: data.billingCity,
        state: data.billingState,
        postalCode: data.billingPostalCode,
        country: data.billingCountry,
      },
      bikeType: item.bikeType,
      displayName: item.model,
      framePreference: item.framePreference,
      delivery: MEMBER_DELIVERY,
      agreementConfirmed: data.agreementConfirmed,
    });
  } catch (err) {
    // Side-effecting vendor writes can fail after DustJunkie already accepted the
    // request (timeout/network/5xx). Only release the dedupe placeholder on a
    // definite client rejection (#1974 review).
    if (shouldReleaseDedupeClaimAfterVendorError(err)) {
      await deleteBikeRentalConsent(claim.id).catch((cleanupErr) => {
        logError(new Error("DustJunkie request: failed to release dedupe claim after a vendor error"), {
          action: "submitMemberBikeRentalRequest",
          extra: { orgId, errorClass: cleanupErr instanceof Error ? cleanupErr.name : typeof cleanupErr },
        });
      });
    }
    throw err;
  }

  // DustJunkie is the system of record and there is no way to roll back a real
  // reservation, so the vendor call happens first. Finalizing the consent row
  // and backfilling the profile name are both best-effort and independent of
  // each other: one failing must never block the other, or turn this success
  // into a user-facing failure (ADR-091, #1974 review).
  const requestId = result.requestId;
  if (!requestId) {
    const err = new DustjunkieResponseError("DustJunkie returned a reservation response without a request id");
    await deleteBikeRentalConsent(claim.id).catch((cleanupErr) => {
      logError(new Error("DustJunkie request: failed to release dedupe claim after a vendor error"), {
        action: "submitMemberBikeRentalRequest",
        extra: { orgId, errorClass: cleanupErr instanceof Error ? cleanupErr.name : typeof cleanupErr },
      });
    });
    throw err;
  }

  await finalizeConsentAndBackfill({
    orgId,
    profileId,
    profile,
    data,
    consentId: claim.id,
    requestId,
  });

  return { requestId, status: result.status ?? null };
}

interface FinalizeConsentAndBackfillInput {
  orgId: string;
  profileId: string;
  profile: { firstName: string; lastName: string };
  data: CreateMyBikeReservationInput;
  consentId: string;
  requestId: string;
}

async function finalizeBikeRentalConsentWithRetry(consentId: string, requestId: string): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await finalizeBikeRentalConsent(consentId, requestId);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function finalizeConsentAndBackfill({
  orgId,
  profileId,
  profile,
  data,
  consentId,
  requestId,
}: FinalizeConsentAndBackfillInput): Promise<void> {
  // ADR-091: both writes are best-effort after a successful vendor call. They
  // run in separate try/catch blocks so a profile backfill failure cannot roll
  // back consent finalization (#1974 review).
  try {
    await finalizeBikeRentalConsentWithRetry(consentId, requestId);
  } catch (err) {
    logError(new Error("DustJunkie request: finalizing the consent record failed"), {
      action: "submitMemberBikeRentalRequest.finalizeConsentAndBackfill",
      extra: { orgId, errorClass: err instanceof Error ? err.name : typeof err },
    });
  }

  try {
    await backfillMissingName(orgId, profileId, profile, data);
  } catch (err) {
    logError(new Error("DustJunkie request: profile name backfill failed"), {
      action: "submitMemberBikeRentalRequest.finalizeConsentAndBackfill",
      extra: { orgId, errorClass: err instanceof Error ? err.name : typeof err },
    });
  }
}

export interface InterestedNotReservedResult {
  year: number;
  /** The canonical event the list is for; null on the annual path. */
  eventId: string | null;
  items: InterestedNotReserved[];
}

/** Which members to read interest for. The caller resolves it (ADR-132); this never reads the clock. */
export type BikeInterestScope = { kind: "event"; eventId: string; year: number } | { kind: "annual"; year: number };

/**
 * Members who want a bike but have no DustJunkie reservation, for one event or
 * one camp year. Throws if EITHER source fails: a missing reservation list would
 * flag everyone, and a missing interest list would show a false all-clear.
 *
 * DustJunkie reservations are fetched camp-wide, not per event, so matching is
 * always against the camp's full reservation list.
 */
export async function listInterestedNotReserved(
  orgId: string,
  scope: BikeInterestScope,
): Promise<InterestedNotReservedResult> {
  const config = await requireDustjunkieConfig(orgId);
  const [interestRows, reservations] = await Promise.all([
    scope.kind === "event"
      ? listBikeInterestForEvent(orgId, scope.eventId, scope.year)
      : listBikeInterestForYear(orgId, scope.year),
    getCampReservations(config),
  ]);
  return {
    year: scope.year,
    eventId: scope.kind === "event" ? scope.eventId : null,
    items: findInterestedNotReserved(interestRows, reservations),
  };
}

const resolveEmail = (profileEmail: string | null, fallbackEmail: string | null | undefined): string | null =>
  profileEmail?.trim() || fallbackEmail?.trim() || null;

/**
 * Fill ONLY blank name fields with what the member just entered, so an existing
 * name is never overwritten. PlayaOS names are NOT NULL default "", so blank is
 * the empty (or whitespace) string. Best-effort after a successful vendor call;
 * failures are caught by `finalizeConsentAndBackfill` and never block the request.
 */
async function backfillMissingName(
  orgId: string,
  profileId: string,
  profile: { firstName: string; lastName: string },
  data: CreateMyBikeReservationInput,
): Promise<void> {
  const patch: { firstName?: string; lastName?: string } = {};
  if (!profile.firstName.trim()) patch.firstName = data.firstName;
  if (!profile.lastName.trim()) patch.lastName = data.lastName;
  if (Object.keys(patch).length === 0) return;

  await dbAdmin
    .update(profiles)
    .set({ ...patch, updatedAt: new Date().toISOString() })
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
}
