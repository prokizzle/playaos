import { BrevoClient } from "@getbrevo/brevo";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { isDemoMode } from "../../demo-mode";
import type { Destination } from "../types";
import { toBrevoAttributes, toBrevoEventProperties } from "./brevo-payloads";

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
  if (isDemoMode() || !process.env.BREVO_API_KEY) return;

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
    if (isDemoMode() || !process.env.BREVO_API_KEY) return;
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
