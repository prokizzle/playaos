import { beforeEach, describe, expect, it, vi } from "vitest";

const { backend, logWarning } = vi.hoisted(() => ({ backend: { value: "legacy" }, logWarning: vi.fn() }));
vi.mock("./flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/errors/logger", () => ({ logWarning }));

import { PUBLIC_APPLY_UNAVAILABLE_MESSAGE, PublicApplyUnavailableError, publicApplyUnavailable } from "./public-apply";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("publicApplyUnavailable", () => {
  it("returns null under legacy without logging", () => {
    backend.value = "legacy";
    expect(publicApplyUnavailable("submitApplication")).toBeNull();
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("returns a typed error and logs under playaos", () => {
    backend.value = "playaos";
    const error = publicApplyUnavailable("submitApplication");

    expect(error).toBeInstanceOf(PublicApplyUnavailableError);
    expect(error).toMatchObject({
      code: "applications_unavailable",
      action: "submitApplication",
      message: PUBLIC_APPLY_UNAVAILABLE_MESSAGE,
    });
    expect(logWarning).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        action: "submitApplication",
        extra: expect.objectContaining({ event: "public_apply_unavailable", backend: "playaos" }),
      }),
    );
  });
});
