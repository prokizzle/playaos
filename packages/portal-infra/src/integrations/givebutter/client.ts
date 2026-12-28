import {
  type HttpMethod,
  GivebutterClient as SdkClient,
  GivebutterApiError as SdkError,
} from "@prokizzle/givebutter-sdk";
import { z } from "zod";

export class GivebutterApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public errors?: unknown,
  ) {
    super(message);
    this.name = "GivebutterApiError";
  }
}

const anyBody = z.unknown();

/** Transport from @prokizzle/givebutter-sdk (ADR-140): retries, timeout, classified errors. */
async function request<T>(sdk: SdkClient, method: HttpMethod, path: string, body?: unknown): Promise<T> {
  try {
    return (await sdk.request(method, path, anyBody, body)) as T;
  } catch (error) {
    if (!(error instanceof SdkError)) throw error;
    const responseBody = error.responseBody as { message?: unknown; errors?: unknown } | null;
    const message = typeof responseBody?.message === "string" ? responseBody.message : "Givebutter API error";
    throw new GivebutterApiError(error.status, message, responseBody?.errors);
  }
}

export function createGivebutterClient(opts: { apiKey: string }) {
  const sdk = new SdkClient({ apiKey: opts.apiKey });

  return {
    campaigns: {
      list: <T = unknown>(params?: Record<string, string>): Promise<{ data: T[]; links: unknown; meta: unknown }> =>
        request(sdk, "GET", `/campaigns${params ? `?${new URLSearchParams(params).toString()}` : ""}`),

      get: <T = unknown>(id: number): Promise<{ data: T }> => request(sdk, "GET", `/campaigns/${id}`),

      create: <T = unknown>(body: Record<string, unknown>): Promise<{ data: T }> =>
        request(sdk, "POST", "/campaigns", body),

      update: <T = unknown>(id: number, body: Record<string, unknown>): Promise<{ data: T }> =>
        request(sdk, "PUT", `/campaigns/${id}`, body),

      delete: (id: number): Promise<void> => request(sdk, "DELETE", `/campaigns/${id}`),

      discountCodes: {
        list: <T = unknown>(
          campaignId: number,
          page?: number,
        ): Promise<{ data: T[]; meta?: { current_page: number; last_page: number } }> =>
          request(sdk, "GET", `/campaigns/${campaignId}/discount-codes${page ? `?page=${page}` : ""}`),

        get: <T = unknown>(campaignId: number, id: number): Promise<{ data: T }> =>
          request(sdk, "GET", `/campaigns/${campaignId}/discount-codes/${id}`),

        create: <T = unknown>(campaignId: number, body: Record<string, unknown>): Promise<{ data: T }> =>
          request(sdk, "POST", `/campaigns/${campaignId}/discount-codes`, body),

        update: <T = unknown>(campaignId: number, id: number, body: Record<string, unknown>): Promise<{ data: T }> =>
          request(sdk, "PUT", `/campaigns/${campaignId}/discount-codes/${id}`, body),

        delete: (campaignId: number, id: number): Promise<void> =>
          request(sdk, "DELETE", `/campaigns/${campaignId}/discount-codes/${id}`),
      },

      tickets: {
        list: <T = unknown>(campaignId: number): Promise<{ data: T[] }> =>
          request(sdk, "GET", `/campaigns/${campaignId}/items/tickets`),

        get: <T = unknown>(campaignId: number, id: number): Promise<{ data: T }> =>
          request(sdk, "GET", `/campaigns/${campaignId}/items/tickets/${id}`),

        create: <T = unknown>(campaignId: number, body: Record<string, unknown>): Promise<{ data: T }> =>
          request(sdk, "POST", `/campaigns/${campaignId}/items/tickets`, body),
      },
    },

    transactions: {
      list: <T = unknown>(params?: Record<string, string>): Promise<{ data: T[] }> =>
        request(sdk, "GET", `/transactions${params ? `?${new URLSearchParams(params).toString()}` : ""}`),

      get: <T = unknown>(id: number): Promise<{ data: T }> => request(sdk, "GET", `/transactions/${id}`),

      create: <T = unknown>(body: Record<string, unknown>): Promise<{ data: T }> =>
        request(sdk, "POST", "/transactions", body),

      update: <T = unknown>(id: number, body: Record<string, unknown>): Promise<{ data: T }> =>
        request(sdk, "PUT", `/transactions/${id}`, body),
    },
  };
}

export type GivebutterClient = ReturnType<typeof createGivebutterClient>;
