// Pure, esm.sh-free so vitest can import it. Builds the email_logs insert row.
export interface EmailLogInput {
  orgId: string;
  emailType: string;
  subject: string;
  memberId?: string;
  broadcastId?: string;
}

export interface EmailLogRow {
  org_id: string;
  user_id: string | null;
  email_type: string;
  subject: string;
  broadcast_id: string | null;
  ses_message_id: string | null;
  provider_message_id: string | null;
  status: string;
}

export interface EmailProviderMessageIds {
  sesMessageId: string | null;
  providerMessageId: string | null;
}

export function buildEmailLogRow(payload: EmailLogInput, { sesMessageId, providerMessageId }: EmailProviderMessageIds): EmailLogRow {
  return {
    org_id: payload.orgId,
    user_id: payload.memberId ?? null,
    email_type: payload.emailType,
    subject: payload.subject,
    broadcast_id: payload.broadcastId ?? null,
    ses_message_id: sesMessageId,
    provider_message_id: providerMessageId,
    status: "sent",
  };
}
