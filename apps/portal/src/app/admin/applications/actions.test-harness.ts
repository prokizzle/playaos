/**
 * Shared Vitest harness for admin applications action tests (PLA-908).
 *
 * Import this module before the action under test so `vi.mock` factories run first.
 * Queues/helpers are plain module bindings (not vi.hoisted) so they can be shared
 * across files — Vitest forbids exporting hoisted bindings from a helper module.
 */
import { vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T>(fn: () => T) => fn,
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock("@playa-os/portal-data/email/client", () => ({
  sendEmail: vi.fn(() => Promise.resolve()),
}));

vi.mock("@playa-os/portal-data/email/templates/application-status", () => ({
  ApplicationStatusEmail: vi.fn(() => "mocked-email"),
}));

vi.mock("@playa-os/portal-data/analytics/destinations/brevo", () => ({
  sendBrevoEvent: vi.fn(),
}));

vi.mock("@playa-os/portal-data/webhooks/emit", () => ({
  emitApplicationStatusChanged: vi.fn(() => Promise.resolve()),
}));

vi.mock("@playa-os/portal-data/email/providers/campaigns", () => ({
  hasCampaignsIntegration: vi.fn().mockResolvedValue(false),
}));

vi.mock("@playa-os/portal-data/email/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, options: { defaultSubject: string }) =>
    Promise.resolve({
      subject: options.defaultSubject,
      baseContent: null,
      templateContent: null,
    }),
  ),
  fetchEmailBaseContent: vi.fn(() => Promise.resolve(null)),
  interpolateVariables: vi.fn((_template: string, _vars: Record<string, string>) => ""),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminApplications: vi.fn(),
    adminApplicationDetail: vi.fn(),
    adminProfiles: vi.fn(),
  },
}));

vi.mock("@playa-os/portal-data/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    INTERVIEW_INVITE_SENT: "Interview Invite Sent",
    APPLICATION_APPROVED: "Application Approved",
    APPLICATION_REJECTED: "Application Rejected",
    APPLICATION_WAITLISTED: "Application Waitlisted",
    INTERVIEW_COMPLETED: "Interview Completed",
    INTERVIEWER_ASSIGNED: "Interviewer Assigned",
    RED_FLAG_ADDED: "Red Flag Added",
    INTERVIEW_NOTE_ADDED: "Interview Note Added",
  },
  track: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-data/gates/plan-limits", () => ({
  runWithCapGate: vi.fn(),
}));

export const mockTransition = vi.fn();
vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: (...args: unknown[]) => mockTransition(...args),
}));

// playa-0i3qp.11.2.33: the row locks are SQL; unit tests stub them. Each returns the ids it was
// asked to lock as present, and an active event. Make one reject to model an archived event.
export const mockLockApplicationProfilesForWrite = vi.fn(
  async (_tx: unknown, _orgId: string, _applicationId: string, ids: readonly (string | null | undefined)[]) => ({
    eventId: null,
    userId: ids.find((id): id is string => typeof id === "string") ?? "user-1",
    profiles: new Set(ids.filter((id): id is string => typeof id === "string")),
  }),
);
vi.mock("@playa-os/portal-data/applications/profile-write-lock", () => ({
  lockApplicationProfilesForWrite: (...args: Parameters<typeof mockLockApplicationProfilesForWrite>) =>
    mockLockApplicationProfilesForWrite(...args),
}));
export const mockLockApplicationForEventWrite = vi.fn(
  async () =>
    ({ eventId: null, userId: "user-1" }) as {
      eventId: string | null;
      userId: string;
    } | null,
);
vi.mock("@playa-os/portal-data/applications/event-write-lock", () => ({
  lockApplicationForEventWrite: () => mockLockApplicationForEventWrite(),
}));
export const mockAssertEventWritable = vi.fn(async () => undefined);
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: () => mockAssertEventWritable(),
}));

// playa-0i3qp.11.2.41: the interviewer pick is a query; tests choose its result.
export const mockSelectNextInterviewer = vi.fn(async (): Promise<string | null> => null);
vi.mock("@playa-os/portal-data/applications/next-interviewer", () => ({
  selectNextInterviewer: (...args: unknown[]) => mockSelectNextInterviewer(...(args as [])),
}));

export const mockCrowdedSync = vi.fn().mockResolvedValue(undefined);
vi.mock("@playa-os/portal-data/crowded/sync", () => ({
  syncMembersToContacts: (...args: unknown[]) => mockCrowdedSync(...args),
}));

export const mockCapacity = {
  getApprovedApplicationCount: vi.fn().mockResolvedValue(0),
  getApplicationCapacityForOrg: vi.fn().mockResolvedValue({ atCapacity: false, current: 0, limit: 0 }),
  getCampCapacity: vi.fn().mockReturnValue(0),
};
vi.mock("@playa-os/portal-data/applications/capacity", () => mockCapacity);

export const mockApplicationScope = vi.fn().mockResolvedValue({ status: "resolved", year: 2026, eventId: null });
vi.mock("@playa-os/portal-data/applications/application-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/applications/application-scope")>()),
  resolveApplicationScope: (...args: unknown[]) => mockApplicationScope(...args),
}));

vi.mock("@playa-os/portal-data/contracts", () => ({
  assertApplicationProfileSync: vi.fn(),
  assertValidProfileTransition: vi.fn(),
  assertValidTransition: vi.fn(),
  canApprove: vi.fn((status: string, agreesToPrinciples: boolean) => {
    if (!agreesToPrinciples) {
      return { allowed: false, reason: "Applicant has not agreed to camp principles" };
    }
    if (["approved", "rejected", "waitlisted"].includes(status)) {
      return { allowed: false, reason: `Application already has terminal status: ${status}` };
    }
    return { allowed: true };
  }),
  canMarkInterviewComplete: vi.fn((status: string) => {
    if (!["invite_sent", "interview_scheduled"].includes(status)) {
      return {
        allowed: false,
        reason: `Cannot mark vibe check complete from status: ${status}. Must have invite sent or be scheduled.`,
      };
    }
    return { allowed: true };
  }),
  canSendInterviewInvite: vi.fn((status: string) => {
    if (status !== "pending") {
      return {
        allowed: false,
        reason: `Cannot send vibe check invite from status: ${status}. Application must be pending.`,
      };
    }
    return { allowed: true };
  }),
}));

vi.mock("@playa-os/portal-data/config/camp", () => ({
  getCampBranding: vi.fn(() => ({
    name: "Test Camp",
    givebutterUrl: "https://givebutter.com/test",
    inboundDomain: "mail.example.com",
  })),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    orgSlug: "test-camp",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    orgSlug: "test-camp",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
}));

export const drizzleSelectQueue: (unknown[] | Error)[] = [];
export const drizzleExecuteQueue: unknown[] = [];
export const drizzleFindFirstQueue: unknown[] = [];
export const drizzleFindManyQueue: unknown[] = [];

/** Seed queues for sendInterviewInvite happy path. */
export function seedSuccessfulInvite(
  emailProfile: { name: string | null; email: string | null } = { name: "Test User", email: "test@example.com" },
) {
  mockSelectNextInterviewer.mockResolvedValueOnce("auto-i");
  drizzleSelectQueue.push(
    [{ userId: "user-1", status: "pending", assignedInterviewerId: null }], // unlocked read
    [{ userId: "user-1", status: "pending", assignedInterviewerId: null }], // re-read under the lock
    [{ status: "pending" }],
    [{ schedulingType: "default", externalSchedulingUrl: null }],
    [emailProfile],
  );
}

vi.mock("@playa-os/db/client", () => {
  // biome-ignore lint/suspicious/noExplicitAny: mock chain builder requires dynamic property access
  function createDrizzleChain(getResult: () => unknown): any {
    // biome-ignore lint/suspicious/noExplicitAny: mock chain builder requires dynamic property access
    const self: Record<string, any> = {};
    for (const m of [
      "from",
      "where",
      "set",
      "values",
      "returning",
      "onConflictDoUpdate",
      "onConflictDoNothing",
      "limit",
      "orderBy",
      "leftJoin",
      "for",
    ]) {
      self[m] = vi.fn(() => self);
    }
    // biome-ignore lint/suspicious/noThenProperty: mock Drizzle chain must be awaitable
    self.then = (resolve: (val: unknown) => void, reject?: (err: unknown) => void) => {
      try {
        resolve(getResult());
      } catch (e) {
        if (reject) reject(e);
      }
    };
    return self;
  }

  // biome-ignore lint/suspicious/noExplicitAny: Drizzle transaction type is complex
  const mockDb: Record<string, any> = {
    transaction: vi.fn(async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => fn(mockDb)),
    select: vi.fn(() =>
      createDrizzleChain(() => {
        // Push an Error onto the queue to make that select reject (transient DB failure).
        const next = drizzleSelectQueue.shift() ?? [];
        if (next instanceof Error) throw next;
        return next;
      }),
    ),
    insert: vi.fn(() => createDrizzleChain(() => [])),
    update: vi.fn(() => createDrizzleChain(() => [])),
    delete: vi.fn(() => createDrizzleChain(() => [])),
    execute: vi.fn(async () => {
      const next = drizzleExecuteQueue.shift();
      return next ?? [];
    }),
    query: {
      applications: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
      bookingLinks: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
      interviewBookings: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
      interviewers: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
      profiles: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
        findMany: vi.fn(async () => drizzleFindManyQueue.shift() ?? []),
      },
      interviewerWorkload: {
        findMany: vi.fn(async () => drizzleFindManyQueue.shift() ?? []),
      },
      organizations: {
        findFirst: vi.fn(async () => ({ name: "Test Camp", contactEmail: null })),
      },
      campSettings: {
        findMany: vi.fn(async () => []),
      },
    },
  };

  return { dbAdmin: mockDb };
});

/** Reset Drizzle mock queues between tests. */
export function resetDrizzleMock() {
  drizzleSelectQueue.length = 0;
  drizzleExecuteQueue.length = 0;
  drizzleFindFirstQueue.length = 0;
  drizzleFindManyQueue.length = 0;
  // mockResolvedValueOnce queues survive vi.clearAllMocks(); reset them so a seed never leaks.
  mockSelectNextInterviewer.mockReset().mockResolvedValue(null);
}

// Import after mocks so consumers can re-export typed deps.
import { dbAdmin } from "@playa-os/db/client";

export { dbAdmin };

// biome-ignore lint/suspicious/noExplicitAny: Drizzle transaction type is complex; mock needs type bypass
export const mockTransaction = () => vi.mocked(dbAdmin.transaction as any);
// biome-ignore lint/suspicious/noExplicitAny: callback signature varies per test
export const txPassthrough = async (fn: any) => fn(dbAdmin);

/** Success result shape for transitionApplicationForOrg mocks. */
export const okTransition = (overrides: Record<string, unknown> = {}) => ({
  ok: true as const,
  value: {
    applicationId: "app-1",
    status: "approved",
    previousStatus: "interviewed",
    userId: "user-1",
    profileName: "Test User",
    profileEmail: "test@example.com",
    assignedInterviewerId: null,
    ...overrides,
  },
});
