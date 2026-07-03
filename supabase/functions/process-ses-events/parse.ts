export interface SesEvent {
  eventType: string;
  mail: { messageId: string; sendingAccountId?: string; destination?: string[] };
  bounce?: { bounceType?: string; timestamp?: string; bouncedRecipients?: { emailAddress: string }[] };
  complaint?: { timestamp?: string; complainedRecipients?: { emailAddress: string }[] };
  delivery?: { timestamp?: string };
}

/** Parse an SQS message body into a SesEvent. Handles raw delivery (body IS the event)
 *  and the SNS envelope fallback ({ Type: "Notification", Message: "<json>" }). */
export function parseSqsBody(body: string): SesEvent | null {
  let obj: unknown;
  try {
    obj = JSON.parse(body);
  } catch {
    return null;
  }
  if (obj && typeof obj === "object" && (obj as Record<string, unknown>).Type === "Notification") {
    const inner = (obj as Record<string, unknown>).Message;
    if (typeof inner !== "string") return null;
    try {
      obj = JSON.parse(inner);
    } catch {
      return null;
    }
  }
  const e = obj as Partial<SesEvent> | null;
  if (!e || typeof e.eventType !== "string" || !e.mail || typeof e.mail.messageId !== "string") {
    return null;
  }
  return e as SesEvent;
}
