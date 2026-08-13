// Orgs / Chapters
export interface CreateOrgRequest {
  name: string;
  ein: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  zip: string;
}

export interface CreateOrgResponse {
  id: string;
  name: string;
}

export interface CreateChapterRequest {
  organizationId: string;
  name: string;
  officerFirstName: string;
  officerLastName: string;
  officerEmail: string;
  officerPhone: string;
  officerDob: string; // YYYY-MM-DD
  officerAddressLine1: string;
  officerCity: string;
  officerState: string;
  officerZip: string;
}

export interface CreateChapterResponse {
  id: string;
  organizationId: string;
}

export interface GetOrgResponse {
  id: string;
  name: string;
}

export interface GetChapterResponse {
  id: string;
  organizationId: string;
  status: string;
}

// Contacts
export interface CrowdedContact {
  id?: string;
  firstName: string;
  lastName: string;
  mobile: string; // E.164
  email: string;
  dateOfBirth: string; // YYYY-MM-DD
  idempotencyKey?: string; // profileId
}

export interface BulkCreateContactsRequest {
  contacts: CrowdedContact[];
}

export interface BulkCreateContactsResponse {
  contacts: Array<{ id: string; idempotencyKey?: string }>;
}

// Collections
export interface CreateCollectionRequest {
  title: string;
  mode: "donation"; // always donation — per-intent requestedAmount
}

export interface CreateCollectionResponse {
  id: string;
  title: string;
}

// Intents
export interface CreateIntentRequest {
  contactId: string;
  requestedAmount: number; // cents
  successUrl: string;
  failureUrl: string;
}

export interface CreateIntentResponse {
  id: string;
  paymentUrl: string;
}

export interface GetIntentsResponse {
  intents: Array<{
    id: string;
    contactId: string;
    status: "pending" | "paid" | "failed" | "refunded";
    paymentUrl: string;
  }>;
  hasMore: boolean;
  cursor?: string;
}

// Refunds
export interface RefundRequest {
  reason?: string;
}

export interface RefundResponse {
  id: string;
  status: string;
}

// Webhooks — Crowded API Docs V1.2 "Webhooks" + "Event Types" sections.
// Deliveries are always batched, even for a single event.
export interface CrowdedWebhookEventEnvelope<T = unknown> {
  eventId: string;
  eventType: string;
  version: string;
  timestamp: string;
  context: {
    partnerId: string;
    organizationId: string;
    chapterId: string;
  };
  data: T;
}

export interface CrowdedWebhookBatch {
  batchId: string;
  count: number;
  events: CrowdedWebhookEventEnvelope[];
}

/** data payload for collect.payment.succeeded (also shared by .failed/.refunded). */
export interface CrowdedPaymentEventData {
  paymentId: string;
  intentId: string;
  collectionId: string;
  contactId: string;
  /** Net amount in cents (what the org receives). */
  amount: number;
  fee: number;
  method: "card" | "ach";
  status: "succeeded" | "failed" | "refunded";
  failureReason?: string;
  refundReason?: string;
}
