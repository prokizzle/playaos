import { z } from "zod";

import type { DustjunkieFramePreference } from "./bikes";
import { postDustjunkieFunction } from "./client";
import { DustjunkieResponseError } from "./errors";
import type { DustjunkieDeliveryType } from "./pricing";
import { dustjunkieWaiverVersion } from "./waiver";

/**
 * DustJunkie retired the hosted `create-checkout` function (it now returns 403);
 * their booking app posts to `submit-reservation-request` instead. That endpoint
 * is a REQUEST, not a checkout: it returns no payment URL — DustJunkie reviews
 * the request and contacts the renter to confirm availability and finalize
 * payment. This module mirrors that call so a member can submit the same
 * request DustJunkie's own page does.
 *
 * The renter must accept DustJunkie's rental agreement + liability waiver (see
 * {@link ./waiver.ts}); we send `agreement_checkboxes_confirmed`/`waiver_*` to
 * record that consent. No price fields are sent — DustJunkie derives the amount.
 */

/** Phone must contain at least this many digits — mirrors DustJunkie's validator. */
const MIN_PHONE_DIGITS = 10;

const digitsOf = (value: string): string => value.replace(/\D/g, "");

/**
 * Member self-serve "Request a bike" input — what the booking form collects and
 * the server validates. Email comes from the member's profile/session;
 * price/bike_type/frame are resolved server-side from the live catalog, never
 * trusted from the client. All three waiver boxes must be checked
 * (`agreementConfirmed` literal true).
 */
export const myBikeReservationSchema = z.object({
  model: z.string().trim().min(1).max(200),
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: z.string().trim().min(1, "Last name is required").max(100),
  phone: z
    .string()
    .trim()
    .min(1, "Phone is required")
    .max(30)
    .refine((v) => digitsOf(v).length >= MIN_PHONE_DIGITS, "Enter a valid phone number"),
  billingStreet: z.string().trim().min(1, "Billing street is required").max(200),
  billingCity: z.string().trim().min(1, "Billing city is required").max(100),
  billingState: z.string().trim().min(1, "Billing state / province is required").max(100),
  billingPostalCode: z.string().trim().min(1, "Billing ZIP / postal code is required").max(20),
  billingCountry: z.string().trim().min(1, "Billing country is required").max(100),
  agreementConfirmed: z.literal(true, { error: "You must accept the rental agreement and waiver" }),
});

export type CreateMyBikeReservationInput = z.infer<typeof myBikeReservationSchema>;

/** The camp's DustJunkie identity used when submitting a request. No defaults. */
export interface DustjunkieReservationConfig {
  appId: string;
  /**
   * DustJunkie resolves the camp from this name (its own booking page sends the
   * camp's `camp_name`). Must match exactly so a new reservation associates with
   * the camp and appears in its reservations.
   */
  campName: string;
  /** Label that identifies the camp's submissions in DustJunkie. */
  sourcePage: string;
}

export interface BillingAddress {
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

/** Server-resolved input for a single-bike reservation request. */
export interface CreateReservationRequestInput {
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  billing: BillingAddress;
  /** Bike's bike_type — drives DustJunkie's deposit/price resolution. */
  bikeType: string;
  /** Customer-facing model name shown on the reservation. */
  displayName: string;
  framePreference: DustjunkieFramePreference;
  delivery: DustjunkieDeliveryType;
  /** Only sent for camp delivery; defaults to the configured camp name when omitted. */
  campName?: string | null;
  notes?: string | null;
  /** Member's accepted-agreement flag — must be true to submit. */
  agreementConfirmed: boolean;
}

export interface DustjunkieReservationRequest {
  requestId?: string;
  status?: string;
}

// DustJunkie's booking page maps camp delivery → "camp_transport", in-camp
// pickup → "pickup"; camp_name is only meaningful for camp transport.
const fulfillmentOptionFor = (delivery: DustjunkieDeliveryType): "camp_transport" | "pickup" =>
  delivery === "camp_delivery" ? "camp_transport" : "pickup";

// DustJunkie returns `{ request: {...} }` on success. `request` is REQUIRED: a
// 200 body without it (bare `{}` or an error envelope) is not a submission and
// must throw rather than return `{ requestId: undefined }` as false success.
// Extra keys inside `request` are simply ignored (Zod strips unknowns by default).
const reservationResponseSchema = z.object({
  request: z.object({ id: z.string().optional(), status: z.string().optional() }),
});

/**
 * Submit a single-bike reservation request to the camp's DustJunkie app and
 * return the created request's id/status. Creates a PENDING reservation request
 * on DustJunkie's side; they contact the renter to confirm availability and
 * finalize payment. Throws a `DustjunkieError` on network/HTTP/parse failure.
 */
export async function submitDustjunkieReservationRequest(
  config: DustjunkieReservationConfig,
  input: CreateReservationRequestInput,
): Promise<DustjunkieReservationRequest> {
  const isCampTransport = input.delivery === "camp_delivery";

  const payload = {
    first_name: input.firstName,
    last_name: input.lastName,
    email: input.email,
    phone: input.phone,
    billing_street: input.billing.street,
    billing_city: input.billing.city,
    billing_state: input.billing.state,
    billing_postal_code: input.billing.postalCode,
    billing_country: input.billing.country,
    fulfillment_option: fulfillmentOptionFor(input.delivery),
    // Always present to match DustJunkie's payload: the camp name for camp
    // transport (they resolve the camp from it), or null for in-camp pickup.
    camp_name: isCampTransport ? (input.campName ?? config.campName) : null,
    bike_selections: [
      {
        bike_type: input.bikeType,
        display_name: input.displayName,
        frame_preference: input.framePreference,
        quantity: 1,
      },
    ],
    total_quantity: 1,
    notes: input.notes?.trim() || null,
    waiver_signed: input.agreementConfirmed === true,
    waiver_version: dustjunkieWaiverVersion(),
    agreement_checkboxes_confirmed: input.agreementConfirmed === true,
    source_page: config.sourcePage,
  };

  const raw = await postDustjunkieFunction("submit-reservation-request", payload, { appId: config.appId });
  // safeParse so a malformed-but-200 vendor body becomes a clear integration
  // error rather than an opaque throw.
  const parsed = reservationResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DustjunkieResponseError("DustJunkie returned an unexpected reservation response");
  }
  return { requestId: parsed.data.request.id, status: parsed.data.request.status };
}
