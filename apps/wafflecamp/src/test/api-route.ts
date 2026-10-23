import type { NextRequest } from "next/server";

import { vi } from "vitest";

const DEFAULT_AUTH_HEADER = "Bearer test-token";

export function jsonRequest(url: string, body?: unknown, init: RequestInit = {}): NextRequest {
  const headers = new Headers(init.headers);
  headers.set("Authorization", headers.get("Authorization") ?? DEFAULT_AUTH_HEADER);
  headers.set("Content-Type", headers.get("Content-Type") ?? "application/json");

  return new Request(url, {
    ...init,
    method: init.method ?? "POST",
    headers,
    body: body === undefined ? init.body : JSON.stringify(body),
  }) as unknown as NextRequest;
}

export function getRequest(url: string, init: RequestInit = {}): NextRequest {
  const headers = new Headers(init.headers);
  headers.set("Authorization", headers.get("Authorization") ?? DEFAULT_AUTH_HEADER);

  return new Request(url, {
    ...init,
    method: "GET",
    headers,
  }) as unknown as NextRequest;
}

export function formRequest(fields: Record<string, FormDataEntryValue | null>): NextRequest {
  return {
    headers: new Headers({ Authorization: DEFAULT_AUTH_HEADER }),
    formData: vi.fn().mockResolvedValue({
      get: vi.fn((name: string) => fields[name] ?? null),
    }),
  } as unknown as NextRequest;
}
