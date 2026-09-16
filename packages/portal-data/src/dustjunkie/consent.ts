import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { bikeRentalConsents } from "@playa-os/db/schema";
import { and, desc, eq, gte } from "drizzle-orm";

import { createHash } from "node:crypto";

/**
 * Consent-audit trail for DustJunkie bike-rental requests (ADR-091, PLA-1205,
 * amends ADR-088 §7). Records ONLY that a request was made and what was
 * consented to -- never the full request, and never phone or billing address.
 * DustJunkie remains the system of record.
 */

/** Short window a duplicate submit is treated as a retry rather than a new request. */
const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;

/** Poll budget when a duplicate row exists but the vendor id is not finalized yet. */
const IN_FLIGHT_POLL_INTERVAL_MS = 250;
const IN_FLIGHT_WAIT_MS = 15_000;

export type InFlightDuplicateWaitResult =
  | { status: "ready"; requestId: string }
  | { status: "released" }
  | { status: "timeout" };

/**
 * When a concurrent submit sees a placeholder consent row (`dustjunkieRequestId`
 * is null), wait for the in-flight vendor call to finalize instead of returning
 * `{ duplicate: true, requestId: null }` (#1974 review).
 */
export async function waitForInFlightDuplicateRequestId(
  orgId: string,
  profileId: string,
  bikeModel: string,
  bikeType: string,
  consentId: string,
  initialRequestId: string | null,
): Promise<InFlightDuplicateWaitResult> {
  if (initialRequestId) {
    return { status: "ready", requestId: initialRequestId };
  }

  const deadline = Date.now() + IN_FLIGHT_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_POLL_INTERVAL_MS));
    const row = await findRecentBikeRentalConsent(orgId, profileId, bikeModel, bikeType);
    if (!row || row.id !== consentId) {
      return { status: "released" };
    }
    if (row.dustjunkieRequestId) {
      return { status: "ready", requestId: row.dustjunkieRequestId };
    }
  }

  return { status: "timeout" };
}

export interface BikeRentalConsentRecord {
  id: string;
  dustjunkieRequestId: string | null;
  waiverVersion: string;
  bikeModel: string;
  bikeType: string;
  createdAt: string;
}

export interface RecordBikeRentalConsentInput {
  orgId: string;
  profileId: string;
  dustjunkieRequestId: string | null;
  waiverVersion: string;
  waiverText: string;
  agreementCheckboxes: Record<string, boolean> | string[];
  bikeModel: string;
  bikeType: string;
}

/** sha256 of the waiver text shown at submit time, to verify later which version the member saw. */
export function hashWaiverText(waiverText: string): string {
  return createHash("sha256").update(waiverText, "utf8").digest("hex");
}

/**
 * The most recent consent row for this member + bike within the duplicate window,
 * if any. Used to short-circuit a repeated submit instead of calling DustJunkie again.
 *
 * Pass `tx` when called inside `submitMemberBikeRentalRequest`'s advisory-locked
 * transaction (PLA-1205 race-condition fix, #1974 review) -- the lock only
 * serializes concurrent submits if this check runs on the SAME transaction that
 * holds it; a plain `dbAdmin` read here would run on its own connection and could
 * still race the write.
 */
async function selectRecentBikeRentalConsent(
  tx: Tx | typeof dbAdmin,
  orgId: string,
  profileId: string,
  bikeModel: string,
  bikeType?: string,
): Promise<BikeRentalConsentRecord | null> {
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString();
  const rows = await tx
    .select({
      id: bikeRentalConsents.id,
      dustjunkieRequestId: bikeRentalConsents.dustjunkieRequestId,
      waiverVersion: bikeRentalConsents.waiverVersion,
      bikeModel: bikeRentalConsents.bikeModel,
      bikeType: bikeRentalConsents.bikeType,
      createdAt: bikeRentalConsents.createdAt,
    })
    .from(bikeRentalConsents)
    .where(
      and(
        eq(bikeRentalConsents.orgId, orgId),
        eq(bikeRentalConsents.profileId, profileId),
        eq(bikeRentalConsents.bikeModel, bikeModel),
        ...(bikeType ? [eq(bikeRentalConsents.bikeType, bikeType)] : []),
        gte(bikeRentalConsents.createdAt, since),
      ),
    )
    .orderBy(desc(bikeRentalConsents.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function findRecentBikeRentalConsent(
  orgId: string,
  profileId: string,
  bikeModel: string,
  bikeType: string,
  tx: Tx | typeof dbAdmin = dbAdmin,
): Promise<BikeRentalConsentRecord | null> {
  return selectRecentBikeRentalConsent(tx, orgId, profileId, bikeModel, bikeType);
}

/** Model-only lookup for retries before the live catalog resolves bikeType (#1974 review). */
export async function findRecentBikeRentalConsentByModel(
  orgId: string,
  profileId: string,
  bikeModel: string,
  tx: Tx | typeof dbAdmin = dbAdmin,
): Promise<BikeRentalConsentRecord | null> {
  return selectRecentBikeRentalConsent(tx, orgId, profileId, bikeModel);
}

/**
 * Insert the consent-audit row and return its id. Called INSIDE the
 * advisory-locked claim transaction in `submitMemberBikeRentalRequest`, BEFORE
 * the vendor call -- the insert itself is what claims the short-window dedupe
 * slot (#1974 review: the lock must not stay held across the vendor's ~12s
 * response time, so the row that makes a concurrent submit see "duplicate"
 * has to exist before that call, not after). `dustjunkieRequestId` starts
 * `null` and is filled in by `finalizeBikeRentalConsent` once the vendor
 * responds; call `deleteBikeRentalConsent` instead if the vendor call fails,
 * so a legitimate retry isn't blocked by its own failed attempt.
 */
export async function recordBikeRentalConsent(
  input: RecordBikeRentalConsentInput,
  tx: Tx | typeof dbAdmin = dbAdmin,
): Promise<string> {
  const [row] = await tx
    .insert(bikeRentalConsents)
    .values({
      orgId: input.orgId,
      profileId: input.profileId,
      dustjunkieRequestId: input.dustjunkieRequestId,
      waiverVersion: input.waiverVersion,
      waiverTextHash: hashWaiverText(input.waiverText),
      agreementCheckboxes: input.agreementCheckboxes,
      bikeModel: input.bikeModel,
      bikeType: input.bikeType,
    })
    .returning({ id: bikeRentalConsents.id });
  if (!row) {
    throw new Error("bike_rental_consents insert did not return a row");
  }
  return row.id;
}

/** Fill in the DustJunkie request id on the claimed placeholder row after a successful vendor call. */
export async function finalizeBikeRentalConsent(
  id: string,
  dustjunkieRequestId: string | null,
  tx: Tx | typeof dbAdmin = dbAdmin,
): Promise<void> {
  await tx.update(bikeRentalConsents).set({ dustjunkieRequestId }).where(eq(bikeRentalConsents.id, id));
}

/** Remove the claimed placeholder row after a failed vendor call, so the dedupe slot doesn't block a retry. */
export async function deleteBikeRentalConsent(id: string, tx: Tx | typeof dbAdmin = dbAdmin): Promise<void> {
  await tx.delete(bikeRentalConsents).where(eq(bikeRentalConsents.id, id));
}
