import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addContactsToGroup,
  createContact,
  deleteContact,
  findOrCreateContactGroup,
  getContact,
  searchContactByEmail,
  searchContactByPhone,
  updateContact,
} from "./contacts";

describe("Google People API contacts", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("finds an existing user contact group before creating a new one", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        contactGroups: [
          { name: "Waffle Camp", resourceName: "contactGroups/123", groupType: "USER_CONTACT_GROUP" },
          { name: "Waffle Camp", resourceName: "contactGroups/system", groupType: "SYSTEM_CONTACT_GROUP" },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(findOrCreateContactGroup("token", "Waffle Camp")).resolves.toBe("contactGroups/123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("creates a contact group when no matching user group exists", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ contactGroups: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resourceName: "contactGroups/new" }) });
    vi.stubGlobal("fetch", fetchMock);

    await expect(findOrCreateContactGroup("token", "Waffle Camp")).resolves.toBe("contactGroups/new");
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ contactGroup: { name: "Waffle Camp" } }),
    });
  });

  it("searches contacts by email case-insensitively", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [{ person: { resourceName: "people/1", emailAddresses: [{ value: "Member@Example.com" }] } }],
        }),
      }),
    );

    await expect(searchContactByEmail("token", "member@example.com")).resolves.toBe("people/1");
  });

  it("searches contacts by normalized phone number", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [{ person: { resourceName: "people/1", phoneNumbers: [{ value: "(555) 010-1212" }] } }],
        }),
      }),
    );

    await expect(searchContactByPhone("token", "5550101212")).resolves.toBe("people/1");
  });

  it("returns null for missing contacts and deleted Google contacts", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
        .mockResolvedValueOnce({ ok: false, status: 404, text: async () => "not found" }),
    );

    await expect(searchContactByEmail("token", "nobody@example.com")).resolves.toBeNull();
    await expect(getContact("token", "people/deleted")).resolves.toBeNull();
  });

  it("gets, creates, updates, deletes, and groups contacts with expected request bodies", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resourceName: "people/1", etag: "abc" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ resourceName: "people/created" }) })
      .mockResolvedValueOnce({ ok: true, text: async () => "" })
      .mockResolvedValueOnce({ ok: true, text: async () => "" })
      .mockResolvedValueOnce({ ok: true, text: async () => "" });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getContact("token", "people/1")).resolves.toMatchObject({ resourceName: "people/1" });
    await expect(
      createContact("token", {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        phone: "555-0100",
        nickname: "Countess",
        birthday: "1815-12-10",
      }),
    ).resolves.toEqual({ resourceName: "people/created" });
    await updateContact(
      "token",
      "people/created",
      {
        firstName: "Ada",
        lastName: "Byron",
        email: "ada@example.com",
        phone: "555-0100",
        birthday: "1815-12-10",
      },
      "etag-1",
    );
    await deleteContact("token", "people/created");
    await addContactsToGroup("token", "contactGroups/123", ["people/created"]);

    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({
      names: [{ givenName: "Ada", familyName: "Lovelace" }],
      emailAddresses: [{ value: "ada@example.com", type: "other" }],
      phoneNumbers: [{ value: "555-0100", type: "mobile" }],
      nicknames: [{ value: "Countess", type: "DEFAULT" }],
      birthdays: [{ date: { year: 1815, month: 12, day: 10 } }],
    });
    expect(JSON.parse(fetchMock.mock.calls[4]?.[1]?.body as string)).toEqual({
      resourceNamesToAdd: ["people/created"],
    });
  });

  it("does not call Google when adding an empty contact group batch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await addContactsToGroup("token", "contactGroups/123", []);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries transient People API responses using Retry-After", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ "retry-after": "1" }),
        text: async () => "rate limited",
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ person: { resourceName: "people/1", emailAddresses: [{ value: "member@example.com" }] } }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = searchContactByEmail("token", "member@example.com");
    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe("people/1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries idempotent People API requests after 5xx responses", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        headers: new Headers(),
        text: async () => "temporarily unavailable",
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ person: { resourceName: "people/1", emailAddresses: [{ value: "member@example.com" }] } }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = searchContactByEmail("token", "member@example.com");
    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe("people/1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-idempotent People API requests after 5xx responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
      text: async () => "temporarily unavailable",
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(createContact("token", { firstName: "A", lastName: "B", email: "a@example.com" })).rejects.toThrow(
      "Failed to create contact: temporarily unavailable",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cancels a retryable response body before retrying", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        body: { cancel },
        headers: new Headers({ "retry-after": "1" }),
        text: async () => "rate limited",
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ person: { resourceName: "people/1", emailAddresses: [{ value: "member@example.com" }] } }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = searchContactByEmail("token", "member@example.com");
    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe("people/1");
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("retries idempotent People API fetch errors", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network failed"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [{ person: { resourceName: "people/1", emailAddresses: [{ value: "member@example.com" }] } }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = searchContactByEmail("token", "member@example.com");
    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe("people/1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-idempotent People API fetch errors", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("network failed"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createContact("token", { firstName: "A", lastName: "B", email: "a@example.com" })).rejects.toThrow(
      "network failed",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws response text when People API calls fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => "forbidden" }));

    await expect(findOrCreateContactGroup("token", "Waffle Camp")).rejects.toThrow(
      "Failed to list contact groups: forbidden",
    );
    await expect(searchContactByEmail("token", "member@example.com")).rejects.toThrow(
      "Failed to search contacts by email (403): forbidden",
    );
    await expect(searchContactByPhone("token", "555")).rejects.toThrow(
      "Failed to search contacts by phone (403): forbidden",
    );
    await expect(getContact("token", "people/1")).rejects.toThrow("Failed to get contact (403): forbidden");
    await expect(createContact("token", { firstName: "A", lastName: "B", email: "a@example.com" })).rejects.toThrow(
      "Failed to create contact: forbidden",
    );
  });
});
