import { logError } from "@playa-os/portal-infra/errors/logger";

import { getCampBranding } from "../config/camp";
import { sendPlatformEmail } from "./send-platform-email";
import { SupportRequestEmail } from "./templates/support-request";

/**
 * Deliver a public support request to the platform's support inbox (PLA-492).
 *
 * The caller passes plain fields, not a React element, on purpose. Root `src/` cannot import
 * this package's `.tsx` templates at all: its tsconfig has no `paths` mapping for
 * `@playa-os/*` (unlike `apps/portal`, which maps each package to its source), so it resolves
 * through the package `exports` map — where the `./email/*` pattern greedily matches
 * `email/templates/support-request` and resolves to a `.ts` file that does not exist. Keeping the
 * template on this side of the boundary sidesteps that, and is better encapsulation regardless:
 * the caller should not have to know which template renders its request.
 */
export interface SupportRequestInput {
  name: string;
  email: string;
  subject: string;
  message: string;
}

/**
 * `getCampBranding()` falls back to `info@example.com` when CONTACT_EMAIL is unset. Delivering
 * there would "succeed" — the visitor is told we got their message, and it goes to a domain we
 * do not own. Refuse instead, so a misconfigured deploy is a visible failure rather than a
 * silent hole.
 */
const PLACEHOLDER_CONTACT_EMAIL = "info@example.com";

/**
 * The support address, or null when it is unconfigured.
 *
 * Exported so the page and the sender share ONE definition of "configured". They were briefly
 * out of step: the sender refused the placeholder while the page still rendered a
 * `mailto:info@example.com` link, which sends a visitor's mail to a domain we do not own.
 */
export function getSupportContactEmail(): string | null {
  const to = getCampBranding().contactEmail;
  return !to || to === PLACEHOLDER_CONTACT_EMAIL ? null : to;
}

export async function sendSupportRequestEmail(
  input: SupportRequestInput,
): Promise<{ success: true } | { success: false; error: string }> {
  const to = getSupportContactEmail();

  if (!to) {
    logError(new Error("CONTACT_EMAIL is unset — refusing to send a support request to the placeholder"), {
      action: "sendSupportRequestEmail.misconfigured",
    });
    return { success: false, error: "Support is temporarily unavailable. Please try again later." };
  }

  return sendPlatformEmail({
    to,
    subject: `[Support] ${input.subject}`,
    react: SupportRequestEmail(input),
    // A reply from the support inbox goes to the requester, never back to ourselves.
    replyTo: input.email,
    context: "support-request",
  });
}
