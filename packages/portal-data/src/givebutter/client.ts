/**
 * Givebutter API client (PLA-717).
 *
 * Bearer-auth HTTP client with 429 retry (respects Retry-After),
 * Zod response parsing, and error classification.
 */
import type { z } from "zod";

import { buildGivebutterHeaders, buildGivebutterUrl, GIVEBUTTER_MAX_RETRIES, getRetryDelayMs } from "./request-options";
import { campaignsSchema, itemsSchema, transactionResponseSchema, transactionsSchema } from "./response-schemas";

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

export class GivebutterClient {
  constructor(private apiKey: string) {}

  private async request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const url = buildGivebutterUrl(path);

    for (let attempt = 0; attempt <= GIVEBUTTER_MAX_RETRIES; attempt++) {
      const res = await fetch(url, {
        ...init,
        headers: buildGivebutterHeaders(this.apiKey, init),
      });

      if (res.ok) {
        const json: unknown = await res.json();
        const parsed = schema.safeParse(json);
        if (!parsed.success)
          throw new GivebutterApiError(`Invalid response shape: ${parsed.error.message}`, res.status, json);
        return parsed.data;
      }

      if (res.status === 429 && attempt < GIVEBUTTER_MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, getRetryDelayMs(res, attempt)));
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
