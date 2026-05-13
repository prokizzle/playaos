import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CrowdedApiError, CrowdedAuthError, CrowdedNotFoundError } from "../errors";

const originalCrowdedKey = process.env.CROWDED_API_KEY;

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

function err(status: number, body: unknown) {
  return { ok: false, status, json: async () => body };
}

describe("CrowdedClient", () => {
  let client: import("../client").CrowdedClient;

  beforeEach(async () => {
    mockFetch.mockReset();
    const { CrowdedClient } = await import("../client");
    client = new CrowdedClient({ apiKey: "test-key", baseUrl: "https://api.crowded.test" });
  });

  it("sends Authorization header on every request", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "org-1", name: "Test Org" }));
    await client.getOrg("org-1");
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/org-1"),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
      }),
    );
  });

  it("throws CrowdedAuthError on 401", async () => {
    mockFetch.mockResolvedValueOnce(err(401, { message: "Unauthorized" }));
    await expect(client.getOrg("org-1")).rejects.toThrow(CrowdedAuthError);
  });

  it("throws CrowdedAuthError on 403", async () => {
    mockFetch.mockResolvedValueOnce(err(403, { message: "Forbidden" }));
    await expect(client.getOrg("org-1")).rejects.toThrow(CrowdedAuthError);
  });

  it("throws CrowdedNotFoundError on 404", async () => {
    mockFetch.mockResolvedValueOnce(err(404, { message: "Nope" }));
    await expect(client.getChapter("ch-1")).rejects.toThrow(CrowdedNotFoundError);
  });

  it("throws CrowdedApiError on non-2xx", async () => {
    mockFetch.mockResolvedValueOnce(err(422, { message: "Invalid EIN" }));
    await expect(
      client.createOrg({
        name: "Camp",
        ein: "bad",
        addressLine1: "123 St",
        city: "SF",
        state: "CA",
        zip: "94000",
      }),
    ).rejects.toThrow(CrowdedApiError);
  });

  it("createOrg returns id", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "crowded-org-1" }));
    const result = await client.createOrg({
      name: "Camp",
      ein: "12-3456789",
      addressLine1: "123 St",
      city: "SF",
      state: "CA",
      zip: "94000",
    });
    expect(result.id).toBe("crowded-org-1");
  });

  it("bulkCreateContacts sends all contacts", async () => {
    mockFetch.mockResolvedValueOnce(
      ok({
        contacts: [{ id: "c-1", idempotencyKey: "p-1" }],
      }),
    );
    const result = await client.bulkCreateContacts("chapter-1", {
      contacts: [
        {
          firstName: "Jane",
          lastName: "Doe",
          mobile: "+15555550100",
          email: "jane@camp.com",
          dateOfBirth: "1990-01-01",
          idempotencyKey: "p-1",
        },
      ],
    });
    expect(result.contacts[0].id).toBe("c-1");
  });

  it("getChapter calls correct path", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "ch-1", name: "Chapter" }));
    await client.getChapter("ch-1");
    expect(mockFetch).toHaveBeenCalledWith("https://api.crowded.test/api/v1/chapters/ch-1", expect.any(Object));
  });

  it("createChapter posts body", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "new-ch", organizationId: "o1" }));
    await client.createChapter({
      organizationId: "o1",
      name: "Chapter X",
      officerFirstName: "A",
      officerLastName: "B",
      officerEmail: "a@b.com",
      officerPhone: "+15555550100",
      officerDob: "1990-01-01",
      officerAddressLine1: "1 St",
      officerCity: "SF",
      officerState: "CA",
      officerZip: "94102",
    });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("submitApplication posts without body", async () => {
    mockFetch.mockResolvedValueOnce(ok(undefined));
    await client.submitApplication("ch-2");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters/ch-2/applications",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("updateContact sends PATCH", async () => {
    mockFetch.mockResolvedValueOnce(ok(undefined));
    await client.updateContact("ch", "contact-1", { email: "e@e.com" });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters/ch/contacts/contact-1",
      expect.objectContaining({ method: "PATCH" }),
    );
  });

  it("archiveContact posts archive", async () => {
    mockFetch.mockResolvedValueOnce(ok(undefined));
    await client.archiveContact("ch", "c1");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters/ch/contacts/c1/archive",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("createCollection posts", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "coll-1" }));
    await client.createCollection("ch", { title: "Dues", mode: "donation" });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/ch/collections"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("createIntent posts nested path", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "intent-1", paymentUrl: "https://pay" }));
    await client.createIntent("ch", "coll", {
      contactId: "ct",
      requestedAmount: 500,
      successUrl: "https://ok",
      failureUrl: "https://no",
    });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters/ch/collections/coll/intents",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("listIntents omits cursor when absent", async () => {
    mockFetch.mockResolvedValueOnce(ok({ intents: [] }));
    await client.listIntents("ch", "coll");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters/ch/collections/coll/intents",
      expect.any(Object),
    );
  });

  it("listIntents appends cursor query", async () => {
    mockFetch.mockResolvedValueOnce(ok({ intents: [] }));
    await client.listIntents("ch", "coll", "abc");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/chapters/ch/collections/coll/intents?cursor=abc",
      expect.any(Object),
    );
  });

  it("refundPayment posts with optional body", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "refund-1" }));
    await client.refundPayment("pay-99", { reason: "requested_by_member" });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.crowded.test/api/v1/payments/pay-99/refund",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("uses default base URL when omitted", async () => {
    mockFetch.mockResolvedValueOnce(ok({ id: "org-1" }));
    const { CrowdedClient: CC } = await import("../client");
    const defaultBase = new CC({ apiKey: "k" });
    await defaultBase.getOrg("org-1");
    expect(mockFetch).toHaveBeenCalledWith("https://api.crowded.app/api/v1/organizations/org-1", expect.any(Object));
  });
});

describe("getCrowdedClient", () => {
  afterEach(() => {
    vi.resetModules();
    if (originalCrowdedKey === undefined) {
      delete process.env.CROWDED_API_KEY;
    } else {
      process.env.CROWDED_API_KEY = originalCrowdedKey;
    }
  });

  it("throws when CROWDED_API_KEY is not set", async () => {
    delete process.env.CROWDED_API_KEY;
    vi.resetModules();
    const { getCrowdedClient } = await import("../client");
    expect(() => getCrowdedClient()).toThrow("CROWDED_API_KEY not configured");
  });

  it("returns a cached singleton", async () => {
    process.env.CROWDED_API_KEY = "test-key-for-singleton";
    vi.resetModules();
    const { getCrowdedClient } = await import("../client");
    const a = getCrowdedClient();
    const b = getCrowdedClient();
    expect(a).toBe(b);
  });
});
