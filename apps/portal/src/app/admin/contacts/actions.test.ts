import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * These actions move member PII out of the portal and into an admin's own Google account:
 * name, email and phone for everyone attending this year. That makes the org filter a
 * disclosure boundary rather than a correctness detail — dropping it would push another
 * camp's roster into this admin's contacts, and nothing about the result would look wrong.
 *
 * deleteContactGroup is the sharper end. For the annual group it calls the People API with
 * `deleteContacts=true`, which destroys the contacts in the group, not just the grouping. An event
 * group also lists contacts shared with other groups, so its delete keeps them (`deleteContacts=false`). It picks its target by
 * matching both a name and `groupType === "USER_CONTACT_GROUP"`; loosening either match
 * points a destructive call at a group the camp never created — including the admin's own.
 *
 * The file was at 0% coverage, so none of that was enforced.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  values?: unknown[];
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    attendingYears: [] as unknown[],
    members: [] as unknown[],
    /** Every `where` handed to a findMany, tagged with the table it read. */
    queries: [] as { table: string; where: unknown }[],
    existingByEmail: {} as Record<string, unknown>,
    createFailsFor: [] as string[],
    tokens: [] as unknown[],
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockRequireOrgContext: vi.fn(),
    /** The scope resolveAdminReadScope resolves for the rendered token. */
    scope: { kind: "annual", year: 2026 } as
      | { kind: "annual"; year: number }
      | {
          kind: "event";
          event: { id: string; name: string; slug: string };
          year: number;
        },
    mockGetToken: vi.fn(),
    mockFindOrCreateGroup: vi.fn(),
    mockSearchByEmail: vi.fn(),
    mockCreateContact: vi.fn(),
    mockAddToGroup: vi.fn(),
    mockInvalidate: vi.fn(),
  };
});

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findMany: async (args: { where: unknown }) => {
          h.state.queries.push({ table: "profiles", where: args.where });
          return h.state.members;
        },
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-data/google/contacts", () => ({
  findOrCreateContactGroup: h.mockFindOrCreateGroup,
  searchContactByEmail: h.mockSearchByEmail,
  createContact: h.mockCreateContact,
  addContactsToGroup: h.mockAddToGroup,
}));

vi.mock("@playa-os/portal-data/google/tokens", () => ({ getValidGoogleAccessToken: h.mockGetToken }));
// The admin gate still runs first; token re-authorization is covered in request-event-scope tests.
vi.mock("@/lib/admin-rendered-scope", () => ({
  resolveAdminReadScope: async (_caller: unknown, token: unknown) => {
    h.state.tokens.push(token);
    return h.scope;
  },
}));
// Records the attendee read as the table and keys listScopeAttendees filters by (scope-attendees.test.ts).
vi.mock("@/lib/scope-attendees", () => ({
  listScopeAttendees: async (orgId: string, scope: typeof h.scope) => {
    const table = scope.kind === "event" ? "eventParticipations" : "memberCampYears";
    const key = scope.kind === "event" ? scope.event.id : scope.year;
    h.state.queries.push({
      table,
      where: {
        type: "and",
        conditions: [
          { type: "eq", right: orgId },
          { type: "eq", right: key },
        ],
      },
    });
    return h.state.attendingYears;
  },
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminContactsSync: h.mockInvalidate } }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { deleteContactGroup, getSyncPreview, syncMembersToContacts } from "./actions";

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  else if (c.type === "inArray") out.push(...(c.values ?? []));
  return out;
}

function whereFor(table: string): unknown[] {
  return boundValues(h.state.queries.find((q) => q.table === table)?.where);
}

const MEMBER = {
  id: "member-1",
  firstName: "Ada",
  lastName: "Member",
  name: "Ada Member",
  email: "ada@example.com",
  phone: "555-0100",
};

describe("admin contacts sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.queries.length = 0;
    h.state.attendingYears = [{ profileId: "member-1" }];
    h.state.tokens = [];
    h.scope = { kind: "annual", year: 2026 };
    h.state.members = [MEMBER];
    h.state.existingByEmail = {};
    h.state.createFailsFor = [];
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    h.mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    h.mockGetToken.mockResolvedValue("token-1");
    h.mockFindOrCreateGroup.mockResolvedValue("contactGroups/camp");
    h.mockSearchByEmail.mockImplementation(async (_t: string, email: string) => h.state.existingByEmail[email] ?? null);
    h.mockCreateContact.mockImplementation(async (_t: string, c: { email: string }) => {
      if (h.state.createFailsFor.includes(c.email)) throw new Error("people API 500");
      return { resourceName: `people/${c.email}` };
    });
    h.mockAddToGroup.mockResolvedValue(undefined);
  });

  describe("getSyncPreview", () => {
    it("requires an admin", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await getSyncPreview("annual:2026");

      expect(result.success).toBe(false);
      expect(h.state.queries).toHaveLength(0);
    });

    it("scopes both reads to the caller's org", async () => {
      await getSyncPreview("annual:2026");

      // This is the disclosure boundary: without it, the preview lists another camp's
      // members and their contact details.
      expect(whereFor("memberCampYears")).toContain("org-1");
      expect(whereFor("profiles")).toContain("org-1");
    });

    it("re-authorizes the rendered token and reads the annual scope's year", async () => {
      h.scope = { kind: "annual", year: 2019 };

      await getSyncPreview("annual:2019");

      expect(h.state.tokens).toEqual(["annual:2019"]);
      expect(whereFor("memberCampYears")).toContain(2019);
    });

    it("previews only event A's attendees when event A is selected", async () => {
      h.scope = { kind: "event", event: { id: "event-a", name: "Burn", slug: "burn-a" }, year: 2026 };

      await getSyncPreview("event-a");

      expect(whereFor("eventParticipations")).toEqual(expect.arrayContaining(["org-1", "event-a"]));
      expect(whereFor("memberCampYears")).toEqual([]);
    });

    it("skips the profile read entirely when nobody is attending", async () => {
      h.state.attendingYears = [];

      const result = await getSyncPreview("annual:2026");

      // `inArray(profiles.id, [])` is not a dependable empty match, so the guard matters:
      // without it the preview could list every profile in the org.
      expect(h.state.queries.some((q) => q.table === "profiles")).toBe(false);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual([]);
    });

    it("restricts the profile read to the attending members", async () => {
      h.state.attendingYears = [{ profileId: "member-1" }, { profileId: "member-2" }];

      await getSyncPreview("annual:2026");

      expect(whereFor("profiles")).toEqual(expect.arrayContaining(["member-1", "member-2"]));
    });

    it("falls back to first and last name when no display name is set", async () => {
      h.state.members = [{ ...MEMBER, name: null }];

      const result = await getSyncPreview("annual:2026");

      expect(result.success).toBe(true);
      if (result.success) expect(result.data[0]).toMatchObject({ name: "Ada Member" });
    });

    it("does not emit a stray space when only one name part is set", async () => {
      h.state.members = [{ ...MEMBER, name: null, lastName: null }];

      const result = await getSyncPreview("annual:2026");

      expect(result.success).toBe(true);
      if (result.success) expect(result.data[0]?.name).toBe("Ada");
    });

    it("passes a missing phone through as null rather than an empty string", async () => {
      h.state.members = [{ ...MEMBER, phone: null }];

      const result = await getSyncPreview("annual:2026");

      expect(result.success).toBe(true);
      if (result.success) expect(result.data[0]).toMatchObject({ phone: null });
    });
  });

  describe("syncMembersToContacts", () => {
    it("scopes both reads to the caller's org", async () => {
      await syncMembersToContacts("annual:2026");

      // A dropped filter here doesn't just show the wrong roster — it writes it into the
      // admin's Google account.
      expect(whereFor("memberCampYears")).toContain("org-1");
      expect(whereFor("profiles")).toContain("org-1");
    });

    it("pushes only event A's attendees when event A is selected", async () => {
      h.scope = { kind: "event", event: { id: "event-a", name: "Burn", slug: "burn-a" }, year: 2026 };
      h.state.attendingYears = [{ profileId: "member-1" }];

      await syncMembersToContacts("event-a");

      expect(h.state.tokens).toEqual(["event-a"]);
      expect(whereFor("eventParticipations")).toEqual(expect.arrayContaining(["org-1", "event-a"]));
      expect(whereFor("profiles")).toContain("member-1");
      expect(h.mockCreateContact).toHaveBeenCalledTimes(1);
      // Event names are not unique, so A's group carries its slug and never merges with B's.
      expect(h.mockFindOrCreateGroup).toHaveBeenCalledWith(expect.anything(), "Camp Members Burn (burn-a)");
    });

    it("keeps the original group for the annual path", async () => {
      h.state.attendingYears = [{ profileId: "member-1" }];

      await syncMembersToContacts("annual:2026");

      expect(h.mockFindOrCreateGroup).toHaveBeenCalledWith(expect.anything(), "Camp Members");
    });

    it("does not touch Google when the rendered scope is refused", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Event scope is no longer current"));

      const result = await syncMembersToContacts("annual:2025");

      expect(result.success).toBe(false);
      expect(h.state.queries).toHaveLength(0);
      expect(h.mockFindOrCreateGroup).not.toHaveBeenCalled();
      expect(h.mockGetToken).not.toHaveBeenCalled();
    });

    it("does not touch Google when nobody is attending", async () => {
      h.state.attendingYears = [];

      const result = await syncMembersToContacts("annual:2026");

      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 0, skipped: 0, errors: 0, total: 0 });
      expect(h.mockFindOrCreateGroup).not.toHaveBeenCalled();
      expect(h.mockGetToken).not.toHaveBeenCalled();
    });

    it("does not create the contact group when no member has an email", async () => {
      h.state.members = [];

      const result = await syncMembersToContacts("annual:2026");

      // Otherwise an empty camp still leaves a stray group in the admin's account.
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 0, skipped: 0, errors: 0, total: 0 });
      expect(h.mockFindOrCreateGroup).not.toHaveBeenCalled();
      expect(h.mockGetToken).not.toHaveBeenCalled();
    });

    it("reports nothing to sync rather than an auth error when Google is not connected", async () => {
      // The three returns above do no Google work; requiring a token for them turned a
      // "nothing to do" into "your Google connection failed".
      h.state.attendingYears = [];
      h.mockGetToken.mockRejectedValue(new Error("Google account not connected"));

      const result = await syncMembersToContacts("annual:2026");

      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toEqual({ created: 0, skipped: 0, errors: 0, total: 0 });
    });

    it("creates a contact for a member Google does not already have", async () => {
      const result = await syncMembersToContacts("annual:2026");

      expect(h.mockCreateContact).toHaveBeenCalledWith("token-1", {
        firstName: "Ada",
        lastName: "Member",
        email: "ada@example.com",
        phone: "555-0100",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ created: 1, skipped: 0, errors: 0, total: 1 });
    });

    it("skips a member who already exists rather than duplicating them", async () => {
      h.state.existingByEmail["ada@example.com"] = "people/existing";

      const result = await syncMembersToContacts("annual:2026");

      expect(h.mockCreateContact).not.toHaveBeenCalled();
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ created: 0, skipped: 1, errors: 0, total: 1 });
    });

    it("counts a failed member and keeps going through the rest", async () => {
      h.state.members = [MEMBER, { ...MEMBER, id: "member-2", email: "bob@example.com" }];
      h.state.attendingYears = [{ profileId: "member-1" }, { profileId: "member-2" }];
      h.state.createFailsFor = ["ada@example.com"];

      const result = await syncMembersToContacts("annual:2026");

      // One bad row must not abandon the sync partway through.
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ created: 1, skipped: 0, errors: 1, total: 2 });
    });

    it("adds only the newly created contacts to the group", async () => {
      h.state.members = [MEMBER, { ...MEMBER, id: "member-2", email: "bob@example.com" }];
      h.state.existingByEmail["ada@example.com"] = "people/existing";

      await syncMembersToContacts("annual:2026");

      expect(h.mockAddToGroup).toHaveBeenCalledWith("token-1", "contactGroups/camp", ["people/bob@example.com"]);
    });

    it("adds an attendee the account already has to the event group", async () => {
      h.scope = { kind: "event", event: { id: "event-b", name: "Burn", slug: "burn-b" }, year: 2026 };
      h.state.members = [MEMBER, { ...MEMBER, id: "member-2", email: "bob@example.com" }];
      h.state.existingByEmail["ada@example.com"] = "people/existing";

      await syncMembersToContacts("event-b");

      expect(h.mockAddToGroup).toHaveBeenCalledWith("token-1", "contactGroups/camp", [
        "people/existing",
        "people/bob@example.com",
      ]);
    });

    it("lists an attendee shared by events A and B in both groups", async () => {
      h.mockFindOrCreateGroup.mockImplementation(async (_t: string, name: string) =>
        name.includes("burn-a") ? "contactGroups/a" : "contactGroups/b",
      );
      h.scope = { kind: "event", event: { id: "event-a", name: "Burn", slug: "burn-a" }, year: 2026 };
      await syncMembersToContacts("event-a");
      // A's sync created Ada; B's finds her already in the account.
      h.state.existingByEmail["ada@example.com"] = "people/ada@example.com";
      h.scope = { kind: "event", event: { id: "event-b", name: "Burn", slug: "burn-b" }, year: 2026 };
      await syncMembersToContacts("event-b");

      expect(h.mockAddToGroup).toHaveBeenNthCalledWith(1, "token-1", "contactGroups/a", ["people/ada@example.com"]);
      expect(h.mockAddToGroup).toHaveBeenNthCalledWith(2, "token-1", "contactGroups/b", ["people/ada@example.com"]);
    });

    it("does not call the group API when nothing was created", async () => {
      h.state.existingByEmail["ada@example.com"] = "people/existing";

      await syncMembersToContacts("annual:2026");

      expect(h.mockAddToGroup).not.toHaveBeenCalled();
    });

    it("sends an undefined phone rather than null to the People API", async () => {
      h.state.members = [{ ...MEMBER, phone: null }];

      await syncMembersToContacts("annual:2026");

      expect(h.mockCreateContact).toHaveBeenCalledWith("token-1", expect.objectContaining({ phone: undefined }));
    });
  });

  describe("deleteContactGroup", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
      vi.stubGlobal("fetch", fetchMock);
      fetchMock.mockReset();
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    function listReturns(groups: unknown[]) {
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ contactGroups: groups }) });
    }

    const CAMP_GROUP = {
      name: "Camp Members",
      groupType: "USER_CONTACT_GROUP",
      resourceName: "contactGroups/camp",
    };

    it("requires an admin before doing anything", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await deleteContactGroup("annual:2026");

      // This call destroys contacts, so a non-admin must not even reach the People API.
      expect(result.success).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("deletes only the selected event's group, re-authorizing the token", async () => {
      h.scope = { kind: "event", event: { id: "event-a", name: "Burn", slug: "burn-a" }, year: 2026 };
      const eventGroup = { ...CAMP_GROUP, name: "Camp Members Burn (burn-a)", resourceName: "contactGroups/a" };
      listReturns([CAMP_GROUP, eventGroup]);
      fetchMock.mockResolvedValueOnce({ ok: true, text: async () => "" });

      await deleteContactGroup("event-a");

      expect(h.state.tokens).toContain("event-a");
      const [url] = fetchMock.mock.calls[1] ?? [];
      expect(url).toContain("contactGroups/a");
      expect(url).not.toContain("contactGroups/camp");
    });

    it("keeps an event group's contacts, which other groups may share", async () => {
      h.scope = { kind: "event", event: { id: "event-a", name: "Burn", slug: "burn-a" }, year: 2026 };
      listReturns([{ ...CAMP_GROUP, name: "Camp Members Burn (burn-a)", resourceName: "contactGroups/a" }]);
      fetchMock.mockResolvedValueOnce({ ok: true, text: async () => "" });

      const result = await deleteContactGroup("event-a");

      const [url] = fetchMock.mock.calls[1] ?? [];
      expect(url).toContain("deleteContacts=false");
      expect(url).not.toContain("deleteContacts=true");
      if (result.success)
        expect(result.data).toMatchObject({ deleted: true, message: "Contact group deleted; contacts kept" });
    });

    it("deletes the camp group and its contacts", async () => {
      listReturns([CAMP_GROUP]);
      fetchMock.mockResolvedValueOnce({ ok: true, text: async () => "" });

      const result = await deleteContactGroup("annual:2026");

      const [url, init] = fetchMock.mock.calls[1] ?? [];
      expect(url).toContain("contactGroups/camp");
      expect(url).toContain("deleteContacts=true");
      expect(init).toMatchObject({ method: "DELETE" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ deleted: true });
    });

    it("reports a missing group instead of deleting something else", async () => {
      listReturns([]);

      const result = await deleteContactGroup("annual:2026");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ deleted: false });
    });

    it("ignores a system group that happens to share the name", async () => {
      // groupType is the guard against pointing a deleteContacts=true call at one of
      // Google's own groups, which would take the admin's personal contacts with it.
      listReturns([{ ...CAMP_GROUP, groupType: "SYSTEM_CONTACT_GROUP" }]);

      const result = await deleteContactGroup("annual:2026");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ deleted: false });
    });

    it("ignores a user group with a different name", async () => {
      listReturns([{ ...CAMP_GROUP, name: "Family" }]);

      const result = await deleteContactGroup("annual:2026");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ deleted: false });
    });

    it("surfaces a failed listing instead of reporting nothing to delete", async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 403, text: async () => "insufficient scope" });

      const result = await deleteContactGroup("annual:2026");

      // Treating a 403 as "no group found" would tell the admin the group was already
      // gone while it is still there.
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("403");
    });

    it("surfaces a failed delete", async () => {
      listReturns([CAMP_GROUP]);
      fetchMock.mockResolvedValueOnce({ ok: false, text: async () => "quota exceeded" });

      const result = await deleteContactGroup("annual:2026");

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("quota exceeded");
    });

    it("tolerates a response with no contactGroups field", async () => {
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

      const result = await deleteContactGroup("annual:2026");

      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ deleted: false });
    });
  });
});
