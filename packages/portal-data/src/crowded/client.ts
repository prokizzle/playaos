import { CrowdedApiError, CrowdedAuthError, CrowdedNotFoundError } from "./errors";
import type {
  BulkCreateContactsRequest,
  BulkCreateContactsResponse,
  CreateChapterRequest,
  CreateChapterResponse,
  CreateCollectionRequest,
  CreateCollectionResponse,
  CreateIntentRequest,
  CreateIntentResponse,
  CreateOrgRequest,
  CreateOrgResponse,
  GetChapterResponse,
  GetIntentsResponse,
  GetOrgResponse,
  RefundRequest,
  RefundResponse,
} from "./types";

interface CrowdedClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export class CrowdedClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor({ apiKey, baseUrl, timeoutMs }: CrowdedClientOptions) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl ?? "https://api.crowded.app";
    this.timeoutMs = timeoutMs ?? 15_000;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const signal = init.signal ?? AbortSignal.timeout(this.timeoutMs);
    const res = await fetch(url, {
      ...init,
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
        ...init.headers,
      },
    });

    const body = await res.json().catch(() => ({}));

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new CrowdedAuthError("Crowded auth error", res.status, body);
      if (res.status === 404) throw new CrowdedNotFoundError("Crowded resource not found", res.status, body);
      throw new CrowdedApiError(`Crowded API error ${res.status}`, res.status, body);
    }

    return body as T;
  }

  // Organizations
  getOrg(orgId: string) {
    return this.request<GetOrgResponse>(`/api/v1/organizations/${orgId}`);
  }

  createOrg(data: CreateOrgRequest) {
    return this.request<CreateOrgResponse>("/api/v1/organizations", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  // Chapters
  getChapter(chapterId: string) {
    return this.request<GetChapterResponse>(`/api/v1/chapters/${chapterId}`);
  }

  createChapter(data: CreateChapterRequest) {
    return this.request<CreateChapterResponse>("/api/v1/chapters", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  submitApplication(chapterId: string) {
    return this.request<void>(`/api/v1/chapters/${chapterId}/applications`, {
      method: "POST",
    });
  }

  // Contacts
  bulkCreateContacts(chapterId: string, data: BulkCreateContactsRequest) {
    return this.request<BulkCreateContactsResponse>(`/api/v1/chapters/${chapterId}/contacts/bulk`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  updateContact(
    chapterId: string,
    contactId: string,
    data: Partial<Pick<BulkCreateContactsRequest["contacts"][0], "firstName" | "lastName" | "email" | "mobile">>,
  ) {
    return this.request<void>(`/api/v1/chapters/${chapterId}/contacts/${contactId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  archiveContact(chapterId: string, contactId: string) {
    return this.request<void>(`/api/v1/chapters/${chapterId}/contacts/${contactId}/archive`, {
      method: "POST",
    });
  }

  // Collections
  createCollection(chapterId: string, data: CreateCollectionRequest) {
    return this.request<CreateCollectionResponse>(`/api/v1/chapters/${chapterId}/collections`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  // Intents
  createIntent(chapterId: string, collectionId: string, data: CreateIntentRequest) {
    return this.request<CreateIntentResponse>(`/api/v1/chapters/${chapterId}/collections/${collectionId}/intents`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  listIntents(chapterId: string, collectionId: string, cursor?: string) {
    const qs = cursor ? `?cursor=${cursor}` : "";
    return this.request<GetIntentsResponse>(`/api/v1/chapters/${chapterId}/collections/${collectionId}/intents${qs}`);
  }

  // Payments
  refundPayment(paymentId: string, data: RefundRequest = {}) {
    return this.request<RefundResponse>(`/api/v1/payments/${paymentId}/refund`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
}

let _client: CrowdedClient | null = null;

export function getCrowdedClient(): CrowdedClient {
  if (_client) return _client;
  const apiKey = process.env.CROWDED_API_KEY;
  if (!apiKey) throw new Error("CROWDED_API_KEY not configured");
  _client = new CrowdedClient({ apiKey });
  return _client;
}
