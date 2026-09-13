import { type FetchDustjunkieOptions, fetchDustjunkieReservations } from "./client";
import type { DustjunkieRenter } from "./schemas";

/** A normalized DustJunkie reservation for display. */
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

/** The profile fields a bike-interest row carries for reservation matching. */
export interface BikeInterestProfile {
  name: string | null;
  email: string | null;
}

/**
 * One member's bike-interest answers for a camp year — only the fields
 * `findInterestedNotReserved` reads (a `member_camp_years` row joined to its
 * profile).
 */
export interface BikeInterestRow {
  userId: string;
  wantsBikeRental: boolean | null;
  bikeTypePreference: string | null;
  arrivalDate: string | null;
  profiles: BikeInterestProfile | null;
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
 * Members who want a bike (wantsBikeRental === true) but are not in the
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
    .filter((row) => row.wantsBikeRental === true)
    .filter((row) => {
      // Whitespace-only emails collapse to empty → treat as no match.
      const email = row.profiles?.email?.trim().toLowerCase() || null;
      return !email || !reserved.has(email);
    })
    .map((row) => {
      const email = row.profiles?.email?.trim() || null;
      return {
        userId: row.userId,
        name: row.profiles?.name ?? null,
        email,
        bikeTypePreference: row.bikeTypePreference,
        arrivalDate: row.arrivalDate,
        unmatchable: !email,
      };
    });
};

/**
 * Milliseconds for a vendor timestamp, or -Infinity when it is missing or unparseable, so
 * those rows sort last. Compared as times, not strings: `created_date` is ISO-8601 today,
 * but the vendor's format is not ours to control, and a lexicographic sort would silently
 * misorder any other format (#1955 review).
 */
const reservedTime = (reservedAt: string | null): number => {
  const time = reservedAt ? Date.parse(reservedAt) : Number.NaN;
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
};

/** Fetch + normalize the camp's DustJunkie reservations, newest first. */
export const getCampReservations = async (config: FetchDustjunkieOptions): Promise<DustjunkieReservation[]> => {
  const renters = await fetchDustjunkieReservations(config);
  // Newest first; tie-break on id so identical/missing timestamps stay deterministic.
  // (-Infinity minus -Infinity is NaN, which is falsy, so two undated rows fall to the id.)
  return renters
    .map(toReservation)
    .sort((a, b) => reservedTime(b.reservedAt) - reservedTime(a.reservedAt) || a.id.localeCompare(b.id));
};
