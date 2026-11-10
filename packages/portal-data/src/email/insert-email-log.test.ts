import { beforeEach, describe, expect, it, vi } from "vitest";

const mockValues = vi.fn();
const mockInsert = vi.fn((_table: unknown) => ({ values: mockValues }));
const mockLogWarning = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { insert: (table: unknown) => mockInsert(table) },
}));
vi.mock("@playa-os/db/schema", () => ({ emailLogs: { _: "emailLogs" } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));
vi.mock("@playa-os/portal-infra/db/errors", async (importOriginal) => ({
  // Partial: the error boundary also reads isLockConflict from this module.
  ...(await importOriginal<typeof import("@playa-os/portal-infra/db/errors")>()),

  isUniqueViolation: (error: unknown) =>
    typeof error === "object" && error !== null && "code" in error && (error as { code: string }).code === "23505",
}));

const { insertEmailLogWithRetry, isTransientEmailLogTransportError } = await import("./insert-email-log");

function connReset(): Error {
  const err = new Error("read ECONNRESET");
  (err as NodeJS.ErrnoException).code = "ECONNRESET";
  return err;
}

describe("isTransientEmailLogTransportError", () => {
  it("matches TLS / ECONNRESET transport failures", () => {
    expect(isTransientEmailLogTransportError(connReset())).toBe(true);
    expect(isTransientEmailLogTransportError(new Error("TLS connection was reset"))).toBe(true);
    expect(isTransientEmailLogTransportError(new Error("unique violation"))).toBe(false);
  });
});

describe("insertEmailLogWithRetry", () => {
  beforeEach(() => {
    mockValues.mockReset();
    mockInsert.mockClear();
    mockLogWarning.mockReset();
  });

  it("retries ECONNRESET then succeeds without warning", async () => {
    mockValues.mockRejectedValueOnce(connReset()).mockResolvedValueOnce(undefined);
    await insertEmailLogWithRetry({ orgId: "org-1", emailType: "application_received", subject: "hi" });
    expect(mockValues).toHaveBeenCalledTimes(2);
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("warns and does not throw after exhausted TLS retries", async () => {
    mockValues.mockRejectedValue(connReset());
    await expect(
      insertEmailLogWithRetry({ orgId: "org-1", emailType: "application_received", subject: "hi" }),
    ).resolves.toBeUndefined();
    expect(mockValues).toHaveBeenCalledTimes(3);
    expect(mockLogWarning).toHaveBeenCalledWith(
      "email_logs write exhausted retries",
      expect.objectContaining({ action: "insertEmailLogWithRetry" }),
    );
  });

  it("treats a unique violation as success (commit raced the reset)", async () => {
    mockValues.mockRejectedValue({ code: "23505" });
    await expect(
      insertEmailLogWithRetry({ orgId: "org-1", emailType: "application_received", subject: "hi" }),
    ).resolves.toBeUndefined();
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("rethrows non-transient insert failures", async () => {
    mockValues.mockRejectedValue(new Error("permission denied for table email_logs"));
    await expect(
      insertEmailLogWithRetry({ orgId: "org-1", emailType: "application_received", subject: "hi" }),
    ).rejects.toThrow("permission denied for table email_logs");
    expect(mockValues).toHaveBeenCalledTimes(1);
    expect(mockLogWarning).not.toHaveBeenCalled();
  });
});
