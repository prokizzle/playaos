/**
 * Givebutter API client (PLA-717).
 *
 * Bearer-auth HTTP client with 429 retry (respects Retry-After),
 * Zod response parsing, and error classification.
 */
import { z } from "zod";

export class GivebutterApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public responseBody?: unknown,
  ) {
    super(message);
    this.name = "GivebutterApiError";
  }
}

const BASE_URL = "https://api.givebutter.com/v1";

const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 1000;

export class GivebutterClient {
  constructor(private apiKey: string) {}

  private async request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const url = `${BASE_URL}${path}`;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const res = await fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json", ...init?.headers },
      });

      if (res.ok) {
        const json: unknown = await res.json();
        const parsed = schema.safeParse(json);
        if (!parsed.success)
          throw new GivebutterApiError(`Invalid response shape: ${parsed.error.message}`, res.status, json);
        return parsed.data;
      }

      if (res.status === 429 && attempt < MAX_RETRIES) {
        const retryAfter = Number.parseInt(res.headers.get("retry-after") ?? "0", 10);
        const delay = retryAfter > 0 ? retryAfter * 1000 : INITIAL_BACKOFF_MS * 2 ** attempt;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      const body = await res.json().catch(() => undefined);
      throw new GivebutterApiError(`Givebutter API error: ${res.status}`, res.status, body);
    }

    throw new GivebutterApiError("Max retries exceeded", 429);
  }

  async getCampaigns() {
    return this.request("/campaigns", campaignsSchema);
  }

  async getItems(campaignId: string) {
    return this.request(`/campaigns/${campaignId}/items`, itemsSchema);
  }

  async getTransactions(params?: { limit?: number; after?: string }) {
    const query = new URLSearchParams();
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.after) query.set("after", params.after);
    const qs = query.toString();
    return this.request(`/transactions${qs ? `?${qs}` : ""}`, transactionsSchema);
  }

  async getTransaction(id: string) {
    // Givebutter wraps a single resource in `{ data: ... }` (same as the list
    // endpoints), so parse the envelope and return the inner transaction.
    const res = await this.request(`/transactions/${id}`, transactionResponseSchema);
    return res.data;
  }
}

// Zod schemas — minimal shapes for catalog sync

const campaignSchema = z.object({
  id: z.string(),
  title: z.string(),
  goal_amount: z.number().optional(),
  is_active: z.boolean().optional(),
});
const campaignsSchema = z.object({ data: z.array(campaignSchema) });

const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number().optional(),
  campaign_id: z.string(),
});
const itemsSchema = z.object({ data: z.array(itemSchema) });

const transactionSchema = z.object({
  id: z.string(),
  amount: z.number(),
  status: z.string(),
  email: z.string().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  created_at: z.string(),
  campaign_id: z.string().optional(),
});
const transactionsSchema = z.object({ data: z.array(transactionSchema) });
const transactionResponseSchema = z.object({ data: transactionSchema });
