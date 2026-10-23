import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

export interface WebhookCandidate {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  signals: {
    name: "exact" | "partial" | "none";
    phone: "exact" | "none";
  };
  score: number;
}

const NAME_EXACT_WEIGHT = 10;
const NAME_PARTIAL_WEIGHT = 3;
const PHONE_EXACT_WEIGHT = 5;

export function lastTen(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export async function rankCandidatesForWebhook(
  supabase: Client,
  payer: { firstName: string | null; lastName: string | null; phone: string | null },
  limit = 5,
): Promise<WebhookCandidate[]> {
  const firstName = payer.firstName?.trim() || null;
  const lastName = payer.lastName?.trim() || null;
  const phoneTail = lastTen(payer.phone);

  if (!firstName && !lastName && !phoneTail) {
    return [];
  }

  // Pre-filter at the DB layer to keep the in-memory pass tiny.
  // Wrap name values in double-quotes so commas and other special characters
  // don't corrupt the PostgREST filter syntax.
  const escapeQuoted = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const orClauses: string[] = [];
  if (firstName) orClauses.push(`first_name.ilike."${escapeQuoted(firstName)}"`);
  if (lastName) orClauses.push(`last_name.ilike."${escapeQuoted(lastName)}"`);
  if (phoneTail) orClauses.push(`phone.ilike.%${phoneTail}`);

  const { data, error } = await supabase
    .from("profiles")
    .select("id, name, email, phone, first_name, last_name, status, created_at")
    .or(orClauses.join(","))
    .limit(50);

  if (error || !data) {
    return [];
  }

  const scored: WebhookCandidate[] = data.map((p) => {
    const profFirst = ((p as { first_name?: string | null }).first_name ?? "").trim().toLowerCase();
    const profLast = ((p as { last_name?: string | null }).last_name ?? "").trim().toLowerCase();
    const targetFirst = firstName?.toLowerCase() ?? "";
    const targetLast = lastName?.toLowerCase() ?? "";

    let nameSignal: WebhookCandidate["signals"]["name"] = "none";
    let nameScore = 0;
    if (targetFirst && targetLast && profFirst === targetFirst && profLast === targetLast) {
      nameSignal = "exact";
      nameScore = NAME_EXACT_WEIGHT;
    } else if ((targetFirst && profFirst === targetFirst) || (targetLast && profLast === targetLast)) {
      nameSignal = "partial";
      nameScore = NAME_PARTIAL_WEIGHT;
    }

    let phoneSignal: WebhookCandidate["signals"]["phone"] = "none";
    let phoneScore = 0;
    const profPhoneTail = lastTen((p as { phone?: string | null }).phone ?? null);
    if (phoneTail && profPhoneTail && profPhoneTail === phoneTail) {
      phoneSignal = "exact";
      phoneScore = PHONE_EXACT_WEIGHT;
    }

    const pAny = p as Record<string, unknown>;
    return {
      id: (pAny.id as string) ?? "",
      name:
        (pAny.name as string | null) ??
        `${(pAny.first_name as string | null) ?? ""} ${(pAny.last_name as string | null) ?? ""}`.trim(),
      email: (pAny.email as string | null) ?? "",
      phone: (pAny.phone as string | null) ?? null,
      status: (pAny.status as string | null) ?? "",
      signals: { name: nameSignal, phone: phoneSignal },
      score: nameScore + phoneScore,
    };
  });

  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.status !== b.status) {
        if (a.status === "active") return -1;
        if (b.status === "active") return 1;
      }
      return 0;
    })
    .slice(0, limit);
}
