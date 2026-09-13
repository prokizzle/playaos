import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { getActiveCampYear } from "../queries/active-year";
import { getProfileById } from "../queries/profiles";
import { type BikeCatalogItem, getDustjunkieCatalog } from "./bikes";
import { requireDustjunkieConfig } from "./config";
import { listBikeInterestForYear } from "./interest";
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

/**
 * Route-facing DustJunkie bike-rental operations (PLA-1180). `services/api`
 * routes are thin adapters over these.
 *
 * Every function resolves the camp's config from the given `orgId` alone and
 * fails closed with `DustjunkieNotEnabledError` when there is none. Vendor
 * failures surface as `DustjunkieError` subclasses (routes map them to 502);
 * DB failures stay plain errors (500). Nothing here persists a request or
 * waiver consent — DustJunkie is the system of record.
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
export async function submitMemberBikeRentalRequest({
  orgId,
  profileId,
  fallbackEmail,
  input,
}: SubmitMemberBikeRentalRequestInput): Promise<BikeRentalRequestResult> {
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

  await backfillMissingName(orgId, profileId, profile, data);

  const catalog = await getDustjunkieCatalog(config, MEMBER_DELIVERY);
  const item = catalog.find((c) => c.model === data.model);
  if (!item) {
    throw new ValidationError("That bike is no longer available to book", { model: "Unavailable" });
  }
  if (item.ready <= 0) {
    throw new ConflictError("That bike is sold out");
  }

  const result = await submitDustjunkieReservationRequest(config, {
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
  return { requestId: result.requestId ?? null, status: result.status ?? null };
}

export interface InterestedNotReservedResult {
  year: number;
  items: InterestedNotReserved[];
}

/**
 * Members who want a bike but have no DustJunkie reservation, for the camp's
 * active year. Throws if EITHER source fails: a missing reservation list would
 * flag everyone, and a missing interest list would show a false all-clear.
 *
 * The year is `getActiveCampYear(orgId)`, which falls back to the current
 * calendar year when the camp has no active camp year.
 */
export async function listInterestedNotReserved(orgId: string): Promise<InterestedNotReservedResult> {
  const config = await requireDustjunkieConfig(orgId);
  const year = await getActiveCampYear(orgId);
  const [interestRows, reservations] = await Promise.all([
    listBikeInterestForYear(orgId, year),
    getCampReservations(config),
  ]);
  return { year, items: findInterestedNotReserved(interestRows, reservations) };
}

const resolveEmail = (profileEmail: string | null, fallbackEmail: string | null | undefined): string | null =>
  profileEmail?.trim() || fallbackEmail?.trim() || null;

/**
 * Fill ONLY blank name fields with what the member just entered, so an existing
 * name is never overwritten. PlayaOS names are NOT NULL default "", so blank is
 * the empty (or whitespace) string. Never blocks the request.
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

  try {
    await dbAdmin
      .update(profiles)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
  } catch (err) {
    // A Drizzle query error's message carries the bound params (the name), so
    // log a fixed message and the error class only.
    logError(new Error("DustJunkie request: profile name backfill failed"), {
      action: "submitMemberBikeRentalRequest.backfillName",
      extra: { orgId, errorClass: err instanceof Error ? err.name : typeof err },
    });
  }
}
