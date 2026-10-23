import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: () => mockRequireAuth() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

const mockSendEmail = vi.fn();
const mockSendBulkEmails = vi.fn();
vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
  sendBulkEmails: (...args: unknown[]) => mockSendBulkEmails(...args),
}));
vi.mock("@/lib/email/unsubscribe", () => ({ withUnsubscribeUrl: vi.fn(async (base: unknown) => base) }));
vi.mock("@/lib/email/templates/travel-date-nudge", () => ({ TravelDateNudgeEmail: vi.fn(() => null) }));
vi.mock("@/lib/storyblok/email-content", () => ({
  fetchEmailBaseContent: vi.fn(async () => ({})),
  fetchEmailTemplateContent: vi.fn(async () => null),
  getEmailSendProps: vi.fn(async (_id: string, _vars: unknown, options: { defaultSubject: string }) => ({
    subject: options.defaultSubject,
    baseContent: {},
    templateContent: null,
  })),
  interpolateTemplateContent: vi.fn(),
  interpolateVariables: vi.fn(),
}));

const mockGetProfileById = vi.fn();
vi.mock("@/lib/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/queries")>();
  return { ...actual, getProfileById: (...args: unknown[]) => mockGetProfileById(...args) };
});

import { createServiceClient } from "@/lib/supabase/server";

import { sendBulkDateNudges, sendDateNudge } from "./actions";

interface SupabaseResponse {
  data: unknown;
  error: { message: string } | null;
}

class QueryMock {
  readonly calls: Array<{ method: string; args: unknown[] }> = [];

  constructor(private readonly response: SupabaseResponse) {}

  private record(method: string, args: unknown[]) {
    this.calls.push({ method, args });
    return this;
  }

  select = (...args: unknown[]) => this.record("select", args);
  eq = (...args: unknown[]) => this.record("eq", args);
  in = (...args: unknown[]) => this.record("in", args);
  maybeSingle = () => Promise.resolve(this.response);

  // biome-ignore lint/suspicious/noThenProperty: deliberately mimics the PostgREST query builder
  then<TResult1, TResult2>(
    onfulfilled?: ((value: SupabaseResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.response).then(onfulfilled, onrejected);
  }

  filterArgs(method: "eq" | "in") {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }
}

function setupSupabase(byTable: Record<string, SupabaseResponse>) {
  const builders: Record<string, QueryMock> = {};
  const from = vi.fn((table: string) => {
    const builder = new QueryMock(byTable[table] ?? { data: [], error: null });
    builders[table] = builder;
    return builder;
  });
  vi.mocked(createServiceClient).mockReturnValue({ from } as never);
  return { builders };
}

const MEMBER = { id: "u1", email: "one@test.com", first_name: "One", name: "One Camper", role: "member" };
const ADMIN_CALLER = { id: "admin-1", role: "admin", admin_roles: null, is_developer: false };

/** Route the caller lookup to an admin and the target lookup to `target`. */
function withCaller(target: unknown, caller: unknown = ADMIN_CALLER) {
  mockGetProfileById.mockImplementation((_supabase: unknown, id: string) =>
    Promise.resolve(id === ADMIN_CALLER.id ? { data: caller, error: null } : { data: target, error: null }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({ id: ADMIN_CALLER.id });
  withCaller(MEMBER);
  mockSendEmail.mockResolvedValue(undefined);
  mockSendBulkEmails.mockResolvedValue({ succeeded: 1, failed: 0, total: 1 });
});

describe("admin guard", () => {
  it("rejects a non-admin caller on the single nudge", async () => {
    withCaller(MEMBER, { id: ADMIN_CALLER.id, role: "member", admin_roles: null, is_developer: false });
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: null, attendance_response: "attending" },
        error: null,
      },
    });

    expect((await sendDateNudge("u1")).success).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("rejects a non-admin caller on the bulk nudge", async () => {
    withCaller(MEMBER, { id: ADMIN_CALLER.id, role: "member", admin_roles: null, is_developer: false });
    setupSupabase({
      profiles: { data: [MEMBER], error: null },
      member_camp_years: { data: [{ user_id: "u1", arrival_date: null, departure_date: null }], error: null },
    });

    expect((await sendBulkDateNudges(["u1"])).success).toBe(false);
    expect(mockSendBulkEmails).not.toHaveBeenCalled();
  });

  // The portal layout admits these people, so the action must too — otherwise the
  // page renders with buttons that always fail.
  it("reports a failed caller lookup as a database error, not as an access denial", async () => {
    mockGetProfileById.mockImplementation((_supabase: unknown, id: string) =>
      Promise.resolve(
        id === ADMIN_CALLER.id ? { data: null, error: { message: "connection reset" } } : { data: MEMBER, error: null },
      ),
    );
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: null, attendance_response: "attending" },
        error: null,
      },
    });

    const result = await sendDateNudge("u1");

    expect(result.success).toBe(false);
    expect(result.success === false && result.error).toContain("connection reset");
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("allows a caller whose access comes from admin_roles rather than the role column", async () => {
    withCaller(MEMBER, { id: ADMIN_CALLER.id, role: "member", admin_roles: ["operations"], is_developer: false });
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: "2026-09-01", attendance_response: "attending" },
        error: null,
      },
    });

    expect((await sendDateNudge("u1")).success).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("sendDateNudge", () => {
  it("sends when an attending member is missing a date", async () => {
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: "2026-09-01", attendance_response: "attending" },
        error: null,
      },
    });

    const result = await sendDateNudge("u1");

    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({ sent: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it("refuses to nudge a member who answered not_attending", async () => {
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: null, attendance_response: "not_attending" },
        error: null,
      },
    });

    const result = await sendDateNudge("u1");

    expect(result.success).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("refuses to nudge a member who answered undecided", async () => {
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: null, attendance_response: "undecided" },
        error: null,
      },
    });

    expect((await sendDateNudge("u1")).success).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("refuses when the member has no camp year row rather than treating it as two unsure dates", async () => {
    setupSupabase({ member_camp_years: { data: null, error: null } });

    const result = await sendDateNudge("u1");

    expect(result.success).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("refuses roles outside member/admin", async () => {
    withCaller({ ...MEMBER, role: "applicant" });
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: null, departure_date: null, attendance_response: "attending" },
        error: null,
      },
    });

    expect((await sendDateNudge("u1")).success).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("reports sent:false instead of a false success when both dates are already set", async () => {
    setupSupabase({
      member_camp_years: {
        data: { arrival_date: "2026-08-25", departure_date: "2026-09-01", attendance_response: "attending" },
        error: null,
      },
    });

    const result = await sendDateNudge("u1");

    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({ sent: false, reason: "dates_already_set" });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("fails loudly when the camp-year lookup errors", async () => {
    setupSupabase({ member_camp_years: { data: null, error: { message: "boom" } } });

    expect((await sendDateNudge("u1")).success).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("sendBulkDateNudges", () => {
  it("filters both queries to attending members and camp roles", async () => {
    const { builders } = setupSupabase({
      profiles: { data: [MEMBER], error: null },
      member_camp_years: {
        data: [{ user_id: "u1", arrival_date: null, departure_date: null }],
        error: null,
      },
    });

    await sendBulkDateNudges(["u1", "u2"]);

    expect(builders.profiles.filterArgs("in")).toEqual([
      ["id", ["u1", "u2"]],
      ["role", ["member", "admin"]],
    ]);
    expect(builders.member_camp_years.filterArgs("eq")).toContainEqual(["attendance_response", "attending"]);
  });

  it("does not email ids whose camp-year row was filtered out as non-attending", async () => {
    setupSupabase({
      profiles: {
        data: [MEMBER, { id: "u2", email: "two@test.com", first_name: "Two", name: "Two Camper" }],
        error: null,
      },
      // Only u1 survives the attending filter server-side.
      member_camp_years: { data: [{ user_id: "u1", arrival_date: null, departure_date: null }], error: null },
    });

    await sendBulkDateNudges(["u1", "u2"]);

    expect(mockSendBulkEmails).toHaveBeenCalledTimes(1);
    const [emails] = mockSendBulkEmails.mock.calls[0];
    expect((emails as Array<{ memberId: string }>).map((e) => e.memberId)).toEqual(["u1"]);
  });

  it("sends nothing when no id is an attending member missing dates", async () => {
    setupSupabase({
      profiles: { data: [MEMBER], error: null },
      member_camp_years: { data: [], error: null },
    });

    const result = await sendBulkDateNudges(["u1"]);

    expect(result.success && result.data).toEqual({ sent: 0 });
    expect(mockSendBulkEmails).not.toHaveBeenCalled();
  });

  it("fails loudly when the camp-year query errors instead of silently nudging nobody", async () => {
    setupSupabase({
      profiles: { data: [MEMBER], error: null },
      member_camp_years: { data: null, error: { message: "boom" } },
    });

    expect((await sendBulkDateNudges(["u1"])).success).toBe(false);
    expect(mockSendBulkEmails).not.toHaveBeenCalled();
  });
});
