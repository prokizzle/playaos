import { afterEach, describe, expect, it, vi } from "vitest";

import { myBikeReservationSchema, submitDustjunkieReservationRequest } from "./reservation";
import { dustjunkieWaiverVersion } from "./waiver";

// `Response.ok` is derived from `status` (2xx), so status alone controls it.
const mockFetch = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }) as unknown as Response,
  );

const baseInput = {
  email: "cat@example.com",
  firstName: "Cat",
  lastName: "Moreau",
  phone: "555-123-4567",
  billing: {
    street: "123 Esplanade",
    city: "Black Rock City",
    state: "NV",
    postalCode: "89412",
    country: "United States",
  },
  bikeType: "ebike",
  displayName: "Classic Playa Cruiser",
  framePreference: "standard" as const,
  delivery: "camp_delivery" as const,
  agreementConfirmed: true,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("submitDustjunkieReservationRequest", () => {
  it("POSTs the mirrored payload to submit-reservation-request and returns the request id/status", async () => {
    const fetchSpy = mockFetch({ request: { id: "req_42", status: "pending" } });

    const result = await submitDustjunkieReservationRequest(baseInput);

    expect(result).toEqual({ requestId: "req_42", status: "pending" });

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/functions\/submit-reservation-request$/);
    expect(init?.method).toBe("POST");
    const payload = JSON.parse(init?.body as string);
    expect(payload).toMatchObject({
      first_name: "Cat",
      last_name: "Moreau",
      email: "cat@example.com",
      phone: "555-123-4567",
      billing_street: "123 Esplanade",
      billing_city: "Black Rock City",
      billing_state: "NV",
      billing_postal_code: "89412",
      billing_country: "United States",
      fulfillment_option: "camp_transport",
      camp_name: "Waffles and House",
      total_quantity: 1,
      waiver_signed: true,
      waiver_version: dustjunkieWaiverVersion(),
      agreement_checkboxes_confirmed: true,
      source_page: "wafflecamp-member-portal",
    });
    // No price fields are sent — DustJunkie derives the amount.
    expect(payload.bikePrice).toBeUndefined();
    expect(payload.securityDeposit).toBeUndefined();
    expect(payload.bike_selections).toEqual([
      { bike_type: "ebike", display_name: "Classic Playa Cruiser", frame_preference: "standard", quantity: 1 },
    ]);
  });

  it("maps in-camp pickup to the pickup fulfillment option with no camp_name", async () => {
    const fetchSpy = mockFetch({ request: { id: "r1" } });
    await submitDustjunkieReservationRequest({ ...baseInput, delivery: "individual_pickup" });
    const payload = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string);
    expect(payload.fulfillment_option).toBe("pickup");
    expect(payload.camp_name).toBeNull();
  });

  it("throws a clear error when a 200 body isn't the expected object shape", async () => {
    // Valid JSON, wrong shape (array) — the vendor body parses but fails the schema.
    mockFetch([1, 2, 3]);
    await expect(submitDustjunkieReservationRequest(baseInput)).rejects.toThrow(/unexpected reservation response/);
  });

  it("throws instead of reporting false success when a 200 body omits `request`", async () => {
    // A bare `{}` (or vendor error envelope) must NOT be treated as a submission.
    mockFetch({});
    await expect(submitDustjunkieReservationRequest(baseInput)).rejects.toThrow(/unexpected reservation response/);
  });

  it("throws when the vendor returns a non-JSON body", async () => {
    mockFetch("not json at all");
    await expect(submitDustjunkieReservationRequest(baseInput)).rejects.toThrow(/non-JSON response/);
  });

  it("throws on a non-OK response", async () => {
    mockFetch("forbidden", 403);
    await expect(submitDustjunkieReservationRequest(baseInput)).rejects.toThrow(/403/);
  });
});

describe("dustjunkieWaiverVersion", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("falls back to the default when the env override is blank/whitespace", () => {
    vi.stubEnv("DUSTJUNKIE_WAIVER_VERSION", "   ");
    expect(dustjunkieWaiverVersion()).toBe("2026-v1");
  });

  it("uses a non-blank env override", () => {
    vi.stubEnv("DUSTJUNKIE_WAIVER_VERSION", "2027-v2");
    expect(dustjunkieWaiverVersion()).toBe("2027-v2");
  });
});

describe("myBikeReservationSchema", () => {
  const validForm = {
    model: "Single Speed Cruiser",
    firstName: "Cat",
    lastName: "Moreau",
    phone: "555-123-4567",
    billingStreet: "123 Esplanade",
    billingCity: "Black Rock City",
    billingState: "NV",
    billingPostalCode: "89412",
    billingCountry: "United States",
    agreementConfirmed: true as const,
  };

  it("accepts a fully-completed form", () => {
    expect(myBikeReservationSchema.safeParse(validForm).success).toBe(true);
  });

  it("rejects a phone with fewer than 10 digits", () => {
    const result = myBikeReservationSchema.safeParse({ ...validForm, phone: "555-1234" });
    expect(result.success).toBe(false);
  });

  it("rejects when the waiver is not confirmed", () => {
    const result = myBikeReservationSchema.safeParse({ ...validForm, agreementConfirmed: false });
    expect(result.success).toBe(false);
  });

  it("rejects a missing billing field", () => {
    const result = myBikeReservationSchema.safeParse({ ...validForm, billingCity: "" });
    expect(result.success).toBe(false);
  });
});
