import { beforeEach, describe, expect, it, vi } from "vitest";

const replyForwards = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/email/receiving/forward", () => ({ processApplicationReplyForwards: replyForwards }));

const broadcastPreparation = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/email/broadcast-preparation", () => ({
  processBroadcastPreparation: broadcastPreparation,
}));

const {
  captureMessage,
  processDueRetries,
  runApplicationAuditAlerts,
  runGivebutterReconciliation,
  runGivebutterWebhookActivities,
  runGoogleTokenHealth,
  runKitchenBriefing,
  runMemberReminders,
  runScheduledJobRunAlerts,
  runWebhookAlerts,
  runGivebutterCatalogSync,
  runGivebutterTierDriftCheck,
} = vi.hoisted(() => ({
  captureMessage: vi.fn(),
  processDueRetries: vi.fn(),
  runApplicationAuditAlerts: vi.fn(),
  runGivebutterReconciliation: vi.fn(),
  runGivebutterWebhookActivities: vi.fn(),
  runGoogleTokenHealth: vi.fn(),
  runKitchenBriefing: vi.fn(),
  runMemberReminders: vi.fn(),
  runScheduledJobRunAlerts: vi.fn(),
  runWebhookAlerts: vi.fn(),
  runGivebutterCatalogSync: vi.fn(),
  runGivebutterTierDriftCheck: vi.fn(),
}));

vi.mock("@playa-os/portal-data/email/retry-executor", () => ({ processDueRetries }));
vi.mock("@playa-os/portal-data/givebutter/reconciliation", () => ({ runGivebutterReconciliation }));
vi.mock("@playa-os/portal-data/givebutter/webhook-activities", () => ({ runGivebutterWebhookActivities }));
vi.mock("@playa-os/portal-data/email/send-reminders", () => ({ runMemberReminders }));
vi.mock("@playa-os/portal-data/email/send-kitchen-briefing", () => ({ runKitchenBriefing }));
vi.mock("@playa-os/portal-data/ops/cron-alerts", () => ({
  runApplicationAuditAlerts,
  runWebhookAlerts,
  runScheduledJobRunAlerts,
}));
vi.mock("@playa-os/portal-data/google/token-health", () => ({ runGoogleTokenHealth }));
vi.mock("../lib/sentry", () => ({ captureMessage }));
vi.mock("./givebutter-catalog", () => ({ runGivebutterCatalogSync, runGivebutterTierDriftCheck }));

import { RETRY_SEND_TIMEOUT_MS } from "@playa-os/portal-data/email/retry-config";

import { getScheduledJob, type ScheduledJob, scheduledJobs } from "./registry";

describe("scheduled job registry", () => {
  it.each([
    [{ moreDue: false, uncertain: 0, blocked: 0 }, "success"],
    [{ moreDue: true, uncertain: 0, blocked: 0 }, "partial"],
    [{ moreDue: false, uncertain: 1, blocked: 0 }, "partial"],
    [{ moreDue: false, uncertain: 0, blocked: 1 }, "partial"],
  ] as const)("does not report unresolved reply forwarding as completed (%j)", async (stats, status) => {
    replyForwards.mockResolvedValue(stats);
    await expect(
      scheduledJobs["application-reply-forwards"].run({ deadlineAt: Date.now() + 1000 }),
    ).resolves.toMatchObject({ status, stats });
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs the targeted broadcast worker within its bounded budget", async () => {
    const job = scheduledJobs["broadcast-preparation"];
    const target = { orgId: "org", broadcastId: "broadcast" };
    const deadlineAt = Date.now() + job.budgetMs;
    expect(job.budgetMs).toBe(30_000);
    broadcastPreparation.mockResolvedValue({ done: true, progressed: true, prepared: 0 });
    await expect(job.run({ deadlineAt, target })).resolves.toEqual({
      status: "success",
      stats: { done: true, progressed: true, prepared: 0 },
    });
    expect(broadcastPreparation).toHaveBeenCalledWith({ ...target, deadlineAt });
    await expect(job.run({ deadlineAt })).rejects.toThrow("target is required");
  });
  it("only registers names the SQL invoker accepts", () => {
    for (const name of Object.keys(scheduledJobs)) {
      expect(name).toMatch(/^[a-z][a-z0-9-]{1,62}$/);
    }
  });

  it("resolves registered jobs and ignores prototype members", () => {
    expect(getScheduledJob("ping")).toBe(scheduledJobs.ping);
    expect(getScheduledJob("email-retry")).toBe(scheduledJobs["email-retry"]);
    expect(getScheduledJob("constructor")).toBeUndefined();
    expect(getScheduledJob("hasOwnProperty")).toBeUndefined();
  });

  it("ping succeeds without calling the email executor", async () => {
    const ping: ScheduledJob = scheduledJobs.ping;

    await expect(ping.run({ deadlineAt: Date.now() + 1000 })).resolves.toEqual({
      status: "success",
      stats: {},
    });
    expect(processDueRetries).not.toHaveBeenCalled();
  });

  it("email-retry reports success when no due rows are left", async () => {
    processDueRetries.mockResolvedValue({ attempted: 4, moreDue: false });
    const deadlineAt = Date.now() + 60_000;

    await expect(scheduledJobs["email-retry"].run({ deadlineAt })).resolves.toEqual({
      status: "success",
      stats: { attempted: 4, moreDue: false },
    });
    // All camps (no orgId), and the executor itself stops starting rows at the deadline.
    expect(processDueRetries).toHaveBeenCalledWith(undefined, { deadlineAt });
  });

  it("email-retry reports partial when due rows are left, even before its deadline", async () => {
    processDueRetries.mockResolvedValue({ attempted: 50, moreDue: true });

    await expect(scheduledJobs["email-retry"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { attempted: 50, moreDue: true },
    });
  });

  it("email-retry reports success when its last send ended after the deadline but nothing is left", async () => {
    processDueRetries.mockResolvedValue({ attempted: 3, moreDue: false });

    await expect(scheduledJobs["email-retry"].run({ deadlineAt: Date.now() - 1 })).resolves.toMatchObject({
      status: "success",
    });
  });

  it("email-retry allows for one executor-capped send past its deadline", () => {
    expect(scheduledJobs["email-retry"].maxOverrunMs).toBeGreaterThanOrEqual(RETRY_SEND_TIMEOUT_MS);
  });

  it("resolves the newly registered Givebutter and comms jobs", () => {
    expect(getScheduledJob("givebutter-reconciliation")).toBe(scheduledJobs["givebutter-reconciliation"]);
    expect(getScheduledJob("givebutter-webhook-activities")).toBe(scheduledJobs["givebutter-webhook-activities"]);
    expect(getScheduledJob("member-reminders")).toBe(scheduledJobs["member-reminders"]);
    expect(getScheduledJob("kitchen-briefing")).toBe(scheduledJobs["kitchen-briefing"]);
    expect(getScheduledJob("application-audit")).toBe(scheduledJobs["application-audit"]);
    expect(getScheduledJob("webhook-alerts")).toBe(scheduledJobs["webhook-alerts"]);
    expect(getScheduledJob("scheduled-job-alerts")).toBe(scheduledJobs["scheduled-job-alerts"]);
  });

  it("givebutter-reconciliation reports partial when org or item errors remain", async () => {
    runGivebutterReconciliation.mockResolvedValue({
      orgErrors: 1,
      itemErrors: 0,
      truncated: false,
      deadlineHit: false,
    });

    await expect(scheduledJobs["givebutter-reconciliation"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 1, itemErrors: 0, truncated: false, deadlineHit: false },
    });
    expect(runGivebutterReconciliation).toHaveBeenCalledWith({ deadlineAt: expect.any(Number) });
  });

  it("givebutter-reconciliation reports partial on itemErrors alone", async () => {
    runGivebutterReconciliation.mockResolvedValue({
      orgErrors: 0,
      itemErrors: 2,
      truncated: false,
      deadlineHit: false,
    });

    await expect(scheduledJobs["givebutter-reconciliation"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 0, itemErrors: 2, truncated: false, deadlineHit: false },
    });
  });

  it("givebutter-reconciliation reports success when the run finishes cleanly", async () => {
    runGivebutterReconciliation.mockResolvedValue({
      orgErrors: 0,
      itemErrors: 0,
      truncated: false,
      deadlineHit: false,
    });

    await expect(scheduledJobs["givebutter-reconciliation"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "success",
      stats: { orgErrors: 0, itemErrors: 0, truncated: false, deadlineHit: false },
    });
  });

  it("givebutter-webhook-activities reports partial on truncation or deadline", async () => {
    runGivebutterWebhookActivities.mockResolvedValue({
      orgErrors: 0,
      truncated: true,
      deadlineHit: false,
    });

    await expect(
      scheduledJobs["givebutter-webhook-activities"].run({ deadlineAt: Date.now() + 60_000 }),
    ).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 0, truncated: true, deadlineHit: false },
    });
  });

  it("givebutter-webhook-activities reports partial on deadlineHit alone", async () => {
    runGivebutterWebhookActivities.mockResolvedValue({
      orgErrors: 0,
      truncated: false,
      deadlineHit: true,
    });

    await expect(
      scheduledJobs["givebutter-webhook-activities"].run({ deadlineAt: Date.now() + 60_000 }),
    ).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 0, truncated: false, deadlineHit: true },
    });
  });

  it("member-reminders reports partial when a reminder type fails", async () => {
    runMemberReminders.mockResolvedValue({
      orgErrors: 0,
      typeErrors: 1,
      truncated: false,
      deadlineHit: false,
    });

    await expect(scheduledJobs["member-reminders"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 0, typeErrors: 1, truncated: false, deadlineHit: false },
    });
  });

  it("member-reminders reports partial on typeErrors alone without orgErrors", async () => {
    runMemberReminders.mockResolvedValue({
      orgErrors: 0,
      typeErrors: 3,
      truncated: false,
      deadlineHit: false,
    });

    await expect(scheduledJobs["member-reminders"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 0, typeErrors: 3, truncated: false, deadlineHit: false },
    });
  });

  it("kitchen-briefing reports success when no org errors or deadline pressure", async () => {
    runKitchenBriefing.mockResolvedValue({
      orgErrors: 0,
      truncated: false,
      deadlineHit: false,
      sent: 2,
    });

    await expect(scheduledJobs["kitchen-briefing"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "success",
      stats: { orgErrors: 0, truncated: false, deadlineHit: false, sent: 2 },
    });
  });

  it("kitchen-briefing reports partial on orgErrors but not on aiFailed alone", async () => {
    runKitchenBriefing.mockResolvedValue({
      orgErrors: 1,
      truncated: false,
      deadlineHit: false,
      aiFailed: true,
    });

    await expect(scheduledJobs["kitchen-briefing"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { orgErrors: 1, truncated: false, deadlineHit: false, aiFailed: true },
    });
  });

  it("kitchen-briefing reports success when aiFailed alone with no org errors", async () => {
    runKitchenBriefing.mockResolvedValue({
      orgErrors: 0,
      truncated: false,
      deadlineHit: false,
      aiFailed: true,
    });

    await expect(scheduledJobs["kitchen-briefing"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "success",
      stats: { orgErrors: 0, truncated: false, deadlineHit: false, aiFailed: true },
    });
  });

  it("resolves the PLA-1218 cron alert jobs", () => {
    expect(getScheduledJob("application-audit")).toBe(scheduledJobs["application-audit"]);
    expect(getScheduledJob("webhook-alerts")).toBe(scheduledJobs["webhook-alerts"]);
    expect(getScheduledJob("scheduled-job-alerts")).toBe(scheduledJobs["scheduled-job-alerts"]);
  });

  it("application-audit reports partial when admin digest emails fail", async () => {
    runApplicationAuditAlerts.mockResolvedValue({
      camps: 1,
      stuckTotal: 2,
      emailsAttempted: 1,
      emailErrors: 1,
      deadlineHit: false,
    });

    await expect(scheduledJobs["application-audit"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { camps: 1, stuckTotal: 2, emailsAttempted: 1, emailErrors: 1, deadlineHit: false },
    });
    expect(runApplicationAuditAlerts).toHaveBeenCalledWith({ deadlineAt: expect.any(Number) });
  });

  it("application-audit reports partial on deadlineHit even without email errors", async () => {
    runApplicationAuditAlerts.mockResolvedValue({
      camps: 0,
      stuckTotal: 0,
      emailsAttempted: 0,
      emailErrors: 0,
      deadlineHit: true,
    });

    await expect(scheduledJobs["application-audit"].run({ deadlineAt: Date.now() - 1 })).resolves.toEqual({
      status: "partial",
      stats: { camps: 0, stuckTotal: 0, emailsAttempted: 0, emailErrors: 0, deadlineHit: true },
    });
  });

  it("application-audit reports success when digests send cleanly", async () => {
    runApplicationAuditAlerts.mockResolvedValue({
      camps: 1,
      stuckTotal: 1,
      emailsAttempted: 2,
      emailErrors: 0,
      deadlineHit: false,
    });

    await expect(scheduledJobs["application-audit"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "success",
      stats: { camps: 1, stuckTotal: 1, emailsAttempted: 2, emailErrors: 0, deadlineHit: false },
    });
  });

  it("webhook-alerts emits one Sentry message per camp+provider bucket", async () => {
    const bucket = {
      orgId: "org-1",
      slug: "waffles",
      provider: "givebutter",
      failures: 3,
      message: "3 givebutter webhook failures in the last hour (waffles)",
    };
    runWebhookAlerts.mockResolvedValue({ buckets: [bucket], failureTotal: 3, deadlineHit: false });

    await expect(scheduledJobs["webhook-alerts"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "success",
      stats: { buckets: 1, failureTotal: 3, deadlineHit: false },
    });
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage).toHaveBeenCalledWith(bucket.message, {
      level: "warning",
      tags: { area: "cron", job: "webhook-alerts", orgId: bucket.orgId, provider: bucket.provider },
      fingerprint: ["cron-webhook-alerts", bucket.orgId, bucket.provider],
      extra: { slug: bucket.slug, failures: bucket.failures },
    });
  });

  it("webhook-alerts reports partial when the scan stops at deadline", async () => {
    runWebhookAlerts.mockResolvedValue({ buckets: [], failureTotal: 0, deadlineHit: true });

    await expect(scheduledJobs["webhook-alerts"].run({ deadlineAt: Date.now() - 1 })).resolves.toEqual({
      status: "partial",
      stats: { buckets: 0, failureTotal: 0, deadlineHit: true },
    });
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it("scheduled-job-alerts emits one Sentry message per failed or orphaned run", async () => {
    runScheduledJobRunAlerts.mockResolvedValue({
      findings: [
        {
          kind: "run_failed",
          job: "email-retry",
          error: "boom",
          message: "scheduled job email-retry failed: boom",
        },
        {
          kind: "run_orphaned",
          job: "ping",
          runId: "run-2",
          error: null,
          message: "scheduled job ping orphaned (lease expired)",
        },
      ],
      deadlineHit: false,
    });

    await expect(scheduledJobs["scheduled-job-alerts"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "success",
      stats: { findings: 2, deadlineHit: false },
    });
    expect(captureMessage).toHaveBeenCalledTimes(2);
    expect(captureMessage).toHaveBeenCalledWith("scheduled job email-retry failed: boom", {
      level: "warning",
      tags: { area: "cron", job: "scheduled-job-alerts", kind: "run_failed", scheduledJob: "email-retry" },
      fingerprint: ["cron-scheduled-job-alerts", "run_failed", "email-retry"],
      extra: { runId: undefined, error: "boom" },
    });
    expect(captureMessage).toHaveBeenCalledWith("scheduled job ping orphaned (lease expired)", {
      level: "warning",
      tags: { area: "cron", job: "scheduled-job-alerts", kind: "run_orphaned", scheduledJob: "ping" },
      fingerprint: ["cron-scheduled-job-alerts", "run_orphaned", "ping"],
      extra: { runId: "run-2", error: null },
    });
  });

  it("scheduled-job-alerts reports partial when the scan stops at deadline", async () => {
    runScheduledJobRunAlerts.mockResolvedValue({ findings: [], deadlineHit: true });

    await expect(scheduledJobs["scheduled-job-alerts"].run({ deadlineAt: Date.now() - 1 })).resolves.toEqual({
      status: "partial",
      stats: { findings: 0, deadlineHit: true },
    });
    expect(captureMessage).not.toHaveBeenCalled();
  });
});

describe("google-token-health run status", () => {
  const stats = (over: Partial<Awaited<ReturnType<typeof runGoogleTokenHealth>>>) =>
    Object.assign(
      {
        scanned: 1,
        refreshed: 0,
        emailsAttempted: 1,
        failed: 0,
        skippedNoCreds: 1,
        refreshDeferred: 0,
        truncated: false,
        deadlineHit: false,
      },
      over,
    );

  it("reports success when creds are missing but no refresh was due (emails only)", async () => {
    runGoogleTokenHealth.mockResolvedValue(stats({ skippedNoCreds: 0, refreshDeferred: 0 }));
    await expect(scheduledJobs["google-token-health"].run({ deadlineAt: Date.now() + 1000 })).resolves.toMatchObject({
      status: "success",
    });
  });

  it("reports partial only when a refresh was actually deferred", async () => {
    runGoogleTokenHealth.mockResolvedValue(stats({ skippedNoCreds: 1, refreshDeferred: 1 }));
    await expect(scheduledJobs["google-token-health"].run({ deadlineAt: Date.now() + 1000 })).resolves.toMatchObject({
      status: "partial",
    });
  });

  it("givebutter-catalog-sync reports partial when a camp failed", async () => {
    runGivebutterCatalogSync.mockResolvedValue({ orgs: 2, synced: 1, orgErrors: 1, deadlineHit: false });
    const deadlineAt = Date.now() + 60_000;

    await expect(scheduledJobs["givebutter-catalog-sync"].run({ deadlineAt })).resolves.toEqual({
      status: "partial",
      stats: { orgs: 2, synced: 1, orgErrors: 1, deadlineHit: false },
    });
    expect(runGivebutterCatalogSync).toHaveBeenCalledWith({ deadlineAt });
  });

  it("givebutter-tier-drift-check sends one Sentry warning per camp, event and drift kind", async () => {
    const finding = {
      orgId: "org-a",
      year: 2030,
      kind: "campaign_inactive",
      message: "Base Dues campaign is not active",
      campaignId: 42,
      itemId: 17,
    };
    runGivebutterTierDriftCheck.mockResolvedValue({
      orgs: 1,
      checked: 1,
      orgErrors: 0,
      deadlineHit: false,
      findings: [
        { ...finding, eventId: "burn" },
        { ...finding, eventId: "work-weekend" },
        { ...finding, kind: "no_tier_configured", message: "No active Base Dues tier configured" },
      ],
    });

    await expect(
      scheduledJobs["givebutter-tier-drift-check"].run({ deadlineAt: Date.now() + 60_000 }),
    ).resolves.toEqual({
      status: "success",
      stats: { orgs: 1, checked: 1, orgErrors: 0, deadlineHit: false, findings: 3 },
    });
    expect(vi.mocked(captureMessage).mock.calls.map(([, options]) => options?.fingerprint)).toEqual([
      ["cron-givebutter-tier-drift", "org-a", "burn", "campaign_inactive"],
      ["cron-givebutter-tier-drift", "org-a", "work-weekend", "campaign_inactive"],
      ["cron-givebutter-tier-drift", "org-a", "annual", "no_tier_configured"],
    ]);
    expect(captureMessage).toHaveBeenCalledWith("Base Dues campaign is not active", {
      level: "warning",
      tags: { area: "cron", job: "givebutter-tier-drift-check", orgId: "org-a", kind: "campaign_inactive" },
      fingerprint: ["cron-givebutter-tier-drift", "org-a", "burn", "campaign_inactive"],
      extra: { year: 2030, eventId: "burn", campaignId: 42, itemId: 17 },
    });
  });
});
