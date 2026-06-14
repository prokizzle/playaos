import { describe, expect, it } from "vitest";

import { getApiKeyBearer, getRequestedOrgId, type HeaderReader } from "./auth-headers";

function headers(values: Record<string, string | null>): HeaderReader {
  return { get: (name) => values[name] ?? null };
}

describe("getRequestedOrgId", () => {
  it("prefers forwarded org ids over mobile org ids", () => {
    expect(getRequestedOrgId(headers({ "x-playaos-org-id": " org-a ", "x-org-id": "org-b" }))).toBe("org-a");
  });

  it("falls back to x-org-id", () => {
    expect(getRequestedOrgId(headers({ "x-org-id": " org-b " }))).toBe("org-b");
  });
});

describe("getApiKeyBearer", () => {
  it("extracts bearer credentials", () => {
    expect(getApiKeyBearer(headers({ authorization: "Bearer pk_live_abc" }))).toBe("pk_live_abc");
  });

  it("rejects non-bearer headers", () => {
    expect(getApiKeyBearer(headers({ authorization: "Basic abc" }))).toBeNull();
  });
});
