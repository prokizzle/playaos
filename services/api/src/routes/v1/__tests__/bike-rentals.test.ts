import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

// No route test may reach dustjunkie.app: the service and config modules are
// mocked whole, so client.ts is never loaded.
const validateApiKeyMock = vi.fn();
const getBikeRentalCatalogMock = vi.fn();
const listBikeRentalReservationsMock = vi.fn();
const listInterestedNotReservedMock = vi.fn();
const submitMemberBikeRentalRequestMock = vi.fn();
const requireDustjunkieConfigMock = vi.fn();
const captureExceptionMock = vi.fn();
const resolveEventScopeMock = vi.fn();
const getEventCampYearMock = vi.fn();
const getActiveYearMock = vi.fn();

vi.mock("@playa-os/portal-data/dustjunkie/service", () => ({
  getBikeRentalCatalog: getBikeRentalCatalogMock,
  listBikeRentalReservations: listBikeRentalReservationsMock,
  listInterestedNotReserved: listInterestedNotReservedMock,
  submitMemberBikeRentalRequest: submitMemberBikeRentalRequestMock,
}));

vi.mock("@playa-os/portal-data/dustjunkie/config", () => ({
  requireDustjunkieConfig: requireDustjunkieConfigMock,
}));

vi.mock("../../../lib/sentry", () => ({ captureException: captureExceptionMock }));

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: resolveEventScopeMock,
  getEventCampYear: getEventCampYearMock,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
}));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: getActiveYearMock }));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { bikeRentalsRouter } = await import("../bike-rentals");
const { errorHandler } = await import("../../../middleware/error-handler");
const { DustjunkieHttpError, DustjunkieNetworkError, DustjunkieNotEnabledError } = await import(
  "@playa-os/portal-data/dustjunkie/errors"
);
const { asAdmin, asMember, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import("./member-token-helpers");

bikeRentalsRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const TOKEN_EMAIL = "member@example.com";

const VALID_BODY = {
  model: "Premium Playa Chopper",
  firstName: "Dusty",
  lastName: "Rider",
  phone: "(775) 555-0123",
  billingStreet: "1 Esplanade",
  billingCity: "Gerlach",
  billingState: "NV",
  billingPostalCode: "89412",
  billingCountry: "US",
  agreementConfirmed: true,
};

const CATALOG_ITEM = {
  model: "Premium Playa Chopper",
  bikeType: "premium_chopper",
  framePreference: "standard",
  price: 250,
  deposit: 100,
  transportFee: 50,
  estimatedTotal: 400,
  totalCount: 4,
  ready: 2,
};

const RESERVATION = {
  id: "renter-1",
  name: "Dusty Rider",
  email: TOKEN_EMAIL,
  reservationType: "rental",
  bikeSummary: "Premium Playa Chopper",
  paymentAmount: 250,
  paymentStatus: "pending",
  rentalStatus: null,
  waiverStatus: "signed",
  depositStatus: null,
  deliveryType: "camp_delivery",
  reservedAt: "2026-06-01T00:00:00.000Z",
};

function withKey(scopes: string[] = ["members:read", "members:write"]) {
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes,
    plan: "free",
  });
}

function postRequest(headers: Record<string, string>, body: unknown = VALID_BODY) {
  return bikeRentalsRouter.request("/bike-rentals/requests", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  asMember();
  withKey();
  requireDustjunkieConfigMock.mockResolvedValue({
    appId: "app1",
    campId: "camp1",
    campName: "Test Camp",
    sourcePage: "test-portal",
  });
});

describe("GET /bike-rentals/catalog", () => {
  it("returns the catalog for the key's org on an org key alone", async () => {
    getBikeRentalCatalogMock.mockResolvedValue([CATALOG_ITEM]);
    const res = await bikeRentalsRouter.request("/bike-rentals/catalog", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [CATALOG_ITEM] });
    expect(getBikeRentalCatalogMock).toHaveBeenCalledWith(ORG, undefined);
  });

  it("passes the delivery mode through", async () => {
    getBikeRentalCatalogMock.mockResolvedValue([]);
    const res = await bikeRentalsRouter.request("/bike-rentals/catalog?delivery=individual_pickup", {
      headers: ORG_KEY_ONLY,
    });
    expect(res.status).toBe(200);
    expect(getBikeRentalCatalogMock).toHaveBeenCalledWith(ORG, "individual_pickup");
  });

  it("400s on an unknown delivery mode", async () => {
    const res = await bikeRentalsRouter.request("/bike-rentals/catalog?delivery=teleport", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(400);
    expect(getBikeRentalCatalogMock).not.toHaveBeenCalled();
  });

  it("403s without the members:read scope", async () => {
    withKey(["dues:read"]);
    const res = await bikeRentalsRouter.request("/bike-rentals/catalog", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(403);
    expect(getBikeRentalCatalogMock).not.toHaveBeenCalled();
  });

  it("403s when DustJunkie is not enabled for the camp, without reporting it to Sentry", async () => {
    getBikeRentalCatalogMock.mockRejectedValue(new DustjunkieNotEnabledError());
    const res = await bikeRentalsRouter.request("/bike-rentals/catalog", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "DustJunkie bike rentals are not enabled for this camp",
      code: "FORBIDDEN",
    });
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });

  it("502s on a vendor failure and reports it to Sentry with ids only", async () => {
    const vendorErr = new DustjunkieHttpError("DustJunkie API returned 500", 500);
    getBikeRentalCatalogMock.mockRejectedValue(vendorErr);
    const res = await bikeRentalsRouter.request("/bike-rentals/catalog", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "DustJunkie is unavailable", code: "UNKNOWN" });
    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    expect(captureExceptionMock).toHaveBeenCalledWith(vendorErr, { orgId: ORG, path: "/bike-rentals/catalog" });
  });
});

describe("GET /bike-rentals/waiver", () => {
  it("returns the waiver text, checkboxes and version", async () => {
    const res = await bikeRentalsRouter.request("/bike-rentals/waiver", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.version).toBe("2026-v1");
    expect(body.text).toContain("BICYCLE RENTAL AGREEMENT");
    expect(body.checkboxes).toHaveLength(3);
    expect(requireDustjunkieConfigMock).toHaveBeenCalledWith(ORG);
  });

  it("403s when DustJunkie is not enabled for the camp", async () => {
    requireDustjunkieConfigMock.mockRejectedValue(new DustjunkieNotEnabledError());
    const res = await bikeRentalsRouter.request("/bike-rentals/waiver", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(403);
  });
});

describe("POST /bike-rentals/requests", () => {
  it("submits for the acting member and returns 201", async () => {
    submitMemberBikeRentalRequestMock.mockResolvedValue({ requestId: "req-1", status: "pending" });
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ requestId: "req-1", status: "pending" });
    expect(submitMemberBikeRentalRequestMock).toHaveBeenCalledWith({
      orgId: ORG,
      profileId: SELF_PROFILE_ID,
      fallbackEmail: TOKEN_EMAIL,
      input: VALID_BODY,
    });
  });

  it("passes through duplicate: true when the service short-circuits a repeat submit (ADR-091)", async () => {
    submitMemberBikeRentalRequestMock.mockResolvedValue({ requestId: "req-earlier", status: null, duplicate: true });
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ requestId: "req-earlier", status: null, duplicate: true });
  });

  it("lets an applicant submit", async () => {
    submitMemberBikeRentalRequestMock.mockResolvedValue({ requestId: "req-2", status: null });
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember("applicant") });
    expect(res.status).toBe(201);
    expect(submitMemberBikeRentalRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: SELF_PROFILE_ID }),
    );
  });

  it("ignores a memberId in the body: an admin still requests only for themselves", async () => {
    submitMemberBikeRentalRequestMock.mockResolvedValue({ requestId: "req-3", status: "pending" });
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asAdmin() }, { ...VALID_BODY, memberId: OTHER_PROFILE_ID });
    expect(res.status).toBe(201);
    const [args] = submitMemberBikeRentalRequestMock.mock.calls[0];
    expect(args.profileId).toBe(SELF_PROFILE_ID);
    expect(args.input).not.toHaveProperty("memberId");
  });

  it("401s on an org key alone", async () => {
    const res = await postRequest(ORG_KEY_ONLY);
    expect(res.status).toBe(401);
    expect(submitMemberBikeRentalRequestMock).not.toHaveBeenCalled();
  });

  it("403s without the members:write scope", async () => {
    withKey(["members:read"]);
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(403);
    expect(submitMemberBikeRentalRequestMock).not.toHaveBeenCalled();
  });

  it("400s when agreementConfirmed is not true, with a string error message", async () => {
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() }, { ...VALID_BODY, agreementConfirmed: false });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Please fill in the required details");
    expect(body.code).toBe("VALIDATION");
    expect(body.details.fields).toEqual({ agreementConfirmed: "You must accept the rental agreement and waiver" });
    expect(submitMemberBikeRentalRequestMock).not.toHaveBeenCalled();
  });

  it("400s on a blank first name with the Waffles per-field message", async () => {
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() }, { ...VALID_BODY, firstName: "  " });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Please fill in the required details",
      code: "VALIDATION",
      details: { fields: { firstName: "First name is required" } },
    });
    expect(submitMemberBikeRentalRequestMock).not.toHaveBeenCalled();
  });

  it("400s when the service rejects the model, keeping its message and fields", async () => {
    submitMemberBikeRentalRequestMock.mockRejectedValue(
      new ValidationError("That bike is no longer available to book", { model: "Unavailable" }),
    );
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "That bike is no longer available to book",
      code: "VALIDATION",
      details: { fields: { model: "Unavailable" } },
    });
  });

  it("409s when the bike is sold out", async () => {
    submitMemberBikeRentalRequestMock.mockRejectedValue(new ConflictError("That bike is sold out"));
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That bike is sold out", code: "CONFLICT" });
  });

  it("403s when DustJunkie is not enabled for the camp", async () => {
    submitMemberBikeRentalRequestMock.mockRejectedValue(new DustjunkieNotEnabledError());
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(403);
  });

  it("502s on a vendor failure without sending the request body to Sentry", async () => {
    const vendorErr = new DustjunkieNetworkError("DustJunkie request failed");
    submitMemberBikeRentalRequestMock.mockRejectedValue(vendorErr);
    const res = await postRequest({ ...ORG_KEY_ONLY, ...asMember() });
    expect(res.status).toBe(502);
    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    const [captured, extras] = captureExceptionMock.mock.calls[0];
    expect(captured).toBe(vendorErr);
    expect(extras).toEqual({ orgId: ORG, path: "/bike-rentals/requests" });
    const serialized = JSON.stringify(captureExceptionMock.mock.calls);
    for (const value of [VALID_BODY.phone, VALID_BODY.billingStreet, VALID_BODY.lastName, TOKEN_EMAIL]) {
      expect(serialized).not.toContain(value);
    }
  });
});

describe("GET /bike-rentals/reservations", () => {
  it("401s on an org key alone", async () => {
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(listBikeRentalReservationsMock).not.toHaveBeenCalled();
  });

  it("403s without the members:read scope", async () => {
    withKey(["dues:read"]);
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listBikeRentalReservationsMock).not.toHaveBeenCalled();
  });

  it("scopes a member to their own reservations, with the token email as fallback", async () => {
    listBikeRentalReservationsMock.mockResolvedValue([RESERVATION]);
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [RESERVATION] });
    expect(listBikeRentalReservationsMock).toHaveBeenCalledWith(ORG, {
      scope: "member",
      profileId: SELF_PROFILE_ID,
      fallbackEmail: TOKEN_EMAIL,
    });
  });

  it("403s when a member names another member", async () => {
    const res = await bikeRentalsRouter.request(`/bike-rentals/reservations?memberId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(403);
    expect(listBikeRentalReservationsMock).not.toHaveBeenCalled();
  });

  it("gives an admin with no memberId the whole camp", async () => {
    listBikeRentalReservationsMock.mockResolvedValue([RESERVATION]);
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(res.status).toBe(200);
    expect(listBikeRentalReservationsMock).toHaveBeenCalledWith(ORG, { scope: "camp" });
  });

  it("gives a super_admin with no memberId the whole camp", async () => {
    listBikeRentalReservationsMock.mockResolvedValue([]);
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", {
      headers: { ...ORG_KEY_ONLY, ...asMember("super_admin") },
    });
    expect(res.status).toBe(200);
    expect(listBikeRentalReservationsMock).toHaveBeenCalledWith(ORG, { scope: "camp" });
  });

  it("lets an admin name a member, without borrowing the admin's own email", async () => {
    listBikeRentalReservationsMock.mockResolvedValue([]);
    const res = await bikeRentalsRouter.request(`/bike-rentals/reservations?memberId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(res.status).toBe(200);
    expect(listBikeRentalReservationsMock).toHaveBeenCalledWith(ORG, {
      scope: "member",
      profileId: OTHER_PROFILE_ID,
      fallbackEmail: null,
    });
  });

  it("404s when the named member is not in the key's org", async () => {
    listBikeRentalReservationsMock.mockRejectedValue(new NotFoundError("Member"));
    const res = await bikeRentalsRouter.request(`/bike-rentals/reservations?memberId=${OTHER_PROFILE_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Member not found", code: "NOT_FOUND" });
  });

  it("409s when the member's email is shared by another camp profile", async () => {
    listBikeRentalReservationsMock.mockRejectedValue(
      new ConflictError(
        "Several camp profiles share this email address, so its bike reservations cannot be attributed to one member",
      ),
    );
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "CONFLICT" });
    expect(captureExceptionMock).not.toHaveBeenCalled();
  });

  it("400s on a malformed memberId", async () => {
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations?memberId=not-a-uuid", {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(res.status).toBe(400);
    expect(listBikeRentalReservationsMock).not.toHaveBeenCalled();
  });

  it("502s on a vendor failure", async () => {
    listBikeRentalReservationsMock.mockRejectedValue(new DustjunkieHttpError("DustJunkie API returned 503", 503));
    const res = await bikeRentalsRouter.request("/bike-rentals/reservations", {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(res.status).toBe(502);
    expect(captureExceptionMock).toHaveBeenCalledWith(expect.any(DustjunkieHttpError), {
      orgId: ORG,
      path: "/bike-rentals/reservations",
    });
  });
});

describe("GET /bike-rentals/interested-not-reserved", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";
  const PATH = "/bike-rentals/interested-not-reserved";
  const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2027-08-29" };
  const annualResult = {
    year: 2026,
    eventId: null,
    items: [
      {
        userId: OTHER_PROFILE_ID,
        name: "Sandy",
        email: null,
        bikeTypePreference: "ebike",
        arrivalDate: null,
        unmatchable: true,
      },
    ],
  };

  beforeEach(() => {
    resolveEventScopeMock.mockReset();
    getActiveYearMock.mockReset();
    listInterestedNotReservedMock.mockReset();
    getActiveYearMock.mockResolvedValue({ year: 2026 });
    resolveEventScopeMock.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
    listInterestedNotReservedMock.mockResolvedValue(annualResult);
    // No legacy mapping by default: the event's camp year is its start year.
    getEventCampYearMock
      .mockReset()
      .mockImplementation(async (_org: string, e: { startDate: string | null }) =>
        e.startDate ? Number(e.startDate.slice(0, 4)) : null,
      );
  });

  it("uses the configured active camp year when no scope is sent, on an org key alone", async () => {
    const res = await bikeRentalsRouter.request(PATH, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(annualResult);
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: 2026, eventId: undefined });
    expect(listInterestedNotReservedMock).toHaveBeenCalledWith(ORG, { kind: "annual", year: 2026 });
  });

  it("400s when no scope is sent and no camp year is configured, never using the clock", async () => {
    getActiveYearMock.mockResolvedValue(null);
    const res = await bikeRentalsRouter.request(PATH, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(400);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(listInterestedNotReservedMock).not.toHaveBeenCalled();
  });

  it("reads an explicit event, with the event's start year when it has no mapping", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const res = await bikeRentalsRouter.request(`${PATH}?eventId=${EVENT_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(getActiveYearMock).not.toHaveBeenCalled();
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: undefined, eventId: EVENT_ID });
    expect(listInterestedNotReservedMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT_ID, year: 2027 });
  });

  it("reads an eventId-only event at its mapped camp year, not its start year (#2476)", async () => {
    // Mapped to 2026, starting 2027: the main-event fallback joins member_camp_years and the mapping
    // on this year, so the start year would drop every 2026 annual answer.
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    getEventCampYearMock.mockResolvedValueOnce(2026);
    const res = await bikeRentalsRouter.request(`${PATH}?eventId=${EVENT_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(getEventCampYearMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ id: EVENT_ID }));
    expect(listInterestedNotReservedMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT_ID, year: 2026 });
  });

  it("reads the active year's sole mapped event at its mapped year when no scope is sent (#2487 review)", async () => {
    getActiveYearMock.mockResolvedValue({ year: 2027 });
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    getEventCampYearMock.mockResolvedValue(2026);
    const res = await bikeRentalsRouter.request(PATH, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(listInterestedNotReservedMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT_ID, year: 2026 });
  });

  it("maps a year with exactly one event to that event, keeping the requested year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event });
    const res = await bikeRentalsRouter.request(`${PATH}?year=2027`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(listInterestedNotReservedMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT_ID, year: 2027 });
  });

  it("400s for an undated event when no year is sent, asking for year", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const res = await bikeRentalsRouter.request(`${PATH}?eventId=${EVENT_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION",
      error: "This event has no start date or camp year. Specify year to read it",
      details: { fields: { year: "Required for an event with no start date or camp year" } },
    });
    expect(listInterestedNotReservedMock).not.toHaveBeenCalled();
  });

  it("reads an undated event with an explicit year (playa-0i3qp.22)", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: { ...event, startDate: null } });
    const res = await bikeRentalsRouter.request(`${PATH}?eventId=${EVENT_ID}&year=2027`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(200);
    expect(listInterestedNotReservedMock).toHaveBeenCalledWith(ORG, { kind: "event", eventId: EVENT_ID, year: 2027 });
  });

  it("409s with EVENT_REQUIRED when the year matches several events", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [{ ...event, endDate: null }],
    });
    const res = await bikeRentalsRouter.request(`${PATH}?year=2027`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2027 } });
    expect(listInterestedNotReservedMock).not.toHaveBeenCalled();
  });

  it("404s for an event outside the org", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
    const res = await bikeRentalsRouter.request(`${PATH}?eventId=${EVENT_ID}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(404);
  });

  it.each([
    ["eventId=nope", "eventId"],
    ["year=1999", "year"],
  ])("400s for %s with the standard error envelope, before resolving", async (query, field) => {
    const res = await bikeRentalsRouter.request(`${PATH}?${query}`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: unknown; code: unknown; details?: { fields?: Record<string, string> } };
    expect(body).toMatchObject({ error: "Invalid request parameters", code: "VALIDATION" });
    expect(typeof body.details?.fields?.[field]).toBe("string");
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
  });

  it("500s when the interest data cannot be read: a DB failure is not a vendor outage", async () => {
    listInterestedNotReservedMock.mockRejectedValue(new Error("connection terminated"));
    const res = await bikeRentalsRouter.request("/bike-rentals/interested-not-reserved", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error", code: "UNKNOWN" });
  });

  it("502s when the DustJunkie reservations cannot be read", async () => {
    listInterestedNotReservedMock.mockRejectedValue(new DustjunkieHttpError("DustJunkie API returned 500", 500));
    const res = await bikeRentalsRouter.request("/bike-rentals/interested-not-reserved", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(502);
  });

  it("403s when DustJunkie is not enabled for the camp", async () => {
    listInterestedNotReservedMock.mockRejectedValue(new DustjunkieNotEnabledError());
    const res = await bikeRentalsRouter.request("/bike-rentals/interested-not-reserved", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(403);
  });
});
