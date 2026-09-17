import { beforeEach, describe, expect, it, vi } from "vitest";

const selectWhere = vi.hoisted(() => vi.fn());
const selectGroupBy = vi.hoisted(() => vi.fn(() => ({ orderBy: vi.fn(() => selectWhere()) })));
const adminWhere = vi.hoisted(() => vi.fn());
const distinctOrderBy = vi.hoisted(() => vi.fn());
const orphanWhere = vi.hoisted(() => vi.fn());

const dbMock = vi.hoisted(() => {
  const chain = {
    from: vi.fn(() => ({
      innerJoin: vi.fn(() => ({
        where: vi.fn(() => ({
          groupBy: selectGroupBy,
        })),
      })),
      where: vi.fn((...args: unknown[]) => {
        // admin email path: where returns promise-like
        void args;
        return adminWhere();
      }),
    })),
  };
  return {
    select: vi.fn(() => chain),
    selectDistinctOn: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: distinctOrderBy,
        })),
      })),
    })),
  };
});

const sendEmail = vi.hoisted(() => vi.fn());
const logWarning = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  applications: { id: "a.id", orgId: "a.orgId", status: "a.status" },
  interviewBookings: {
    id: "ib.id",
    applicationId: "ib.applicationId",
    orgId: "ib.orgId",
    status: "ib.status",
    endsAt: "ib.endsAt",
  },
  organizations: { id: "o.id", slug: "o.slug" },
  profiles: {
    email: "p.email",
    firstName: "p.firstName",
    orgId: "p.orgId",
    role: "p.role",
    status: "p.status",
  },
  webhookLogs: {
    orgId: "w.orgId",
    provider: "w.provider",
    processingStatus: "w.processingStatus",
    createdAt: "w.createdAt",
  },
  scheduledJobRuns: {
    id: "s.id",
    job: "s.job",
    status: "s.status",
    error: "s.error",
    finishedAt: "s.finishedAt",
    startedAt: "s.startedAt",
    leaseExpiresAt: "s.leaseExpiresAt",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...a: unknown[]) => a),
  desc: vi.fn((a: unknown) => a),
  eq: vi.fn((a: unknown, b: unknown) => ({ eq: [a, b] })),
  gt: vi.fn((a: unknown, b: unknown) => ({ gt: [a, b] })),
  gte: vi.fn((a: unknown, b: unknown) => ({ gte: [a, b] })),
  inArray: vi.fn((a: unknown, b: unknown) => ({ inArray: [a, b] })),
  isNotNull: vi.fn((a: unknown) => ({ isNotNull: a })),
  lt: vi.fn((a: unknown, b: unknown) => ({ lt: [a, b] })),
  ne: vi.fn((a: unknown, b: unknown) => ({ ne: [a, b] })),
  notExists: vi.fn((a: unknown) => ({ notExists: a })),
  sql: Object.assign((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }), {
    raw: vi.fn(),
  }),
}));
vi.mock("@playa-os/shared", () => ({
  orgOrigin: (slug: string) => `https://${slug}.playaos.app`,
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError, logWarning }));
vi.mock("../email/client", () => ({ sendEmail }));
vi.mock("../email/templates/broadcast", () => ({ BroadcastEmail: () => null }));

const { runApplicationAuditAlerts, runWebhookAlerts, runScheduledJobRunAlerts } = await import("./cron-alerts");

beforeEach(() => {
  vi.clearAllMocks();
  selectWhere.mockReset();
  adminWhere.mockReset();
  distinctOrderBy.mockReset();
  orphanWhere.mockReset();
  selectWhere.mockResolvedValue([]);
  adminWhere.mockResolvedValue([]);
  distinctOrderBy.mockResolvedValue([]);
  sendEmail.mockResolvedValue({ success: true });

  // orphan path: second select().from().where — reuse adminWhere for simplicity by
  // making select() return a dual-purpose chain. Override where after groupBy path.
  dbMock.select.mockImplementation(() => ({
    from: vi.fn(() => ({
      innerJoin: vi.fn(() => ({
        where: vi.fn(() => ({
          groupBy: selectGroupBy,
        })),
      })),
      where: vi.fn(() => adminWhere()),
    })),
  }));
});

describe("runApplicationAuditAlerts", () => {
  it("emails each admin for camps with stuck applications", async () => {
    selectWhere.mockResolvedValueOnce([{ orgId: "org-1", slug: "waffles", stuck: 2 }]);
    adminWhere.mockResolvedValueOnce([
      { email: "a@camp.example", firstName: "Ada" },
      { email: "b@camp.example", firstName: null },
    ]);

    const stats = await runApplicationAuditAlerts();
    expect(stats).toMatchObject({ camps: 1, stuckTotal: 2, emailsAttempted: 2, emailErrors: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "a@camp.example",
        orgId: "org-1",
        subject: expect.stringContaining("2 interview_scheduled"),
      }),
    );
  });

  it("returns empty when no camps are stuck", async () => {
    const stats = await runApplicationAuditAlerts();
    expect(stats).toMatchObject({ camps: 0, emailsAttempted: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("counts sendEmail { success: false } results as errors", async () => {
    selectWhere.mockResolvedValueOnce([{ orgId: "org-1", slug: "waffles", stuck: 1 }]);
    adminWhere.mockResolvedValueOnce([{ email: "a@camp.example", firstName: null }]);
    sendEmail.mockResolvedValueOnce({ success: false, error: "Queue error" });

    const stats = await runApplicationAuditAlerts();
    expect(stats).toMatchObject({ emailsAttempted: 1, emailErrors: 1 });
  });
});

describe("runWebhookAlerts", () => {
  it("groups failed webhooks per camp and provider", async () => {
    selectWhere.mockResolvedValueOnce([{ orgId: "org-1", slug: "waffles", provider: "givebutter", failures: 3 }]);
    const stats = await runWebhookAlerts({ now: new Date("2026-09-17T12:00:00Z") });
    expect(stats.failureTotal).toBe(3);
    expect(stats.buckets[0]?.message).toContain("givebutter webhook failures");
  });
});

describe("runScheduledJobRunAlerts", () => {
  it("reports recent failed and orphaned ledger rows", async () => {
    distinctOrderBy.mockResolvedValueOnce([
      {
        job: "email-retry",
        status: "failed",
        error: "boom",
        finishedAt: "2026-09-17T11:30:00.000Z",
      },
    ]);
    adminWhere.mockResolvedValueOnce([
      {
        id: "run-1",
        job: "ping",
        startedAt: "2026-09-17T10:00:00.000Z",
        leaseExpiresAt: "2026-09-17T10:01:00.000Z",
      },
    ]);

    const stats = await runScheduledJobRunAlerts({ now: new Date("2026-09-17T12:00:00Z") });
    expect(stats.findings.map((f) => f.kind).sort()).toEqual(["run_failed", "run_orphaned"]);
  });

  it("parses Postgres-format finishedAt when detecting recent failures", async () => {
    // Drizzle timestamp(mode: "string") yields "2026-09-17 11:30:00+00" — the raw
    // string comparison against ISO silently matched nothing (Sentry finding).
    distinctOrderBy.mockResolvedValueOnce([
      {
        job: "email-retry",
        status: "failed",
        error: "boom",
        finishedAt: "2026-09-17 11:30:00+00",
      },
    ]);
    adminWhere.mockResolvedValueOnce([]);

    const stats = await runScheduledJobRunAlerts({ now: new Date("2026-09-17T12:00:00Z") });
    expect(stats.findings).toEqual([
      expect.objectContaining({ kind: "run_failed", job: "email-retry", error: "boom" }),
    ]);
  });
});
