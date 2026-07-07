export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  from: string;
  replyTo?: string;
}

export function isEmailLoggable(message: { orgId?: unknown; emailType?: unknown }): boolean {
  return (
    typeof message.orgId === "string" &&
    message.orgId.length > 0 &&
    typeof message.emailType === "string" &&
    message.emailType.length > 0
  );
}

export function buildSesEmailRequestBody(
  payload: EmailPayload,
  {
    attachConfigSet,
    configurationSet,
  }: {
    attachConfigSet: boolean;
    configurationSet: string | undefined;
  },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    FromEmailAddress: payload.from,
    Destination: { ToAddresses: [payload.to] },
    ReplyToAddresses: payload.replyTo ? [payload.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: payload.subject, Charset: "UTF-8" },
        Body: { Html: { Data: payload.html, Charset: "UTF-8" } },
      },
    },
  };

  if (configurationSet && attachConfigSet) body.ConfigurationSetName = configurationSet;

  return body;
}
