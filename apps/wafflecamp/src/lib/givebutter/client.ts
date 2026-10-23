import type { z } from "zod";

import { logError, logInfo, logWarning } from "@/lib/errors/logger";

import { classifyStatus, GivebutterApiError } from "./errors";
import type { GbCampaign, GbDiscountCode, GbTransaction } from "./schemas";
import {
  gbCampaignItemSchema,
  gbCampaignSchema,
  gbDiscountCodeSchema,
  gbPaginatedSchema,
  gbTransactionSchema,
  gbWebhookActivitySchema,
} from "./schemas";

const BASE_URL = "https://api.givebutter.com/v1";
const MAX_RETRIES_429 = 3;
const MAX_RETRIES_5XX = 1;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_LOG_MESSAGE_LENGTH = 200;
const listDiscountCodesResponseSchema = gbPaginatedSchema(gbDiscountCodeSchema);
const listCampaignsResponseSchema = gbPaginatedSchema(gbCampaignSchema);
const listCampaignItemsResponseSchema = gbPaginatedSchema(gbCampaignItemSchema);
const listWebhookActivitiesResponseSchema = gbPaginatedSchema(gbWebhookActivitySchema);
const listTransactionsResponseSchema = gbPaginatedSchema(gbTransactionSchema);

type GbDiscountCodesResponse = z.infer<typeof listDiscountCodesResponseSchema>;
type GbCampaignsResponse = z.infer<typeof listCampaignsResponseSchema>;
type GbCampaignItemsResponse = z.infer<typeof listCampaignItemsResponseSchema>;
type GbWebhookActivitiesResponse = z.infer<typeof listWebhookActivitiesResponseSchema>;
type GbTransactionsResponse = z.infer<typeof listTransactionsResponseSchema>;

export interface GivebutterClientOptions {
  token?: string;
  /** When true, mutating methods throw before hitting the network. Default reads GIVEBUTTER_API_READONLY env var. */
  readonly?: boolean;
}

export interface GbCreateDiscountCodeBody {
  code: string;
  type: "fixed" | "percentage";
  amount: number;
  uses: number;
  items: number[];
  all_items: boolean;
  active: boolean;
}

export interface GbUpdateDiscountCodeBody {
  active?: boolean;
  amount?: number;
  uses?: number;
}

export class GivebutterClient {
  private readonly token: string;
  private readonly isReadonly: boolean;

  constructor(opts: GivebutterClientOptions = {}) {
    this.token = opts.token ?? process.env.GIVEBUTTER_API_TOKEN ?? "";
    if (!this.token) throw new Error("GIVEBUTTER_API_TOKEN not configured");
    this.isReadonly = opts.readonly ?? process.env.GIVEBUTTER_API_READONLY === "true";
  }

  protected assertWritable(method: string): void {
    if (this.isReadonly) {
      throw new GivebutterApiError(
        `GivebutterClient is read-only; ${method} blocked. Unset GIVEBUTTER_API_READONLY to enable writes.`,
        403,
        "readonly",
        null,
      );
    }
  }

  async listDiscountCodes(
    campaignId: number,
    opts: { page?: number; code?: string } = {},
  ): Promise<GbDiscountCodesResponse> {
    const params = createPageParams(opts.page);
    if (opts.code) params.set("code", opts.code);
    const raw = await this.request<unknown>(
      "GET",
      `/campaigns/${campaignId}/discount-codes?${params.toString()}`,
      undefined,
      "givebutter:listDiscountCodes",
    );
    return listDiscountCodesResponseSchema.parse(raw);
  }

  // Single-code ops are nested under the campaign: /campaigns/{campaignId}/discount-codes/{id}.
  // The unscoped /discount-codes/{id} paths 404 (GET) / 405 (PATCH/DELETE).
  async getDiscountCode(campaignId: number, id: number): Promise<GbDiscountCode> {
    const raw = await this.request<unknown>(
      "GET",
      `/campaigns/${campaignId}/discount-codes/${id}`,
      undefined,
      "givebutter:getDiscountCode",
    );
    return gbDiscountCodeSchema.parse(unwrapData(raw));
  }

  async createDiscountCode(campaignId: number, body: GbCreateDiscountCodeBody): Promise<GbDiscountCode> {
    this.assertWritable("createDiscountCode");
    const raw = await this.request<unknown>(
      "POST",
      `/campaigns/${campaignId}/discount-codes`,
      body,
      "givebutter:createDiscountCode",
    );
    return gbDiscountCodeSchema.parse(unwrapData(raw));
  }

  async updateDiscountCode(campaignId: number, id: number, body: GbUpdateDiscountCodeBody): Promise<GbDiscountCode> {
    this.assertWritable("updateDiscountCode");
    const raw = await this.request<unknown>(
      "PATCH",
      `/campaigns/${campaignId}/discount-codes/${id}`,
      body,
      "givebutter:updateDiscountCode",
    );
    return gbDiscountCodeSchema.parse(unwrapData(raw));
  }

  async deleteDiscountCode(campaignId: number, id: number): Promise<void> {
    this.assertWritable("deleteDiscountCode");
    await this.request<unknown>(
      "DELETE",
      `/campaigns/${campaignId}/discount-codes/${id}`,
      undefined,
      "givebutter:deleteDiscountCode",
    );
  }

  async listCampaigns(opts: { page?: number } = {}): Promise<GbCampaignsResponse> {
    const params = createPageParams(opts.page);
    const raw = await this.request<unknown>(
      "GET",
      `/campaigns?${params.toString()}`,
      undefined,
      "givebutter:listCampaigns",
    );
    return listCampaignsResponseSchema.parse(raw);
  }

  async getCampaign(id: number): Promise<GbCampaign> {
    const raw = await this.request<unknown>("GET", `/campaigns/${id}`, undefined, "givebutter:getCampaign");
    return gbCampaignSchema.parse(unwrapData(raw));
  }

  async listCampaignTicketItems(campaignId: number, opts: { page?: number } = {}): Promise<GbCampaignItemsResponse> {
    const params = createPageParams(opts.page);
    const raw = await this.request<unknown>(
      "GET",
      `/campaigns/${campaignId}/items/tickets?${params.toString()}`,
      undefined,
      "givebutter:listCampaignTicketItems",
    );
    return listCampaignItemsResponseSchema.parse(raw);
  }

  async listWebhookActivities(
    webhookId: string,
    opts: { status?: "succeeded" | "failed"; page?: number } = {},
  ): Promise<GbWebhookActivitiesResponse> {
    const params = new URLSearchParams();
    if (opts.status) params.set("status", opts.status);
    params.set("page", String(opts.page ?? 1));

    const raw = await this.request<unknown>(
      "GET",
      `/webhooks/${webhookId}/activities?${params.toString()}`,
      undefined,
      "givebutter:listWebhookActivities",
    );
    return listWebhookActivitiesResponseSchema.parse(raw);
  }

  async listTransactions(opts: { page?: number; updatedSince?: string } = {}): Promise<GbTransactionsResponse> {
    const params = createPageParams(opts.page);
    if (opts.updatedSince) params.set("updated_since", opts.updatedSince);

    const raw = await this.request<unknown>(
      "GET",
      `/transactions?${params.toString()}`,
      undefined,
      "givebutter:listTransactions",
    );
    return listTransactionsResponseSchema.parse(raw);
  }

  async getTransaction(id: string): Promise<GbTransaction> {
    const raw = await this.request<unknown>("GET", `/transactions/${id}`, undefined, "givebutter:getTransaction");
    return gbTransactionSchema.parse(unwrapData(raw));
  }

  protected async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    action = `givebutter:${method.toLowerCase()}`,
  ): Promise<T> {
    let attempts429 = 0;
    let attempts5xx = 0;
    const url = `${BASE_URL}${path}`;

    while (true) {
      let resp: Response;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        resp = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/json",
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logError(err, { action, extra: { path, kind: "network" } });
        throw new GivebutterApiError(`Network error: ${message}`, 0, "network", null);
      } finally {
        clearTimeout(timeout);
      }

      if (resp.status === 429 && attempts429 < MAX_RETRIES_429) {
        const retryAfter = parseRetryAfter(resp.headers.get("Retry-After"));
        attempts429++;
        await releaseResponseBody(resp);
        await sleep(retryAfter);
        continue;
      }

      if (method === "GET" && resp.status >= 500 && attempts5xx < MAX_RETRIES_5XX) {
        attempts5xx++;
        await releaseResponseBody(resp);
        await sleep(500 * attempts5xx);
        continue;
      }

      const parsed = await parseResponseBody(resp);

      if (resp.ok) {
        logInfo(`${action} ok`, { action, extra: { path, status: resp.status } });
        return parsed as T;
      }

      const code = classifyStatus(resp.status);
      const error = new GivebutterApiError(`${method} ${path} failed: ${resp.status}`, resp.status, code, parsed);
      const logExtra = {
        path,
        status: resp.status,
        code,
        message: getSanitizedMessage(parsed),
      };
      // HTTP 422 validation (duplicate codes, used-code deletes) is expected caller-handled
      // business conflict — Axiom warning only, not Sentry (WAFFLES-ADMIN-8B / 8H).
      // Branch on status, not classifyStatus()'s "validation" fallback for odd non-4xx codes.
      if (resp.status === 422) {
        logWarning(error.message, { action, extra: logExtra });
      } else {
        logError(new Error(error.message), { action, extra: logExtra });
      }
      throw error;
    }
  }
}

async function releaseResponseBody(resp: Response): Promise<void> {
  try {
    await resp.arrayBuffer();
  } catch {
    if (resp.body) await resp.body.cancel().catch(() => undefined);
  }
}

async function parseResponseBody(resp: Response): Promise<unknown> {
  if (resp.status === 204) return null;

  const text = await resp.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function getSanitizedMessage(parsed: unknown): string | undefined {
  if (!parsed || typeof parsed !== "object") return undefined;

  const candidates = ["error", "message"];
  for (const key of candidates) {
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value === "string") return truncateForLog(value);
  }

  return undefined;
}

function truncateForLog(message: string): string {
  return message.length > MAX_LOG_MESSAGE_LENGTH ? `${message.slice(0, MAX_LOG_MESSAGE_LENGTH)}...` : message;
}

function createPageParams(page = 1): URLSearchParams {
  if (!Number.isInteger(page) || page < 1) {
    throw new GivebutterApiError("Invalid page parameter; expected integer >= 1", 400, "validation", null);
  }

  const params = new URLSearchParams();
  params.set("page", String(page));
  return params;
}

function unwrapData(raw: unknown): unknown {
  return raw && typeof raw === "object" && "data" in raw ? (raw as { data: unknown }).data : raw;
}

function parseRetryAfter(header: string | null): number {
  if (!header) return 1000;
  const asInt = Number.parseInt(header, 10);
  if (!Number.isNaN(asInt)) return Math.max(0, Math.min(asInt * 1000, 30_000));
  const asDate = Date.parse(header);
  if (!Number.isNaN(asDate)) return Math.max(0, Math.min(asDate - Date.now(), 30_000));
  return 1000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
