import { afterEach, describe, expect, it, vi } from "vitest";

import { EmbedApplyError, submitApplication } from "../applications";

afterEach(() => vi.restoreAllMocks());

describe("submitApplication", () => {
  const input = { first_name: "Ada", last_name: "Lovelace", email: "ada@example.com" };

  it("POSTs the payload to the applications endpoint with the camp key", async () => {
    const body = { applicationId: "app-1", status: "pending" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify(body), { status: 201 }));

    const res = await submitApplication("camp-1", input);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.playaos.app/api/embed/v1/applications?camp_key=camp-1");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toMatchObject({
      "Content-Type": "application/json",
      "X-Camp-Key": "camp-1",
    });
    expect(JSON.parse(String((init as RequestInit).body))).toEqual(input);
    expect(res).toEqual(body);
  });

  it("does not send an Authorization header (anonymous submission)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ applicationId: "a", status: "pending" }), { status: 201 }));

    await submitApplication("camp-1", input);

    const [, init] = fetchMock.mock.calls[0];
    expect((init as RequestInit).headers).not.toHaveProperty("Authorization");
  });

  it("throws EmbedApplyError carrying the status on a 409 duplicate", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 409 }));
    await expect(submitApplication("camp-1", input)).rejects.toMatchObject({ status: 409 });
  });

  it("throws EmbedApplyError on a 400 validation error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 400 }));
    await expect(submitApplication("camp-1", input)).rejects.toBeInstanceOf(EmbedApplyError);
  });
});
