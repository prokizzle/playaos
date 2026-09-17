/**
 * Givebutter API client (PLA-717).
 *
 * Bearer-auth HTTP client with 429 retry (respects Retry-After),
 * Zod response parsing, and error classification.
 */
import type { z } from "zod";

import { buildGivebutterHeaders, buildGivebutterUrl, GIVEBUTTER_MAX_RETRIES, getRetryDelayMs } from "./request-options";
import {
  campaignsSchema,
  itemsSchema,
  transactionResponseSchema,
  transactionsSchema,
  webhookActivitiesSchema,
  webhookResponseSchema,
  webhooksSchema,
} from "./response-schemas";

const GIVEBUTTER_MAX_PAGES = 100;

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
    const firstPage = await this.request("/campaigns?per_page=100", campaignsSchema);
    const pages = [firstPage.data];
    const lastPage = Math.min(firstPage.meta?.last_page ?? 1, GIVEBUTTER_MAX_PAGES);

    for (let page = 2; page <= lastPage; page++) {
      const nextPage = await this.request(`/campaigns?per_page=100&page=${page}`, campaignsSchema);
      pages.push(nextPage.data);
    }

    return { data: pages.flat() };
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

  /**
   * List webhook subscriptions. Requests a large page so a realistic account
   * (a camp has ~1 webhook) usually returns all of them at once, then follows
   * Givebutter's pagination metadata when it does not (PLA-766).
   */
  async listWebhooks() {
    const firstPage = await this.request("/webhooks?per_page=100", webhooksSchema);
    const pages = [firstPage.data];
    const lastPage = Math.min(firstPage.meta?.last_page ?? 1, GIVEBUTTER_MAX_PAGES);

    for (let page = 2; page <= lastPage; page++) {
      const nextPage = await this.request(`/webhooks?per_page=100&page=${page}`, webhooksSchema);
      pages.push(nextPage.data);
    }

    return { data: pages.flat() };
  }

  /** Fetch a single webhook by id — used to re-read `signature` when create omits it. */
  async getWebhook(id: string) {
    const res = await this.request(`/webhooks/${id}`, webhookResponseSchema);
    return res.data;
  }

  /** Provision a new webhook subscription; the response `signature` is the signing secret. */
  async createWebhook(params: { url: string; events: string[] }) {
    const res = await this.request("/webhooks", webhookResponseSchema, {
      method: "POST",
      body: JSON.stringify({ url: params.url, events: params.events }),
    });
    return res.data;
  }

  /** Update an existing webhook's url/events or enabled state (Givebutter requires at least one event). */
  async updateWebhook(id: string, params: { url: string; events: string[]; enabled?: boolean }) {
    const body = {
      url: params.url,
      events: params.events,
      ...(params.enabled === undefined ? {} : { enabled: params.enabled }),
    };
    const res = await this.request(`/webhooks/${id}`, webhookResponseSchema, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    return res.data;
  }

  /**
   * List delivery attempts for a webhook subscription (PLA-1213). Page-paginated;
   * the import job stores its own cursor so it does not restart at page 1 mid-backlog.
   */
  async listWebhookActivities(webhookId: string, opts: { status?: "succeeded" | "failed"; page?: number } = {}) {
    const query = new URLSearchParams();
    if (opts.status) query.set("status", opts.status);
    query.set("page", String(opts.page ?? 1));
    return this.request(
      `/webhooks/${encodeURIComponent(webhookId)}/activities?${query.toString()}`,
      webhookActivitiesSchema,
    );
  }
}
