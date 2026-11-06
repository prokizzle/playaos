import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockResolveRendered, mockGetRequestEventScope } = vi.hoisted(() => ({
  mockResolveRendered: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
}));

vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: mockResolveRendered,
  getRequestEventScope: mockGetRequestEventScope,
}));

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
const mockSelectWhere = vi.fn();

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
        where: (...args: unknown[]) => ({
          limit: () => {
            mockSelectWhere(...args);
            return Promise.resolve(mockSelectQueue.shift() ?? []);
          },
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

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { createCommitment, deleteCommitment, setCommitmentActive, updateCommitment } from "./actions";

const ACTOR = { orgId: "org-1", profileId: "admin-user", role: "admin" };
const EVENT_A = { id: "event-a", name: "First 2030", slug: "first-2030", startDate: "2030-06-01", endDate: null };
const EVENT_SCOPE = { kind: "event", event: EVENT_A, year: 2030 };
const ANNUAL_SCOPE = { kind: "annual", year: 2026 };
const dialect = new PgDialect();

/** Compile a captured where clause so tests can read its SQL and bound params. */
function compiled(where: unknown) {
  return dialect.sqlToQuery(where as SQL);
}

const FINANCE_ERROR_MESSAGE = "Finance role required.";
const REFERENCE_ERROR_MESSAGE = "This commitment has member values — deactivate it instead of deleting.";
const NAME_ERROR_MESSAGE = "Name must be lowercase letters, digits, underscores";
const NOT_FOUND_MESSAGE = "Commitment not found";

beforeEach(() => {
  mockResolveRendered.mockReset().mockResolvedValue(ANNUAL_SCOPE);
  mockGetRequestEventScope.mockReset();
  mockSelectWhere.mockReset();
  mockUpdateReturning.mockReset();
  mockDeleteReturning.mockReset();
});

describe("createCommitment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockInsertValues.mockReturnValue(undefined);
  });

  it("inserts an annual commitment for the rendered year and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("scope", "annual:2026");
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
        eventId: null,
        year: 2026,
        orgId: "org-1",
      }),
    );
    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "annual:2026", "manage");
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

    await setCommitmentActive("commitment-1", false, "annual:2026");

    expect(mockUpdateReturning).toHaveBeenCalled();
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await setCommitmentActive("commitment-from-other-org", true, "annual:2026");

    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "setCommitmentActive",
    });
  });

  it("refuses when caller lacks finance role and does not write", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await setCommitmentActive("commitment-1", true, "annual:2026");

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
    mockSelectQueue.push([{ id: "commitment-1" }], []);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);

    await deleteCommitment("commitment-1", "annual:2026");

    expect(mockDeleteReturning).toHaveBeenCalled();
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
    expect(invalidate.memberPayDues).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error result when no rows matched (wrong org or missing)", async () => {
    mockSelectQueue.push([]);

    await deleteCommitment("commitment-from-other-org", "annual:2026");

    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: NOT_FOUND_MESSAGE }), {
      action: "deleteCommitment",
    });
  });

  it("refuses delete when member_commitments rows reference the commitment", async () => {
    mockSelectQueue.push([{ id: "commitment-in-use" }], [{ id: "member-commitment-1" }]);

    await deleteCommitment("commitment-in-use", "annual:2026");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: REFERENCE_ERROR_MESSAGE }), {
      action: "deleteCommitment",
    });
  });

  it("refuses when caller lacks finance role and does not query refs or delete", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    await deleteCommitment("commitment-1", "annual:2026");

    expect(mockDeleteReturning).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(invalidate.memberPayDues).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "deleteCommitment",
    });
  });
});

function commitmentForm(overrides: Record<string, string> = {}) {
  const formData = new FormData();
  formData.set("name", "shifts_pledged");
  formData.set("display_name", "Shifts Pledged");
  formData.set("data_type", "integer");
  for (const [key, value] of Object.entries(overrides)) formData.set(key, value);
  return formData;
}

describe("commitment actions write the rendered scope (ADR-129/132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasAdminRole).mockResolvedValue(true);
    mockInsertValues.mockReturnValue(undefined);
    mockSelectQueue.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("creates an event-owned definition for the submitted token, never re-reading the selection", async () => {
    // The cookie/selection would say event B; the form was rendered for A.
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { ...EVENT_A, id: "event-b" }, year: 2031 });
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);

    await createCommitment(commitmentForm({ scope: "event-a" }));

    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "event-a", "manage");
    expect(mockGetRequestEventScope).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", eventId: "event-a", year: 2030 }),
    );
  });

  it("uses the configured active year from the resolved scope, not the clock, in January", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    mockResolveRendered.mockResolvedValue(ANNUAL_SCOPE);

    await createCommitment(commitmentForm({ scope: "annual:2026" }));

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2026 }));
  });

  it("refuses a create whose rendered scope is no longer valid, without writing", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
    mockResolveRendered.mockRejectedValue(new ForbiddenError("Choose an event for this year"));

    const result = await createCommitment(commitmentForm({ scope: "annual:2026" }));

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
  });

  it("scopes an event update to event A's own rows and the org", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);
    mockUpdateReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);

    await updateCommitment("commitment-1", commitmentForm({ scope: "event-a" }));

    const { sql, params } = compiled(mockUpdateReturning.mock.calls[0]?.[0]);
    expect(sql).toContain('"event_id" = $');
    expect(sql).not.toContain('"event_id" is null');
    expect(params).toEqual(expect.arrayContaining(["commitment-1", "org-1", "event-a"]));
  });

  it("scopes an annual update to the year's rows with no event", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);

    await updateCommitment("commitment-1", commitmentForm({ scope: "annual:2026" }));

    const { sql, params } = compiled(mockUpdateReturning.mock.calls[0]?.[0]);
    expect(sql).toContain('"event_id" is null');
    expect(params).toEqual(expect.arrayContaining(["commitment-1", "org-1", 2026]));
  });

  it("refuses updating event B's row from an A-rendered form", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);
    // The scoped where (event_id = A) matches nothing for B's row.
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await updateCommitment("commitment-of-b", commitmentForm({ scope: "event-a" }));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
  });

  it("refuses toggling a row outside the rendered scope", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await setCommitmentActive("commitment-of-b", false, "event-a");

    expect(mockResolveRendered).toHaveBeenCalledWith(ACTOR, "event-a", "manage");
    expect(compiled(mockUpdateReturning.mock.calls[0]?.[0]).params).toContain("event-a");
    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
  });

  it("refuses deleting a row outside the rendered scope before checking its references", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);
    mockSelectQueue.push([]);

    const result = await deleteCommitment("commitment-of-b", "event-a");

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);
    expect(compiled(mockSelectWhere.mock.calls[0]?.[0]).params).toEqual(
      expect.arrayContaining(["commitment-of-b", "org-1", "event-a"]),
    );
    expect(mockDeleteReturning).not.toHaveBeenCalled();
  });

  it("deletes an in-scope event row with the scoped where", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);
    mockSelectQueue.push([{ id: "commitment-1" }], []);
    mockDeleteReturning.mockResolvedValueOnce([{ id: "commitment-1" }]);

    const result = await deleteCommitment("commitment-1", "event-a");

    expect(result).toEqual({ success: true, data: undefined });
    expect(compiled(mockDeleteReturning.mock.calls[0]?.[0]).params).toContain("event-a");
  });
});

describe("finance delegates keep commitment access (member role + finance)", () => {
  const ADMIN_CTX = {
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  };
  const MEMBER_CTX = {
    orgId: "org-1",
    profileId: "delegate-user",
    userId: "delegate-user",
    role: "member",
    email: "delegate@test.com",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAdminContext)
      .mockReset()
      .mockResolvedValue(MEMBER_CTX as never);
    vi.mocked(hasAdminRole).mockReset().mockResolvedValue(true);
    mockInsertValues.mockReset().mockReturnValue(undefined);
    mockSelectQueue.length = 0;
  });

  afterEach(() => {
    // Other suites rely on the module factory's admin context.
    vi.mocked(requireAdminContext)
      .mockReset()
      .mockResolvedValue(ADMIN_CTX as never);
  });

  it("creates for a finance delegate, scoping the actor as an organizer of their own org", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);

    const result = await createCommitment(commitmentForm({ scope: "event-a" }));

    expect(result).toMatchObject({ success: true });
    expect(hasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockResolveRendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-user", role: "admin" },
      "event-a",
      "manage",
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", eventId: "event-a", year: 2030 }),
    );
    expect(invalidate.settingsCommitments).toHaveBeenCalled();
  });

  it("toggles for a finance delegate with the organizer-scoped actor", async () => {
    mockResolveRendered.mockResolvedValue(EVENT_SCOPE);
    mockUpdateReturning.mockResolvedValue([{ id: "commitment-1" }]);

    const result = await setCommitmentActive("commitment-1", false, "event-a");

    expect(result).toMatchObject({ success: true });
    expect(mockResolveRendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-user", role: "admin" },
      "event-a",
      "manage",
    );
  });

  it("denies a plain member without finance before resolving scope or writing", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const result = await createCommitment(commitmentForm({ scope: "event-a" }));

    expect(result).toMatchObject({ success: false });
    expect(mockResolveRendered).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.settingsCommitments).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: FINANCE_ERROR_MESSAGE }), {
      action: "createCommitment",
    });
  });

  it("denies a plain member's delete without querying references or deleting", async () => {
    vi.mocked(hasAdminRole).mockResolvedValue(false);

    const result = await deleteCommitment("commitment-1", "event-a");

    expect(result).toMatchObject({ success: false });
    expect(mockResolveRendered).not.toHaveBeenCalled();
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockDeleteReturning).not.toHaveBeenCalled();
  });
});
