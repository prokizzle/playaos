import type { Json } from "@/types/database";

export interface WebhookPayerSummary {
  payerName: string | null;
  payerEmail: string | null;
  payerPhone: string | null;
  amount: number | null;
}

function asObject(value: Json): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function joinName(first: unknown, last: unknown): string | null {
  const parts = [first, last]
    .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    .map((p) => p.trim());
  return parts.length > 0 ? parts.join(" ") : null;
}

export function webhookPayloadSummary(provider: string, payload: Json): WebhookPayerSummary {
  const root = asObject(payload);
  const data = root ? asObject(root.data as Json) : null;
  if (!data) {
    return { payerName: null, payerEmail: null, payerPhone: null, amount: null };
  }

  if (provider === "givebutter") {
    return {
      payerName: joinName(data.first_name, data.last_name),
      payerEmail: typeof data.email === "string" ? data.email : null,
      payerPhone: typeof data.phone === "string" ? data.phone : null,
      amount: typeof data.amount === "number" ? data.amount : null,
    };
  }

  if (provider === "resend") {
    const to = Array.isArray(data.to) ? data.to : null;
    return {
      payerName: null,
      payerEmail: typeof data.from === "string" ? data.from : typeof to?.[0] === "string" ? to[0] : null,
      payerPhone: null,
      amount: null,
    };
  }

  return { payerName: null, payerEmail: null, payerPhone: null, amount: null };
}
