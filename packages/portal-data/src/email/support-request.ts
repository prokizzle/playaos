import { z } from "zod";

import { getCampBranding } from "../config/camp";

/**
 * What the public support form accepts (PLA-492). Shared by the marketing server action, which
 * shows the messages to the visitor, and `POST /api/public/support-requests`, which is the real
 * boundary. Both are unauthenticated, so the length caps are what stops a stranger from posting
 * megabytes into an email.
 */
export const supportRequestSchema = z.object({
  name: z.string().trim().min(1, "Please enter your name").max(100, "Name is too long"),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address")
    // Zod does not enforce the 64-character local part or 63-character domain label limits. No such
    // address can exist, and a mail provider may reject it as reply-to after we reported success.
    .regex(/^[^@]{1,64}@(?:[^.]{1,63}\.)+[^.]{1,63}$/, "Please enter a valid email address")
    .max(254),
  subject: z.string().trim().min(1, "Please enter a subject").max(200, "Subject is too long"),
  message: z
    .string()
    .trim()
    .min(10, "Please describe your issue in a little more detail")
    .max(5000, "Message is too long — please keep it under 5000 characters"),
  /** Slug of the camp site that sent the visitor here. Same shape as `organizations.slug`; not looked up. */
  camp: z
    .string()
    .max(30)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
});

export type SupportRequestInput = z.infer<typeof supportRequestSchema>;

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
