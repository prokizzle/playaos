import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const getActiveCampYearMock = vi.fn();

// The configured camp year (null: none configured), read through services/api's configuredCampYear.
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: async (orgId: string) => {
    const year = await getActiveCampYearMock(orgId);
    return year === null ? null : { year };
  },
}));
const resolveEventScopeMock = vi.fn();
const getEventCampYearMock = vi.fn();
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: (...args: unknown[]) => resolveEventScopeMock(...args),
  getEventCampYear: (...args: unknown[]) => getEventCampYearMock(...args),
}));
const getResolvedPackingListMock = vi.fn();
const setPackingItemStatusMock = vi.fn();
const listPersonalItemsMock = vi.fn();
const createPersonalItemMock = vi.fn();
const togglePersonalItemStatusMock = vi.fn();
const deletePersonalItemMock = vi.fn();
const unpackAllForYearMock = vi.fn();
const isKnownPackingSlugMock = vi.fn();
const listPackingCampAdminMock = vi.fn();
const upsertPackingCampItemMock = vi.fn();
const createPackingCategoryMock = vi.fn();
const updatePackingCategoryMock = vi.fn();
const deletePackingCategoryMock = vi.fn();
const deletePackingCampItemBySlugMock = vi.fn();

vi.mock("@playa-os/portal-data/queries/packing", () => ({
  isKnownPackingSlug: (...args: unknown[]) => isKnownPackingSlugMock(...args),
}));

vi.mock("@playa-os/portal-data/queries/packing-camp", () => ({
  listPackingCampAdmin: (...args: unknown[]) => listPackingCampAdminMock(...args),
  upsertPackingCampItem: (...args: unknown[]) => upsertPackingCampItemMock(...args),
  createPackingCategory: (...args: unknown[]) => createPackingCategoryMock(...args),
  updatePackingCategory: (...args: unknown[]) => updatePackingCategoryMock(...args),
  deletePackingCategory: (...args: unknown[]) => deletePackingCategoryMock(...args),
  deletePackingCampItemBySlug: (...args: unknown[]) => deletePackingCampItemBySlugMock(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    getResolvedPackingList: getResolvedPackingListMock,
    setPackingItemStatus: setPackingItemStatusMock,
    listPersonalItems: listPersonalItemsMock,
    createPersonalItem: createPersonalItemMock,
    togglePersonalItemStatus: togglePersonalItemStatusMock,
    deletePersonalItem: deletePersonalItemMock,
    unpackAllForYear: unpackAllForYearMock,
  };
});

vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { packingRouter } = await import("../packing");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asMember, asAdmin, asInactiveAdmin, SELF_SUB } = await import("./member-token-helpers");

packingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const ITEM_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const FOREIGN_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function authed() {
  return { ...ORG_KEY_ONLY, ...asMember() };
}

beforeEach(() => {
  vi.clearAllMocks();
  getActiveCampYearMock.mockResolvedValue(2027);
  // A year with no event stays on the annual path, so year-only requests keep their year.
  resolveEventScopeMock.mockImplementation(async ({ year }: { year: number }) => ({ status: "annual", year }));
  // No camp-year mapping by default: an event's storage year is its start year.
  getEventCampYearMock.mockImplementation(async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
  );
  asMember();
  isKnownPackingSlugMock.mockResolvedValue(true);
  setPackingItemStatusMock.mockResolvedValue(true);
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("GET /packing", () => {
  it("returns the resolved list for the acting member", async () => {
    getResolvedPackingListMock.mockResolvedValue([
      {
        slug: "shelter-setup/rebar-caps",
        category: "Shelter Setup",
        name: "Rebar caps",
        notes: null,
        shelters: ["tent"],
        qty: 12,
        unit: null,
        source: null,
        contested: null,
        sortOrder: 1,
        layer: "global",
        status: "need",
        memberNotes: null,
        containerId: null,
        containerName: null,
      },
    ]);

    const res = await packingRouter.request("/packing?year=2026", { headers: authed() });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.year).toBe(2026);
    expect(body.items[0].slug).toBe("shelter-setup/rebar-caps");
    // The subject is always the token's own `sub` — there is no memberId to widen.
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: SELF_SUB, orgId: ORG, year: 2026 }),
    );
  });

  it("defaults year to the camp active year", async () => {
    getResolvedPackingListMock.mockResolvedValue([]);
    const res = await packingRouter.request("/packing", { headers: authed() });
    expect(res.status).toBe(200);
    expect(getActiveCampYearMock).toHaveBeenCalledWith(ORG);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2027 }));
    expect(await res.json()).toMatchObject({ year: 2027 });
  });

  it("answers 400 with no configured camp year, never the clock's year (playa-0i3qp.11.5.8)", async () => {
    // Before: the server clock's year (here 2031) and that year's list. Now: 400, read nothing.
    vi.useFakeTimers({ now: new Date("2031-06-01T12:00:00Z"), toFake: ["Date"] });
    try {
      getActiveCampYearMock.mockResolvedValue(null);
      const res = await packingRouter.request("/packing", { headers: authed() });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "VALIDATION" });
      expect(getResolvedPackingListMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("401s on an org key alone (ADR-086 fails closed)", async () => {
    const res = await packingRouter.request("/packing", { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getResolvedPackingListMock).not.toHaveBeenCalled();
  });
});

// playa-0i3qp.11.5.12: the shelter filter reads the member's assignment in the request's event, or
// in the annual year when that year has no event. An event-created shelter stores no year.
describe("GET /packing shelter scope", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";

  beforeEach(() => {
    getResolvedPackingListMock.mockResolvedValue([]);
  });

  it("scopes the shelter filter to the requested event", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event",
      event: { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2026-08-24" },
    });
    const res = await packingRouter.request(`/packing?eventId=${EVENT_ID}`, { headers: authed() });
    expect(res.status).toBe(200);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2026, shelterScope: { kind: "event", eventId: EVENT_ID } }),
    );
  });

  it("resolves a year with one event to that event, not the annual branch", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event",
      event: { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: "2026-08-24" },
    });
    await packingRouter.request("/packing?year=2026", { headers: authed() });
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ shelterScope: { kind: "event", eventId: EVENT_ID } }),
    );
  });

  it("uses the annual branch for a year with no event", async () => {
    await packingRouter.request("/packing?year=2025", { headers: authed() });
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2025, shelterScope: { kind: "annual", year: 2025 } }),
    );
  });

  it("reads no assignment on the active-year default and keeps the explicit shelter", async () => {
    await packingRouter.request("/packing?shelter=rv", { headers: authed() });
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2027, shelterScope: { kind: "none" }, shelter: "rv" }),
    );
  });
});

describe("PUT /packing/items/status", () => {
  it("returns 404 when the write was skipped because the item is gone", async () => {
    setPackingItemStatusMock.mockResolvedValue(false);
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", year: 2026 }),
    });
    expect(res.status).toBe(404);
  });

  it("writes the status keyed on slug, taken from the body", async () => {
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", year: 2026 }),
    });
    expect(res.status).toBe(200);
    // Slug carries a `/`; it must survive intact rather than being split by a path.
    expect(setPackingItemStatusMock).toHaveBeenCalledWith(SELF_SUB, "water/1-5-gal-person-day", 2026, "packed");
    // Validated against the caller's own org + year before the write.
    expect(isKnownPackingSlugMock).toHaveBeenCalledWith({
      supabaseUserId: SELF_SUB,
      orgId: ORG,
      year: 2026,
      shelterScope: { kind: "annual", year: 2026 },
      slug: "water/1-5-gal-person-day",
      shelter: undefined,
    });
  });

  // The resolver filters base items by shelter, so validating without the caller's
  // override resolves their *assigned* shelter instead — a yurt-only item would be
  // rejected for a tent-assigned member who is looking at the yurt list.
  it("passes the shelter override through to validation", async () => {
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "shelter-setup/yurt-poles", status: "have", year: 2026, shelter: "yurt" }),
    });
    expect(res.status).toBe(200);
    expect(isKnownPackingSlugMock).toHaveBeenCalledWith(expect.objectContaining({ shelter: "yurt" }));
  });

  // setPackingItemStatus upserts any slug it is handed, with no FK and no org check.
  // A synthetic `camp:<uuid>` slug from another camp would otherwise be writable by
  // anyone holding a valid key for a different org.
  it("400s on a slug that does not resolve in the caller's list, and does not write", async () => {
    isKnownPackingSlugMock.mockResolvedValue(false);
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "camp:99999999-9999-4999-8999-999999999999", status: "packed" }),
    });
    expect(res.status).toBe(400);
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
  });

  it("rejects a status outside the enum", async () => {
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/x", status: "definitely-not-a-status" }),
    });
    expect(res.status).toBe(400);
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
  });

  it("401s on an org key alone", async () => {
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/x", status: "packed" }),
    });
    expect(res.status).toBe(401);
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
  });
});

describe("personal items", () => {
  it("lists only the acting member's rows", async () => {
    listPersonalItemsMock.mockResolvedValue([
      {
        id: ITEM_ID,
        catalogItemId: null,
        name: "Goggles",
        category: "Dust",
        tags: [],
        qty: 1,
        unit: null,
        status: "need",
        containerId: null,
        notes: null,
      },
    ]);
    const res = await packingRouter.request("/packing/personal-items", { headers: authed() });
    expect(res.status).toBe(200);
    expect((await res.json()).items[0].id).toBe(ITEM_ID);
    expect(listPersonalItemsMock).toHaveBeenCalledWith(SELF_SUB, undefined);
  });

  it("creates and returns 201", async () => {
    createPersonalItemMock.mockResolvedValue({ id: ITEM_ID });
    const res = await packingRouter.request("/packing/personal-items", {
      method: "POST",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Goggles", category: "Dust", qty: 2 }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: ITEM_ID });
    expect(createPersonalItemMock).toHaveBeenCalledWith(
      SELF_SUB,
      expect.objectContaining({ name: "Goggles", category: "Dust", qty: 2 }),
    );
  });

  // togglePersonalItemStatus flips need <-> have; it never sets "packed".
  it("toggles an owned item between need and have", async () => {
    listPersonalItemsMock.mockResolvedValue([{ id: ITEM_ID }]);
    const res = await packingRouter.request(`/packing/personal-items/${ITEM_ID}`, {
      method: "PATCH",
      headers: authed(),
    });
    expect(res.status).toBe(200);
    expect(togglePersonalItemStatusMock).toHaveBeenCalledWith(SELF_SUB, ITEM_ID);
  });

  it("deletes an owned item", async () => {
    listPersonalItemsMock.mockResolvedValue([{ id: ITEM_ID }]);
    const res = await packingRouter.request(`/packing/personal-items/${ITEM_ID}`, {
      method: "DELETE",
      headers: authed(),
    });
    expect(res.status).toBe(200);
    expect(deletePersonalItemMock).toHaveBeenCalledWith(SELF_SUB, ITEM_ID);
  });
});

describe("cross-member deny", () => {
  // The domain helpers scope by supabaseUserId, so a foreign id matches nothing
  // and no-ops. A 200 would report a write that never happened, so the route
  // checks ownership and 404s — and 404 rather than 403 so an id cannot be used
  // to probe for another member's rows.
  it("404s toggling another member's item, and does not write", async () => {
    listPersonalItemsMock.mockResolvedValue([{ id: ITEM_ID }]);
    const res = await packingRouter.request(`/packing/personal-items/${FOREIGN_ID}`, {
      method: "PATCH",
      headers: authed(),
    });
    expect(res.status).toBe(404);
    expect(await res.text()).toContain(FOREIGN_ID);
    expect(togglePersonalItemStatusMock).not.toHaveBeenCalled();
  });

  it("404s deleting another member's item, and does not write", async () => {
    listPersonalItemsMock.mockResolvedValue([{ id: ITEM_ID }]);
    const res = await packingRouter.request(`/packing/personal-items/${FOREIGN_ID}`, {
      method: "DELETE",
      headers: authed(),
    });
    expect(res.status).toBe(404);
    expect(deletePersonalItemMock).not.toHaveBeenCalled();
  });

  it("an admin token is still scoped to itself — packing has no memberId to widen", async () => {
    getResolvedPackingListMock.mockResolvedValue([]);
    const res = await packingRouter.request("/packing", { headers: { ...ORG_KEY_ONLY, ...asMember("admin") } });
    expect(res.status).toBe(200);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(expect.objectContaining({ supabaseUserId: SELF_SUB }));
  });
});

describe("GET /packing/camp-items (PLA-1204)", () => {
  const campItem = {
    slug: "shelter/rebar-caps",
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    categoryId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    categoryName: "Shelter",
    name: "Rebar caps",
    notes: null,
    sortOrder: 0,
    overridesSlug: "shelter/rebar-caps",
  };

  it("lists camp-layer items for an admin", async () => {
    const result = {
      categories: [{ id: campItem.categoryId, name: "Shelter", sortOrder: 0 }],
      items: [{ ...campItem, usageCount: 2 }],
      year: 2025,
    };
    listPackingCampAdminMock.mockResolvedValue(result);
    const res = await packingRouter.request("/packing/camp-items?year=2025", {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
    expect(listPackingCampAdminMock).toHaveBeenCalledWith(ORG, 2025);
  });

  it("reads the org-wide camp list with the active year's counts when neither eventId nor year is sent", async () => {
    // ADR-132 rule 3: the camp layer is organization-wide (playa-0i3qp.11.42), so no scope is not a 400.
    // A year distinct from the suite default, so the assertion proves the handler passes the active year on.
    getActiveCampYearMock.mockResolvedValue(2031);
    listPackingCampAdminMock.mockResolvedValue({ categories: [], items: [], year: 2031 });
    const res = await packingRouter.request("/packing/camp-items", { headers: { ...ORG_KEY_ONLY, ...asAdmin() } });
    expect(res.status).toBe(200);
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(getActiveCampYearMock).toHaveBeenCalledWith(ORG);
    expect(listPackingCampAdminMock).toHaveBeenCalledWith(ORG, 2031);
  });

  it("403s for a non-admin member", async () => {
    const res = await packingRouter.request("/packing/camp-items", { headers: authed() });
    expect(res.status).toBe(403);
    expect(listPackingCampAdminMock).not.toHaveBeenCalled();
  });

  it("403s for an inactive admin", async () => {
    const res = await packingRouter.request("/packing/camp-items", {
      headers: { ...ORG_KEY_ONLY, ...asInactiveAdmin() },
    });
    expect(res.status).toBe(403);
    expect(listPackingCampAdminMock).not.toHaveBeenCalled();
  });
});

describe("PUT /packing/camp-items (PLA-1204)", () => {
  const body = {
    slug: "shelter/rebar-caps",
    name: "Rebar caps",
    category: "Shelter",
    notes: "Buy orange",
    sortOrder: 1,
  };
  const upserted = {
    slug: "shelter/rebar-caps",
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    categoryId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    categoryName: "Shelter",
    name: "Rebar caps",
    notes: "Buy orange",
    sortOrder: 1,
    overridesSlug: "shelter/rebar-caps",
  };

  it("upserts for an admin", async () => {
    upsertPackingCampItemMock.mockResolvedValue(upserted);
    const res = await packingRouter.request("/packing/camp-items", {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(upserted);
    expect(upsertPackingCampItemMock).toHaveBeenCalledWith(ORG, body);
  });

  it("403s for a non-admin member", async () => {
    const res = await packingRouter.request("/packing/camp-items", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(403);
    expect(upsertPackingCampItemMock).not.toHaveBeenCalled();
  });

  it("403s for an inactive admin", async () => {
    const res = await packingRouter.request("/packing/camp-items", {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, ...asInactiveAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(403);
    expect(upsertPackingCampItemMock).not.toHaveBeenCalled();
  });
});

describe("admin packing writes require admin member token", () => {
  it("creates a category", async () => {
    const res = await packingRouter.request("/packing/camp-categories", {
      method: "POST",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Water", sortOrder: 2 }),
    });
    expect(res.status).toBe(201);
    expect(createPackingCategoryMock).toHaveBeenCalledWith(ORG, { name: "Water", sortOrder: 2 });
  });

  it("deletes items by slug", async () => {
    const res = await packingRouter.request("/packing/camp-items", {
      method: "DELETE",
      headers: { ...ORG_KEY_ONLY, ...asAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "shelter-setup/rebar-caps" }),
    });
    expect(res.status).toBe(200);
    expect(deletePackingCampItemBySlugMock).toHaveBeenCalledWith(ORG, "shelter-setup/rebar-caps");
  });

  it("denies non-admins before category mutations", async () => {
    const res = await packingRouter.request("/packing/camp-categories", {
      method: "POST",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Water" }),
    });
    expect(res.status).toBe(403);
    expect(createPackingCategoryMock).not.toHaveBeenCalled();
  });

  it.each([
    ["PATCH", "/packing/camp-categories/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { name: "Water" }],
    ["DELETE", "/packing/camp-categories/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", undefined],
    ["DELETE", "/packing/camp-items", { slug: "camp:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }],
  ])("denies non-admin %s %s before mutation", async (method, path, body) => {
    const res = await packingRouter.request(path, {
      method,
      headers: {
        ...authed(),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    expect(res.status).toBe(403);
    expect(updatePackingCategoryMock).not.toHaveBeenCalled();
    expect(deletePackingCategoryMock).not.toHaveBeenCalled();
    expect(deletePackingCampItemBySlugMock).not.toHaveBeenCalled();
  });
});

it("defaults status writes to the camp active year", async () => {
  const res = await packingRouter.request("/packing/items/status", {
    method: "PUT",
    headers: { ...authed(), "Content-Type": "application/json" },
    body: JSON.stringify({ slug: "water/item", status: "have" }),
  });
  expect(res.status).toBe(200);
  expect(setPackingItemStatusMock).toHaveBeenCalledWith(SELF_SUB, "water/item", 2027, "have");
  expect(isKnownPackingSlugMock).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, year: 2027 }));
});

it("defaults admin camp-layer queries to the camp active year", async () => {
  listPackingCampAdminMock.mockResolvedValue({ categories: [], items: [], year: 2027 });
  const res = await packingRouter.request("/packing/camp-items", { headers: { ...ORG_KEY_ONLY, ...asAdmin() } });
  expect(res.status).toBe(200);
  expect(listPackingCampAdminMock).toHaveBeenCalledWith(ORG, 2027);
});

describe("event scope (ADR-132, playa-0i3qp.11.3.10)", () => {
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const event = (id: string, startDate: string | null) => ({
    status: "event",
    event: { id, name: id, slug: id, startDate, status: "published" },
  });

  it("reads an explicit eventId's year", async () => {
    resolveEventScopeMock.mockResolvedValue(event(EVENT_A, "2028-05-01"));
    getResolvedPackingListMock.mockResolvedValue([]);
    const res = await packingRouter.request(`/packing?eventId=${EVENT_A}`, { headers: authed() });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ year: 2028 });
    expect(resolveEventScopeMock).toHaveBeenCalledWith({ orgId: ORG, year: undefined, eventId: EVENT_A });
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2028 }));
    expect(getActiveCampYearMock).not.toHaveBeenCalled();
  });

  it("writes status at the event's year", async () => {
    resolveEventScopeMock.mockResolvedValue(event(EVENT_B, "2028-08-25"));
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", eventId: EVENT_B }),
    });
    expect(res.status).toBe(200);
    expect(setPackingItemStatusMock).toHaveBeenCalledWith(SELF_SUB, "water/1-5-gal-person-day", 2028, "packed");
  });

  it("answers an ambiguous year-only request with 409 EVENT_REQUIRED and never reads or writes", async () => {
    const candidate = (id: string) => ({ id, name: id, slug: id, startDate: null, endDate: null, status: "published" });
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2028,
      candidates: [candidate(EVENT_A), candidate(EVENT_B)],
    });
    const list = await packingRouter.request("/packing?year=2028", { headers: authed() });
    const write = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", year: 2028 }),
    });
    const camp = await packingRouter.request("/packing/camp-items?year=2028", {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    for (const res of [list, write, camp]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    }
    expect(getResolvedPackingListMock).not.toHaveBeenCalled();
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
    expect(listPackingCampAdminMock).not.toHaveBeenCalled();
  });

  it("rejects a foreign eventId with 404, and a disagreeing year with 404 for a member but 400 for an admin", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_not_found", eventId: EVENT_A });
    expect((await packingRouter.request(`/packing?eventId=${EVENT_A}`, { headers: authed() })).status).toBe(404);
    resolveEventScopeMock.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2030 });
    // A member's 400 would confirm an event they cannot see exists (ADR-128, playa-0i3qp.11.3.18).
    const mismatch = await packingRouter.request(`/packing?eventId=${EVENT_A}&year=2030`, { headers: authed() });
    expect(mismatch.status).toBe(404);
    const adminMismatch = await packingRouter.request(`/packing?eventId=${EVENT_A}&year=2030`, {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(adminMismatch.status).toBe(400);
    expect(getResolvedPackingListMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId with the standard 400 envelope", async () => {
    const res = await packingRouter.request("/packing?eventId=nope", { headers: authed() });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
  });

  it("reads an event mapped to camp year 2026 at 2026, though it starts in 2027", async () => {
    resolveEventScopeMock.mockResolvedValue(event(EVENT_A, "2027-01-02"));
    getEventCampYearMock.mockResolvedValue(2026);
    getResolvedPackingListMock.mockResolvedValue([]);
    const res = await packingRouter.request(`/packing?eventId=${EVENT_A}`, { headers: authed() });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ year: 2026 });
    expect(getEventCampYearMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ id: EVENT_A }));
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2026 }));
  });

  it("writes an undated event's status at its mapped camp year", async () => {
    resolveEventScopeMock.mockResolvedValue(event(EVENT_B, null));
    getEventCampYearMock.mockResolvedValue(2025);
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: { ...authed(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", eventId: EVENT_B }),
    });
    expect(res.status).toBe(200);
    expect(setPackingItemStatusMock).toHaveBeenCalledWith(SELF_SUB, "water/1-5-gal-person-day", 2025, "packed");
  });

  it("400s an undated, unmapped event without a year, and reads nothing", async () => {
    resolveEventScopeMock.mockResolvedValue(event(EVENT_A, null));
    const res = await packingRouter.request(`/packing?eventId=${EVENT_A}`, { headers: authed() });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
    expect(getResolvedPackingListMock).not.toHaveBeenCalled();
    expect(getActiveCampYearMock).not.toHaveBeenCalled();
  });

  it("keeps the active-year default when no scope is sent", async () => {
    getResolvedPackingListMock.mockResolvedValue([]);
    await packingRouter.request("/packing", { headers: authed() });
    expect(resolveEventScopeMock).not.toHaveBeenCalled();
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(expect.objectContaining({ year: 2027 }));
  });
});

describe("POST /packing/unpack-all (playa-0i3qp.11.64)", () => {
  const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

  function unpack(body: Record<string, unknown>, headers: Record<string, string> = authed()) {
    return packingRouter.request("/packing/unpack-all", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  beforeEach(() => {
    unpackAllForYearMock.mockResolvedValue({ unpacked: 3, unplaced: 2 });
  });

  it("unpacks the event's camp year for the acting member", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event",
      event: { id: EVENT_A, name: "Main Burn", slug: "main-burn", startDate: "2028-08-25", status: "published" },
    });
    const res = await unpack({ eventId: EVENT_A });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, year: 2028, unpacked: 3, unplaced: 2 });
    expect(unpackAllForYearMock).toHaveBeenCalledWith(SELF_SUB, 2028);
  });

  it("refuses an archived event with 403 EVENT_READ_ONLY and writes nothing", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event",
      event: { id: EVENT_A, name: "Main Burn", slug: "main-burn", startDate: "2028-08-25", status: "archived" },
    });
    const res = await unpack({ eventId: EVENT_A });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(unpackAllForYearMock).not.toHaveBeenCalled();
  });

  it("unpacks an explicit annual year", async () => {
    const res = await unpack({ year: 2026 });
    expect(res.status).toBe(200);
    expect(unpackAllForYearMock).toHaveBeenCalledWith(SELF_SUB, 2026);
  });

  it("refuses a request with no year or eventId and never falls back to the active year", async () => {
    const res = await unpack({});
    expect(res.status).toBe(400);
    expect(getActiveCampYearMock).not.toHaveBeenCalled();
    expect(unpackAllForYearMock).not.toHaveBeenCalled();
  });

  it("answers an ambiguous year with 409 EVENT_REQUIRED and writes nothing", async () => {
    // Two live events: an empty or all-archived candidate list would be a write refusal instead.
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2028,
      candidates: [
        { id: EVENT_A, name: "Main Burn", slug: "main-burn", startDate: "2028-08-25", status: "published" },
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          name: "Retreat",
          slug: "retreat",
          startDate: "2028-04-10",
          status: "published",
        },
      ],
    });
    const res = await unpack({ year: 2028 });
    expect(res.status).toBe(409);
    expect(unpackAllForYearMock).not.toHaveBeenCalled();
  });

  it("requires a member token and members:write", async () => {
    expect((await unpack({ year: 2026 }, ORG_KEY_ONLY)).status).toBe(401);
    validateApiKeyMock.mockResolvedValue({
      orgId: ORG,
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["members:read"],
      plan: "free",
    });
    expect((await unpack({ year: 2026 })).status).toBe(403);
    expect(unpackAllForYearMock).not.toHaveBeenCalled();
  });
});

describe("member packing routes hide a draft eventId (ADR-128, playa-0i3qp.11.3.18)", () => {
  const DRAFT_ID = "44444444-4444-4444-8444-444444444444";
  const draft = { id: DRAFT_ID, name: "Next", slug: "next", status: "draft", startDate: "2027-08-24" };
  const json = (headers: Record<string, string>) => ({ ...headers, "Content-Type": "application/json" });

  beforeEach(() => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: draft });
    getResolvedPackingListMock.mockResolvedValue([]);
  });

  it("answers a member's draft eventId with 404 on read, status write and unpack-all, touching nothing", async () => {
    expect((await packingRouter.request(`/packing?eventId=${DRAFT_ID}`, { headers: authed() })).status).toBe(404);
    const status = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: json(authed()),
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", eventId: DRAFT_ID }),
    });
    expect(status.status).toBe(404);
    const unpack = await packingRouter.request("/packing/unpack-all", {
      method: "POST",
      headers: json(authed()),
      body: JSON.stringify({ eventId: DRAFT_ID }),
    });
    expect(unpack.status).toBe(404);
    expect(getResolvedPackingListMock).not.toHaveBeenCalled();
    expect(isKnownPackingSlugMock).not.toHaveBeenCalled();
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
    expect(unpackAllForYearMock).not.toHaveBeenCalled();
  });

  const PUBLISHED_ID = "55555555-5555-4555-8555-555555555555";
  const published = { ...draft, id: PUBLISHED_ID, slug: "main", status: "published" };

  it("reads a member's year-only list on a draft-only year as annual, never the draft's shelters", async () => {
    const res = await packingRouter.request("/packing?year=2027", { headers: authed() });
    expect(res.status).toBe(200);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2027, shelterScope: { kind: "annual", year: 2027 } }),
    );
    expect(JSON.stringify(getResolvedPackingListMock.mock.calls)).not.toContain(DRAFT_ID);
  });

  it("scopes a member's year-only list to the published event when the year also has a draft", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [published, draft] });
    const res = await packingRouter.request("/packing?year=2027", { headers: authed() });
    expect(res.status).toBe(200);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2027, shelterScope: { kind: "event", eventId: PUBLISHED_ID } }),
    );
  });

  const archived = { ...published, status: "archived" };
  const archivedB = { ...archived, id: "66666666-6666-4666-8666-666666666666", slug: "retreat" };
  const statusWrite = (year: number) =>
    packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: json(authed()),
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", year }),
    });
  const unpackYear = (year: number) =>
    packingRouter.request("/packing/unpack-all", {
      method: "POST",
      headers: json(authed()),
      body: JSON.stringify({ year }),
    });

  it.each([
    ["two archived events", { status: "event_required", year: 2027, candidates: [archived, archivedB] }],
    ["one archived event", { status: "event", event: archived }],
    ["one archived event and a draft", { status: "event_required", year: 2027, candidates: [archived, draft] }],
  ])("refuses a member's year-only writes on a year with %s with 403, writing nothing", async (_label, resolution) => {
    resolveEventScopeMock.mockResolvedValue(resolution);
    const unpack = await unpackYear(2027);
    expect(unpack.status).toBe(403);
    expect(await unpack.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect((await statusWrite(2027)).status).toBe(403);
    expect(unpackAllForYearMock).not.toHaveBeenCalled();
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
  });

  it("refuses a status write on an archived eventId with 403, writing nothing", async () => {
    resolveEventScopeMock.mockResolvedValue({ status: "event", event: archived });
    const res = await packingRouter.request("/packing/items/status", {
      method: "PUT",
      headers: json(authed()),
      body: JSON.stringify({ slug: "water/1-5-gal-person-day", status: "packed", eventId: PUBLISHED_ID }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(setPackingItemStatusMock).not.toHaveBeenCalled();
  });

  it("keeps a member's year-only read of an all-archived year as 409, listing both events", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [archived, archivedB],
    });
    const res = await packingRouter.request("/packing?year=2027", { headers: authed() });
    expect(res.status).toBe(409);
    const body = JSON.stringify(await res.json());
    expect(body).toContain(PUBLISHED_ID);
    expect(body).toContain(archivedB.id);
    expect(getResolvedPackingListMock).not.toHaveBeenCalled();
  });

  it("unpacks a member's draft-only year as the annual year", async () => {
    resolveEventScopeMock.mockResolvedValue({
      status: "event_required",
      year: 2027,
      candidates: [draft, { ...draft, id: "77777777-7777-4777-8777-777777777777", slug: "later" }],
    });
    unpackAllForYearMock.mockResolvedValue({ unpacked: 1, unplaced: 0 });
    const res = await unpackYear(2027);
    expect(res.status).toBe(200);
    expect(unpackAllForYearMock).toHaveBeenCalledWith(SELF_SUB, 2027);
  });

  it("keeps an admin's year-only behaviour: a draft-only year scopes to the draft, a mixed year is 409", async () => {
    const admin = { ...ORG_KEY_ONLY, ...asAdmin() };
    expect((await packingRouter.request("/packing?year=2027", { headers: admin })).status).toBe(200);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ shelterScope: { kind: "event", eventId: DRAFT_ID } }),
    );
    resolveEventScopeMock.mockResolvedValue({ status: "event_required", year: 2027, candidates: [published, draft] });
    const mixed = await packingRouter.request("/packing?year=2027", { headers: admin });
    expect(mixed.status).toBe(409);
    expect(JSON.stringify(await mixed.json())).toContain(DRAFT_ID);
  });

  it("lets an active admin read their packing list on a draft event", async () => {
    const res = await packingRouter.request(`/packing?eventId=${DRAFT_ID}`, {
      headers: { ...ORG_KEY_ONLY, ...asAdmin() },
    });
    expect(res.status).toBe(200);
    expect(getResolvedPackingListMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2027, shelterScope: { kind: "event", eventId: DRAFT_ID } }),
    );
  });
});
