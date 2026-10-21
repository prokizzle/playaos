import { dbAdmin } from "@playa-os/db/client";
import { emailRetries } from "@playa-os/db/schema";
import type { EmailType } from "@playa-os/portal-data/contracts/emails";
import { render } from "react-email";

import { classifyFailure, type FailureClass } from "./failure-classification";
import { getNextRetryAt } from "./retry-config";
import { type SuppressionReason, suppressAddress } from "./suppression";

function suppressionReasonFor(failureClass: FailureClass): SuppressionReason {
  return failureClass === "permanent_complaint" ? "complaint" : "hard_bounce";
}

export interface EnqueueEmailRetryParams {
  orgId: string;
  to: string;
  subject: string;
  replyTo?: string;
  emailType: EmailType;
  /** Provide `react` (rendered here) or `html` (already rendered) — the content to re-send. */
  react?: React.ReactElement;
  html?: string;
  smtpCode?: number | null;
  smtpMessage?: string | null;
}

/**
 * Record a failed email so the retry cron can re-send it. The rendered HTML is stored on
 * the retry row (the retry executor re-sends that content). Permanent failures
 * (5xx / complaint / suppression) suppress the address instead of retrying. No-op when
 * there is no content to store (e.g. a template send with no local HTML).
 */
export async function enqueueEmailRetry(params: EnqueueEmailRetryParams): Promise<void> {
  const failureClass = classifyFailure(params.smtpCode ?? null, params.smtpMessage ?? null);
  if (failureClass !== null) {
    // Permanent failure — don't retry; suppress the address.
    await suppressAddress(params.to, params.orgId, suppressionReasonFor(failureClass));
    return;
  }

  const html = params.html ?? (params.react ? await render(params.react) : undefined);
  if (!html) return;

  await dbAdmin.insert(emailRetries).values({
    orgId: params.orgId,
    recipientAddress: params.to,
    subject: params.subject,
    ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    html,
    emailType: params.emailType,
    status: "pending",
    retryCount: 0,
    nextRetryAt: getNextRetryAt(0),
    lastSmtpCode: params.smtpCode ?? null,
    lastSmtpMessage: params.smtpMessage ?? null,
    failureClass,
  });
}
