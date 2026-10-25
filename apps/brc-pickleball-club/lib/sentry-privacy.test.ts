import type { ErrorEvent, init } from "@sentry/nextjs";
type TransactionEvent = Parameters<NonNullable<Parameters<typeof init>[0]["beforeSendTransaction"]>>[0];
import { expect, it, vi } from "vitest";
const sdk = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ init: sdk.init }));
import { redactSentryRequest } from "./sentry-privacy";

const request = {
  url: "https://fixture.example/apply?camp_key=private-camp-key",
  method: "POST",
  data: "multipart-form: applicant@example.test; original answers; opaque-receipt-key",
  cookies: { playaos_session: "private-cookie" },
  headers: { Authorization: "Bearer private-token", "X-Camp-Key": "private-camp-key", Cookie: "private-cookie" },
};
it("removes the complete request at the final error boundary while preserving bounded diagnostics", () => {
  const event: ErrorEvent = {
    type: undefined,
    message: "BRC application delivery requires review",
    request,
    tags: { op: "interest-create", outcome: "unconfirmed" },
    contexts: { delivery: { applicationId: "application", organizer: "unknown" } },
    exception: {
      values: [
        { type: "Error", value: "Bounded error", stacktrace: { frames: [{ filename: "actions.ts", lineno: 1 }] } },
      ],
    },
  };
  const sanitized = redactSentryRequest(event);
  expect(sanitized).not.toHaveProperty("request");
  expect(sanitized.tags).toEqual(event.tags);
  expect(sanitized.contexts).toEqual(event.contexts);
  expect(sanitized.exception).toEqual(event.exception);
  expect(event.request).toEqual(request);
  const serialized = JSON.stringify(sanitized);
  for (const secret of [
    "applicant@example.test",
    "original answers",
    "opaque-receipt-key",
    "private-camp-key",
    "private-cookie",
    "private-token",
  ])
    expect(serialized).not.toContain(secret);
});
it("also strips tracing transactions without changing their transaction or trace identity", () => {
  const event: TransactionEvent = {
    type: "transaction",
    transaction: "POST /apply",
    request,
    contexts: { trace: { trace_id: "a".repeat(32), span_id: "b".repeat(16) } },
    tags: { op: "interest-create" },
  };
  const sanitized = redactSentryRequest(event);
  expect(sanitized.type).toBe("transaction");
  expect(sanitized.transaction).toBe(event.transaction);
  expect(sanitized.contexts).toEqual(event.contexts);
  expect(sanitized).not.toHaveProperty("request");
});
it("handles SDK events without request metadata", () => {
  expect(redactSentryRequest({ message: "Bounded diagnostic" })).toEqual({ message: "Bounded diagnostic" });
});

it("registers final request redaction for errors and transactions in server, edge, and browser configurations", async () => {
  await import("../sentry.server.config");
  await import("../sentry.edge.config");
  await import("../instrumentation-client");
  expect(sdk.init).toHaveBeenCalledTimes(3);
  for (const [options] of sdk.init.mock.calls) {
    expect(options.sendDefaultPii).toBe(false);
    expect(options.beforeSend({ message: "Bounded diagnostic", request })).not.toHaveProperty("request");
    expect(options.beforeSendTransaction({ type: "transaction", request })).not.toHaveProperty("request");
  }
});

it("redacts raw HTTP metadata independently of SDK sensitive-key filtering", () => {
  const url =
    "https://user:password@api.example/api/embed/v1/applications?camp_key=raw-camp-secret&email=raw@example.test#raw-receipt-secret";
  const data = {
    url,
    "url.full": url,
    "http.url": url,
    "http.target": "/api/embed/v1/applications?camp_key=raw-camp-secret#raw-receipt-secret",
    "http.query": "camp_key=raw-camp-secret",
    "url.query": "?email=raw@example.test",
    "http.fragment": "raw-receipt-secret",
    "url.fragment": "raw-receipt-secret",
    "http.request.body.data": "raw@example.test raw-receipt-secret",
    "http.response.body.data": "raw-provider-body",
    "http.request.header.authorization": "Bearer raw-camp-secret",
    "http.request.header.x-camp-key": "raw-camp-secret",
    "http.response.header.set-cookie": "raw-cookie-secret",
    "http.method": "POST",
    "http.status_code": 201,
  };
  const event: TransactionEvent = {
    type: "transaction",
    transaction: `POST ${url}`,
    contexts: {
      delivery: { applicationId: "application", organizer: "unknown" },
      trace: { trace_id: "a".repeat(32), span_id: "b".repeat(16), data },
    },
    breadcrumbs: [
      { category: "http", message: `POST ${url}`, data },
      {
        category: "navigation",
        data: {
          from: "/apply?submission_id=raw-receipt-secret#private",
          to: "//user:password@site.example/thanks?email=raw@example.test#private",
        },
      },
      { category: "business", data: { from: "Stored sender", to: "Stored recipient", note: "keep?business=value" } },
    ],
    spans: [
      {
        trace_id: "a".repeat(32),
        span_id: "c".repeat(16),
        start_timestamp: 1,
        timestamp: 2,
        op: "http.client",
        description: `POST ${url}`,
        data,
      },
    ],
  };
  const sanitized = redactSentryRequest(event);
  expect(sanitized.transaction).toBe("POST https://api.example/api/embed/v1/applications");
  expect(sanitized.spans?.[0].description).toBe(sanitized.transaction);
  expect(sanitized.breadcrumbs?.[0].message).toBe(sanitized.transaction);
  for (const attributes of [
    sanitized.breadcrumbs?.[0].data,
    sanitized.spans?.[0].data,
    sanitized.contexts?.trace?.data,
  ]) {
    expect(attributes).toMatchObject({
      url: "https://api.example/api/embed/v1/applications",
      "url.full": "https://api.example/api/embed/v1/applications",
      "http.url": "https://api.example/api/embed/v1/applications",
      "http.target": "/api/embed/v1/applications",
      "http.method": "POST",
      "http.status_code": 201,
    });
    for (const field of [
      "http.query",
      "url.query",
      "http.fragment",
      "url.fragment",
      "http.request.body.data",
      "http.response.body.data",
      "http.request.header.authorization",
      "http.request.header.x-camp-key",
      "http.response.header.set-cookie",
    ])
      expect(attributes).not.toHaveProperty(field);
  }
  expect(sanitized.breadcrumbs?.[1].data).toEqual({ from: "/apply", to: "//site.example/thanks" });
  expect(sanitized.breadcrumbs?.[2]).toEqual(event.breadcrumbs?.[2]);
  expect(sanitized.contexts?.delivery).toEqual(event.contexts?.delivery);
  expect(event.spans?.[0].data["http.query"]).toBe("camp_key=raw-camp-secret");
  for (const secret of [
    "raw-camp-secret",
    "raw-receipt-secret",
    "raw@example.test",
    "password",
    "user:",
    "raw-provider-body",
    "raw-cookie-secret",
  ])
    expect(JSON.stringify(sanitized)).not.toContain(secret);
});

it("redacts the actual public SDK create URL from a raw transport envelope", async () => {
  const { createClient } = await import("@playaos/api-client");
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      applicationId: "11111111-1111-4111-8111-111111111111",
      year: 2031,
      replayed: false,
      status: "pending",
    }),
  );
  vi.stubGlobal("fetch", fetch);
  try {
    await createClient({ baseUrl: "https://api.example", apiKey: "real-sdk-fixture-secret" }).applications.create({
      submission_id: "22222222-2222-4222-8222-222222222222",
      first_name: "Fixture",
      last_name: "",
      email: "fixture@example.test",
    });
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.pathname).toBe("/api/embed/v1/applications");
    expect(url.searchParams.get("camp_key")).toBe("real-sdk-fixture-secret");
    const envelope: ErrorEvent = {
      type: undefined,
      message: "BRC application delivery requires review",
      contexts: { delivery: { applicationId: "application", organizer: "unknown" } },
      breadcrumbs: [
        { category: "http", data: { url: url.href, "http.query": url.search, method: "POST", status_code: 201 } },
      ],
    };
    const sanitized = redactSentryRequest(envelope);
    expect(sanitized.breadcrumbs?.[0].data).toEqual({
      url: "https://api.example/api/embed/v1/applications",
      method: "POST",
      status_code: 201,
    });
    expect(sanitized.contexts?.delivery).toEqual(envelope.contexts?.delivery);
    expect(JSON.stringify(sanitized)).not.toContain("real-sdk-fixture-secret");
  } finally {
    vi.unstubAllGlobals();
  }
});
