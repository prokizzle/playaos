import { BrevoClient } from "@getbrevo/brevo";
import { logError } from "@playa-os/portal-infra/errors/logger";

import type { Destination } from "../types";

/**
 * Maps identify traits to Brevo contact attributes (UPPER_CASE convention).
 * Brevo requires attribute names to match those created in the account.
 */
function toBrevoAttributes(traits: Record<string, unknown>): Record<string, string | number | boolean> {
  const attrs: Record<string, string | number | boolean> = {};

  const map: Record<string, string> = {
    hasPaidBaseDues: "HAS_PAID_BASE_DUES",
    hasPaidRvDues: "HAS_PAID_RV_DUES",
    ownsRvShelter: "OWNS_RV_SHELTER",
    shelterType: "SHELTER_TYPE",
    status: "STATUS",
    role: "ROLE",
    isAttendingThisYear: "IS_ATTENDING_THIS_YEAR",
    hasLoggedIn: "HAS_LOGGED_IN",
    ticketStatus: "TICKET_STATUS",
    isBuildWeek: "IS_BUILD_WEEK",
    attendingSummerCamp: "ATTENDING_SUMMER_CAMP",
    hasUnsignedDocuments: "HAS_UNSIGNED_DOCUMENTS",
  };

  for (const [traitKey, attrKey] of Object.entries(map)) {
    const val = traits[traitKey];
    if (val != null && (typeof val === "string" || typeof val === "number" || typeof val === "boolean")) {
      attrs[attrKey] = val;
    }
  }

  return attrs;
}

type BrevoEventValue = string | number | boolean | Record<string, unknown> | unknown[];

function toBrevoEventProperties(input: Record<string, unknown>): Record<string, BrevoEventValue> {
  const out: Record<string, BrevoEventValue> = {};
  for (const [key, value] of Object.entries(input)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      Array.isArray(value) ||
      (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype)
    ) {
      out[key] = value as BrevoEventValue;
    }
  }
  return out;
}

let _client: BrevoClient | null = null;
function getBrevo(): BrevoClient {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error("BREVO_API_KEY is not set");
  if (!_client) _client = new BrevoClient({ apiKey });
  return _client;
}

/**
 * Fire a Brevo event to trigger an automation workflow on a contact.
 * Uses the Events API (POST /v3/events) with the standard BREVO_API_KEY.
 * Fire-and-forget — errors are logged but never thrown.
 */
export function sendBrevoEvent(email: string, eventName: string, eventProperties?: Record<string, unknown>): void {
  if (!process.env.BREVO_API_KEY) return;

  getBrevo()
    .event.createEvent({
      event_name: eventName,
      identifiers: { email_id: email },
      ...(eventProperties ? { event_properties: toBrevoEventProperties(eventProperties) } : {}),
    })
    .catch((err: unknown) => {
      logError(err, { action: "analytics.brevo.sendEvent", extra: { email, eventName } });
    });
}

export const brevoDestination: Destination = {
  name: "brevo",

  async identify(userId: string, traits: Record<string, unknown>) {
    if (!process.env.BREVO_API_KEY) return;
    const brevo = getBrevo();

    const email = traits.email as string | undefined;
    if (!email) return;

    const attributes = {
      FNAME: (traits.firstName as string) ?? "",
      LNAME: (traits.lastName as string) ?? "",
      EXT_ID: userId,
      ...toBrevoAttributes(traits),
    };

    try {
      await brevo.contacts.createContact({
        email,
        attributes,
        updateEnabled: true,
      });
    } catch (err) {
      logError(err, { action: "analytics.brevo.identify", extra: { email, userId } });
    }
  },
};
