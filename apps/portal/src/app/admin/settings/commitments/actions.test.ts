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
// deleteCommitment issues one such select for memberCommitments references.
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
    settingsCommitments: vi.fn(),
    memberPayDues: vi.fn(),
  },
}));

import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createCommitment, deleteCommitment, setCommitmentActive, updateCommitment } from "./actions";

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const REFERENCE_ERROR_MESSAGE = "This commitment has member values — deactivate it instead of deleting.";
const NAME_ERROR_MESSAGE = "Name must be lowercase letters, digits, underscores";
const NOT_FOUND_MESSAGE = "Commitment not found";

describe("createCommitment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockInsertValues.mockReturnValue(undefined);
  });

  it("inserts commitment with current year and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "0");
    formData.set("max_value", "10");
    formData.set("default_value", "3");

    await createCommitment(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "shifts_pledged",
        displayName: "Shifts Pledged",
        dataType: "integer",
        minValue: 0,
        maxValue: 10,
        defaultValue: 3,
        year: new Date().getFullYear(),
        orgId: "org-1",
      }),
    );
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("inserts boolean commitment with parsed default value", async () => {
    const formData = new FormData();
    formData.set("name", "is_local");
    formData.set("display_name", "Is Local");
    formData.set("data_type", "boolean");
    formData.set("default_value", "false");

    await createCommitment(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "is_local",
        dataType: "boolean",
        defaultValue: false,
      }),
    );
  });

  it("rejects names with uppercase, spaces, or punctuation", async () => {
    const formData = new FormData();
    formData.set("name", "Shifts Pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NAME_ERROR_MESSAGE }), {
      action: "createCommitment",
    });
  });

  it("rejects invalid data_type", async () => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "string");

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Data type must be 'integer' or 'boolean'." }),
      { action: "createCommitment" },
    );
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createCommitment",
    });
  });

  it.each([
    ["10abc", "Min value"],
    ["1.5", "Min value"],
  ])("rejects malformed integer min_value %s", async (raw, label) => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", raw);

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: `Invalid integer value for ${label}.` }), {
      action: "createCommitment",
    });
  });

  it("rejects malformed integer default_value", async () => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("default_value", "10abc");

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Invalid integer value for default_value." }),
      { action: "createCommitment" },
    );
  });

  it("rejects when min_value > max_value", async () => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "10");
    formData.set("max_value", "5");

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: "min_value must be <= max_value." }), {
      action: "createCommitment",
    });
  });

  it("rejects when default_value falls outside [min, max]", async () => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "1");
    formData.set("max_value", "5");
    formData.set("default_value", "99");

    await createCommitment(formData);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "default_value must be within min_value..max_value." }),
      { action: "createCommitment" },
    );
  });

  it("allows default_value equal to min and max bounds", async () => {
    const formData = new FormData();
    formData.set("name", "shifts_pledged");
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "1");
    formData.set("max_value", "5");
    formData.set("default_value", "1");

    await createCommitment(formData);

    expect(mockInsertValues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });
});

describe("updateCommitment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("updates commitment scoped to org and invalidates cache", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);
    const formData = new FormData();
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "1");
    formData.set("max_value", "5");

    await updateCommitment("commitment-1", formData);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);
    const formData = new FormData();
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");

    await updateCommitment("commitment-from-other-org", formData);

    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "updateCommitment",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const formData = new FormData();
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");

    await updateCommitment("commitment-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "updateCommitment",
    });
  });

  it("rejects update when min_value > max_value", async () => {
    const formData = new FormData();
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "10");
    formData.set("max_value", "5");

    await updateCommitment("commitment-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: "min_value must be <= max_value." }), {
      action: "updateCommitment",
    });
  });

  it("rejects update when default_value is out of range", async () => {
    const formData = new FormData();
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("min_value", "1");
    formData.set("max_value", "5");
    formData.set("default_value", "10");

    await updateCommitment("commitment-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "default_value must be within min_value..max_value." }),
      { action: "updateCommitment" },
    );
  });

  it("rejects update with malformed integer max_value", async () => {
    const formData = new FormData();
    formData.set("display_name", "Shifts Pledged");
    formData.set("data_type", "integer");
    formData.set("max_value", "10abc");

    await updateCommitment("commitment-1", formData);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Invalid integer value for Max value." }),
      { action: "updateCommitment" },
    );
  });
});

describe("setCommitmentActive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
  });

  it("toggles isActive scoped to org and invalidates cache", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);

    await setCommitmentActive("commitment-1", false);

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setCommitmentActive("commitment-from-other-org", true);

    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "setCommitmentActive",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setCommitmentActive("commitment-1", true);

    expect(mockUpdateReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "setCommitmentActive",
    });
  });
});

describe("deleteCommitment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockSelectQueue.length = 0;
  });

  it("deletes the commitment scoped to org and invalidates cache", async () => {
    mockSelectQueue.push([]);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);

    await deleteCommitment("commitment-1");

    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockSelectQueue.push([]);
    mockDeleteReturning.mockResolvedValueOnce([]);

    await deleteCommitment("commitment-from-other-org");

    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "deleteCommitment",
    });
  });

  it("refuses delete when member_commitments rows reference the commitment", async () => {
    mockSelectQueue.push([{ id: "member-commitment-1" }]);

    await deleteCommitment("commitment-in-use");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: REFERENCE_ERROR_MESSAGE }), {
      action: "deleteCommitment",
    });
  });

  it("refuses when caller lacks finance role and does not query refs or delete", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await deleteCommitment("commitment-1");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "deleteCommitment",
    });
  });
});
