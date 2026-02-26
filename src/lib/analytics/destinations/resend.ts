import { enqueueResend, getResend } from "@/lib/email/resend-client";
import { logError } from "@/lib/errors/logger";

import type { Destination } from "../types";

/**
 * Maps identify traits to Resend contact properties.
 * Only includes properties that are present in the traits object.
 */
function toResendProperties(traits: Record<string, unknown>): Record<string, string> {
  const props: Record<string, string> = {};

  const map: Record<string, string> = {
    hasPaidBaseDues: "has_paid_base_dues",
    hasPaidRvDues: "has_paid_rv_dues",
    ownsRvShelter: "owns_rv_shelter",
    shelterType: "shelter_type",
    status: "member_status",
    role: "role",
    isAttendingThisYear: "is_attending",
    hasLoggedIn: "has_logged_in",
    ticketStatus: "ticket_status",
    isBuildWeek: "is_build_week",
    attendingSummerCamp: "attending_summer_camp",
    hasUnsignedDocuments: "has_unsigned_documents",
  };

  for (const [traitKey, propKey] of Object.entries(map)) {
    if (traitKey in traits && traits[traitKey] != null) {
      props[propKey] = String(traits[traitKey]);
    }
  }

  return props;
}

export const resendDestination: Destination = {
  name: "resend",

  async identify(_userId: string, traits: Record<string, unknown>) {
    if (!process.env.RESEND_API_KEY) return;
    const resend = getResend();

    const email = traits.email as string | undefined;
    if (!email) return;

    const firstName = (traits.firstName as string) ?? "";
    const lastName = (traits.lastName as string) ?? "";
    const properties = toResendProperties(traits);

    // Update-or-create: try update first, fall back to create only for "not found"
    const { error: updateError } = await enqueueResend(() =>
      resend.contacts.update({
        id: email,
        firstName,
        lastName,
        properties,
      }),
    );

    if (updateError) {
      const isNotFound = updateError.message?.toLowerCase().includes("not found");
      if (!isNotFound) {
        logError(updateError.message, {
          action: "analytics.resend.identify.update",
          extra: { email },
        });
        return;
      }

      const { error: createError } = await enqueueResend(() =>
        resend.contacts.create({
          email,
          firstName,
          lastName,
          properties,
        }),
      );

      if (createError) {
        logError(createError.message, {
          action: "analytics.resend.identify.create",
          extra: { email },
        });
      }
    }
  },

  // No track() — Resend is not an event analytics tool
};
