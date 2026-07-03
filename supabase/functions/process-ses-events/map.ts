import type { SesEvent } from "./parse.ts";

export interface MappedEvent {
  status: string | null; // null → ack + ignore (Send/Open/Click/DeliveryDelay/…)
  priority: number;
  deliveredAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  bounceType: string | null;
  suppress: boolean;
  recipients: string[];
}

export function statusPriority(status: string): number {
  switch (status) {
    case "bounced":
    case "complained":
    case "rejected":
      return 5;
    case "delivered":
      return 3;
    case "deferred":
      return 2;
    default:
      return 1; // sent
  }
}

const NONE: MappedEvent = {
  status: null,
  priority: 0,
  deliveredAt: null,
  bouncedAt: null,
  complainedAt: null,
  bounceType: null,
  suppress: false,
  recipients: [],
};

// SES event bodies are untrusted — an entry may be missing emailAddress. Keep only non-empty
// strings so undefined never reaches suppressed_addresses.address (NOT NULL) and errors the RPC.
function toValidEmails(list: { emailAddress: string }[] | undefined): string[] {
  return (list ?? []).map((r) => r?.emailAddress).filter((a): a is string => typeof a === "string" && a.length > 0);
}

export function mapEvent(event: SesEvent): MappedEvent {
  switch (event.eventType) {
    case "Delivery":
      return { ...NONE, status: "delivered", priority: 3, deliveredAt: event.delivery?.timestamp ?? null };
    case "Bounce": {
      const permanent = event.bounce?.bounceType === "Permanent";
      const recipients = toValidEmails(event.bounce?.bouncedRecipients);
      const status = permanent ? "bounced" : "deferred";
      return {
        ...NONE,
        status,
        priority: statusPriority(status),
        bouncedAt: event.bounce?.timestamp ?? null,
        bounceType: event.bounce?.bounceType ?? null,
        suppress: permanent,
        recipients,
      };
    }
    case "Complaint":
      return {
        ...NONE,
        status: "complained",
        priority: 5,
        complainedAt: event.complaint?.timestamp ?? null,
        suppress: true,
        recipients: toValidEmails(event.complaint?.complainedRecipients),
      };
    case "Reject":
      return { ...NONE, status: "rejected", priority: 5 };
    default:
      return NONE;
  }
}

/** Defense-in-depth: raw SNS delivery strips the signature, so verify the SES account.
 *  An empty expected id disables the check (dev/unset). */
export function isFromAccount(event: SesEvent, expectedAccountId: string): boolean {
  if (!expectedAccountId) return true;
  return event.mail.sendingAccountId === expectedAccountId;
}
