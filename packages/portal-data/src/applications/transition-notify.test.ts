import { beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ id: "sent-1" }));
const getOrgName = vi.hoisted(() => vi.fn());
const getOrgBrandingExtras = vi.hoisted(() => vi.fn());
const applicationStatusEmail = vi.hoisted(() => vi.fn((_props: unknown) => "email-node"));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

// The profile and application locks (profile-write-lock.ts) run against real rows; here they echo
// the fixture the test bound to `tx.lockFixture`, or the applicant id the transition passed first.
const lockMock = vi.hoisted(() => ({
  lockApplicationProfiles: vi.fn(
    async (
      tx: { writes?: string[]; lockFixture?: { userId?: string; eventId?: string | null } },
      _orgId: string,
      _applicationId: string,
      ids: readonly (string | null | undefined)[],
    ) => {
      tx.writes?.push("lock");
      const present = ids.filter((id): id is string => typeof id === "string");
      return {
        userId: tx.lockFixture?.userId ?? present[0],
        eventId: tx.lockFixture?.eventId ?? null,
        profiles: new Set(present),
      };
    },
  ),
}));
vi.mock("./profile-write-lock", () => lockMock);
// The participation write has its own tests (approval-participation.test.ts and its integration test).
vi.mock("../participation/event-seats", () => ({
  seatEventOf: async () => null,
  assertEventSeats: async () => undefined,
}));
vi.mock("./approval-participation", () => ({
  writeApprovalParticipation: vi.fn(async () => ({ annualYear: null, event: { status: "skipped" } })),
}));
// playa-0i3qp.11.2.41: the interviewer pick is a query (next-interviewer.ts, its own tests).
type SelectNextInterviewerArgs = Parameters<typeof import("./next-interviewer").selectNextInterviewer>;
const nextInterviewer = vi.hoisted(() => ({
  select: vi.fn(async (..._args: SelectNextInterviewerArgs): Promise<string | null> => "int-1"),
}));
vi.mock("./next-interviewer", () => ({
  selectNextInterviewer: (...a: SelectNextInterviewerArgs) => nextInterviewer.select(...a),
}));
vi.mock("../email/client", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock("../config/org-branding", () => ({ getOrgName: (...a: unknown[]) => getOrgName(...a) }));
vi.mock("../config/org-branding-extras", () => ({
  getOrgBrandingExtras: (...a: unknown[]) => getOrgBrandingExtras(...a),
}));
vi.mock("../email/templates/application-status", () => ({
  ApplicationStatusEmail: (props: unknown) => applicationStatusEmail(props),
  applicationStatusSubject: (status: string, campName: string) => `Welcome from ${campName} (${status})`,
}));

const planLimit = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return { checkPlanLimit: (...a: unknown[]) => planLimit.check(...a), PlanLimitError };
});

import { transitionApplicationForOrg } from "./transition";

function makeTx(opts: {
  application?: Record<string, unknown>;
  profileStatus?: string | null;
  profileNameEmail?: { name: string | null; email: string } | null;
  appUpdateRows?: Array<{ id: string }>;
}) {
  let selectCall = 0;
  return {
    select: () => ({
      from: () => ({
        where: () => {
          selectCall += 1;
          if (selectCall === 1) return Promise.resolve(opts.application ? [opts.application] : []);
          if (selectCall === 2) return Promise.resolve([{ status: opts.profileStatus ?? null }]);
          return Promise.resolve([opts.profileNameEmail ?? { name: "Alex", email: "alex@example.com" }]);
        },
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => {
          const result = Promise.resolve() as Promise<void> & {
            returning: () => Promise<Array<{ id: string }>>;
          };
          result.returning = () => Promise.resolve(opts.appUpdateRows ?? [{ id: "app-1" }]);
          return result;
        },
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => Promise.resolve(),
        onConflictDoUpdate: () => Promise.resolve(),
      }),
    }),
    execute: () => Promise.resolve([{ interviewer_id: "int-1" }]),
  };
}

function makeDb(tx: unknown) {
  return { transaction: async (cb: (tx: unknown) => unknown) => cb(tx) };
}

const base = { orgId: "org-1", applicationId: "app-1", actorProfileId: "admin-1" } as const;

describe("transitionApplicationForOrg — notify path (PLA-1048)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    planLimit.check.mockResolvedValue(undefined);
    getOrgName.mockResolvedValue("BRC Pickleball Club");
    getOrgBrandingExtras.mockResolvedValue({ budgetEmail: null, classifiedsUrl: null, instagramHandle: null });
    sendEmail.mockResolvedValue({ id: "sent-1" });
  });

  it("brands MCP/embed mail with org name, subject, and baseContent", async () => {
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
      profileNameEmail: { name: "Alex", email: "alex@example.com" },
    });

    const res = await transitionApplicationForOrg({
      db: makeDb(tx) as never,
      ...base,
      to: "approved",
      notify: true,
    });

    expect(res.ok).toBe(true);
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1));

    expect(getOrgName).toHaveBeenCalledWith("org-1");

    const emailArgs = sendEmail.mock.calls[0]?.[0] as {
      to: string;
      subject: string;
      memberId: string;
      orgId: string;
    };
    expect(emailArgs.to).toBe("alex@example.com");
    expect(emailArgs.subject).toBe("Welcome from BRC Pickleball Club (approved)");
    expect(emailArgs.subject.length).toBeGreaterThan(0);
    expect(emailArgs.orgId).toBe("org-1");

    const templateArgs = applicationStatusEmail.mock.calls[0]?.[0] as {
      campName: string;
      baseContent: { logoText: string };
      firstName: string;
      status: string;
    };
    expect(templateArgs.campName).toBe("BRC Pickleball Club");
    expect(templateArgs.baseContent.logoText).toBe("BRC Pickleball Club");
    expect(templateArgs.firstName).toBe("Alex");
    expect(templateArgs.status).toBe("approved");
  });

  it("threads instagramHandle and classifiedsUrl from getOrgBrandingExtras into the template", async () => {
    getOrgBrandingExtras.mockResolvedValue({
      budgetEmail: null,
      classifiedsUrl: "https://classifieds.example.com",
      instagramHandle: "brcpickleball",
    });
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
      profileNameEmail: { name: "Alex", email: "alex@example.com" },
    });

    await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved", notify: true });
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1));

    expect(getOrgBrandingExtras).toHaveBeenCalledWith("org-1");
    const templateArgs = applicationStatusEmail.mock.calls[0]?.[0] as {
      instagramHandle?: string;
      classifiedsUrl?: string;
    };
    expect(templateArgs.instagramHandle).toBe("brcpickleball");
    expect(templateArgs.classifiedsUrl).toBe("https://classifieds.example.com");
  });

  it("does not send mail when notify is false (portal actions path)", async () => {
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
    });

    await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved", notify: false });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(getOrgName).not.toHaveBeenCalled();
    expect(getOrgBrandingExtras).not.toHaveBeenCalled();
  });
});
