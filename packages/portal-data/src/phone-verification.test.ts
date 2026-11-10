import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findFirstMock,
  profileFindFirstMock,
  upsertCapture,
  upsertReturning,
  updateSetMock,
  restoreSetMock,
  deleteMock,
  sendMock,
  txState,
} = vi.hoisted(() => ({
  findFirstMock: vi.fn(),
  profileFindFirstMock: vi.fn(),
  upsertCapture: vi.fn(),
  upsertReturning: vi.fn(),
  updateSetMock: vi.fn(),
  restoreSetMock: vi.fn(),
  deleteMock: vi.fn(),
  sendMock: vi.fn(),
  txState: { selectRows: [] as unknown[], updateReturning: [] as unknown[] },
}));

vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({ for: () => Promise.resolve(txState.selectRows) }),
      }),
    }),
    update: () => ({
      set: (values: unknown) => {
        updateSetMock(values);
        return { where: () => ({ returning: () => Promise.resolve(txState.updateReturning) }) };
      },
    }),
  };
  return {
    dbAdmin: {
      transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
      query: {
        phoneVerifications: { findFirst: findFirstMock },
        profiles: { findFirst: profileFindFirstMock },
      },
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: (arg: unknown) => {
            upsertCapture(arg);
            return { returning: upsertReturning };
          },
        }),
      }),
      update: () => ({
        set: (values: unknown) => {
          restoreSetMock(values);
          return { where: () => Promise.resolve() };
        },
      }),
      delete: () => ({ where: deleteMock }),
    },
  };
});

vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "id", orgId: "orgId" },
  phoneVerifications: {
    id: "id",
    userId: "userId",
    orgId: "orgId",
    otpCode: "otpCode",
    verificationAttempts: "verificationAttempts",
  },
}));

vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ op: "sql", strings, values }),
}));

vi.mock("./sms/providers/resolve", () => ({
  getSmsSender: () => ({ send: sendMock }),
  isSmsConfigured: () => true,
}));

import {
  hashOtp,
  isPhoneVerificationEnabled,
  requestPhoneVerification,
  verifyPhoneVerification,
} from "./phone-verification";

const ENV = {
  NODE_ENV: "test",
  PHONE_VERIFICATION_ENABLED: "true",
  PHONE_VERIFICATION_HMAC_SECRET: "test-secret",
} as NodeJS.ProcessEnv;

const ORG = "org-1";
const PROFILE = "profile-1";
const secret = "test-secret";

function upsertSet(): { otpCode: string; phoneNumber: string } {
  return (upsertCapture.mock.calls[0][0] as { set: { otpCode: string; phoneNumber: string } }).set;
}

beforeEach(() => {
  vi.clearAllMocks();
  sendMock.mockResolvedValue({ id: "SM1" });
  upsertReturning.mockResolvedValue([{ id: "v1" }]);
  deleteMock.mockResolvedValue(undefined);
  profileFindFirstMock.mockResolvedValue({ id: PROFILE });
  txState.selectRows = [];
  txState.updateReturning = [{ id: "v1" }];
});

describe("isPhoneVerificationEnabled", () => {
  it("is off unless the flag AND provider AND secret are all present", () => {
    expect(isPhoneVerificationEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isPhoneVerificationEnabled({ NODE_ENV: "test", PHONE_VERIFICATION_ENABLED: "true" } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(isPhoneVerificationEnabled(ENV)).toBe(true);
  });
});

describe("requestPhoneVerification", () => {
  it("reserves the challenge, sends an E.164 code, and stores only its hash", async () => {
    findFirstMock.mockResolvedValue(null);
    const result = await requestPhoneVerification({
      orgId: ORG,
      profileId: PROFILE,
      phone: "(555) 123-4567",
      env: ENV,
    });

    expect(result).toEqual({ sent: true });
    expect(sendMock).toHaveBeenCalledWith(
      "+15551234567",
      expect.stringMatching(/\d{6} is your camp verification code/),
    );
    const stored = upsertSet();
    expect(stored.phoneNumber).toBe("+15551234567");
    expect(stored.otpCode).toMatch(/^[0-9a-f]{64}$/);
  });

  it("strips formatting from an international +number and validates E.164", async () => {
    findFirstMock.mockResolvedValue(null);
    await requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "+44 20 1234 5678", env: ENV });
    expect(sendMock).toHaveBeenCalledWith("+442012345678", expect.any(String));
  });

  it("short-circuits when the SAME number is already verified", async () => {
    findFirstMock.mockResolvedValue({ verifiedAt: "2026-01-01T00:00:00Z", phoneNumber: "+15551234567" });
    const result = await requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV });
    expect(result).toEqual({ sent: true, alreadyVerified: true });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("re-verifies a NEW number even after a prior verification", async () => {
    findFirstMock.mockResolvedValue({ verifiedAt: "2026-01-01T00:00:00Z", phoneNumber: "+15550000000" });
    const result = await requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV });
    expect(result).toEqual({ sent: true });
    expect(sendMock).toHaveBeenCalled();
  });

  it("reports the atomic resend cooldown when the reserve is skipped", async () => {
    findFirstMock.mockResolvedValue({ verifiedAt: null, phoneNumber: "+15550000000" });
    upsertReturning.mockResolvedValue([]);
    await expect(
      requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV }),
    ).rejects.toThrow(/wait a minute/i);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("reports alreadyVerified (not cooldown) if the reserve was skipped by a concurrent verify", async () => {
    findFirstMock
      .mockResolvedValueOnce({ verifiedAt: null, phoneNumber: "+15551234567" })
      .mockResolvedValueOnce({ verifiedAt: "2026-01-01T00:00:00Z", phoneNumber: "+15551234567" });
    upsertReturning.mockResolvedValue([]);
    const result = await requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV });
    expect(result).toEqual({ sent: true, alreadyVerified: true });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("rejects an org-mismatched profile before reserving", async () => {
    profileFindFirstMock.mockResolvedValue(null);
    await expect(
      requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV }),
    ).rejects.toThrow(/not found/i);
    expect(upsertCapture).not.toHaveBeenCalled();
  });

  it("does NOT treat a rate-limit 429 as a bad number", async () => {
    findFirstMock.mockResolvedValue(null);
    sendMock.mockRejectedValue(Object.assign(new Error("Twilio send failed: HTTP 429"), { status: 429 }));
    await expect(
      requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV }),
    ).rejects.toThrow(/HTTP 429/);
  });

  it("maps a Twilio 4xx (bad number) to a validation error and drops the reservation", async () => {
    findFirstMock.mockResolvedValue(null);
    sendMock.mockRejectedValue(Object.assign(new Error("Twilio send failed: HTTP 400"), { status: 400 }));
    await expect(
      requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV }),
    ).rejects.toThrow(/couldn't send a code/i);
    expect(deleteMock).toHaveBeenCalled();
  });

  it("restores a prior verified number when a change fails to send", async () => {
    findFirstMock.mockResolvedValue({
      verifiedAt: "2026-01-01T00:00:00Z",
      phoneNumber: "+15550000000",
      otpCode: "oldhash",
      otpExpiresAt: null,
      verificationAttempts: 0,
      createdAt: "2026-01-01T00:00:00Z",
    });
    sendMock.mockRejectedValue(Object.assign(new Error("Twilio send failed: HTTP 400"), { status: 400 }));
    await expect(
      requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV }),
    ).rejects.toThrow(/couldn't send a code/i);
    expect(restoreSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ phoneNumber: "+15550000000", verifiedAt: "2026-01-01T00:00:00Z" }),
    );
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("rethrows a transient send failure after dropping the reservation", async () => {
    findFirstMock.mockResolvedValue(null);
    sendMock.mockRejectedValue(Object.assign(new Error("twilio down"), { status: 503 }));
    await expect(
      requestPhoneVerification({ orgId: ORG, profileId: PROFILE, phone: "5551234567", env: ENV }),
    ).rejects.toThrow(/twilio down/);
    expect(deleteMock).toHaveBeenCalled();
  });
});

describe("verifyPhoneVerification", () => {
  const otp = "123456";
  const liveRow = (overrides: Record<string, unknown> = {}) => ({
    id: "v1",
    otpCode: hashOtp(otp, secret),
    otpExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    verificationAttempts: 0,
    verifiedAt: null,
    ...overrides,
  });

  it("marks the row verified on the correct code", async () => {
    txState.selectRows = [liveRow()];
    const result = await verifyPhoneVerification({ orgId: ORG, profileId: PROFILE, otp, env: ENV });
    expect(result).toEqual({ verified: true });
    expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({ verifiedAt: expect.any(String) }));
  });

  it("rejects a wrong code and records an attempt", async () => {
    txState.selectRows = [liveRow({ verificationAttempts: 2 })];
    await expect(verifyPhoneVerification({ orgId: ORG, profileId: PROFILE, otp: "000000", env: ENV })).rejects.toThrow(
      /incorrect code/i,
    );
    expect(updateSetMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a code that a resend replaced", async () => {
    txState.selectRows = [liveRow()];
    txState.updateReturning = [];
    await expect(verifyPhoneVerification({ orgId: ORG, profileId: PROFILE, otp, env: ENV })).rejects.toThrow(
      /replaced/i,
    );
  });

  it("rejects an expired code", async () => {
    txState.selectRows = [liveRow({ otpExpiresAt: new Date(Date.now() - 1000).toISOString() })];
    await expect(verifyPhoneVerification({ orgId: ORG, profileId: PROFILE, otp, env: ENV })).rejects.toThrow(
      /expired/i,
    );
  });

  it("locks out after the attempt cap", async () => {
    txState.selectRows = [liveRow({ verificationAttempts: 5 })];
    await expect(verifyPhoneVerification({ orgId: ORG, profileId: PROFILE, otp, env: ENV })).rejects.toThrow(
      /too many/i,
    );
  });

  it("throws NotFound when there is no challenge", async () => {
    txState.selectRows = [];
    await expect(verifyPhoneVerification({ orgId: ORG, profileId: PROFILE, otp, env: ENV })).rejects.toThrow(
      /not found/i,
    );
  });
});
