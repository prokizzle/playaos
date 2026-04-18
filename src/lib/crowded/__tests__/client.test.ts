import { beforeEach, describe, expect, it, vi } from "vitest";

import { CrowdedClient } from "../client";
import { CrowdedApiError } from "../errors";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

function err(status: number, body: unknown) {
  return { ok: false, status, json: async () => body };
}

describe("CrowdedClient", () => {
  let client: CrowdedClient;

  beforeEach(() => {
    mockFetch.mockReset();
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
});
