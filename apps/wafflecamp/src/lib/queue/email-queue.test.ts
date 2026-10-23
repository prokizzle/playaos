import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRpc = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ rpc: mockRpc }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

import { logError } from "@/lib/errors/logger";
import { PlayaosDeferredError } from "@/lib/playaos/legacy-only";

import type { EmailJob } from "./email-queue";
import { publishEmailJob, publishEmailJobFireAndForget } from "./email-queue";

const sampleJob: EmailJob = {
  type: "email",
  from: "noreply@wafflecamp.com",
  to: "user@example.com",
  subject: "Test",
  emailType: "test_email",
};

describe("publishEmailJob", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves when RPC returns no error", async () => {
    mockRpc.mockResolvedValue({ error: null });
    await expect(publishEmailJob(sampleJob)).resolves.toBeUndefined();
    expect(mockRpc).toHaveBeenCalledWith("email_queue_send", { payload: sampleJob });
  });

  it("throws with emailType in message when RPC returns an error", async () => {
    mockRpc.mockResolvedValue({ error: { message: "Queue full" } });
    await expect(publishEmailJob(sampleJob)).rejects.toThrow("Failed to enqueue test_email to email_send: Queue full");
  });

  it("includes the original error as cause", async () => {
    const dbError = { message: "connection refused" };
    mockRpc.mockResolvedValue({ error: dbError });
    const err = await publishEmailJob(sampleJob).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error & { cause: unknown }).cause).toBe(dbError);
  });

  it("retries transient queue failures before succeeding", async () => {
    mockRpc
      .mockResolvedValueOnce({ error: { message: "TypeError: fetch failed" } })
      .mockResolvedValueOnce({ error: null });

    await expect(publishEmailJob(sampleJob)).resolves.toBeUndefined();

    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient queue failures", async () => {
    mockRpc.mockResolvedValue({ error: { message: "permission denied" } });

    await expect(publishEmailJob(sampleJob)).rejects.toThrow(
      "Failed to enqueue test_email to email_send: permission denied",
    );

    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it("throws with the last error after exhausting transient queue retries", async () => {
    const transientError = { message: "network timeout" };
    mockRpc.mockResolvedValue({ error: transientError });

    const error = await publishEmailJob(sampleJob).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Failed to enqueue test_email to email_send: network timeout");
    expect((error as Error & { cause: unknown }).cause).toBe(transientError);
    expect(mockRpc).toHaveBeenCalledTimes(3);
  });
});

describe("publishEmailJobFireAndForget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls logError without throwing when RPC fails", async () => {
    mockRpc.mockResolvedValue({ error: { message: "DB error" } });
    publishEmailJobFireAndForget(sampleJob);
    await new Promise((r) => setTimeout(r, 0));
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "publishEmailJobFireAndForget" }),
    );
  });

  it("does not throw when RPC succeeds", () => {
    mockRpc.mockResolvedValue({ error: null });
    expect(() => publishEmailJobFireAndForget(sampleJob)).not.toThrow();
  });
});

describe("publishEmailJob under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backendFlag.backend = "playaos";
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("throws PlayaosDeferredError without calling the legacy queue RPC", async () => {
    await expect(publishEmailJob(sampleJob)).rejects.toBeInstanceOf(PlayaosDeferredError);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("fire-and-forget logs the deferred error without calling the RPC", async () => {
    publishEmailJobFireAndForget(sampleJob);
    await new Promise((r) => setTimeout(r, 0));

    expect(mockRpc).not.toHaveBeenCalled();
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.any(PlayaosDeferredError),
      expect.objectContaining({ action: "publishEmailJobFireAndForget" }),
    );
  });
});
