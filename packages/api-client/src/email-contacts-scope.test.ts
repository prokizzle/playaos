import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "./client.js";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// playa-0i3qp.11.4.15: email contact setup and sync take the ADR-132 event scope.
const EVENT_ID = "6f1c1a3e-2b0d-4c8e-9a51-3d2f0b7e4c11";
const SETUP = { segmentIds: { allMembers: "seg-1" }, failedSegments: [], scope: `event:${EVENT_ID}` };
const SYNC = { synced: 1, failed: 0, skipped: false, cursor: null, message: "done" };

let fetchMock: ReturnType<typeof vi.fn>;
const urlOf = (call: number) => new URL(String(fetchMock.mock.calls[call][0]));

beforeEach(() => {
  fetchMock = vi.fn(async (url: string) =>
    Response.json(String(url).includes("/contacts/setup") ? SETUP : SYNC, { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const client = () => createClient({ baseUrl: "https://x/", apiKey: "pk" });

describe("emails.setupContacts scope", () => {
  it("sends no scope when unscoped, and returns the stored scope", async () => {
    expect(await client().emails.setupContacts()).toEqual(SETUP);
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://x/api/v1/email/contacts/setup");
  });

  it("forwards an eventId", async () => {
    await client().emails.setupContacts({ eventId: EVENT_ID });
    expect(urlOf(0).searchParams.get("eventId")).toBe(EVENT_ID);
    expect(urlOf(0).searchParams.has("year")).toBe(false);
  });

  it("forwards a year, and keeps the signal off the URL", async () => {
    const signal = new AbortController().signal;
    await client().emails.setupContacts({ year: 2041, signal });
    expect(urlOf(0).search).toBe("?year=2041");
    expect(fetchMock.mock.calls[0][1].signal).toBe(signal);
  });
});

describe("emails.syncContacts scope", () => {
  it("sends no scope when unscoped", async () => {
    await client().emails.syncContacts();
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://x/api/v1/email/contacts/sync");
  });

  it("forwards an eventId", async () => {
    await client().emails.syncContacts({ eventId: EVENT_ID });
    expect(urlOf(0).searchParams.get("eventId")).toBe(EVENT_ID);
  });

  it("forwards a year", async () => {
    await client().emails.syncContacts({ year: 2041 });
    expect(urlOf(0).search).toBe("?year=2041");
  });

  it("keeps the scope alongside a resume cursor", async () => {
    await client().emails.syncContacts({ eventId: EVENT_ID, cursor: "cur-1" });
    expect(urlOf(0).searchParams.get("eventId")).toBe(EVENT_ID);
    expect(urlOf(0).searchParams.get("cursor")).toBe("cur-1");
  });
});

describe("email contact routes match apps/docs/openapi.json", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const spec = JSON.parse(readFileSync(resolve(here, "../../../apps/docs/openapi.json"), "utf8"));
  const queryNames = (path: string) =>
    (spec.paths[path].post.parameters as Array<{ name: string; in: string }>)
      .filter((p) => p.in === "query")
      .map((p) => p.name)
      .sort();

  it("setup takes eventId and year; sync adds cursor", () => {
    expect(queryNames("/email/contacts/setup")).toEqual(["eventId", "year"]);
    expect(queryNames("/email/contacts/sync")).toEqual(["cursor", "eventId", "year"]);
  });

  it("setup's response requires the fields the client types", () => {
    const schema = spec.paths["/email/contacts/setup"].post.responses["200"].content["application/json"].schema;
    expect([...schema.required].sort()).toEqual(["failedSegments", "scope", "segmentIds"]);
  });
});
