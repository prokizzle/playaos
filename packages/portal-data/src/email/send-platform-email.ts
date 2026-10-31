import type { ReactElement } from "react";

import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
// Same specifier client.ts uses — `react-email`, not `@react-email/render`, which is not a
// declared dependency of this package.
import { render } from "react-email";

import { getDefaultEmailFrom, getDefaultEmailFromName } from "../contracts/emails";
import { isDemoMode } from "../demo-mode";
import { enqueueResend, getResend } from "./resend-client";

/**
 * Send an email that belongs to the PLATFORM rather than to a camp (PLA-492).
 *
 * `sendEmail` requires an `orgId` — it uses one for provider resolution, per-org email logging,
 * and the suppression check. The public support form on playaos.app has no org: the sender is an
 * unauthenticated visitor and the recipient is our own support inbox. There is no tenant to
 * resolve, nothing tenant-scoped to log against, and a suppression check would be actively
 * harmful — if our own inbox ever landed on a suppression list, support would fail silently.
 *
 * So this is deliberately NOT a general-purpose sender. It is the minimum needed to deliver mail
 * to an address we control:
 *
 *   - no suppression check (recipient is us)
 *   - no email_logs row (no org to scope it to)
 *   - no provider override resolution (no org to resolve one from)
 *   - no Resend template variables
 *
 * It does go through `enqueueResend`, so it shares the rate limiter with every other Resend call
 * and cannot burst past the 2 req/s team limit.
 *
 * If you are sending to a MEMBER, you want `sendEmail` instead — losing suppression on
 * member-bound mail is how you mail someone who asked you not to.
 */
export interface PlatformEmailOptions {
  to: string;
  subject: string;
  react: ReactElement;
  /** Where a human reply should go — the requester, for support mail. */
  replyTo?: string;
  /** Used only for log correlation; this path writes no database row. */
  context: string;
}

export async function sendPlatformEmail({
  to,
  subject,
  react,
  replyTo,
  context,
}: PlatformEmailOptions): Promise<{ success: true } | { success: false; error: string }> {
  if (isDemoMode()) return { success: false, error: "External email is disabled in demo mode" };

  try {
    const html = await render(react);
    const from = `${process.env.EMAIL_FROM_NAME || getDefaultEmailFromName()} <${
      process.env.EMAIL_FROM || getDefaultEmailFrom()
    }>`;

    const result = await enqueueResend(() =>
      getResend().emails.send({
        from,
        to,
        subject,
        html,
        ...(replyTo ? { replyTo } : {}),
      }),
    );

    if (result.error) {
      // Resend reports delivery failures in the payload rather than by throwing.
      logError(new Error(result.error.message), { action: "sendPlatformEmail", extra: { context, to } });
      return { success: false, error: result.error.message };
    }

    logInfo(`Platform email sent: ${context}`, { action: "sendPlatformEmail", extra: { context } });
    return { success: true };
  } catch (err) {
    logError(err, { action: "sendPlatformEmail", extra: { context, to } });
    return { success: false, error: err instanceof Error ? err.message : "Failed to send email" };
  }
}
