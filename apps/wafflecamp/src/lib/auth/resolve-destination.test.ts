import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogError } = vi.hoisted(() => ({
  mockLogError: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

import { resolveAuthDestination } from "./resolve-destination";

type Profile = { role: string | null; status?: string | null };

/**
 * Build a Supabase stub whose `applications` query resolves to the given row/error.
 * Shape mirrors `.from("applications").select("id").eq("user_id", ...).limit(1).maybeSingle()`.
 */
function buildSupabase({
  application = null,
  applicationError = null,
}: {
  application?: { id: string } | null;
  applicationError?: { message: string } | null;
} = {}) {
  const maybeSingle = vi.fn().mockResolvedValue({ data: application, error: applicationError });
  const limit = vi.fn(() => ({ maybeSingle }));
  const eqUser = vi.fn(() => ({ limit }));
  const select = vi.fn(() => ({ eq: eqUser }));
  const from = vi.fn(() => ({ select }));
  return {
    client: { from } as unknown as Parameters<typeof resolveAuthDestination>[0],
    from,
    maybeSingle,
  };
}

describe("resolveAuthDestination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends admins straight to the admin portal (no application lookup)", async () => {
    const { client, from } = buildSupabase();
    const profile: Profile = { role: "admin", status: "active" };

    const result = await resolveAuthDestination(client, { userId: "u1", profile });

    expect(result).toBe("/admin/dashboard");
    expect(from).not.toHaveBeenCalled();
  });

  it("sends super_admins to the admin portal (never to the not-registered page)", async () => {
    const { client, from } = buildSupabase();
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "super_admin", status: "active" },
    });
    expect(result).toBe("/admin/dashboard");
    expect(from).not.toHaveBeenCalled();
  });

  it("sends active members straight to the member portal (no application lookup)", async () => {
    const { client, from } = buildSupabase();
    const profile: Profile = { role: "member", status: "active" };

    const result = await resolveAuthDestination(client, { userId: "u1", profile });

    expect(result).toBe("/member/dashboard");
    expect(from).not.toHaveBeenCalled();
  });

  it("sends approved members to the member portal", async () => {
    const { client } = buildSupabase();
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "member", status: "approved" },
    });
    expect(result).toBe("/member/dashboard");
  });

  it("never diverts the apply funnel — a brand-new applicant stays in the wizard", async () => {
    const { client, from } = buildSupabase();
    // Applicant with no application row, but isApplyFlow=true → must NOT hit the not-registered page.
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "applicant", status: "registered" },
      isApplyFlow: true,
    });

    expect(result).toBe("/apply/status");
    expect(from).not.toHaveBeenCalled();
  });

  it("keeps in-progress members (pending status) on their status page, never not-registered", async () => {
    const { client, from } = buildSupabase();
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "member", status: "pending" },
    });

    expect(result).toBe("/apply/status");
    expect(from).not.toHaveBeenCalled();
  });

  it("sends an applicant to the status page WITH an application (no application lookup needed)", async () => {
    const { client, from } = buildSupabase({ application: { id: "app-1" } });
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "applicant", status: "registered" },
    });

    expect(result).toBe("/apply/status");
    expect(from).not.toHaveBeenCalled();
  });

  it("sends an applicant with NO application to the status page (never not-registered / signed out)", async () => {
    const { client, from } = buildSupabase({ application: null });
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "applicant", status: "registered" },
    });

    expect(result).toBe("/apply/status");
    expect(from).not.toHaveBeenCalled();
  });

  it("never diverts an account that carries a non-null role, even an unrecognized one", async () => {
    // A future/other role (not admin/member/applicant) must still be treated as a real account and
    // sent to its base destination — never to the not-registered page — and without an application
    // lookup, since the role's mere presence is enough.
    const { client, from } = buildSupabase({ application: null });
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: { role: "volunteer", status: null },
    });

    expect(result).toBe("/apply/status");
    expect(from).not.toHaveBeenCalled();
  });

  it("sends a signed-in account with no profile and no application to the not-registered page", async () => {
    const { client } = buildSupabase({ application: null });
    const result = await resolveAuthDestination(client, { userId: "u1", profile: null });

    expect(result).toBe("/auth/not-registered");
  });

  it("treats a failed application lookup (for a no-profile account) as 'has application'", async () => {
    const { client } = buildSupabase({ applicationError: { message: "rls denied" } });
    const result = await resolveAuthDestination(client, {
      userId: "u1",
      profile: null,
    });

    expect(result).toBe("/apply/status");
    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "rls denied" }),
      expect.objectContaining({ action: "resolveAuthDestination.applicationCheck" }),
    );
  });
});
