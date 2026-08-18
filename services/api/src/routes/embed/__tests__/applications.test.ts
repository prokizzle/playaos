import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const schema = {
    applications: {
      id: "applications.id",
      orgId: "applications.org_id",
      status: "applications.status",
      userId: "applications.user_id",
      year: "applications.year",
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
  const applicationInsertReturning = vi.fn().mockResolvedValue([{ id: "app-new" }]);
  const applicationInsertValues = vi.fn().mockReturnValue({ returning: applicationInsertReturning });
  const profileInsertReturning = vi.fn().mockResolvedValue([{ id: "profile-new" }]);
  const profileInsertOnConflictDoNothing = vi.fn().mockReturnValue({ returning: profileInsertReturning });
  const profileInsertValues = vi.fn().mockReturnValue({ onConflictDoNothing: profileInsertOnConflictDoNothing });
  const profileSelectWhere = vi.fn().mockResolvedValue([]);
  const profileSelectFrom = vi.fn().mockReturnValue({ where: profileSelectWhere });
  const select = vi.fn().mockReturnValue({ from: profileSelectFrom });

  const update = vi.fn((table: unknown) => ({
    set: table === schema.applications ? applicationUpdateSet : profileUpdateSet,
  }));
  const insert = vi.fn((table: unknown) => ({
    values: table === schema.applications ? applicationInsertValues : profileInsertValues,
  }));
  const tx = { insert, update };

  return {
    applicationInsertValues,
    applicationUpdateSet,
    insert,
    applicationUpdateReturning,
    profileInsertReturning,
    profileSelectWhere,
    profileUpdateSet,
    profileUpdateReturning,
    query: {
      applications: { findFirst: vi.fn() },
      profiles: { findFirst: vi.fn() },
    },
    schema,
    select,
    transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    update,
  };
});

vi.mock("@playa-os/db", () => ({
  findEligibleReferrerByCode: vi.fn().mockResolvedValue(null),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => dbMock.schema);
vi.mock("@playa-os/portal-infra/embed/camp-key", () => ({
  resolveCampKey: vi.fn().mockResolvedValue("org-1"),
}));
vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ and: args }),
  eq: (...args: unknown[]) => ({ eq: args }),
  inArray: (...args: unknown[]) => ({ inArray: args }),
  sql: (...args: unknown[]) => ({ sql: args }),
}));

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
  dbMock.query.profiles.findFirst.mockResolvedValue(undefined);
  dbMock.query.applications.findFirst.mockResolvedValue(undefined);
  dbMock.profileInsertReturning.mockResolvedValue([{ id: "profile-new" }]);
  dbMock.profileSelectWhere.mockResolvedValue([]);
  dbMock.profileUpdateReturning.mockResolvedValue([{ id: "profile-1" }]);
  dbMock.applicationUpdateReturning.mockResolvedValue([{ id: "app-draft" }]);
});

describe("POST /", () => {
  it("rejects existing non-applicant profiles without demoting their status", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "member-1", role: "member", status: "active" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects member profiles even when their status is still registered", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "member-1", role: "member", status: "registered" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects admin profiles", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "admin-1", role: "admin", status: "active" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects super_admin profiles", async () => {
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

  it("rejects profiles with a null role (fail closed)", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "unknown-1", role: null, status: "pending" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects applicants whose status is no longer submittable", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "active" });

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("rejects when an insert race resolves to an established profile", async () => {
    // findFirst saw nothing; onConflictDoNothing lost to a concurrent member insert.
    dbMock.profileInsertReturning.mockResolvedValueOnce([]);
    dbMock.profileSelectWhere.mockResolvedValueOnce([{ id: "member-1", role: "member", status: "active" }]);

    const res = await submit();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "profile_not_applicant" });
    expect(dbMock.transaction).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("updates an existing draft application instead of inserting a duplicate row", async () => {
    dbMock.query.profiles.findFirst.mockResolvedValue({ id: "profile-1", role: "applicant", status: "pending" });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: "app-draft", status: "draft" });

    const res = await submit();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ applicationId: "app-draft", status: "pending" });
    expect(dbMock.applicationUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "pending" }));
    expect(dbMock.applicationInsertValues).not.toHaveBeenCalled();
  });

  it("conflicts without rewriting state when the draft advances before the transaction writes", async () => {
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
