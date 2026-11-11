import { DrizzleQueryError } from "drizzle-orm/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const schema = {
    applications: {
      id: "applications.id",
      orgId: "applications.org_id",
      status: "applications.status",
      userId: "applications.user_id",
      year: "applications.year",
      eventId: "applications.event_id",
    },
    publicApplicationSubmissionReceipts: {
      orgId: "receipts.org_id",
      submissionKey: "receipts.submission_key",
      applicationId: "receipts.application_id",
    },
    profiles: {
      birthday: "profiles.birthday",
      email: "profiles.email",
      firstName: "profiles.first_name",
      homeCity: "profiles.home_city",
      id: "profiles.id",
      lastName: "profiles.last_name",
      orgId: "profiles.org_id",
      phone: "profiles.phone",
      role: "profiles.role",
      status: "profiles.status",
    },
  };

  const profileUpdateReturning = vi.fn().mockResolvedValue([{ id: "profile-1" }]);
  const profileUpdateWhere = vi.fn().mockReturnValue({ returning: profileUpdateReturning });
  const applicationUpdateReturning = vi.fn().mockResolvedValue([{ id: "app-draft" }]);
  const applicationUpdateWhere = vi.fn().mockReturnValue({ returning: applicationUpdateReturning });
  const profileUpdateSet = vi.fn().mockReturnValue({ where: profileUpdateWhere });
  const applicationUpdateSet = vi.fn().mockReturnValue({ where: applicationUpdateWhere });
  const receiptInsertValues = vi.fn().mockResolvedValue(undefined);
  const applicationInsertReturning = vi.fn().mockResolvedValue([{ id: "app-new" }]);
  const applicationInsertValues = vi.fn().mockReturnValue({ returning: applicationInsertReturning });
  const profileInsertReturning = vi.fn().mockResolvedValue([{ id: "profile-new" }]);
  const profileInsertOnConflictDoNothing = vi.fn().mockReturnValue({ returning: profileInsertReturning });
  const profileInsertValues = vi.fn().mockReturnValue({ onConflictDoNothing: profileInsertOnConflictDoNothing });
  const profileSelectWhere = vi.fn().mockResolvedValue([]);
  const query = {
    applications: { findFirst: vi.fn() },
    publicApplicationSubmissionReceipts: { findFirst: vi.fn() },
    profiles: { findFirst: vi.fn() },
  };
  // The in-transaction profile lock (`.for("update")`) re-reads the profile findFirst returned.
  const profileLock = vi.fn(async (mode: string) => {
    locks.calls.push(`profile:${mode}`);
    const found = await query.profiles.findFirst.mock.results.at(-1)?.value;
    return found ? [found] : [];
  });
  const profileSelectFrom = vi.fn().mockReturnValue({
    where: (...args: unknown[]) => Object.assign(profileSelectWhere(...args), { for: profileLock }),
  });
  const select = vi.fn().mockReturnValue({ from: profileSelectFrom });

  const update = vi.fn((table: unknown) => ({
    set: table === schema.applications ? applicationUpdateSet : profileUpdateSet,
  }));
  const insert = vi.fn((table: unknown) => ({
    values:
      table === schema.applications
        ? applicationInsertValues
        : table === schema.publicApplicationSubmissionReceipts
          ? receiptInsertValues
          : profileInsertValues,
  }));
  const tx = { insert, update, select };

  return {
    applicationInsertValues,
    receiptInsertValues,
    tx,
    applicationUpdateSet,
    insert,
    applicationUpdateReturning,
    profileInsertReturning,
    profileInsertValues,
    profileSelectWhere,
    profileUpdateSet,
    profileUpdateReturning,
    profileLock,
    query,
    schema,
    select,
    transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    update,
  };
});

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2030 }),
}));

vi.mock("@playa-os/portal-data/org/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: vi.fn().mockResolvedValue({ status: "annual", year: 2030 }),
}));

vi.mock("@playa-os/db", () => ({
  findEligibleReferrerByCode: vi.fn().mockResolvedValue(null),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
// The org and event locks run against real rows in the RLS run (applications-event.integration).
const locks = vi.hoisted(() => ({ calls: [] as string[], eventWritable: vi.fn() }));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgKeyShare: async () => {
    locks.calls.push("org");
  },
}));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: async (...args: unknown[]) => {
    locks.calls.push("event");
    return locks.eventWritable(...args);
  },
}));
vi.mock("@playa-os/db/schema", () => dbMock.schema);
// Anonymous by default; a test signs in by setting signedIn.profileId (a verified Bearer).
const signedIn = vi.hoisted(() => ({ profileId: null as string | null }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: vi.fn(async () => ({
    orgId: "org-1",
    profileId: signedIn.profileId,
    ip: "203.0.113.1",
    error: null,
  })),
}));
vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ and: args }),
  eq: (...args: unknown[]) => ({ eq: args }),
  inArray: (...args: unknown[]) => ({ inArray: args }),
  isNull: (...args: unknown[]) => ({ isNull: args }),
  sql: (...args: unknown[]) => ({ sql: args }),
}));

import { canApprove } from "@playa-os/portal-data/contracts/application-status";
import { resolveEventScope } from "@playa-os/portal-data/org/event-scope";
import { getActiveYear } from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import { verifyWaiverSigningToken } from "../../../lib/waiver-signing-token";
import { presentApplicationAdmin } from "../../v1/application-presenter";
import { embedApplications } from "../applications";

const validBody = {
  first_name: "Jane",
  last_name: "Applicant",
  email: "jane@example.com",
  phone: "5551234567",
  agrees_to_principles: true,
};

function submit(body: unknown = validBody) {
  return embedApplications.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-camp-key": "camp_public_key" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActiveYear).mockResolvedValue({ year: 2030 } as Awaited<ReturnType<typeof getActiveYear>>);
  vi.mocked(resolveEventScope).mockResolvedValue({ status: "annual", year: 2030 });
  dbMock.query.profiles.findFirst.mockResolvedValue(undefined);
  dbMock.query.applications.findFirst.mockResolvedValue(undefined);
  dbMock.query.publicApplicationSubmissionReceipts.findFirst.mockResolvedValue(undefined);
  dbMock.profileInsertReturning.mockResolvedValue([{ id: "profile-new" }]);
  dbMock.profileSelectWhere.mockResolvedValue([]);
  dbMock.profileUpdateReturning.mockResolvedValue([{ id: "profile-1" }]);
  dbMock.applicationUpdateReturning.mockResolvedValue([{ id: "app-draft" }]);
  locks.calls = [];
  locks.eventWritable.mockReset();
  signedIn.profileId = null;
});

describe("POST /", () => {
  describe("event scope (ADR-132)", () => {
    const EVENT_ID = "11111111-1111-4111-8111-111111111111";
    const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: null, endDate: null };

    it("sets event_id when the active year has one event", async () => {
      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event", event });
      const response = await submit();
      expect(response.status).toBe(201);
      expect(resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2030, eventId: undefined });
      expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2030, eventId: EVENT_ID }),
      );
    });

    it("keeps event_id null when the active year has no event", async () => {
      const response = await submit();
      expect(response.status).toBe(201);
      expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2030, eventId: null }),
      );
    });

    it("signed in: looks for an existing application in the resolved event, not the whole year", async () => {
      signedIn.profileId = "profile-1";
      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event", event });
      dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "registered" });
      await submit();
      expect(dbMock.query.applications.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            and: [
              { eq: ["applications.user_id", "profile-1"] },
              { and: [{ eq: ["applications.org_id", "org-1"] }, { eq: ["applications.event_id", EVENT_ID] }] },
            ],
          },
        }),
      );
    });

    it("409 EVENT_REQUIRED with candidates for an ambiguous year, before any write", async () => {
      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event_required", year: 2030, candidates: [event] });
      const response = await submit();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "EVENT_REQUIRED",
        details: { year: 2030, candidates: [{ id: EVENT_ID, slug: "main" }] },
      });
      expect(dbMock.transaction).not.toHaveBeenCalled();
    });

    it("uses an explicit event_id and 404s a foreign one", async () => {
      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event", event });
      await submit({ ...validBody, event_id: EVENT_ID });
      expect(resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2030, eventId: EVENT_ID });
      expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_ID }));

      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event_not_found", eventId: EVENT_ID });
      const response = await submit({ ...validBody, event_id: EVENT_ID });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "event_not_found" });
    });

    it("503s before resolving any event when no camp year is configured", async () => {
      vi.mocked(getActiveYear).mockResolvedValue(null);
      const response = await submit({ ...validBody, event_id: EVENT_ID });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: "camp_year_unavailable" });
      expect(resolveEventScope).not.toHaveBeenCalled();
      expect(dbMock.applicationInsertValues).not.toHaveBeenCalled();
    });

    it("404s a draft event like a foreign one, before any write (ADR-128)", async () => {
      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event", event: { ...event, status: "draft" } });
      const response = await submit({ ...validBody, event_id: EVENT_ID });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "event_not_found" });
      expect(dbMock.transaction).not.toHaveBeenCalled();
      expect(dbMock.applicationInsertValues).not.toHaveBeenCalled();
    });

    it("403s a submission to an archived event, which is read-only (ADR-128)", async () => {
      vi.mocked(resolveEventScope).mockResolvedValue({ status: "event", event: { ...event, status: "archived" } });
      const response = await submit({ ...validBody, event_id: EVENT_ID });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "event_read_only" });
      expect(dbMock.transaction).not.toHaveBeenCalled();
      expect(dbMock.applicationInsertValues).not.toHaveBeenCalled();
    });

    it("lists only published candidates and keeps the 409 when one remains", async () => {
      const draft = { ...event, id: "22222222-2222-4222-8222-222222222222", slug: "draft", status: "draft" };
      vi.mocked(resolveEventScope).mockResolvedValue({
        status: "event_required",
        year: 2030,
        candidates: [event, draft],
      });
      const response = await submit();
      expect(response.status).toBe(409);
      const body = await response.json();
      expect(body.details.candidates).toEqual([expect.objectContaining({ id: EVENT_ID, slug: "main" })]);
      expect(JSON.stringify(body)).not.toContain(draft.id);
      expect(dbMock.transaction).not.toHaveBeenCalled();
    });

    it("404s an ambiguous year with no published candidate, without listing hidden events", async () => {
      const draft = { ...event, status: "draft" };
      const archived = { ...event, id: "22222222-2222-4222-8222-222222222222", status: "archived" };
      vi.mocked(resolveEventScope).mockResolvedValue({
        status: "event_required",
        year: 2030,
        candidates: [draft, archived],
      });
      const response = await submit();
      expect(response.status).toBe(404);
      const body = await response.json();
      expect(body).toMatchObject({ code: "event_not_found" });
      expect(JSON.stringify(body)).not.toContain(EVENT_ID);
      expect(dbMock.transaction).not.toHaveBeenCalled();
    });
  });

  it("signed in: rejects existing non-applicant profiles without demoting their status", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "member-1", role: "member", status: "active" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("signed in: rejects member profiles even when their status is still registered", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "member-1", role: "member", status: "registered" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("signed in: rejects admin profiles", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "admin-1", role: "admin", status: "active" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("signed in: rejects super_admin profiles", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({
      id: "sa-1",
      role: "super_admin",
      status: "active",
    });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("signed in: rejects profiles with a null role (fail closed)", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "unknown-1", role: null, status: "pending" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("signed in: rejects applicants whose status is no longer submittable", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "active" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rolls back with 409 when a concurrent insert won the email, so a retry locks that profile first", async () => {
    // findFirst saw nothing; onConflictDoNothing lost to a concurrent insert. Writing the winner's
    // profile now would lock it after the event (playa-0i3qp.11.2.39 PR3b-B review).
    dbMock.profileInsertReturning.mockResolvedValueOnce([]);

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "application_conflict" });
    expect(dbMock.transaction).toHaveBeenCalledOnce();
    expect(dbMock.profileSelectWhere).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("answers a stored receipt when a concurrent insert of the same submission won the email", async () => {
    const body = { ...validBody, submission_id: "0b9f4a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b" };
    expect((await submit(body)).status).toBe(201);
    const receipt = dbMock.receiptInsertValues.mock.calls.at(-1)?.[0] as { applicationId: string };
    vi.clearAllMocks();
    dbMock.query.publicApplicationSubmissionReceipts.findFirst
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(receipt);
    dbMock.profileInsertReturning.mockResolvedValueOnce([]);

    const response = await submit(body);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ applicationId: receipt.applicationId, replayed: true });
  });

  it("signed in: updates an existing draft application instead of inserting a duplicate row", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-draft", status: "draft" });

    const res = await submit();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ applicationId: "app-draft", status: "pending", year: 2030 });
    expect(dbMock.applicationUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "pending" }));
    expect(dbMock.applicationInsertValues).not.toHaveBeenCalled();
  });

  it("signed in: conflicts without rewriting state when the draft advances before the transaction writes", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-draft", status: "draft" });
    dbMock.applicationUpdateReturning.mockResolvedValueOnce([]);

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "application_conflict" });
    expect(dbMock.applicationInsertValues).not.toHaveBeenCalled();
  });

  it("inserts a new application and returns 201 when the applicant has no draft", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue(null); // no existing draft

    const res = await submit();

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ applicationId: expect.any(String), status: "pending" });
    expect(dbMock.applicationInsertValues).toHaveBeenCalled();
    expect(dbMock.applicationUpdateSet).not.toHaveBeenCalled();
  });

  it("returns 409 (not 500) when a concurrent insert loses the unique-index race", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue(null);
    dbMock.applicationInsertValues.mockImplementationOnce(() => Promise.reject({ code: "23505" }));

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "application_conflict" });
  });
});

describe("archived event inside the transaction (playa-0i3qp.11.2.39)", () => {
  const submissionId = "5d0f6c3e-3a52-4f43-9d55-2c3f1f0d8a11";

  it("takes the org lock, then the event lock, inside the transaction", async () => {
    expect((await submit()).status).toBe(201);
    expect(locks.calls).toEqual(["org", "event"]);
  });

  it("403s event_read_only when the event was archived under the lock, and writes nothing", async () => {
    locks.eventWritable.mockRejectedValueOnce(new EventReadOnlyError());
    const response = await submit();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "This event is archived and no longer accepts applications",
      code: "event_read_only",
    });
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("returns a receipt that a concurrent submit already stored instead of refusing it", async () => {
    const body = { ...validBody, submission_id: submissionId };
    expect((await submit(body)).status).toBe(201);
    const receipt = dbMock.receiptInsertValues.mock.calls.at(-1)?.[0] as { applicationId: string };
    vi.clearAllMocks();
    dbMock.query.publicApplicationSubmissionReceipts.findFirst
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(receipt);
    locks.eventWritable.mockRejectedValueOnce(new EventReadOnlyError());
    const response = await submit(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ applicationId: receipt.applicationId, replayed: true });
    expect(dbMock.transaction).toHaveBeenCalledOnce();
  });

  it("signed in: 409s when the locked profile is no longer a submittable applicant", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.profileLock.mockResolvedValueOnce([{ role: "member", status: "active" }]);
    const response = await submit();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "application_conflict" });
    expect(locks.calls).toEqual(["org"]);
    expect(dbMock.insert).not.toHaveBeenCalled();
  });
});

describe("referrer lock order (playa-0i3qp.11.2.39 PR3b-B review)", () => {
  // Sorts before "profile-1", so the referrer is locked first.
  const REFERRER = "aaaa-referrer";

  beforeEach(async () => {
    const { findEligibleReferrerByCode } = await import("@playa-os/db");
    vi.mocked(findEligibleReferrerByCode).mockReset().mockResolvedValue({ id: REFERRER, role: "member" });
  });

  afterEach(async () => {
    const { findEligibleReferrerByCode } = await import("@playa-os/db");
    vi.mocked(findEligibleReferrerByCode).mockReset().mockResolvedValue(null);
  });

  it("signed in: locks an existing applicant and the referrer in id order, before the event", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    expect((await submit({ ...validBody, referral_code: "FRIEND42" })).status).toBe(201);
    expect(locks.calls).toEqual(["org", "profile:no key update", "profile:update", "event"]);
    expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ referredByUserId: REFERRER }),
    );
  });

  it("locks the referrer of a new applicant before the event", async () => {
    expect((await submit({ ...validBody, referral_code: "FRIEND42" })).status).toBe(201);
    expect(locks.calls).toEqual(["org", "profile:no key update", "event"]);
  });

  it("409s referral_changed when the code names a different referrer under the lock", async () => {
    const { findEligibleReferrerByCode } = await import("@playa-os/db");
    vi.mocked(findEligibleReferrerByCode)
      .mockReset()
      .mockResolvedValueOnce({ id: REFERRER, role: "member" })
      .mockResolvedValueOnce({ id: "other-referrer", role: "member" });
    const response = await submit({ ...validBody, referral_code: "FRIEND42" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "referral_changed" });
    expect(locks.calls).not.toContain("event");
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("drops a referrer that stopped being eligible under the lock", async () => {
    const { findEligibleReferrerByCode } = await import("@playa-os/db");
    vi.mocked(findEligibleReferrerByCode)
      .mockReset()
      .mockResolvedValueOnce({ id: REFERRER, role: "member" })
      .mockResolvedValueOnce(undefined);
    expect((await submit({ ...validBody, referral_code: "FRIEND42" })).status).toBe(201);
    expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(expect.objectContaining({ referredByUserId: null }));
  });
});

describe("opt-in public submission receipts", () => {
  const submissionId = "e64fc29c-b2f2-4a71-a290-ef0761ebc409";
  const body = {
    ...validBody,
    submission_id: submissionId,
    custom_fields: { brc: { name: "Jane Applicant", notes: "Original" } },
  };

  async function accept() {
    const response = await submit(body);
    expect(response.status).toBe(201);
    const inserted = dbMock.receiptInsertValues.mock.calls.at(-1)?.[0] as {
      applicationId: string;
      acceptedYear: number;
      payloadHash: string;
    };
    return inserted;
  }

  it("stores a receipt atomically with profile and application writes and preserves custom answers", async () => {
    const response = await submit(body);
    expect(await response.json()).toMatchObject({ year: 2030, replayed: false });
    expect(dbMock.transaction).toHaveBeenCalledOnce();
    expect(dbMock.receiptInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        submissionKey: submissionId,
        payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        acceptedYear: 2030,
      }),
    );
    expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ customFields: body.custom_fields, year: 2030 }),
    );
    // Both operations use the transaction object, not a separate pre-transaction insert.
    expect(dbMock.tx.insert).toHaveBeenCalledWith(dbMock.schema.profiles);
  });

  it("recovers the original receipt before year or current member eligibility reads", async () => {
    const receipt = await accept();
    vi.clearAllMocks();
    dbMock.query.publicApplicationSubmissionReceipts.findFirst.mockResolvedValue(receipt);
    vi.mocked(getActiveYear).mockRejectedValueOnce(new Error("configuration outage"));
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "now-member", role: "member", status: "active" });
    const response = await submit(body);
    expect(await response.json()).toEqual({
      applicationId: receipt.applicationId,
      status: "pending",
      year: 2030,
      replayed: true,
    });
    expect(getActiveYear).not.toHaveBeenCalled();
    // Remove an intentionally unconsumed Once override; it must not leak across tests.
    vi.mocked(getActiveYear).mockReset();
    expect(dbMock.query.profiles.findFirst).not.toHaveBeenCalled();
    expect(dbMock.transaction).not.toHaveBeenCalled();
    expect(dbMock.query.publicApplicationSubmissionReceipts.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { and: [{ eq: ["receipts.org_id", "org-1"] }, { eq: ["receipts.submission_key", submissionId] }] },
      }),
    );
  });

  it("canonicalizes nested object keys while preserving array order and answer values", async () => {
    const receipt = await accept();
    dbMock.query.publicApplicationSubmissionReceipts.findFirst.mockResolvedValue(receipt);
    expect(
      (
        await submit({
          custom_fields: { brc: { notes: "Original", name: "Jane Applicant" } },
          ...validBody,
          submission_id: submissionId,
        })
      ).status,
    ).toBe(200);
    const conflict = await submit({ ...body, custom_fields: { brc: { name: "Jane Applicant", notes: "Changed" } } });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({
      error: "Submission key was already used for different answers",
      code: "submission_conflict",
    });
  });

  it("recovers a concurrent unique loser only after its transaction has rejected", async () => {
    const receipt = await accept();
    vi.clearAllMocks();
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue(null);
    dbMock.query.publicApplicationSubmissionReceipts.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(receipt);
    dbMock.applicationInsertValues.mockImplementationOnce(() => Promise.reject({ code: "23505" }));
    const response = await submit(body);
    expect(await response.json()).toEqual({
      applicationId: receipt.applicationId,
      status: "pending",
      year: 2030,
      replayed: true,
    });
    expect(dbMock.transaction).toHaveBeenCalledOnce();
    expect(dbMock.query.publicApplicationSubmissionReceipts.findFirst).toHaveBeenCalledTimes(2);
  });

  it("recovers a real Drizzle-wrapped unique violation after rollback", async () => {
    const receipt = await accept();
    vi.clearAllMocks();
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue(null);
    dbMock.query.publicApplicationSubmissionReceipts.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(receipt);
    dbMock.applicationInsertValues.mockImplementationOnce(() =>
      Promise.reject(
        new DrizzleQueryError("insert into applications", [], Object.assign(new Error("duplicate"), { code: "23505" })),
      ),
    );
    const response = await submit(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      applicationId: receipt.applicationId,
      status: "pending",
      year: 2030,
      replayed: true,
    });
  });

  it("signed in: recovers an accepted receipt when a concurrent request already sees a duplicate", async () => {
    const receipt = await accept();
    vi.clearAllMocks();
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: receipt.applicationId, status: "pending" });
    dbMock.query.publicApplicationSubmissionReceipts.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(receipt);
    const response = await submit(body);
    expect(await response.json()).toMatchObject({ applicationId: receipt.applicationId, replayed: true });
    expect(dbMock.transaction).not.toHaveBeenCalled();
  });

  it("recovers a concurrent receipt-key conflict after application insertion rolls back", async () => {
    const receipt = await accept();
    vi.clearAllMocks();
    dbMock.query.publicApplicationSubmissionReceipts.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(receipt);
    dbMock.receiptInsertValues.mockRejectedValueOnce(
      new DrizzleQueryError(
        "insert into public_application_submission_receipts",
        [],
        Object.assign(new Error("duplicate"), { code: "23505" }),
      ),
    );
    const response = await submit(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ applicationId: receipt.applicationId, replayed: true });
    expect(dbMock.transaction).toHaveBeenCalledOnce();
  });

  it("does not acknowledge acceptance when the receipt cannot be persisted", async () => {
    dbMock.receiptInsertValues.mockRejectedValueOnce(new Error("receipt storage unavailable"));
    const response = await submit(body);
    expect(response.status).toBe(500);
    expect(await response.json()).not.toHaveProperty("applicationId");
  });

  it("does not acknowledge failed persistence", async () => {
    dbMock.applicationInsertValues.mockImplementationOnce(() => Promise.reject(new Error("storage unavailable")));
    const response = await submit(body);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal error", code: "internal" });
  });

  it("fails closed without an active configured year before creating any profile", async () => {
    vi.mocked(getActiveYear).mockResolvedValueOnce(null);
    const response = await submit(body);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "camp_year_unavailable" });
    expect(dbMock.query.profiles.findFirst).not.toHaveBeenCalled();
    expect(dbMock.transaction).not.toHaveBeenCalled();
  });

  it("persists uncollected consent as null and an honest empty surname", async () => {
    const response = await submit({ first_name: "Cher", last_name: "", email: "cher@example.com" });
    expect(response.status).toBe(201);
    expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        agreesToPrinciples: null,
        acknowledgedExpectations: null,
      }),
    );
    expect(dbMock.profileUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ lastName: "" }));
    expect(dbMock.profileUpdateSet.mock.calls[0]?.[0]).not.toHaveProperty("birthday");
    const stored = dbMock.applicationInsertValues.mock.calls[0]?.[0] as Parameters<typeof presentApplicationAdmin>[0];
    expect(canApprove("pending", stored.agreesToPrinciples ?? null).allowed).toBe(false);
    const projected = presentApplicationAdmin({ ...stored, createdAt: null, updatedAt: null }, true);
    expect(projected.workflowCapabilities.transitions.find((transition) => transition.to === "approved")?.enabled).toBe(
      false,
    );
  });

  it("signed in: preserves existing draft profile facts when optional answers were not collected", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "draft-1", status: "draft" });
    const response = await submit({ first_name: "Cher", last_name: "", email: "cher@example.com" });
    expect(response.status).toBe(200);
    const patch = dbMock.profileUpdateSet.mock.calls[0]?.[0];
    for (const field of ["birthday", "phone", "homeCity"]) expect(patch).not.toHaveProperty(field);
  });

  it("retains explicit optional clearing semantics", async () => {
    await submit({ ...validBody, phone: "", birthday: "", hometown: "" });
    expect(dbMock.profileUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ phone: "", birthday: null, homeCity: null }),
    );
  });

  it("round trips every collected BRC answer through create validation, transaction persistence, and the real admin presenter", async () => {
    const answers = {
      schemaVersion: 1,
      name: "  Cher  ",
      playaName: "Dust & Dinks",
      email: "Cher@Example.com",
      phone: "+1 555 123 4567",
      city: "San José, CA",
      burnYears: "6-10",
      pickleballLevel: "4.5+",
      housing: "shared-rv",
      bikeInterest: false,
      contribution: "Build court lines & cook",
      notes: "First line\nSecond line — keep the original answer",
    };
    const response = await submit({
      submission_id: submissionId,
      first_name: "Cher",
      last_name: "",
      email: "cher@example.com",
      phone: answers.phone,
      hometown: answers.city,
      burning_man_before: "yes",
      burning_man_years: answers.burnYears,
      shelter_type: "joining_rv",
      custom_fields: { brc: answers },
    });
    expect(response.status).toBe(201);
    const persisted = dbMock.applicationInsertValues.mock.calls[0]?.[0] as Parameters<
      typeof presentApplicationAdmin
    >[0];
    const profile = dbMock.profileUpdateSet.mock.calls[0]?.[0] as {
      firstName: string;
      lastName: string;
      phone: string;
    };
    const projected = presentApplicationAdmin({
      ...persisted,
      createdAt: null,
      updatedAt: null,
      profile_userId: {
        id: persisted.userId,
        name: `${profile.firstName} ${profile.lastName}`.trim(),
        email: "cher@example.com",
        phone: profile.phone,
      },
    });
    expect(projected.customFields).toEqual({ brc: answers });
    expect(projected).toMatchObject({
      birthday: null,
      agreesToPrinciples: null,
      burningManExperience: "6-10",
      shelterType: "joining_rv",
      firstName: "Cher",
      lastName: null,
    });
    expect(persisted).toMatchObject({ acknowledgedExpectations: null, agreesToPrinciples: null });
    expect(profile).not.toHaveProperty("birthday");
    expect(projected).not.toHaveProperty("submissionKey");
    expect(projected).not.toHaveProperty("payloadHash");
  });

  it("makes explicitly collected principles consent eligible for the real approval guards without inventing other answers", async () => {
    const response = await submit({
      submission_id: submissionId,
      first_name: "Cher",
      last_name: "",
      email: "cher@example.com",
      agrees_to_principles: true,
      custom_fields: { brc: { schemaVersion: 1, name: "Cher", principlesConsent: true } },
    });
    expect(response.status).toBe(201);
    const stored = dbMock.applicationInsertValues.mock.calls[0]?.[0] as Parameters<typeof presentApplicationAdmin>[0];
    expect(stored).toMatchObject({
      status: "pending",
      agreesToPrinciples: true,
      acknowledgedExpectations: null,
      customFields: { brc: { principlesConsent: true } },
    });
    const profile = dbMock.profileUpdateSet.mock.calls[0]?.[0] as { firstName: string; lastName: string };
    expect(profile).toMatchObject({ firstName: "Cher", lastName: "" });
    expect(profile).not.toHaveProperty("birthday");
    expect(canApprove("pending", stored.agreesToPrinciples ?? null)).toEqual({ allowed: true });
    const projected = presentApplicationAdmin(
      {
        ...stored,
        createdAt: null,
        updatedAt: null,
        profile_userId: { id: stored.userId, name: profile.firstName, email: "cher@example.com", phone: null },
      },
      true,
    );
    expect(projected.birthday).toBeNull();
    expect(projected.workflowCapabilities.transitions.find((transition) => transition.to === "approved")?.enabled).toBe(
      true,
    );
  });

  it("preserves explicitly collected consent", async () => {
    await submit({ ...validBody, acknowledged_expectations: true });
    expect(dbMock.applicationInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        agreesToPrinciples: true,
        acknowledgedExpectations: true,
      }),
    );
  });
});

describe("POST / signing token (playa-0i3qp.11.74)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("signed in: returns a signingToken that proves this application for waiver signing", async () => {
    signedIn.profileId = "profile-1";
    vi.stubEnv("EMBED_SIGNING_SECRET", "test-only-embed-signing-secret");
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-draft", status: "draft" });

    const body = (await (await submit()).json()) as { applicationId: string; signingToken?: string };

    expect(body.applicationId).toBe("app-draft");
    expect(verifyWaiverSigningToken(body.signingToken ?? "", "org-1", "app-draft")).toBe(true);
    expect(verifyWaiverSigningToken(body.signingToken ?? "", "org-1", "app-other")).toBe(false);
  });

  it("returns a signingToken on a receipt replay, so a retrying client can still sign", async () => {
    vi.stubEnv("EMBED_SIGNING_SECRET", "test-only-embed-signing-secret");
    const submissionHashBody = { ...validBody, submission_id: "0b9f4a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b" };
    expect((await submit(submissionHashBody)).status).toBe(201);
    const receipt = dbMock.receiptInsertValues.mock.calls.at(-1)?.[0] as { applicationId: string };
    dbMock.query.publicApplicationSubmissionReceipts.findFirst.mockResolvedValueOnce(receipt);

    const replay = (await (await submit(submissionHashBody)).json()) as { replayed: boolean; signingToken?: string };

    expect(replay.replayed).toBe(true);
    expect(verifyWaiverSigningToken(replay.signingToken ?? "", "org-1", receipt.applicationId)).toBe(true);
  });

  it("omits signingToken but still accepts the submit when EMBED_SIGNING_SECRET is unset", async () => {
    vi.stubEnv("EMBED_SIGNING_SECRET", "");

    const response = await submit();

    expect(response.status).toBe(201);
    expect(await response.json()).not.toHaveProperty("signingToken");
  });
});

describe("POST / anonymous submits never take over an existing profile (playa-0i3qp.11.76)", () => {
  const VICTIM = { id: "profile-victim", role: "applicant", status: "registered" };
  afterEach(() => vi.unstubAllEnvs());

  function insertedApplicationId(): string {
    const call = dbMock.applicationInsertValues.mock.calls.at(-1);
    if (!call) throw new Error("no application inserted");
    return (call[0] as { id: string }).id;
  }

  function lastReceipt() {
    const call = dbMock.receiptInsertValues.mock.calls.at(-1);
    if (!call) throw new Error("no receipt stored");
    return call[0] as { submissionKey: string; applicationId: string; acceptedYear: number; payloadHash: string };
  }

  it("creates a separate applicant and token when the email matches a member's draft", async () => {
    vi.stubEnv("EMBED_SIGNING_SECRET", "test-only-embed-signing-secret");
    // What an email lookup would find: the victim's profile and their draft.
    dbMock.query.profiles.findFirst.mockResolvedValue(VICTIM);
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-draft", status: "draft" });

    const response = await submit();
    const body = (await response.json()) as { applicationId: string; signingToken?: string };

    expect(response.status).toBe(201);
    expect(dbMock.query.profiles.findFirst).not.toHaveBeenCalled();
    expect(dbMock.query.applications.findFirst).not.toHaveBeenCalled();
    expect(dbMock.applicationUpdateSet).not.toHaveBeenCalled();
    expect(dbMock.profileInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ email: "jane@example.com", role: "applicant", status: "pending" }),
    );
    expect(locks.calls).not.toContain("profile:update");
    expect(body.applicationId).not.toBe("app-draft");
    expect(body.applicationId).toBe(insertedApplicationId());
    expect(verifyWaiverSigningToken(body.signingToken ?? "", "org-1", body.applicationId)).toBe(true);
    expect(verifyWaiverSigningToken(body.signingToken ?? "", "org-1", "app-draft")).toBe(false);
  });

  it.each([
    ["an admin", { id: "profile-admin", role: "admin", status: "active" }],
    ["an applicant who already applied", { id: "profile-applied", role: "applicant", status: "pending" }],
  ])("answers an email that belongs to %s exactly like a new email", async (_label, profile) => {
    const fresh = await submit();
    const freshBody = await fresh.json();
    vi.clearAllMocks();
    dbMock.query.profiles.findFirst.mockResolvedValue(profile);
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-existing", status: "pending" });

    const matched = await submit();

    expect(fresh.status).toBe(201);
    expect(matched.status).toBe(201);
    expect(Object.keys(await matched.json()).sort()).toEqual(Object.keys(freshBody).sort());
    expect(dbMock.query.profiles.findFirst).not.toHaveBeenCalled();
  });

  it("never replays an identical anonymous resubmit that sent no submission_id", async () => {
    expect((await submit()).status).toBe(201);
    const firstApp = insertedApplicationId();

    vi.clearAllMocks();
    const second = await submit();
    const body = (await second.json()) as { applicationId: string };

    expect(second.status).toBe(201);
    expect(body.applicationId).not.toBe(firstApp);
    expect(dbMock.query.publicApplicationSubmissionReceipts.findFirst).not.toHaveBeenCalled();
    expect(dbMock.receiptInsertValues).not.toHaveBeenCalled();
    expect(JSON.stringify(body)).not.toContain(firstApp);
  });

  it("replays the original only for the same submission_id, never for another one", async () => {
    const keyA = "0b9f4a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    const keyB = "7c3e9d21-5a4b-4c8d-9e0f-1a2b3c4d5e6f";
    expect((await submit({ ...validBody, submission_id: keyA })).status).toBe(201);
    const receipt = lastReceipt();

    vi.clearAllMocks();
    dbMock.query.publicApplicationSubmissionReceipts.findFirst.mockImplementation(
      async (query: { where: { and: Array<{ eq: [string, string] }> } }) =>
        query.where.and.some(({ eq }) => eq[0] === "receipts.submission_key" && eq[1] === keyA) ? receipt : undefined,
    );
    const replay = await submit({ ...validBody, submission_id: keyA });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ applicationId: receipt.applicationId, replayed: true });

    const other = await submit({ ...validBody, submission_id: keyB });
    const otherBody = (await other.json()) as { applicationId: string; replayed?: boolean };
    expect(other.status).toBe(201);
    expect(otherBody).toMatchObject({ replayed: false });
    expect(otherBody.applicationId).not.toBe(receipt.applicationId);
  });

  it.each(["not-a-uuid", "1234", ""])("rejects a submission_id that is not a UUID (%j)", async (submissionId) => {
    const response = await submit({ ...validBody, submission_id: submissionId });
    expect(response.status).toBe(400);
    expect(dbMock.query.publicApplicationSubmissionReceipts.findFirst).not.toHaveBeenCalled();
    expect(dbMock.transaction).not.toHaveBeenCalled();
  });
});

describe("POST / signed-in resubmits (playa-0i3qp.11.76)", () => {
  it("resubmits the caller's own draft and ignores the body email", async () => {
    signedIn.profileId = "profile-1";
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "registered" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-draft", status: "draft" });

    const response = await submit({ ...validBody, email: "someone-else@example.com" });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ applicationId: "app-draft" });
    expect(dbMock.query.profiles.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { and: [{ eq: ["profiles.id", "profile-1"] }, { eq: ["profiles.org_id", "org-1"] }] },
      }),
    );
    expect(dbMock.profileInsertValues).not.toHaveBeenCalled();
    expect(dbMock.profileUpdateSet).toHaveBeenCalledWith(expect.not.objectContaining({ email: expect.anything() }));
    // A signed-in submit has a unique (profile, scope) row, so no derived replay key is needed.
    expect(dbMock.query.publicApplicationSubmissionReceipts.findFirst).not.toHaveBeenCalled();
    expect(dbMock.receiptInsertValues).not.toHaveBeenCalled();
  });

  it("409s when the verified profile is gone from the org", async () => {
    signedIn.profileId = "profile-gone";
    const response = await submit();
    expect(response.status).toBe(409);
    expect(dbMock.transaction).not.toHaveBeenCalled();
  });

  it.each([
    [400, "missing_camp_key", false],
    [401, "invalid_camp_key", false],
    [401, "invalid_camp_key", true],
    [401, "invalid_token", true],
    [429, "rate_limited", false],
  ] as const)("forwards the auth failure %i %s unchanged (Bearer: %s)", async (status, code, withBearer) => {
    vi.mocked(authenticateEmbedSubmissionRequest).mockResolvedValueOnce({
      orgId: null,
      profileId: null,
      ip: null,
      error: "denied",
      status,
      code,
    });
    const response = await embedApplications.request("/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-camp-key": "camp_public_key",
        ...(withBearer ? { Authorization: "Bearer bad" } : {}),
      },
      body: JSON.stringify(validBody),
    });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: "denied", code });
    expect(dbMock.transaction).not.toHaveBeenCalled();
  });
});
