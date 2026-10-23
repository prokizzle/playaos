import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPublishQueue, mockPublishSqs } = vi.hoisted(() => ({
  mockPublishQueue: vi.fn(),
  mockPublishSqs: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/queue/email-queue", () => ({ publishEmailJob: (...args: unknown[]) => mockPublishQueue(...args) }));
vi.mock("@/lib/email/sqs-client", () => ({ publishEmailJob: (...args: unknown[]) => mockPublishSqs(...args) }));

import { submitDeleteRequest } from "./actions";

function requestForm(): FormData {
  const form = new FormData();
  form.set("name", "Waffle Camper");
  form.set("email", "camper@example.com");
  form.set("reason", "Leaving");
  return form;
}

describe("submitDeleteRequest", () => {
  const originalProvider = process.env.EMAIL_PROVIDER;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.EMAIL_PROVIDER;
    mockPublishQueue.mockResolvedValue(undefined);
    mockPublishSqs.mockResolvedValue(undefined);
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
    if (originalProvider === undefined) delete process.env.EMAIL_PROVIDER;
    else process.env.EMAIL_PROVIDER = originalProvider;
  });

  it("legacy: enqueues the deletion request email", async () => {
    const result = await submitDeleteRequest(requestForm());

    expect(result).toEqual({ success: true });
    expect(mockPublishQueue).toHaveBeenCalledWith(
      expect.objectContaining({ to: "info@wafflecamp.com", emailType: "data_deletion_request" }),
    );
  });

  it("playaos: returns a clean failure before any send", async () => {
    backendFlag.backend = "playaos";
    process.env.EMAIL_PROVIDER = "ses";

    const result = await submitDeleteRequest(requestForm());

    expect(result).toEqual({ success: false, error: expect.stringContaining("info@wafflecamp.com") });
    expect(mockPublishQueue).not.toHaveBeenCalled();
    expect(mockPublishSqs).not.toHaveBeenCalled();
  });
});
