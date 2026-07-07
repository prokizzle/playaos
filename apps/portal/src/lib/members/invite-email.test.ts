import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGenerateLink = vi.hoisted(() => vi.fn());
const mockAdminProfiles = vi.hoisted(() => vi.fn());
const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({ auth: { admin: { generateLink: mockGenerateLink } } }),
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminProfiles: mockAdminProfiles } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mockLogError }));
vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "profiles.id", orgId: "profiles.orgId" } }));

// The camp's canonical origin, captured at the call site and passed in (PLA-825).
const ORIGIN = "https://waffles.playaos.app";

// Capture the values interpolated into the pgmq `sql` template so tests can read the
// enqueued email payload without depending on drizzle's internal SQL representation.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
  };
});

import { enqueueInviteEmail } from "./invite-email";

function createDb() {
  const execute = vi.fn().mockResolvedValue(undefined);
  const where = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn(() => ({ where }));
  const update = vi.fn(() => ({ set }));
  return { db: { execute, update } as never, execute, update };
}

function enqueuedPayload(execute: ReturnType<typeof vi.fn>): {
  to: string;
  from: string;
  subject: string;
  html: string;
  type: string;
  emailType: string;
  memberId: string;
  orgId: string;
  retryCount: number;
} {
  const sqlArg = execute.mock.calls[0]?.[0] as { values: string[] };
  return JSON.parse(sqlArg.values[0]);
}

describe("enqueueInviteEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGenerateLink.mockResolvedValue({
      data: { properties: { action_link: "https://app.playaos.app/auth?token=a&b=2" } },
      error: null,
    });
  });

  it("enqueues a welcome email with the magic link and stamps invitedAt by default", async () => {
    const { db, execute, update } = createDb();

    await enqueueInviteEmail(db, {
      orgId: "org-1",
      profileId: "p1",
      email: "ann@example.com",
      name: "Ann",
      origin: ORIGIN,
    });

    // The magic-link redirect resolves to the camp origin, not a build-time host.
    expect(mockGenerateLink).toHaveBeenCalledWith(expect.objectContaining({ options: { redirectTo: ORIGIN } }));
    expect(execute).toHaveBeenCalledTimes(1);
    const payload = enqueuedPayload(execute);
    expect(payload).toMatchObject({
      to: "ann@example.com",
      from: "noreply@playaos.app",
      subject: "Welcome to PlayaOS!",
      type: "email",
      emailType: "member_invite",
      memberId: "p1",
      orgId: "org-1",
      retryCount: 0,
    });
    // The link is HTML-escaped everywhere it appears (href + the visible plain-text URL).
    expect(payload.html).toContain("https://app.playaos.app/auth?token=a&amp;b=2");
    expect(payload.html).not.toContain("token=a&b=2");
    expect(update).toHaveBeenCalledTimes(1);
    expect(mockAdminProfiles).toHaveBeenCalled();
  });

  it("does not stamp invitedAt when updateInvitedAt is false (resend)", async () => {
    const { db, update } = createDb();

    await enqueueInviteEmail(db, {
      orgId: "org-1",
      profileId: "p1",
      email: "a@example.com",
      name: null,
      origin: ORIGIN,
      updateInvitedAt: false,
    });

    expect(update).not.toHaveBeenCalled();
  });

  it("uses the caller-supplied emailType when provided", async () => {
    const { db, execute } = createDb();

    await enqueueInviteEmail(db, {
      orgId: "org-1",
      profileId: "p1",
      email: "a@example.com",
      name: null,
      origin: ORIGIN,
      emailType: "application_approved",
    });

    expect(enqueuedPayload(execute)).toMatchObject({ emailType: "application_approved" });
  });

  it("falls back to a plain sign-in link when magic-link generation fails", async () => {
    mockGenerateLink.mockResolvedValue({ data: null, error: new Error("user not found") });
    const { db, execute } = createDb();

    await enqueueInviteEmail(db, {
      orgId: "org-1",
      profileId: "p1",
      email: "a@example.com",
      name: null,
      origin: ORIGIN,
    });

    const payload = enqueuedPayload(execute);
    expect(payload.html).toContain("https://waffles.playaos.app/login");
    expect(mockLogError).toHaveBeenCalled();
  });

  it("escapes the recipient name in the email body", async () => {
    const { db, execute } = createDb();

    await enqueueInviteEmail(db, {
      orgId: "org-1",
      profileId: "p1",
      email: "x@example.com",
      name: "<b>Ann</b>",
      origin: ORIGIN,
    });

    expect(enqueuedPayload(execute).html).toContain("&lt;b&gt;Ann&lt;/b&gt;");
  });

  it("throws and still invalidates the admin profiles cache when the enqueue fails", async () => {
    const { db, execute } = createDb();
    execute.mockRejectedValueOnce(new Error("queue down"));

    await expect(
      enqueueInviteEmail(db, { orgId: "org-1", profileId: "p1", email: "a@example.com", name: null, origin: ORIGIN }),
    ).rejects.toThrow("Failed to send invite email");
    expect(mockLogError).toHaveBeenCalled();
    expect(mockAdminProfiles).toHaveBeenCalled();
  });
});
