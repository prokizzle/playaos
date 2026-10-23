import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addContactsToGroup: vi.fn(),
  createContact: vi.fn(),
  createServiceClient: vi.fn(),
  deleteContact: vi.fn(),
  fetch: vi.fn(),
  findOrCreateContactGroup: vi.fn(),
  getContact: vi.fn(),
  getValidGoogleAccessToken: vi.fn(),
  hasAllScopes: vi.fn(),
  hasProfileRole: vi.fn(),
  invalidateAdminContactsSync: vi.fn(),
  requireAuth: vi.fn(),
  searchContactByEmail: vi.fn(),
  searchContactByPhone: vi.fn(),
  updateContact: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminContactsSync: (...args: unknown[]) => mocks.invalidateAdminContactsSync(...args),
  },
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => fn(),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: (...args: unknown[]) => mocks.requireAuth(...args),
}));

vi.mock("@/lib/google/contacts", () => ({
  addContactsToGroup: (...args: unknown[]) => mocks.addContactsToGroup(...args),
  createContact: (...args: unknown[]) => mocks.createContact(...args),
  deleteContact: (...args: unknown[]) => mocks.deleteContact(...args),
  findOrCreateContactGroup: (...args: unknown[]) => mocks.findOrCreateContactGroup(...args),
  getContact: (...args: unknown[]) => mocks.getContact(...args),
  searchContactByEmail: (...args: unknown[]) => mocks.searchContactByEmail(...args),
  searchContactByPhone: (...args: unknown[]) => mocks.searchContactByPhone(...args),
  updateContact: (...args: unknown[]) => mocks.updateContact(...args),
}));

vi.mock("@/lib/google/scopes", () => ({
  hasAllScopes: (...args: unknown[]) => mocks.hasAllScopes(...args),
}));

vi.mock("@/lib/google/tokens", () => ({
  getValidGoogleAccessToken: (...args: unknown[]) => mocks.getValidGoogleAccessToken(...args),
}));

vi.mock("@/lib/queries", async () => {
  const actual = await vi.importActual<typeof import("@/lib/queries")>("@/lib/queries");
  return {
    ...actual,
    hasProfileRole: (...args: unknown[]) => mocks.hasProfileRole(...args),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: (...args: unknown[]) => mocks.createServiceClient(...args),
}));

import {
  deleteContactGroup,
  deleteGoogleContact,
  getGoogleContactDetail,
  getUnsyncedCount,
  syncAllContacts,
  syncSingleContact,
} from "./actions";

interface QueryResult {
  data?: unknown;
  count?: number | null;
  error?: { code?: string; message: string } | null;
}

function createQuery(result: QueryResult) {
  const query = {
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    neq: vi.fn(() => query),
    not: vi.fn(() => query),
    select: vi.fn(() => query),
    single: vi.fn(() => Promise.resolve(result)),
    update: vi.fn(() => query),
    upsert: vi.fn(() => Promise.resolve(result)),
  };

  // Supabase query builders are thenable, including count/head queries.
  // biome-ignore lint/suspicious/noThenProperty: this intentionally mirrors Supabase's thenable query builder.
  Object.defineProperty(query, "then", {
    value: <TResult1 = QueryResult, TResult2 = never>(
      onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(result).then(onfulfilled, onrejected),
  });

  return query;
}

function createClient(queries: Record<string, QueryResult[]>) {
  const createdQueries: Record<string, ReturnType<typeof createQuery>[]> = {};

  return {
    createdQueries,
    client: {
      from: vi.fn((table: string) => {
        const result = queries[table]?.shift();
        if (!result) {
          throw new Error(`Unexpected query for ${table}`);
        }
        const query = createQuery(result);
        createdQueries[table] = [...(createdQueries[table] ?? []), query];
        return query;
      }),
    },
  };
}

function arrangeAdmin(client: unknown) {
  mocks.requireAuth.mockResolvedValue({ id: "admin_1" });
  mocks.createServiceClient.mockReturnValue(client);
  mocks.hasProfileRole.mockResolvedValue(true);
  mocks.hasAllScopes.mockResolvedValue(true);
  mocks.getValidGoogleAccessToken.mockResolvedValue("access-token");
}

describe("admin contacts actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", (...args: unknown[]) => mocks.fetch(...args));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("syncs a single profile by creating a new Google contact and sync record", async () => {
    const { client } = createClient({
      profiles: [
        {
          data: {
            id: "profile_1",
            first_name: "Ada",
            last_name: "Lovelace",
            email: "ada@example.com",
            phone: "555-0100",
            birthday: "1815-12-10",
          },
          error: null,
        },
      ],
      google_contact_sync: [
        { data: null, error: { code: "PGRST116", message: "No rows" } },
        { data: null, error: null },
      ],
    });
    arrangeAdmin(client);
    mocks.findOrCreateContactGroup.mockResolvedValue("contactGroups/waffles");
    mocks.searchContactByEmail.mockResolvedValue(null);
    mocks.searchContactByPhone.mockResolvedValue(null);
    mocks.createContact.mockResolvedValue({ resourceName: "people/created" });

    const result = await syncSingleContact("profile_1");

    expect(result).toEqual({ status: "created", resourceName: "people/created" });
    expect(mocks.createContact).toHaveBeenCalledWith("access-token", {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      phone: "555-0100",
      birthday: "1815-12-10",
    });
    expect(mocks.addContactsToGroup).toHaveBeenCalledWith("access-token", "contactGroups/waffles", ["people/created"]);
    expect(mocks.invalidateAdminContactsSync).toHaveBeenCalledTimes(1);
  });

  it("updates an existing synced Google contact when the resource is still present", async () => {
    const { client } = createClient({
      profiles: [
        {
          data: {
            id: "profile_1",
            first_name: "Ada",
            last_name: "Lovelace",
            email: "ada@example.com",
            phone: null,
            birthday: null,
          },
          error: null,
        },
      ],
      google_contact_sync: [
        {
          data: { google_resource_name: "people/existing", sync_status: "synced" },
          error: null,
        },
        { data: null, error: null },
      ],
    });
    arrangeAdmin(client);
    mocks.findOrCreateContactGroup.mockResolvedValue("contactGroups/waffles");
    mocks.getContact.mockResolvedValue({ etag: "etag-1" });

    const result = await syncSingleContact("profile_1");

    expect(result).toEqual({ status: "updated", resourceName: "people/existing" });
    expect(mocks.updateContact).toHaveBeenCalledWith(
      "access-token",
      "people/existing",
      {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        phone: undefined,
        birthday: undefined,
      },
      "etag-1",
    );
    expect(mocks.searchContactByEmail).not.toHaveBeenCalled();
    expect(mocks.createContact).not.toHaveBeenCalled();
  });

  it("syncs all contacts, records per-profile failures, and returns aggregate counts", async () => {
    const { client } = createClient({
      profiles: [
        {
          data: [
            {
              id: "profile_1",
              first_name: "Ada",
              last_name: "Lovelace",
              email: "ada@example.com",
              phone: null,
              birthday: null,
            },
            {
              id: "profile_2",
              first_name: "Grace",
              last_name: "Hopper",
              email: "grace@example.com",
              phone: null,
              birthday: null,
            },
          ],
          error: null,
        },
      ],
      google_contact_sync: [
        { data: null, error: { code: "PGRST116", message: "No rows" } },
        { data: null, error: null },
        { data: null, error: { message: "lookup failed" } },
        { data: null, error: null },
      ],
    });
    arrangeAdmin(client);
    mocks.findOrCreateContactGroup.mockResolvedValue("contactGroups/waffles");
    mocks.searchContactByEmail.mockResolvedValue(null);
    mocks.searchContactByPhone.mockResolvedValue(null);
    mocks.createContact.mockResolvedValue({ resourceName: "people/created" });

    const result = await syncAllContacts();

    expect(result).toEqual({
      total: 2,
      synced: 1,
      created: 1,
      updated: 0,
      failed: 1,
      errors: [{ profileId: "profile_2", name: "Grace Hopper", error: "Failed to look up sync record: lookup failed" }],
    });
    expect(mocks.invalidateAdminContactsSync).toHaveBeenCalledTimes(1);
  });

  it("deletes a synced Google contact and marks its sync record deleted", async () => {
    const { createdQueries, client } = createClient({
      google_contact_sync: [
        { data: { google_resource_name: "people/delete-me" }, error: null },
        { data: null, error: null },
      ],
    });
    arrangeAdmin(client);

    await deleteGoogleContact("profile_1");

    expect(mocks.deleteContact).toHaveBeenCalledWith("access-token", "people/delete-me");
    expect(createdQueries.google_contact_sync[1].update).toHaveBeenCalledWith({
      sync_status: "deleted",
      synced_at: expect.any(String),
    });
    expect(mocks.invalidateAdminContactsSync).toHaveBeenCalledTimes(1);
  });

  it("formats Google contact detail with padded birthday values", async () => {
    const { client } = createClient({});
    arrangeAdmin(client);
    mocks.getContact.mockResolvedValue({
      names: [{ givenName: "Ada", familyName: "Lovelace" }],
      emailAddresses: [{ value: "ada@example.com" }],
      phoneNumbers: [{ value: "555-0100" }],
      birthdays: [{ date: { year: 1815, month: 12, day: 1 } }],
    });

    const detail = await getGoogleContactDetail("people/ada");

    expect(detail).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      phone: "555-0100",
      birthday: "1815-12-01",
    });
  });

  it("deletes the Waffles contact group through Google People API", async () => {
    const { client } = createClient({});
    arrangeAdmin(client);
    mocks.fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          contactGroups: [
            { name: "Other", groupType: "USER_CONTACT_GROUP", resourceName: "contactGroups/other" },
            {
              name: "Waffles & House Members",
              groupType: "USER_CONTACT_GROUP",
              resourceName: "contactGroups/waffles",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({ ok: true });

    const result = await deleteContactGroup();

    expect(result).toEqual({ deleted: true, message: "Contact group and synced contacts deleted" });
    expect(mocks.fetch).toHaveBeenNthCalledWith(
      2,
      "https://people.googleapis.com/v1/contactGroups/waffles?deleteContacts=true",
      {
        method: "DELETE",
        headers: { Authorization: "Bearer access-token" },
      },
    );
    expect(mocks.invalidateAdminContactsSync).toHaveBeenCalledTimes(1);
  });

  it("counts eligible unsynced profiles excluding existing non-deleted sync records", async () => {
    const { createdQueries, client } = createClient({
      google_contact_sync: [{ data: [{ profile_id: "profile_1" }, { profile_id: "profile_2" }], error: null }],
      profiles: [{ count: 3, error: null }],
    });
    arrangeAdmin(client);

    const count = await getUnsyncedCount();

    expect(count).toBe(3);
    expect(createdQueries.profiles[0].not).toHaveBeenCalledWith("id", "in", "(profile_1,profile_2)");
  });
});
