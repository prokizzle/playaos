import { beforeEach, describe, expect, it, vi } from "vitest";

const { backend, createClient, createServiceClient, sendEmail, sendPush } = vi.hoisted(() => ({
  backend: { value: "playaos" },
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
  sendEmail: vi.fn(),
  sendPush: vi.fn(),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/supabase/server", () => ({ createClient, createServiceClient }));
vi.mock("@/lib/email/client", () => ({ sendEmail }));
vi.mock("@/lib/notifications/push", () => ({ sendPush, pushNoop: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { PUBLIC_APPLY_UNAVAILABLE_MESSAGE } from "@/lib/playaos/public-apply";

import {
  getCurrentUserApplication,
  getDraft,
  getReferrerByCode,
  saveDraft,
  sendMagicLink,
  submitApplication,
} from "./actions";
import type { ApplicationFormData } from "./schemas";

beforeEach(() => {
  vi.clearAllMocks();
  createClient.mockRejectedValue(new Error("legacy DB touched"));
  createServiceClient.mockImplementation(() => {
    throw new Error("legacy DB touched");
  });
});

function expectNoLegacyAccess() {
  expect(createClient).not.toHaveBeenCalled();
  expect(createServiceClient).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
  expect(sendPush).not.toHaveBeenCalled();
}

describe("public apply actions under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    backend.value = "playaos";
  });

  it("submitApplication refuses with the unavailable message", async () => {
    await expect(submitApplication({ email: "a@example.com" } as ApplicationFormData)).resolves.toEqual({
      error: PUBLIC_APPLY_UNAVAILABLE_MESSAGE,
    });
    expectNoLegacyAccess();
  });

  it("saveDraft refuses with the unavailable message", async () => {
    await expect(saveDraft("a@example.com", {}, 2)).resolves.toEqual({ error: PUBLIC_APPLY_UNAVAILABLE_MESSAGE });
    expectNoLegacyAccess();
  });

  it("sendMagicLink refuses with a distinct error code", async () => {
    await expect(sendMagicLink("a@example.com", true, "A", "B")).resolves.toEqual({
      error: PUBLIC_APPLY_UNAVAILABLE_MESSAGE,
      errorCode: "applications_unavailable",
    });
    expectNoLegacyAccess();
  });

  it("getDraft returns no draft without reading legacy", async () => {
    await expect(getDraft("a@example.com")).resolves.toEqual({ draft: null });
    expectNoLegacyAccess();
  });

  it("getCurrentUserApplication reports an error state without reading legacy", async () => {
    await expect(getCurrentUserApplication()).resolves.toEqual({ status: "error", email: null, draft: null });
    expectNoLegacyAccess();
  });

  it("getReferrerByCode returns null without reading legacy", async () => {
    await expect(getReferrerByCode("abc12345")).resolves.toBeNull();
    expectNoLegacyAccess();
  });
});

describe("public apply actions under PLAYAOS_BACKEND=legacy", () => {
  beforeEach(() => {
    backend.value = "legacy";
  });

  it("still reads the legacy database", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: "ref-1", name: "Ref" }, error: null });
    const chain = { select: vi.fn(), eq: vi.fn(), in: vi.fn(), not: vi.fn(), neq: vi.fn(), maybeSingle };
    for (const key of ["select", "eq", "in", "not", "neq"] as const) chain[key].mockReturnValue(chain);
    createClient.mockResolvedValue({ from: vi.fn(() => chain) });

    await expect(getReferrerByCode("abc12345")).resolves.toEqual({ id: "ref-1", displayName: "Ref" });
    expect(createClient).toHaveBeenCalled();
  });

  it("submitApplication proceeds past the gate to the legacy service client", async () => {
    createServiceClient.mockImplementation(() => {
      throw new Error("legacy service client");
    });

    // The service client is built before the action's try block, so reaching it
    // proves the gate let the legacy path run.
    await expect(submitApplication({ email: "a@example.com" } as ApplicationFormData)).rejects.toThrow(
      "legacy service client",
    );
  });
});
