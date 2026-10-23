import type { BikeInterestRow } from "@/lib/queries/bike-interest";

import { type FetchDustjunkieOptions, fetchDustjunkieReservations } from "./client";
import type { DustjunkieRenter } from "./schemas";

/** A normalized DustJunkie reservation for admin display. */
export interface DustjunkieReservation {
  id: string;
  name: string;
  email: string | null;
  reservationType: string | null;
  /** Human bike description parsed out of the free-text notes, if present. */
  bikeSummary: string | null;
  paymentAmount: number | null;
  paymentStatus: string | null;
  rentalStatus: string | null;
  waiverStatus: string | null;
  depositStatus: string | null;
  deliveryType: string | null;
  reservedAt: string | null;
}

/** A member who said they want a bike rental but has no DustJunkie reservation. */
export interface InterestedNotReserved {
  userId: string;
  name: string | null;
  email: string | null;
  bikeTypePreference: string | null;
  arrivalDate: string | null;
  /** True when the member has no email on file, so a reservation match is impossible. */
  unmatchable: boolean;
}

const fullName = (r: DustjunkieRenter): string => {
  const name = [r.first_name, r.last_name].filter(Boolean).join(" ").trim();
  return name || r.email?.trim() || "Unknown";
};

/**
 * DustJunkie stores the bike(s) inside a free-text `notes` blob shaped like
 * "…Bike: <description> — Camp Group: …". Extract just the bike description.
 */
export const parseBikeSummary = (notes: string | null | undefined): string | null => {
  if (!notes) return null;
  // Tolerate em-dash, en-dash, or hyphen between the bike and the "Camp Group"
  // tail — the upstream format isn't ours to control.
  const match = notes.match(/Bike:\s*(.+?)\s+[–—-]\s+Camp Group/i);
  return match?.[1]?.trim() || null;
};

export const toReservation = (r: DustjunkieRenter): DustjunkieReservation => ({
  id: r.id,
  name: fullName(r),
  email: r.email?.trim() || null,
  reservationType: r.reservation_type ?? null,
  bikeSummary: parseBikeSummary(r.notes),
  paymentAmount: r.payment_amount ?? null,
  paymentStatus: r.payment_status ?? null,
  rentalStatus: r.rental_status ?? null,
  waiverStatus: r.waiver_status ?? null,
  depositStatus: r.security_deposit_status ?? null,
  deliveryType: r.delivery_type ?? null,
  reservedAt: r.created_date ?? null,
});

/** Set of lowercased reservation emails for membership lookups. */
export const reservationEmailSet = (reservations: DustjunkieReservation[]): Set<string> =>
  new Set(reservations.map((r) => r.email?.trim().toLowerCase()).filter((e): e is string => !!e));

/** A single member's own DustJunkie reservation(s), matched by email (case-insensitive). */
export const findMemberReservations = (
  reservations: DustjunkieReservation[],
  email: string | null | undefined,
): DustjunkieReservation[] => {
  const target = email?.trim().toLowerCase();
  if (!target) return [];
  return reservations.filter((r) => r.email?.trim().toLowerCase() === target);
};

/**
 * Members who want a bike (wants_bike_rental === true) but are not in the
 * DustJunkie reservation list. Matched by email (case-insensitive). Members with
 * no email can't be matched and are flagged `unmatchable` so the admin can chase
 * them down manually.
 */
export const findInterestedNotReserved = (
  interestRows: BikeInterestRow[],
  reservations: DustjunkieReservation[],
): InterestedNotReserved[] => {
  const reserved = reservationEmailSet(reservations);
  return interestRows
    .filter((row) => row.wants_bike_rental === true)
    .filter((row) => {
      // Whitespace-only emails collapse to empty → treat as no match.
      const email = row.profiles?.email?.trim().toLowerCase() || null;
      return !email || !reserved.has(email);
    })
    .map((row) => {
      const email = row.profiles?.email?.trim() || null;
      return {
        userId: row.user_id,
        name: row.profiles?.name ?? null,
        email,
        bikeTypePreference: row.bike_type_preference,
        arrivalDate: row.arrival_date,
        unmatchable: !email,
      };
    });
};

/** Fetch + normalize the camp's DustJunkie reservations, newest first. */
export const getCampReservations = async (options?: FetchDustjunkieOptions): Promise<DustjunkieReservation[]> => {
  const renters = await fetchDustjunkieReservations(options);
  // Newest first; tie-break on id so identical/missing timestamps stay deterministic.
  return renters
    .map(toReservation)
    .sort((a, b) => (b.reservedAt ?? "").localeCompare(a.reservedAt ?? "") || a.id.localeCompare(b.id));
};
