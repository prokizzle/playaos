import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: new Date().getFullYear() }),
}));

// Drizzle mock helpers. CodeRabbit has flagged this pattern as needing
// `vi.hoisted()`, but vitest hoists the `vi.mock` calls above this module
// scope while the factory closures themselves run lazily — so these `const`s
// are defined by the time the factory's returned object is dereferenced.
// Tests are green; the warning is a false flag. Mirror this pattern.
const mockInsertValues = vi.fn();
const mockUpdateReturning = vi.fn();
const mockDeleteReturning = vi.fn();
// FIFO queue for the chained `dbAdmin.select().from().where().limit()` —
// deleteAddOn issues one such select for memberAddOns references.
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
        where: () => ({
          limit: () => Promise.resolve(mockSelectQueue.shift() ?? []),
        }),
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

import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createAddOn, deleteAddOn, setAddOnActive, updateAddOn } from "./actions";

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

  it("inserts add-on with current year and invalidates cache", async () => {
    const formData = new FormData();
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
        year: new Date().getFullYear(),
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

    await setAddOnActive("add-on-1", false);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsAddOns).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setAddOnActive("add-on-from-other-org", true);

    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "setAddOnActive",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setAddOnActive("add-on-1", true);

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
    mockSelectQueue.push([]);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "add-on-1" }]);

    await deleteAddOn("add-on-1");

    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsAddOns).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockSelectQueue.push([]);
    mockDeleteReturning.mockResolvedValueOnce([]);

    await deleteAddOn("add-on-from-other-org");

    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "deleteAddOn",
    });
  });

  it("refuses delete when member_add_ons rows reference the add-on", async () => {
    mockSelectQueue.push([{ id: "member-add-on-1" }]);

    await deleteAddOn("add-on-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: REFERENCE_ERROR_MESSAGE }), {
      action: "deleteAddOn",
    });
  });

  it("refuses when caller lacks finance role and does not query refs or delete", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await deleteAddOn("add-on-1");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsAddOns).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "deleteAddOn",
    });
  });
});
