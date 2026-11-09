import { ConflictError, EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  lock: vi.fn(),
  lockedRows: [] as unknown[][],
  update: vi.fn(),
  insert: vi.fn(),
  upsertCampYear: vi.fn(),
  getAuthenticatedUser: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({ from: () => ({ where: async () => mocks.lockedRows.shift() ?? [] }) }),
    update: (table: unknown) => ({ set: (values: unknown) => ({ where: async () => mocks.update(table, values) }) }),
    insert: (table: unknown) => ({ values: async (values: unknown) => mocks.insert(table, values) }),
  };
  return {
    dbAdmin: {
      query: { applications: { findFirst: (...args: unknown[]) => mocks.findFirst(...args) } },
      transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});
vi.mock("@playa-os/portal-data/applications/profile-write-lock", () => ({
  lockApplicationProfilesForWrite: (...args: unknown[]) => mocks.lock(...args),
}));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mocks.upsertCampYear(...args),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: (...args: unknown[]) => mocks.getAuthenticatedUser(...args),
  apiError: (message: string, status: number) => Response.json({ error: message }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));

import { profiles } from "@playa-os/db/schema";

import { POST } from "./route";

const params = Promise.resolve({ id: "app-1" });

function post(body: unknown) {
  // biome-ignore lint/suspicious/noExplicitAny: the handler reads only request.json()
  return POST({ json: async () => body } as any, { params });
}

describe("POST /api/admin/applications/[id] (playa-0i3qp.11.2.33)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.lockedRows.length = 0;
    mocks.getAuthenticatedUser.mockResolvedValue({
      user: { id: "admin-1", name: "Admin", role: "admin", orgId: "org-1" },
      error: null,
    });
    mocks.findFirst.mockResolvedValue({ id: "app-1", status: "interviewed", userId: "applicant-1" });
    mocks.lock.mockResolvedValue({ eventId: "event-1", userId: "applicant-1", profiles: new Set() });
    mocks.update.mockResolvedValue(undefined);
    mocks.insert.mockResolvedValue(undefined);
    mocks.upsertCampYear.mockResolvedValue(undefined);
  });

  it("locks the applicant and the deciding admin, then writes and audits in one transaction", async () => {
    mocks.lockedRows.push([{ userId: "applicant-1", interviewerNotes: null }]);

    const response = await post({ action: "approve" });

    expect(response.status).toBe(200);
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org-1", "app-1", ["applicant-1", "admin-1"]);
    expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mocks.update.mock.invocationCallOrder[0]);
    expect(mocks.update).toHaveBeenCalledTimes(2);
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.upsertCampYear).toHaveBeenCalledWith("applicant-1", expect.any(Number), "org-1");
  });

  it("records the canonical audit action, not the request verb", async () => {
    mocks.lockedRows.push([{ userId: "applicant-1", interviewerNotes: null }]);

    expect((await post({ action: "approve" })).status).toBe(200);

    const [, values] = mocks.insert.mock.calls[0];
    expect(values).toMatchObject({ action: "approved", applicationId: "app-1", orgId: "org-1" });
  });

  it("locks no profile for a note, and appends to the notes read under the lock", async () => {
    mocks.lockedRows.push([{ userId: "applicant-1", interviewerNotes: [{ note: "first", by: "x", at: "t" }] }]);

    const response = await post({ action: "add_note", note: "second" });

    expect(response.status).toBe(200);
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "org-1", "app-1", [null, null]);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const [, values] = mocks.update.mock.calls[0];
    expect((values as { interviewerNotes: { note: string }[] }).interviewerNotes.map((n) => n.note)).toEqual([
      "first",
      "second",
    ]);
  });

  it("refuses an archived event with 403 and writes nothing", async () => {
    mocks.lock.mockRejectedValueOnce(new EventReadOnlyError());

    const response = await post({ action: "approve" });

    expect(response.status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.upsertCampYear).not.toHaveBeenCalled();
  });

  it("returns 409 when the applicant changed between the read and the lock", async () => {
    mocks.lockedRows.push([{ userId: "someone-else", interviewerNotes: null }]);

    const response = await post({ action: "reject", rejectionReason: "no" });

    expect(response.status).toBe(409);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns 409 when the lock helper reports a conflict", async () => {
    mocks.lock.mockRejectedValueOnce(new ConflictError("changed"));

    expect((await post({ action: "waitlist" })).status).toBe(409);
  });

  it("fails the whole action when the profile update fails (atomic since playa-0i3qp.11.2.33)", async () => {
    mocks.lockedRows.push([{ userId: "applicant-1", interviewerNotes: null }]);
    mocks.update.mockImplementation(async (table: unknown) => {
      if (table === profiles) throw new Error("profile write failed");
    });

    const response = await post({ action: "approve" });

    expect(response.status).toBe(500);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.upsertCampYear).not.toHaveBeenCalled();
  });
});
