import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock auth context
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-auth/roles", () => ({
  hasAdminRole: vi.fn(),
}));

const { mockResolveRenderedScope, mockGetRequestEventScope } = vi.hoisted(() => ({
  mockResolveRenderedScope: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
}));

// ADR-132: actions re-authorize the token the page rendered; they never read the cookie.
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mockResolveRenderedScope,
  getRequestEventScope: mockGetRequestEventScope,
}));

// Structured where-clause builders so tests can assert the scope a write is limited to.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  const col = (c: unknown) => (c as { name?: string }).name;
  return {
    ...actual,
    and: (...parts: unknown[]) => ({ and: parts.filter((p) => p !== undefined) }),
    eq: (c: unknown, v: unknown) => ({ eq: [col(c), v] }),
    isNull: (c: unknown) => ({ isNull: col(c) }),
  };
});

// Drizzle mock helpers. CodeRabbit has flagged this pattern as needing
// `vi.hoisted()`, but vitest hoists the `vi.mock` calls above this module
// scope while the factory closures themselves run lazily — so these `const`s
// are defined by the time the factory's returned object is dereferenced.
// Tests are green; the warning is a false flag. Mirror this pattern.
const mockInsertValues = vi.fn();
const mockUpdateReturning = vi.fn();
const mockDeleteReturning = vi.fn();
const mockSelectWhere = vi.fn();
// FIFO queue for the chained `dbAdmin.select().from().where().limit()` —
// deleteAddOn issues two: the scoped target lookup, then memberAddOns references.
const mockSelectQueue: Array<Array<{ id: string }>> = [];

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({
      values: (...args: unknown[]) => mockInsertValues(...args),
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => ({
          returning: () => mockUpdateReturning(...args),
        }),
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => ({
        returning: () => mockDeleteReturning(...args),
      }),
    }),
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => {
          mockSelectWhere(...args);
          return { limit: () => Promise.resolve(mockSelectQueue.shift() ?? []) };
        },
      }),
    }),
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    settingsAddOns: vi.fn(),
    memberPayDues: vi.fn(),
  },
}));

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createAddOn, deleteAddOn, setAddOnActive, updateAddOn } from "./actions";

const ACTOR = { orgId: "org-1", profileId: "admin-user", role: "admin" };
const EVENT_A = { id: "event-a", name: "Event A 2030", slug: "event-a", startDate: "2030-08-25", endDate: null };
const EVENT_SCOPE = { kind: "event", event: EVENT_A, year: 2030 } as const;
const ANNUAL_SCOPE = { kind: "annual", year: 2030 } as const;
const EVENT_A_ROW = { and: [{ eq: ["id", "add-on-1"] }, { eq: ["org_id", "org-1"] }, { eq: ["event_id", "event-a"] }] };
const ANNUAL_ROW = {
  and: [
    { eq: ["id", "add-on-1"] },
    { eq: ["org_id", "org-1"] },
    { and: [{ eq: ["year", 2030] }, { isNull: "event_id" }] },
  ],
};

function scopedForm(fields: Record<string, string>, scope = "event-a") {
  const formData = new FormData();
  formData.set("scope", scope);
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  mockResolveRenderedScope.mockReset().mockResolvedValue(EVENT_SCOPE);
  mockGetRequestEventScope.mockReset();
  mockUpdateReturning.mockReset();
  mockDeleteReturning.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const REFERENCE_ERROR_MESSAGE = "This add-on has member purchases — deactivate it instead of deleting.";
const NAME_ERROR_MESSAGE = "Name must be lowercase letters, digits, underscores";
const NOT_FOUND_MESSAGE = "Add-on not found";
const PURCHASE_METHOD_ERROR_MESSAGE = "Purchase method must be 'givebutter', 'crowded', or 'none'.";
const EXTERNAL_REF_ERROR_MESSAGE = "External reference is required for givebutter and crowded add-ons.";
const AMOUNT_REQUIRED_ERROR_MESSAGE = "Amount is required for purchasable add-ons.";
const AMOUNT_INVALID_ERROR_MESSAGE = "Amount must be a valid number.";
const AMOUNT_NONPOSITIVE_ERROR_MESSAGE = "Amount must be greater than zero.";
const DISPLAY_NAME_ERROR_MESSAGE = "Display name is required.";

describe("createAddOn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockInsertValues.mockReturnValue(undefined);
  });

  it("inserts an annual add-on with the rendered scope's year and invalidates cache", async () => {
    mockResolveRenderedScope.mockResolvedValue(ANNUAL_SCOPE);
    const formData = new FormData();
    formData.set("scope", "annual:2030");
    formData.set("name", "rv_full_hookup");
    formData.set("display_name", "RV Full Hookup");
    formData.set("amount", "350.00");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-campaign-123");
    formData.set("counts_for_tier_eligibility", "on");
    formData.set("description", "Power + water + sewer");

    await createAddOn(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "rv_full_hookup",
        displayName: "RV Full Hookup",
        amount: "350.00",
        purchaseMethod: "givebutter",
        externalRef: "gb-campaign-123",
        countsForTierEligibility: true,
        description: "Power + water + sewer",
        eventId: null,
        year: 2030,
        orgId: "org-1",
      }),
    );
    expect(invalidate.settingsAddOns).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("inserts none-purchase-method add-on without amount or external_ref", async () => {
    const formData = new FormData();
    formData.set("name", "free_perk");
    formData.set("display_name", "Free Perk");
    formData.set("purchase_method", "none");
    formData.set("amount", "");
    formData.set("external_ref", "");

    await createAddOn(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "free_perk",
        purchaseMethod: "none",
        amount: null,
        externalRef: null,
        countsForTierEligibility: false,
      }),
    );
  });

  it("rejects names with uppercase, spaces, or punctuation", async () => {
    const formData = new FormData();
    formData.set("name", "RV Full Hookup");
    formData.set("display_name", "RV Full Hookup");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "100");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NAME_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects missing display_name", async () => {
    const formData = new FormData();
    formData.set("name", "rv_full");
    formData.set("display_name", "");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "100");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: DISPLAY_NAME_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects invalid purchase_method", async () => {
    const formData = new FormData();
    formData.set("name", "rv_full");
    formData.set("display_name", "RV Full");
    formData.set("purchase_method", "stripe");
    formData.set("amount", "100");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: PURCHASE_METHOD_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects missing external_ref when purchase_method is givebutter", async () => {
    const formData = new FormData();
    formData.set("name", "rv_full");
    formData.set("display_name", "RV Full");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "");
    formData.set("amount", "100");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: EXTERNAL_REF_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects missing amount when purchase_method is crowded", async () => {
    const formData = new FormData();
    formData.set("name", "meal_plan");
    formData.set("display_name", "Meal Plan");
    formData.set("purchase_method", "crowded");
    formData.set("external_ref", "crowded-line-7");
    formData.set("amount", "");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: AMOUNT_REQUIRED_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects non-numeric amount", async () => {
    const formData = new FormData();
    formData.set("name", "rv_full");
    formData.set("display_name", "RV Full");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "free");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: AMOUNT_INVALID_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects negative amount when purchase_method is none (admin-attested)", async () => {
    const formData = new FormData();
    formData.set("name", "free_perk");
    formData.set("display_name", "Free Perk");
    formData.set("purchase_method", "none");
    formData.set("amount", "-50");
    formData.set("external_ref", "");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: AMOUNT_NONPOSITIVE_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("rejects zero amount when purchase_method is none", async () => {
    const formData = new FormData();
    formData.set("name", "free_perk");
    formData.set("display_name", "Free Perk");
    formData.set("purchase_method", "none");
    formData.set("amount", "0");
    formData.set("external_ref", "");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: AMOUNT_NONPOSITIVE_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("name", "rv_full_hookup");
    formData.set("display_name", "RV Full Hookup");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "100");

    await createAddOn(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createAddOn",
    });
  });
});

describe("updateAddOn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("updates add-on scoped to org and invalidates cache", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "add-on-1" }]);
    const formData = new FormData();
    formData.set("display_name", "RV Full Hookup");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "350");
    formData.set("counts_for_tier_eligibility", "on");

    await updateAddOn("add-on-1", formData);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsAddOns).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);
    const formData = new FormData();
    formData.set("display_name", "RV Full Hookup");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "350");

    await updateAddOn("add-on-from-other-org", formData);

    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "updateAddOn",
    });
  });

  it("rejects update with negative amount when purchase_method is none", async () => {
    const formData = new FormData();
    formData.set("display_name", "Free Perk");
    formData.set("purchase_method", "none");
    formData.set("amount", "-1");
    formData.set("external_ref", "");

    await updateAddOn("add-on-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: AMOUNT_NONPOSITIVE_ERROR_MESSAGE }), {
      action: "updateAddOn",
    });
  });

  it("rejects missing external_ref on update when purchase_method requires it", async () => {
    const formData = new FormData();
    formData.set("display_name", "RV Full Hookup");
    formData.set("purchase_method", "crowded");
    formData.set("external_ref", "");
    formData.set("amount", "100");

    await updateAddOn("add-on-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: EXTERNAL_REF_ERROR_MESSAGE }), {
      action: "updateAddOn",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("display_name", "RV Full Hookup");
    formData.set("purchase_method", "givebutter");
    formData.set("external_ref", "gb-1");
    formData.set("amount", "350");

    await updateAddOn("add-on-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "updateAddOn",
    });
  });
});

describe("setAddOnActive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("toggles isActive scoped to org and invalidates cache", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "add-on-1" }]);

    await setAddOnActive("event-a", "add-on-1", false);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsAddOns).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setAddOnActive("event-a", "add-on-from-other-org", true);

    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "setAddOnActive",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setAddOnActive("event-a", "add-on-1", true);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "setAddOnActive",
    });
  });
});

describe("deleteAddOn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
  });

  it("deletes the add-on scoped to org and invalidates cache", async () => {
    mockSelectQueue.push([{ id: "add-on-1" }], []);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "add-on-1" }]);

    await deleteAddOn("event-a", "add-on-1");

    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsAddOns).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockSelectQueue.push([]);

    await deleteAddOn("event-a", "add-on-from-other-org");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "deleteAddOn",
    });
  });

  it("refuses delete when member_add_ons rows reference the add-on", async () => {
    mockSelectQueue.push([{ id: "add-on-in-use" }], [{ id: "member-add-on-1" }]);

    await deleteAddOn("event-a", "add-on-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: REFERENCE_ERROR_MESSAGE }), {
      action: "deleteAddOn",
    });
  });

  it("refuses when caller lacks finance role and does not query refs or delete", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await deleteAddOn("event-a", "add-on-1");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "deleteAddOn",
    });
  });
});

describe("add-on writes use the rendered event scope (ADR-129/132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
  });

  const createFields = {
    name: "rv_full_hookup",
    display_name: "RV Full Hookup",
    amount: "350.00",
    purchase_method: "givebutter",
    external_ref: "gb-campaign-123",
  };
  const updateFields = { display_name: "RV", purchase_method: "none", amount: "", external_ref: "" };

  it("creates an event-owned add-on for the submitted token, never re-reading the selection", async () => {
    // The cookie/selection now says event B; the form was rendered for event A.
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-b" }, year: 2031 });

    const result = await createAddOn(scopedForm(createFields, "event-a"));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRenderedScope).toHaveBeenCalledWith(ACTOR, "event-a", "manage");
    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-a", year: 2030, orgId: "org-1", name: "rv_full_hookup" }),
    );
  });

  it("uses the configured active year on the annual path, not the clock in January", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    mockResolveRenderedScope.mockResolvedValue(ANNUAL_SCOPE);

    await createAddOn(scopedForm(createFields, "annual:2030"));

    expect(mockResolveRenderedScope).toHaveBeenCalledWith(ACTOR, "annual:2030", "manage");
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2030 }));
  });

  it("refuses a create when the rendered scope is no longer valid", async () => {
    mockResolveRenderedScope.mockRejectedValue(new ForbiddenError("Choose an event for this year"));

    const result = await createAddOn(scopedForm(createFields, "annual:2030"));

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
  });

  it("limits an event-path update to the org and the rendered event's own rows", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "add-on-1" }]);

    await updateAddOn("add-on-1", scopedForm(updateFields, "event-a"));

    expect(mockResolveRenderedScope).toHaveBeenCalledWith(ACTOR, "event-a", "manage");
    expect(mockUpdateReturning).toHaveBeenCalledWith(EVENT_A_ROW);
  });

  it("limits an annual-path toggle to that year's rows without an event", async () => {
    mockResolveRenderedScope.mockResolvedValue(ANNUAL_SCOPE);
    mockUpdateReturning.mockResolvedValueOnce([{ id: "add-on-1" }]);

    await setAddOnActive("annual:2030", "add-on-1", false);

    expect(mockResolveRenderedScope).toHaveBeenCalledWith(ACTOR, "annual:2030", "manage");
    expect(mockUpdateReturning).toHaveBeenCalledWith(ANNUAL_ROW);
  });

  it("refuses an update of event B's row from an event-A form", async () => {
    // The scoped where clause matches nothing for B's row.
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await updateAddOn("add-on-b", scopedForm(updateFields, "event-a"));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
  });

  it("refuses a toggle of a row outside the rendered scope", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await setAddOnActive("event-a", "add-on-b", false);

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
  });

  it("refuses a delete of a row outside the rendered scope before checking its purchases", async () => {
    mockSelectQueue.push([]);

    const result = await deleteAddOn("event-a", "add-on-b");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);
    expect(mockSelectWhere).toHaveBeenCalledWith({
      and: [{ eq: ["id", "add-on-b"] }, { eq: ["org_id", "org-1"] }, { eq: ["event_id", "event-a"] }],
    });
    expect(mockDeleteReturning).not.toHaveBeenCalled();
  });

  it("refuses writes when the rendered token is rejected", async () => {
    mockResolveRenderedScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await deleteAddOn("event-gone", "add-on-1");

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockDeleteReturning).not.toHaveBeenCalled();
  });
});

describe("finance delegates keep add-on access (role member + adminRoles finance)", () => {
  type AdminCtx = Awaited<ReturnType<typeof requireAdminContext>>;
  // `ability` is omitted: the add-on actions never read it.
  const ADMIN_CTX = {
    orgId: "org-1",
    orgSlug: "camp",
    profileId: "admin-user",
    userId: "admin-user",
    supabaseUserId: "sb-admin",
    role: "admin",
    email: "admin@test.com",
    features: null,
  } as unknown as AdminCtx;
  const MEMBER_CTX: AdminCtx = { ...ADMIN_CTX, profileId: "delegate-1", userId: "delegate-1", role: "member" };
  const createFields = {
    name: "rv_full_hookup",
    display_name: "RV Full Hookup",
    amount: "350.00",
    purchase_method: "givebutter",
    external_ref: "gb-campaign-123",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue.length = 0;
    vi.mocked(requireAdminContext).mockReset().mockResolvedValue(MEMBER_CTX);
    vi.mocked(hasAdminRole).mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    vi.mocked(requireAdminContext).mockReset().mockResolvedValue(ADMIN_CTX);
    vi.mocked(hasAdminRole).mockReset();
  });

  it("resolves the rendered scope as an organizer for a finance delegate and creates the add-on", async () => {
    const result = await createAddOn(scopedForm(createFields, "event-a"));

    expect(result).toMatchObject({ success: true });
    expect(mockResolveRenderedScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
    );
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-a", orgId: "org-1" }));
  });

  it("lets a finance delegate toggle an add-on in the rendered scope", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "add-on-1" }]);

    const result = await setAddOnActive("event-a", "add-on-1", false);

    expect(result).toMatchObject({ success: true });
    expect(mockResolveRenderedScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
    );
    expect(mockUpdateReturning).toHaveBeenCalledWith(EVENT_A_ROW);
  });

  it("denies a plain member without the finance role before resolving scope or writing", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const created = await createAddOn(scopedForm(createFields, "event-a"));
    const deleted = await deleteAddOn("event-a", "add-on-1");

    expect(created).toMatchObject({ success: false });
    expect(deleted).toMatchObject({ success: false });
    expect(mockResolveRenderedScope).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
  });
});
