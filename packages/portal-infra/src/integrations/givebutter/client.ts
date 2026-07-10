const BASE_URL = "https://api.givebutter.com/v1";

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

async function request<T>(apiKey: string, method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
  };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${path}`, init);
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new GivebutterApiError(res.status, errorBody.message ?? "Givebutter API error", errorBody.errors);
  }
  return res.json() as Promise<T>;
}

export function createGivebutterClient(opts: { apiKey: string }) {
  const { apiKey } = opts;

  return {
    campaigns: {
      list: <T = unknown>(params?: Record<string, string>): Promise<{ data: T[]; links: unknown; meta: unknown }> =>
        request(apiKey, "GET", `/campaigns${params ? `?${new URLSearchParams(params).toString()}` : ""}`),

      get: <T = unknown>(id: number): Promise<{ data: T }> => request(apiKey, "GET", `/campaigns/${id}`),

      create: <T = unknown>(body: Record<string, unknown>): Promise<{ data: T }> =>
        request(apiKey, "POST", "/campaigns", body),

      update: <T = unknown>(id: number, body: Record<string, unknown>): Promise<{ data: T }> =>
        request(apiKey, "PUT", `/campaigns/${id}`, body),

      delete: (id: number): Promise<void> => request(apiKey, "DELETE", `/campaigns/${id}`),

      discountCodes: {
        list: <T = unknown>(
          campaignId: number,
          page?: number,
        ): Promise<{ data: T[]; meta?: { current_page: number; last_page: number } }> =>
          request(apiKey, "GET", `/campaigns/${campaignId}/discount-codes${page ? `?page=${page}` : ""}`),

        get: <T = unknown>(campaignId: number, id: number): Promise<{ data: T }> =>
          request(apiKey, "GET", `/campaigns/${campaignId}/discount-codes/${id}`),

        create: <T = unknown>(campaignId: number, body: Record<string, unknown>): Promise<{ data: T }> =>
          request(apiKey, "POST", `/campaigns/${campaignId}/discount-codes`, body),

        update: <T = unknown>(campaignId: number, id: number, body: Record<string, unknown>): Promise<{ data: T }> =>
          request(apiKey, "PUT", `/campaigns/${campaignId}/discount-codes/${id}`, body),

        delete: (campaignId: number, id: number): Promise<void> =>
          request(apiKey, "DELETE", `/campaigns/${campaignId}/discount-codes/${id}`),
      },

      tickets: {
        list: <T = unknown>(campaignId: number): Promise<{ data: T[] }> =>
          request(apiKey, "GET", `/campaigns/${campaignId}/items/tickets`),

        get: <T = unknown>(campaignId: number, id: number): Promise<{ data: T }> =>
          request(apiKey, "GET", `/campaigns/${campaignId}/items/tickets/${id}`),

        create: <T = unknown>(campaignId: number, body: Record<string, unknown>): Promise<{ data: T }> =>
          request(apiKey, "POST", `/campaigns/${campaignId}/items/tickets`, body),
      },
    },

    transactions: {
      list: <T = unknown>(params?: Record<string, string>): Promise<{ data: T[] }> =>
        request(apiKey, "GET", `/transactions${params ? `?${new URLSearchParams(params).toString()}` : ""}`),

      get: <T = unknown>(id: number): Promise<{ data: T }> => request(apiKey, "GET", `/transactions/${id}`),

      create: <T = unknown>(body: Record<string, unknown>): Promise<{ data: T }> =>
        request(apiKey, "POST", "/transactions", body),

      update: <T = unknown>(id: number, body: Record<string, unknown>): Promise<{ data: T }> =>
        request(apiKey, "PUT", `/transactions/${id}`, body),
    },
  };
}

export type GivebutterClient = ReturnType<typeof createGivebutterClient>;
