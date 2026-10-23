/**
 * Webhook Endpoint Integration Tests
 *
 * POSTs realistic payloads to the running dev server's webhook endpoints
 * and verifies HTTP responses + database state via Supabase REST API.
 *
 * These are API-only tests — no browser interaction required.
 */

import { expect, test } from "@playwright/test";

import { createHmac } from "node:crypto";

// Webhook secrets (set in playwright.config.ts env block)
const GIVEBUTTER_SECRET = process.env.GIVEBUTTER_WEBHOOK_SECRET || "e2e-givebutter-test-secret";
const DOCUMENSO_SECRET = process.env.DOCUMENSO_WEBHOOK_SECRET || "e2e-documenso-test-secret";
const RESEND_SECRET = process.env.RESEND_WEBHOOK_SECRET || "e2e-resend-test-secret";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** Query Supabase REST API with service role key */
async function supabaseQuery(request: import("@playwright/test").APIRequestContext, table: string, params: string) {
  const res = await request.get(`${SUPABASE_URL}/rest/v1/${table}?${params}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
  });
  return res.json();
}

/** Delete rows from a Supabase table via REST API */
async function supabaseDelete(request: import("@playwright/test").APIRequestContext, table: string, params: string) {
  await request.delete(`${SUPABASE_URL}/rest/v1/${table}?${params}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
  });
}

/** Create a valid Resend svix-style HMAC signature */
function createResendSignature(payload: string, secret: string): string {
  const sig = createHmac("sha256", secret).update(payload).digest("base64");
  return `v1,${sig}`;
}

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

// =============================================================================
// GIVEBUTTER WEBHOOK
// =============================================================================
test.describe("Givebutter Webhook @webhook", () => {
  test("rejects request with invalid signature → 401", async ({ request }) => {
    const payload = JSON.stringify({
      event: "transaction.succeeded",
      data: { id: "test-txn-1", amount: 100, email: "nobody@example.com" },
    });

    const res = await request.post(`${BASE_URL}/api/webhooks/givebutter`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        signature: "wrong-secret",
      },
    });

    expect(res.status()).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid signature");
  });

  test("accepts valid signature and processes payment → 200", async ({ request }) => {
    // Use the complete-member seed user (has a profile)
    const memberEmail = "member-complete@waffles.local";
    const txnId = `e2e-txn-${Date.now()}`;

    const payload = JSON.stringify({
      event: "transaction.succeeded",
      data: {
        id: txnId,
        amount: 895,
        email: memberEmail,
        first_name: "Complete",
        last_name: "Member",
        payment_method: "credit_card",
        status: "succeeded",
        created_at: new Date().toISOString(),
        transactions: [
          {
            id: txnId,
            amount: 895,
            line_items: [
              {
                type: "ticket",
                description: "Base Dues 2026",
                price: 895,
                discount: 0,
                total: 895,
                quantity: 1,
              },
            ],
          },
        ],
      },
    });

    const res = await request.post(`${BASE_URL}/api/webhooks/givebutter`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        signature: GIVEBUTTER_SECRET,
      },
    });

    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);

    // Verify webhook was logged
    const logs = await supabaseQuery(
      request,
      "webhook_logs",
      `provider=eq.givebutter&event_type=eq.transaction.succeeded&order=created_at.desc&limit=1`,
    );
    expect(logs.length).toBeGreaterThanOrEqual(1);

    // Clean up: remove payment records created by this test
    await supabaseDelete(request, "payments", `givebutter_transaction_id=eq.${txnId}`);
  });

  test("duplicate transaction is idempotent", async ({ request }) => {
    const memberEmail = "member-complete@waffles.local";
    const txnId = `e2e-idem-${Date.now()}`;

    const payload = JSON.stringify({
      event: "transaction.succeeded",
      data: {
        id: txnId,
        amount: 895,
        email: memberEmail,
        first_name: "Complete",
        last_name: "Member",
        payment_method: "credit_card",
        status: "succeeded",
        created_at: new Date().toISOString(),
        transactions: [
          {
            id: txnId,
            amount: 895,
            line_items: [
              {
                type: "ticket",
                description: "Base Dues 2026",
                price: 895,
                discount: 0,
                total: 895,
                quantity: 1,
              },
            ],
          },
        ],
      },
    });

    // Send twice
    const res1 = await request.post(`${BASE_URL}/api/webhooks/givebutter`, {
      data: payload,
      headers: { "Content-Type": "application/json", signature: GIVEBUTTER_SECRET },
    });
    expect(res1.status()).toBe(200);

    const res2 = await request.post(`${BASE_URL}/api/webhooks/givebutter`, {
      data: payload,
      headers: { "Content-Type": "application/json", signature: GIVEBUTTER_SECRET },
    });
    expect(res2.status()).toBe(200);

    // Verify only one payment record exists
    const payments = await supabaseQuery(request, "payments", `givebutter_transaction_id=eq.${txnId}`);
    expect(payments.length).toBe(1);

    // Clean up
    await supabaseDelete(request, "payments", `givebutter_transaction_id=eq.${txnId}`);
  });
});

// =============================================================================
// DOCUMENSO WEBHOOK
// =============================================================================
test.describe("Documenso Webhook @webhook", () => {
  test("rejects request with missing secret → 401", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/webhooks/documenso`, {
      data: JSON.stringify({
        event: "DOCUMENT_COMPLETED",
        payload: { id: 1, recipients: [] },
      }),
      headers: { "Content-Type": "application/json" },
    });

    expect(res.status()).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid secret");
  });

  test("rejects request with wrong secret → 401", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/webhooks/documenso`, {
      data: JSON.stringify({
        event: "DOCUMENT_COMPLETED",
        payload: { id: 1, recipients: [] },
      }),
      headers: {
        "Content-Type": "application/json",
        "x-documenso-secret": "wrong-secret",
      },
    });

    expect(res.status()).toBe(401);
  });

  test("processes DOCUMENT_COMPLETED event → 200, webhook logged", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/webhooks/documenso`, {
      data: JSON.stringify({
        event: "DOCUMENT_COMPLETED",
        payload: {
          id: 99999,
          templateId: null,
          externalId: null,
          status: "COMPLETED",
          title: "E2E Test Document",
          completedAt: new Date().toISOString(),
          recipients: [
            {
              id: 1,
              email: "nobody-e2e@example.com",
              name: "E2E Tester",
              signingStatus: "SIGNED",
              signedAt: new Date().toISOString(),
              token: "fake-token",
            },
          ],
        },
      }),
      headers: {
        "Content-Type": "application/json",
        "x-documenso-secret": DOCUMENSO_SECRET,
      },
    });

    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);
    expect(json.processed).toBe(true);

    // Verify webhook was logged
    const logs = await supabaseQuery(
      request,
      "webhook_logs",
      "provider=eq.documenso&event_type=eq.DOCUMENT_COMPLETED&order=created_at.desc&limit=1",
    );
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0].processing_status).toBe("processed");
  });

  test("ignores non-DOCUMENT_COMPLETED events → 200, processed=false", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/webhooks/documenso`, {
      data: JSON.stringify({
        event: "DOCUMENT_SENT",
        payload: {
          id: 99998,
          templateId: null,
          externalId: null,
          status: "SENT",
          title: "E2E Test",
          completedAt: null,
          recipients: [],
        },
      }),
      headers: {
        "Content-Type": "application/json",
        "x-documenso-secret": DOCUMENSO_SECRET,
      },
    });

    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(false);
  });
});

// =============================================================================
// RESEND WEBHOOK
// =============================================================================
test.describe("Resend Webhook @webhook", () => {
  test("rejects request without signature → 401", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/webhooks/resend`, {
      data: JSON.stringify({ type: "email.delivered", data: {} }),
      headers: { "Content-Type": "application/json" },
    });

    expect(res.status()).toBe(401);
    const json = await res.json();
    expect(json.error).toBe("Invalid signature");
  });

  test("rejects request with invalid signature → 401", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/webhooks/resend`, {
      data: JSON.stringify({ type: "email.delivered", data: {} }),
      headers: {
        "Content-Type": "application/json",
        "svix-signature": "v1,invalidbase64sig",
      },
    });

    expect(res.status()).toBe(401);
  });

  test("processes email.delivered tracking event → 200", async ({ request }) => {
    const payload = JSON.stringify({
      type: "email.delivered",
      created_at: new Date().toISOString(),
      data: {
        email_id: `e2e-email-${Date.now()}`,
        to: ["e2e-recipient@example.com"],
        tags: [{ name: "broadcast_id", value: "e2e-broadcast-1" }],
      },
    });

    const res = await request.post(`${BASE_URL}/api/webhooks/resend`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        "svix-signature": createResendSignature(payload, RESEND_SECRET),
      },
    });

    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.delivered");

    // Verify webhook was logged
    const logs = await supabaseQuery(
      request,
      "webhook_logs",
      "provider=eq.resend&event_type=eq.email.delivered&order=created_at.desc&limit=1",
    );
    expect(logs.length).toBeGreaterThanOrEqual(1);
  });

  test("processes email.bounced event → 200, bounce tracked", async ({ request }) => {
    const payload = JSON.stringify({
      type: "email.bounced",
      created_at: new Date().toISOString(),
      data: {
        email_id: `e2e-bounce-${Date.now()}`,
        to: ["bounced@example.com"],
        tags: [{ name: "broadcast_id", value: "e2e-broadcast-bounce" }],
      },
    });

    const res = await request.post(`${BASE_URL}/api/webhooks/resend`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        "svix-signature": createResendSignature(payload, RESEND_SECRET),
      },
    });

    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(true);
    expect(json.processed).toBe(true);
    expect(json.type).toBe("email.bounced");

    // Verify webhook was logged
    const logs = await supabaseQuery(
      request,
      "webhook_logs",
      "provider=eq.resend&event_type=eq.email.bounced&order=created_at.desc&limit=1",
    );
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0].processing_status).toBe("processed");
  });

  test("ignores unknown event type → 200, processed=false", async ({ request }) => {
    const payload = JSON.stringify({
      type: "email.sent",
      created_at: new Date().toISOString(),
      data: { email_id: "e2e-unknown", to: ["nobody@example.com"] },
    });

    const res = await request.post(`${BASE_URL}/api/webhooks/resend`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        "svix-signature": createResendSignature(payload, RESEND_SECRET),
      },
    });

    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(json.processed).toBe(false);
  });

  test("rejects inbound email with no application ID → 400", async ({ request }) => {
    const payload = JSON.stringify({
      type: "email.received",
      data: {
        email_id: "e2e-inbound-1",
        from: "someone@example.com",
        to: ["support@wafflecamp.com"],
        subject: "Hello",
        text: "Hi there",
      },
    });

    const res = await request.post(`${BASE_URL}/api/webhooks/resend`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        "svix-signature": createResendSignature(payload, RESEND_SECRET),
      },
    });

    expect(res.status()).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("Invalid reply address");
  });
});
